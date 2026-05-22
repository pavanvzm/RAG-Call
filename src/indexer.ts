// ============================================================
// indexer.ts — Orchestrates the code indexing pipeline
// ============================================================

import * as path from "node:path";
import pLimit from "p-limit";
import { RAGConfig, CodeChunk } from "./models.js";
import { getLanguageRegistry, LanguageRegistry } from "./parsers/language-registry.js";
import { ASTParser, ParseResult } from "./parsers/ast-parser.js";
import { CodeChunker, ChunkResult } from "./parsers/chunker.js";
import { EmbeddingEngine } from "./integrations/embeddings.js";
import { VectorStore } from "./storage/vector-store.js";
import { findCodeFiles, readFile, shouldIncludeFile, ensureDir, getFileMeta } from "./utils/file-utils.js";

export interface IndexStats {
  filesProcessed: number;
  filesSkipped: number;
  filesFailed: number;
  totalChunks: number;
  functionChunks: number;
  classChunks: number;
  fileChunks: number;
  docChunks: number;
  totalTokens: number;
  languages: Record<string, number>;
  durationMs: number;
}

export class CodeIndexer {
  private config: RAGConfig;
  private registry: LanguageRegistry;
  private astParser: ASTParser;
  private chunker: CodeChunker;
  private embeddings: EmbeddingEngine;
  private vectorStore: VectorStore;

  constructor(
    config: RAGConfig,
    registry: LanguageRegistry,
    astParser: ASTParser,
    chunker: CodeChunker,
    embeddings: EmbeddingEngine,
    vectorStore: VectorStore
  ) {
    this.config = config;
    this.registry = registry;
    this.astParser = astParser;
    this.chunker = chunker;
    this.embeddings = embeddings;
    this.vectorStore = vectorStore;
  }

  /** Index a directory of code files */
  async indexDirectory(dirPath: string): Promise<IndexStats> {
    const startTime = Date.now();
    const resolvedPath = path.resolve(dirPath);

    console.log(`\n[code-rag] Indexing: ${resolvedPath}`);
    console.log(`[code-rag] Finding code files...`);

    // Ensure storage dir exists
    ensureDir(this.config.storagePath);

    // Find all code files
    const files = await findCodeFiles(
      resolvedPath,
      this.config.includePatterns,
      this.config.excludePatterns
    );

    console.log(`[code-rag] Found ${files.length} files`);

    const stats: IndexStats = {
      filesProcessed: 0,
      filesSkipped: 0,
      filesFailed: 0,
      totalChunks: 0,
      functionChunks: 0,
      classChunks: 0,
      fileChunks: 0,
      docChunks: 0,
      totalTokens: 0,
      languages: {},
      durationMs: 0,
    };

    // Initialize the language registry
    await this.registry.initialize();
    const availableLangs = this.registry.getAvailableLanguages();

    if (availableLangs.length === 0) {
      console.warn(`[code-rag] No tree-sitter WASM grammars found. Using regex-based parsing.`);
      console.log(`[code-rag] To download grammars, see: https://github.com/tree-sitter`);
    } else {
      console.log(`[code-rag] Available languages: ${availableLangs.join(", ")}`);
    }

    // Filter files by supported languages
    const supportedFiles = files.filter((f) => shouldIncludeFile(f, this.config.maxFileSize));

    console.log(`[code-rag] Processing ${supportedFiles.length} files...`);

    // Parse files with concurrency limit
    const concurrency = pLimit(10);
    const parsePromises = supportedFiles.map((filePath) =>
      concurrency(() => this.processFile(filePath))
    );

    const parseResults = await Promise.all(parsePromises);

    // Collect all chunks
    const allChunks: CodeChunk[] = [];

    for (const result of parseResults) {
      if (!result) {
        stats.filesFailed++;
        continue;
      }

      const { parseResult, chunkResult } = result;

      if (parseResult) {
        stats.filesProcessed++;
        const lang = parseResult.language;
        stats.languages[lang] = (stats.languages[lang] || 0) + 1;
      }

      if (chunkResult) {
        allChunks.push(...chunkResult.chunks);
        stats.functionChunks += chunkResult.stats.functionChunks;
        stats.classChunks += chunkResult.stats.classChunks;
        stats.fileChunks += chunkResult.stats.fileChunks;
      }
    }

    stats.filesSkipped = supportedFiles.length - stats.filesProcessed - stats.filesFailed;

    console.log(`[code-rag] Generating embeddings for ${allChunks.length} chunks...`);

    // Generate embeddings in batches
    const BATCH_SIZE = 20;
    for (let i = 0; i < allChunks.length; i += BATCH_SIZE) {
      const batch = allChunks.slice(i, i + BATCH_SIZE);
      const texts = batch.map((c) => `${c.summary}\n${c.content}`);
      const embeddings = await this.embeddings.embedBatch(texts);
      await this.vectorStore.addChunks(batch, embeddings);

      stats.totalChunks += batch.length;
      stats.totalTokens += batch.reduce((s, c) => s + c.tokens, 0);

      if ((i + BATCH_SIZE) % 100 === 0 || i + BATCH_SIZE >= allChunks.length) {
        console.log(`[code-rag]   Indexed ${Math.min(i + BATCH_SIZE, allChunks.length)}/${allChunks.length} chunks`);
      }
    }

    // Count doc chunks
    stats.docChunks = allChunks.filter((c) => c.chunkType === "doc-comment").length;

    // Save to disk
    await this.vectorStore.save();

    stats.durationMs = Date.now() - startTime;

    // Print summary
    this.printStats(stats);

    return stats;
  }

  /** Process a single file through the pipeline */
  private async processFile(filePath: string): Promise<{
    parseResult: ParseResult | null;
    chunkResult: ChunkResult | null;
  } | null> {
    try {
      const content = readFile(filePath);
      if (!content || content.trim().length === 0) return null;

      // Attempt AST parsing (may fall back to regex)
      let parseResult: ParseResult | null = null;

      if (this.registry.canParseFile(filePath)) {
        parseResult = await this.astParser.parseFile(filePath, content);
      }

      // If AST parsing failed or is unavailable, use regex-based extraction
      if (!parseResult) {
        parseResult = this.regexParseFile(filePath, content);
      }

      if (!parseResult || parseResult.elements.length === 0) {
        return null;
      }

      // Chunk the parsed result
      const chunkResult = this.chunker.chunkFile(parseResult, content);

      return { parseResult, chunkResult };
    } catch (err) {
      console.error(`[code-rag] Error processing ${filePath}:`, err);
      return null;
    }
  }

  /** Regex-based code parsing fallback when tree-sitter is unavailable */
  private regexParseFile(filePath: string, content: string): ParseResult {
    const { getLanguageFromFile } = require("./utils/file-utils.js");
    const { extractImports, extractDocComments, extractIdentifiers } = require("./utils/code-utils.js");

    const language = getLanguageFromFile(filePath);
    const imports = extractImports(content);
    const docComments = extractDocComments(content);
    const identifiers = extractIdentifiers(content);

    const elements: import("./models.js").CodeElement[] = [];
    const lines = content.split("\n");

    // Extract functions from regex
    for (const funcName of identifiers.functions) {
      // Find line number
      const funcLine = lines.findIndex((l) => l.includes(`function ${funcName}`) || l.includes(`${funcName} =`) || l.includes(`def ${funcName}`) || l.includes(`fn ${funcName}`));
      elements.push({
        id: `${filePath}:${funcName}:${funcLine + 1}`,
        name: funcName,
        elementType: "function",
        signature: `${funcName}()`,
        code: content,
        docComment: docComments[0] || "",
        startLine: funcLine + 1,
        endLine: lines.length,
        filePath,
        language,
      });
    }

    // Extract classes from regex
    for (const clsName of identifiers.classes) {
      const clsLine = lines.findIndex((l) => l.includes(`class ${clsName}`));
      elements.push({
        id: `${filePath}:${clsName}:${clsLine + 1}`,
        name: clsName,
        elementType: "class",
        signature: `class ${clsName}`,
        code: content,
        docComment: docComments[0] || "",
        startLine: clsLine + 1,
        endLine: lines.length,
        filePath,
        language,
      });
    }

    // Extract interfaces from regex
    for (const ifaceName of identifiers.interfaces) {
      const ifaceLine = lines.findIndex((l) => l.includes(`interface ${ifaceName}`));
      elements.push({
        id: `${filePath}:${ifaceName}:${ifaceLine + 1}`,
        name: ifaceName,
        elementType: "interface",
        signature: `interface ${ifaceName}`,
        code: content,
        docComment: "",
        startLine: ifaceLine + 1,
        endLine: lines.length,
        filePath,
        language,
      });
    }

    return {
      filePath,
      language,
      elements,
      imports,
      exports: [],
      docComments,
      astNodeCount: 0,
    };
  }

  /** Re-index a specific file (for incremental updates) */
  async reindexFile(filePath: string): Promise<void> {
    // Remove old chunks for this file
    await this.vectorStore.removeFile(filePath);

    // Re-process the file
    const result = await this.processFile(filePath);
    if (result && result.chunkResult) {
      const texts = result.chunkResult.chunks.map((c) => `${c.summary}\n${c.content}`);
      const embeddings = await this.embeddings.embedBatch(texts);
      await this.vectorStore.addChunks(result.chunkResult.chunks, embeddings);
    }
  }

  /** Get index statistics */
  getStats(): { vectorStore: { chunkCount: number; fileCount: number; languages: Record<string, number> } } {
    return {
      vectorStore: this.vectorStore.getStats(),
    };
  }

  /** Print indexing stats */
  private printStats(stats: IndexStats): void {
    const seconds = (stats.durationMs / 1000).toFixed(1);
    console.log(`\n[code-rag] ✅ Indexing complete!`);
    console.log(`[code-rag]   Files processed: ${stats.filesProcessed}`);
    console.log(`[code-rag]   Files skipped:   ${stats.filesSkipped}`);
    console.log(`[code-rag]   Files failed:    ${stats.filesFailed}`);
    console.log(`[code-rag]   Total chunks:    ${stats.totalChunks}`);
    console.log(`[code-rag]     Functions:     ${stats.functionChunks}`);
    console.log(`[code-rag]     Classes:       ${stats.classChunks}`);
    console.log(`[code-rag]     File-level:    ${stats.fileChunks}`);
    console.log(`[code-rag]     Doc comments:  ${stats.docChunks}`);
    console.log(`[code-rag]   Languages:       ${Object.keys(stats.languages).join(", ")}`);
    console.log(`[code-rag]   Duration:        ${seconds}s`);
  }
}
