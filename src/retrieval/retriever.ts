// ============================================================
// retriever.ts — Intelligent retrieval with reranking
// ============================================================

import { RAGConfig, SearchResult, CodeChunk } from "../models.js";
import { VectorStore } from "../storage/vector-store.js";
import { EmbeddingEngine } from "../integrations/embeddings.js";

export class Retriever {
  private config: RAGConfig;
  private vectorStore: VectorStore;
  private embeddings: EmbeddingEngine;

  constructor(config: RAGConfig, vectorStore: VectorStore, embeddings: EmbeddingEngine) {
    this.config = config;
    this.vectorStore = vectorStore;
    this.embeddings = embeddings;
  }

  /** Retrieve relevant code chunks for a query */
  async retrieve(query: string, topK?: number, minScore?: number): Promise<SearchResult[]> {
    const k = topK || this.config.topK;
    const minS = minScore ?? this.config.minScore;

    // Generate query embedding
    const queryEmbedding = await this.embeddings.embed(query);

    // Hybrid search
    const results = await this.vectorStore.search(query, queryEmbedding, k, minS);

    // Rerank if enabled
    if (this.config.rerankResults && results.length > 1) {
      return this.rerank(query, results);
    }

    return results;
  }

  /** Retrieve with file-specific filtering */
  async retrieveInFile(query: string, filePath: string, topK?: number): Promise<SearchResult[]> {
    const k = topK ?? this.config.topK;
    const results = await this.retrieve(query, k * 3);
    return results.filter((r) => r.chunk.filePath === filePath).slice(0, k);
  }

  /** Cross-encoder style reranking using co-occurrence scoring */
  private rerank(query: string, results: SearchResult[]): SearchResult[] {
    const queryLower = query.toLowerCase();
    const queryTerms = new Set(queryLower.split(/\s+/).filter((t) => t.length > 2));
    const queryIdentifiers = this.extractIdentifiers(query);

    for (const result of results) {
      const chunk = result.chunk;
      let rerankScore = result.score;

      // Boost: exact identifier match
      for (const ident of queryIdentifiers) {
        if (chunk.content.includes(ident)) {
          rerankScore += 0.15;
        }
        if (chunk.summary.includes(ident)) {
          rerankScore += 0.1;
        }
        // Check element names
        for (const elem of chunk.elements) {
          if (elem.name === ident) {
            rerankScore += 0.2;
            break;
          }
        }
      }

      // Boost: term frequency in the chunk
      let termMatches = 0;
      for (const term of queryTerms) {
        const regex = new RegExp(`\\b${term}\\b`, "gi");
        const matches = chunk.content.match(regex);
        if (matches) termMatches += matches.length;
      }
      rerankScore += Math.min(termMatches * 0.02, 0.15);

      // Boost: chunks with documentation
      if (chunk.chunkType === "doc-comment" && queryLower.includes("doc")) {
        rerankScore += 0.1;
      }

      // Boost: function/class chunks for code queries
      if ((chunk.chunkType === "function" || chunk.chunkType === "class") &&
          (queryLower.includes("how") || queryLower.includes("code") || queryLower.includes("implement"))) {
        rerankScore *= 1.05;
      }

      // Penalty: very large chunks (less focused)
      if (chunk.tokens > 800) {
        rerankScore *= 0.95;
      }

      result.score = rerankScore;
    }

    return results.sort((a, b) => b.score - a.score);
  }

  /** Extract identifiers (function names, class names) from query */
  private extractIdentifiers(query: string): string[] {
    const identifiers: string[] = [];

    // Match PascalCase, camelCase identifiers
    const identPattern = /\b([A-Z][a-z]+[A-Za-z]*|[a-z]+[A-Z][a-zA-Z]*)\b/g;
    let match: RegExpExecArray | null;
    while ((match = identPattern.exec(query)) !== null) {
      identifiers.push(match[1]);
    }

    // Match backtick-quoted code references
    const codeRefPattern = /`([^`]+)`/g;
    while ((match = codeRefPattern.exec(query)) !== null) {
      identifiers.push(match[1]);
    }

    return [...new Set(identifiers)];
  }

  /** Get context window for the LLM prompt */
  formatContext(results: SearchResult[], maxTokens: number = 4000): string {
    let context = "";
    let tokenCount = 0;

    for (const result of results) {
      const header = `[File: ${result.chunk.filePath}:${result.chunk.startLine}-${result.chunk.endLine}]`;
      const meta = `// Type: ${result.chunk.chunkType} | Score: ${result.score.toFixed(3)}`;
      const snippet = `\`\`\`\n${result.chunk.content}\n\`\`\``;

      const block = `\n${header}\n${meta}\n${snippet}\n`;
      const blockTokens = Math.ceil(block.length / 3.5);

      if (tokenCount + blockTokens > maxTokens) break;

      context += block;
      tokenCount += blockTokens;
    }

    return context || "No relevant code context found.";
  }
}
