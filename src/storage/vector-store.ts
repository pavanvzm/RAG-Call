// ============================================================
// vector-store.ts — Vector & document storage with persistence
// ============================================================

import * as path from "node:path";
import { CodeChunk, IndexedChunk, SearchResult, RAGConfig } from "../models.js";
import { ensureDir, writeJSON, readJSON } from "../utils/file-utils.js";
import { generateId } from "../utils/code-utils.js";

interface StoredIndex {
  chunks: IndexedChunk[];
  metadata: {
    chunkCount: number;
    dimension: number;
    createdAt: string;
    updatedAt: string;
  };
}

export class VectorStore {
  private config: RAGConfig;
  private chunks: IndexedChunk[] = [];
  private dirty = false;
  private indexPath: string;

  constructor(config: RAGConfig) {
    this.config = config;
    this.indexPath = path.join(config.storagePath, "index.json");
  }

  /** Load the index from disk */
  async load(): Promise<void> {
    const data = readJSON<StoredIndex>(this.indexPath);
    if (data) {
      this.chunks = data.chunks;
      console.debug(`[vector-store] Loaded ${this.chunks.length} chunks from disk`);
    }
  }

  /** Save the index to disk */
  async save(): Promise<void> {
    if (!this.dirty) return;

    ensureDir(path.dirname(this.indexPath));

    const index: StoredIndex = {
      chunks: this.chunks,
      metadata: {
        chunkCount: this.chunks.length,
        dimension: this.config.embeddingDimension,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    };

    writeJSON(this.indexPath, index);
    this.dirty = false;
    console.debug(`[vector-store] Saved ${this.chunks.length} chunks to disk`);
  }

  /** Add chunks with their embeddings */
  async addChunks(chunks: CodeChunk[], embeddings: number[][]): Promise<void> {
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const embedding = embeddings[i];
      if (embedding) {
        this.chunks.push({
          ...chunk,
          embedding,
        });
      }
    }
    this.dirty = true;
  }

  /** Remove all chunks from a specific file */
  async removeFile(filePath: string): Promise<number> {
    const before = this.chunks.length;
    this.chunks = this.chunks.filter((c) => c.filePath !== filePath);
    const removed = before - this.chunks.length;
    if (removed > 0) this.dirty = true;
    return removed;
  }

  /** Clear all chunks */
  async clear(): Promise<void> {
    this.chunks = [];
    this.dirty = true;
  }

  /** Get total number of indexed chunks */
  get size(): number {
    return this.chunks.length;
  }

  /** Get all indexed chunks */
  getAllChunks(): IndexedChunk[] {
    return this.chunks;
  }

  /** Build an inverted index for keyword search */
  private invertedIndex = new Map<string, Map<number, number>>();
  private keywordIndexBuilt = false;

  /** Build keyword index for BM25-style search */
  private buildKeywordIndex(): void {
    if (this.keywordIndexBuilt) return;

    this.invertedIndex.clear();

    for (let i = 0; i < this.chunks.length; i++) {
      const chunk = this.chunks[i];
      const terms = this.extractKeywords(chunk.content);
      const termFreq = new Map<string, number>();

      for (const term of terms) {
        termFreq.set(term, (termFreq.get(term) || 0) + 1);
      }

      for (const [term, freq] of termFreq) {
        if (!this.invertedIndex.has(term)) {
          this.invertedIndex.set(term, new Map());
        }
        this.invertedIndex.get(term)!.set(i, freq);
      }
    }

    this.keywordIndexBuilt = true;
  }

  /** Extract keywords from code content */
  private extractKeywords(text: string): string[] {
    const keywords: string[] = [];
    const pattern = /\b([a-zA-Z_]\w{2,})\b/g;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(text)) !== null) {
      const word = match[1].toLowerCase();
      // Filter out common stop words
      if (!["the", "this", "that", "and", "for", "are", "was", "but", "not", "you", "all", "can", "had", "her", "his", "its", "our", "out", "has", "had", "she", "their", "each", "which"].includes(word)) {
        keywords.push(word);
      }
    }

    // Also include code identifiers
    const identifierPattern = /`([^`]+)`|'([^']+)'/g;
    while ((match = identifierPattern.exec(text)) !== null) {
      const ident = (match[1] || match[2]).toLowerCase();
      if (ident.length >= 2) keywords.push(ident);
    }

    return keywords;
  }

  /** Search by vector similarity (cosine similarity) */
  searchByVector(queryEmbedding: number[], topK: number): SearchResult[] {
    if (this.chunks.length === 0) return [];

    const scores: { index: number; score: number }[] = [];

    for (let i = 0; i < this.chunks.length; i++) {
      const chunk = this.chunks[i];
      if (!chunk.embedding) continue;

      const score = this.cosineSimilarity(queryEmbedding, chunk.embedding);
      scores.push({ index: i, score });
    }

    // Sort by score descending
    scores.sort((a, b) => b.score - a.score);

    return scores.slice(0, topK).map((s) => ({
      chunk: this.chunks[s.index],
      score: s.score,
      matchType: "vector" as const,
    }));
  }

  /** Search by keyword (BM25-style) */
  searchByKeyword(query: string, topK: number): SearchResult[] {
    this.buildKeywordIndex();

    const queryTerms = this.extractKeywords(query);
    if (queryTerms.length === 0) return [];

    const N = this.chunks.length;
    const scores = new Float64Array(N);
    const avgDocLen = this.chunks.reduce((s, c) => s + c.content.length, 0) / N;
    const k1 = 1.5;
    const b = 0.75;

    for (const term of queryTerms) {
      const postings = this.invertedIndex.get(term);
      if (!postings) continue;

      const df = postings.size;
      const idf = Math.log((N - df + 0.5) / (df + 0.5) + 1);

      for (const [docIndex, tf] of postings) {
        const docLen = this.chunks[docIndex]?.content.length || 0;
        const bm25Score = idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (docLen / avgDocLen))));
        scores[docIndex] += bm25Score;
      }
    }

    const results: { index: number; score: number }[] = [];
    for (let i = 0; i < N; i++) {
      if (scores[i] > 0) {
        results.push({ index: i, score: scores[i] });
      }
    }

    results.sort((a, b) => b.score - a.score);

    return results.slice(0, topK).map((s) => ({
      chunk: this.chunks[s.index],
      score: s.score,
      matchType: "keyword" as const,
    }));
  }

  /** Hybrid search: combines vector and keyword results */
  async search(
    query: string,
    queryEmbedding: number[],
    topK: number,
    minScore: number
  ): Promise<SearchResult[]> {
    const vectorResults = this.searchByVector(queryEmbedding, topK * 3);
    const keywordResults = this.searchByKeyword(query, topK * 3);

    // Merge and deduplicate results
    const merged = new Map<string, SearchResult>();

    // Weight: 0.5 vector + 0.3 keyword + 0.2 overlap bonus
    for (const result of vectorResults) {
      const id = result.chunk.id;
      merged.set(id, {
        ...result,
        score: result.score * 0.5,
        matchType: "hybrid",
      });
    }

    for (const result of keywordResults) {
      const id = result.chunk.id;
      if (merged.has(id)) {
        const existing = merged.get(id)!;
        existing.score += result.score * 0.3; // keyword weight
        existing.score *= 1.2; // overlap bonus
      } else {
        merged.set(id, {
          ...result,
          score: result.score * 0.3,
          matchType: "hybrid",
        });
      }
    }

    // Filter by min score and sort
    const results = [...merged.values()]
      .filter((r) => r.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);

    return results;
  }

  /** Cosine similarity between two vectors */
  private cosineSimilarity(a: number[], b: number[]): number {
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;

    for (let i = 0; i < a.length; i++) {
      dotProduct += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }

    const denom = Math.sqrt(normA) * Math.sqrt(normB);
    return denom === 0 ? 0 : dotProduct / denom;
  }

  /** Get stats about the store */
  getStats(): { chunkCount: number; fileCount: number; languageCount: number; languages: Record<string, number> } {
    const files = new Set(this.chunks.map((c) => c.filePath));
    const langCount = new Map<string, number>();

    for (const chunk of this.chunks) {
      const lang = chunk.language;
      langCount.set(lang, (langCount.get(lang) || 0) + 1);
    }

    return {
      chunkCount: this.chunks.length,
      fileCount: files.size,
      languageCount: langCount.size,
      languages: Object.fromEntries(langCount),
    };
  }
}
