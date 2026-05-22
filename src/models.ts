// ============================================================
// models.ts — TypeScript types & interfaces for the RAG system
// ============================================================

/** Supported programming languages */
export enum Language {
  TypeScript = "typescript",
  JavaScript = "javascript",
  Python = "python",
  Go = "go",
  Rust = "rust",
  Java = "java",
  CSharp = "csharp",
  Ruby = "ruby",
  PHP = "php",
  C = "c",
  CPP = "cpp",
  Solidity = "solidity",
  Unknown = "unknown",
}

/** A single code AST node extracted from a file */
export interface ASTNode {
  type: string;
  startPosition: { row: number; column: number };
  endPosition: { row: number; column: number };
  startIndex: number;
  endIndex: number;
  text: string;
  children: ASTNode[];
}

/** A documented code element (function, class, etc.) */
export interface CodeElement {
  id: string;
  name: string;
  elementType: "function" | "class" | "method" | "interface" | "enum" | "variable" | "type" | "import" | "export";
  signature: string;
  code: string;
  docComment: string;
  startLine: number;
  endLine: number;
  filePath: string;
  language: Language;
}

/** A chunk of code ready for embedding and indexing */
export interface CodeChunk {
  id: string;
  content: string;
  summary: string;
  filePath: string;
  language: Language;
  startLine: number;
  endLine: number;
  chunkType: "function" | "class" | "method" | "file-header" | "doc-comment" | "code-block";
  elements: CodeElement[];
  imports: string[];
  exports: string[];
  tokens: number;
  embedding?: number[];
  metadata: Record<string, unknown>;
}

/** Indexed code with its vector embedding */
export interface IndexedChunk extends CodeChunk {
  embedding: number[];
}

/** Search result with relevance score */
export interface SearchResult {
  chunk: CodeChunk;
  score: number;
  matchType: "vector" | "keyword" | "hybrid";
}

/** A repository being analyzed */
export interface Repository {
  id: string;
  name: string;
  fullName: string;
  url: string;
  localPath: string;
  defaultBranch: string;
  language: string;
  lastIndexedAt: Date | null;
}

/** Configuration for the RAG system */
export interface RAGConfig {
  // LLM settings
  llmProvider: "openai" | "anthropic" | "none";
  llmModel: string;
  llmApiKey: string;

  // Embedding settings
  embeddingProvider: "openai" | "none";
  embeddingModel: string;
  embeddingApiKey: string;
  embeddingDimension: number;

  // Search settings
  topK: number;
  minScore: number;
  rerankResults: boolean;

  // Indexing settings
  maxFileSize: number; // in bytes
  excludePatterns: string[];
  includePatterns: string[];
  chunkSize: number; // target tokens per chunk
  chunkOverlap: number; // overlap between chunks

  // Storage settings
  storagePath: string;
}

/** Default configuration */
export const DEFAULT_CONFIG: RAGConfig = {
  llmProvider: "openai",
  llmModel: "gpt-4o-mini",
  llmApiKey: process.env.OPENAI_API_KEY || "",

  embeddingProvider: "openai",
  embeddingModel: "text-embedding-3-small",
  embeddingApiKey: process.env.OPENAI_API_KEY || "",
  embeddingDimension: 1536,

  topK: 10,
  minScore: 0.3,
  rerankResults: true,

  maxFileSize: 1024 * 1024, // 1MB
  excludePatterns: [
    "node_modules/**",
    ".git/**",
    "dist/**",
    "build/**",
    ".next/**",
    "target/**",
    "vendor/**",
    "__pycache__/**",
    "*.min.*",
    "*.bundle.*",
  ],
  includePatterns: ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.jsx", "**/*.py", "**/*.go", "**/*.rs", "**/*.java", "**/*.cs", "**/*.rb", "**/*.php", "**/*.c", "**/*.cpp", "**/*.sol", "**/*.md"],
  chunkSize: 512,
  chunkOverlap: 64,

  storagePath: ".code-rag",
};

/** Query with context */
export interface RAGQuery {
  query: string;
  context?: string;
  filePath?: string;
  topK?: number;
  minScore?: number;
}

/** RAG response */
export interface RAGResponse {
  answer: string;
  sources: SearchResult[];
  query: string;
  model: string;
  tokensUsed: number;
  latencyMs: number;
}

/** Suggestion types */
export enum SuggestionType {
  CodeCompletion = "code-completion",
  Documentation = "documentation",
  BugFix = "bug-fix",
  Refactor = "refactor",
  TestGeneration = "test-generation",
  CodeReview = "code-review",
  Explanation = "explanation",
}

/** A contextual code suggestion */
export interface CodeSuggestion {
  type: SuggestionType;
  title: string;
  description: string;
  code?: string;
  filePath?: string;
  lineNumber?: number;
  relevanceScore: number;
}

/** GitHub repository information */
export interface GitHubRepoInfo {
  owner: string;
  repo: string;
  branch: string;
  cloneUrl: string;
  defaultBranch: string;
  description: string;
  topics: string[];
  language: string;
  stars: number;
}
