// ============================================================
// config.ts — Configuration loading & validation
// ============================================================

import * as fs from "node:fs";
import * as path from "node:path";
import { RAGConfig, DEFAULT_CONFIG } from "./models.js";

let _config: RAGConfig | null = null;

/**
 * Load configuration from environment + optional config file.
 * Environment variables take precedence.
 */
export function loadConfig(configPath?: string): RAGConfig {
  if (_config) return _config;

  const config: RAGConfig = { ...DEFAULT_CONFIG };

  // Try loading from file
  if (configPath) {
    const resolvedPath = path.resolve(configPath);
    if (fs.existsSync(resolvedPath)) {
      const fileConfig = JSON.parse(fs.readFileSync(resolvedPath, "utf-8"));
      Object.assign(config, fileConfig);
    }
  } else {
    // Try default paths
    const defaults = [".coderagrc", ".coderag/config.json", "code-rag.config.json"];
    for (const file of defaults) {
      const resolved = path.resolve(file);
      if (fs.existsSync(resolved)) {
        const fileConfig = JSON.parse(fs.readFileSync(resolved, "utf-8"));
        Object.assign(config, fileConfig);
        break;
      }
    }
  }

  // Environment variables override
  if (process.env.OPENAI_API_KEY) {
    config.llmApiKey = process.env.OPENAI_API_KEY;
    config.embeddingApiKey = process.env.OPENAI_API_KEY;
  }
  if (process.env.ANTHROPIC_API_KEY && config.llmProvider === "anthropic") {
    config.llmApiKey = process.env.ANTHROPIC_API_KEY;
  }
  if (process.env.CODERAG_MODEL) config.llmModel = process.env.CODERAG_MODEL;
  if (process.env.CODERAG_EMBEDDING_MODEL) config.embeddingModel = process.env.CODERAG_EMBEDDING_MODEL;
  if (process.env.CODERAG_TOP_K) config.topK = parseInt(process.env.CODERAG_TOP_K, 10);
  if (process.env.CODERAG_STORAGE_PATH) config.storagePath = process.env.CODERAG_STORAGE_PATH;

  // Validation
  if (config.llmProvider !== "none" && !config.llmApiKey) {
    console.warn("[warn] No LLM API key found. Set OPENAI_API_KEY or ANTHROPIC_API_KEY.");
  }
  if (config.embeddingProvider !== "none" && !config.embeddingApiKey) {
    console.warn("[warn] No embedding API key found. Falling back to local embeddings.");
    config.embeddingProvider = "none";
  }

  _config = config;
  return config;
}

/** Get the current configuration */
export function getConfig(): RAGConfig {
  if (!_config) return loadConfig();
  return _config;
}

/** Reset configuration (useful for testing) */
export function resetConfig(): void {
  _config = null;
}
