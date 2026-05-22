// ============================================================
// rag-engine.ts — Main RAG engine, orchestrates all subsystems
// ============================================================

import { RAGConfig, RAGResponse, SearchResult, CodeSuggestion, SuggestionType, RAGQuery, Repository } from "./models.js";
import { loadConfig, getConfig } from "./config.js";
import { getLanguageRegistry, LanguageRegistry } from "./parsers/language-registry.js";
import { ASTParser } from "./parsers/ast-parser.js";
import { CodeChunker } from "./parsers/chunker.js";
import { EmbeddingEngine } from "./integrations/embeddings.js";
import { VectorStore } from "./storage/vector-store.js";
import { Retriever } from "./retrieval/retriever.js";
import { Generator } from "./generation/generator.js";
import { CodeIndexer, IndexStats } from "./indexer.js";
import { GitHubIntegration } from "./integrations/github.js";
import * as path from "node:path";
import { ensureDir } from "./utils/file-utils.js";

export class CodeRAGEngine {
  private config: RAGConfig;
  private registry: LanguageRegistry;
  private astParser: ASTParser;
  private chunker: CodeChunker;
  private embeddings: EmbeddingEngine;
  private vectorStore: VectorStore;
  private retriever: Retriever;
  private generator: Generator;
  private indexer: CodeIndexer;
  private github: GitHubIntegration;
  private initialized = false;

  constructor(config?: RAGConfig) {
    this.config = config || loadConfig();
    this.registry = getLanguageRegistry();
    this.astParser = new ASTParser(this.registry);
    this.chunker = new CodeChunker(this.config);
    this.embeddings = new EmbeddingEngine(this.config);
    this.vectorStore = new VectorStore(this.config);
    this.retriever = new Retriever(this.config, this.vectorStore, this.embeddings);
    this.generator = new Generator(this.config, this.retriever);
    this.indexer = new CodeIndexer(this.config, this.registry, this.astParser, this.chunker, this.embeddings, this.vectorStore);
    this.github = new GitHubIntegration(this.config);
  }

  /** Initialize the engine: load index, setup parsers */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    await this.vectorStore.load();
    await this.registry.initialize();
    this.initialized = true;
  }

  /** Index a local directory */
  async indexDirectory(dirPath: string): Promise<IndexStats> {
    await this.initialize();
    return this.indexer.indexDirectory(dirPath);
  }

  /** Index a GitHub repository */
  async indexGitHub(repoUrl: string, targetDir?: string): Promise<IndexStats> {
    await this.initialize();

    const repoInfo = this.github.parseRepoUrl(repoUrl);
    if (!repoInfo) {
      throw new Error(`Invalid GitHub URL: ${repoUrl}. Use format: owner/repo or https://github.com/owner/repo`);
    }

    // Fetch repo info from API
    const fullInfo = await this.github.getRepoInfo(repoInfo.owner, repoInfo.repo);
    if (fullInfo) {
      Object.assign(repoInfo, fullInfo);
    }

    // Clone or pull the repo
    const cloneDir = targetDir || path.join(this.config.storagePath, "repos", repoInfo.owner, repoInfo.repo);
    await this.github.syncRepo(repoInfo, cloneDir);

    // Index the cloned directory
    return this.indexDirectory(cloneDir);
  }

  /** Query the RAG system */
  async query(query: string, type: string = "explain", topK?: number): Promise<RAGResponse> {
    await this.initialize();

    if (this.vectorStore.size === 0) {
      return {
        answer: "⚠️ No code has been indexed yet. Please index a codebase first:\n\n```bash\ncode-rag index ./path/to/project\n```\n\nOr index a GitHub repository:\n\n```bash\ncode-rag github owner/repo\n```",
        sources: [],
        query,
        model: "none",
        tokensUsed: 0,
        latencyMs: 0,
      };
    }

    return this.generator.generate(query, type, topK);
  }

  /** Query with file-specific context */
  async queryInFile(query: string, filePath: string, type: string = "explain"): Promise<RAGResponse> {
    await this.initialize();
    return this.generator.generateInFile(query, filePath, type);
  }

  /** Get code suggestions */
  async suggest(query: string, type: SuggestionType = SuggestionType.CodeCompletion): Promise<CodeSuggestion[]> {
    await this.initialize();

    if (this.vectorStore.size === 0) {
      return [{
        type: SuggestionType.Explanation,
        title: "No Index",
        description: "Please index a codebase first using `code-rag index` or `code-rag github`",
        relevanceScore: 0,
      }];
    }

    return this.generator.suggest(query, type);
  }

  /** Search code without generation */
  async search(query: string, topK?: number): Promise<SearchResult[]> {
    await this.initialize();
    return this.retriever.retrieve(query, topK);
  }

  /** Get engine status */
  async getStatus(): Promise<{
    initialized: boolean;
    indexedChunks: number;
    llmAvailable: boolean;
    embedProvider: string;
    availableLanguages: string[];
    stats: { chunkCount: number; fileCount: number; languages: Record<string, number> } | null;
    memoryUsage: string;
  }> {
    const stats = this.vectorStore.size > 0 ? this.vectorStore.getStats() : null;
    const memUsage = process.memoryUsage();
    const memMB = Math.round(memUsage.heapUsed / 1024 / 1024);

    return {
      initialized: this.initialized,
      indexedChunks: this.vectorStore.size,
      llmAvailable: this.generator.isAvailable(),
      embedProvider: this.config.embeddingProvider,
      availableLanguages: this.registry.getAvailableLanguages(),
      stats,
      memoryUsage: `${memMB} MB`,
    };
  }

  /** Clear the index */
  async clearIndex(): Promise<void> {
    await this.vectorStore.clear();
    await this.vectorStore.save();
  }

  /** Get GitHub integration */
  getGitHub(): GitHubIntegration {
    return this.github;
  }

  /** Get vector store stats */
  getStats() {
    return this.vectorStore.getStats();
  }

  /** Get the configuration */
  getConfig(): RAGConfig {
    return this.config;
  }
}

// Re-export all types
export * from "./models.js";
export * from "./config.js";
