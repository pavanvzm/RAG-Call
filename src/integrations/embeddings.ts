// ============================================================
// embeddings.ts — Embedding generation (OpenAI + local fallback)
// ============================================================

import OpenAI from "openai";
import { RAGConfig } from "../models.js";

export class EmbeddingEngine {
  private config: RAGConfig;
  private openai: OpenAI | null = null;

  constructor(config: RAGConfig) {
    this.config = config;

    if (config.embeddingProvider === "openai" && config.embeddingApiKey) {
      this.openai = new OpenAI({ apiKey: config.embeddingApiKey });
    }
  }

  /** Generate embedding for a single text */
  async embed(text: string): Promise<number[]> {
    return this.embedBatch([text]).then((r) => r[0]);
  }

  /** Generate embeddings for multiple texts in batch */
  async embedBatch(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];

    if (this.openai) {
      return this.embedWithOpenAI(texts);
    }

    // Local fallback: simple hash-based embeddings for when no API key is available
    return this.embedLocally(texts);
  }

  /** OpenAI embedding API */
  private async embedWithOpenAI(texts: string[]): Promise<number[][]> {
    try {
      const response = await this.openai!.embeddings.create({
        model: this.config.embeddingModel,
        input: texts,
        dimensions: this.config.embeddingDimension,
      });

      return response.data.map((d) => d.embedding);
    } catch (err) {
      console.error(`[embeddings] OpenAI API error:`, err);
      console.warn("[embeddings] Falling back to local embeddings");
      return this.embedLocally(texts);
    }
  }

  /** Local embedding fallback using TF-IDF-like hashing */
  private embedLocally(texts: string[]): number[][] {
    const dim = this.config.embeddingDimension;

    // Build a vocabulary of terms across all texts
    const termFreqs = new Map<string, number>();
    const docFreqs = new Map<string, number>();

    const processed = texts.map((text) => {
      const terms = this.tokenize(text);
      const freq = new Map<string, number>();
      const unique = new Set<string>();

      for (const term of terms) {
        freq.set(term, (freq.get(term) || 0) + 1);
        unique.add(term);
      }

      for (const term of unique) {
        docFreqs.set(term, (docFreqs.get(term) || 0) + 1);
      }

      for (const [term, count] of freq) {
        termFreqs.set(term, (termFreqs.get(term) || 0) + count);
      }

      return { terms: [...terms], freq };
    });

    const N = texts.length;
    const vocab = [...termFreqs.keys()].slice(0, dim);

    // Generate embeddings using hash-based feature hashing
    return processed.map(({ freq }) => {
      const vec = new Array(dim).fill(0);

      for (const [term, count] of freq) {
        const idf = Math.log((N + 1) / ((docFreqs.get(term) || 0) + 1)) + 1;
        const tfidf = count * idf;

        // Feature hashing: map term to multiple indices for better coverage
        const hash1 = this.hashString(term + "_a") % dim;
        const hash2 = this.hashString(term + "_b") % dim;
        const hash3 = this.hashString(term + "_c") % dim;

        vec[hash1] += tfidf * 0.5;
        vec[hash2] += tfidf * 0.3;
        vec[hash3] += tfidf * 0.2;
      }

      // L2 normalize
      const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
      if (norm > 0) {
        for (let i = 0; i < dim; i++) vec[i] /= norm;
      }

      return vec;
    });
  }

  /** Simple tokenizer for code and text */
  private tokenize(text: string): string[] {
    const tokens: string[] = [];

    // Split on non-alphanumeric characters, but keep important code tokens
    const parts = text.split(/([^a-zA-Z0-9_]+)/);

    for (const part of parts) {
      if (!part || /^[^a-zA-Z0-9_]+$/.test(part)) continue;

      // Split camelCase and PascalCase
      const words = part.split(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/);
      for (const word of words) {
        const lower = word.toLowerCase().trim();
        if (lower.length >= 2) {
          tokens.push(lower);
        }
      }
    }

    // Add common code patterns as tokens
    const codePatterns = text.match(/\b(function|class|const|let|var|import|export|async|await|return|if|for|while|try|catch)\b/g);
    if (codePatterns) {
      tokens.push(...codePatterns);
    }

    return tokens;
  }

  /** Simple string hash function */
  private hashString(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return Math.abs(hash);
  }

  /** Get the dimension of embeddings */
  getDimension(): number {
    return this.config.embeddingDimension;
  }
}
