# Code-Aware RAG for Software Development

> **AST-based code understanding combined with natural language processing** — a system that understands code syntax, documentation, and comments to generate contextual code suggestions.

## Features

- **🧠 AST-Based Code Understanding** — Parses code into Abstract Syntax Trees using tree-sitter for deep structural understanding (TypeScript, JavaScript, Python, Go, Rust, Java, C#, Ruby, PHP)
- **📦 Multi-Level Chunking** — Functions, classes, methods, file-level, and documentation comments chunked intelligently
- **🔍 Hybrid Search** — Vector similarity (cosine) + BM25 keyword search combined with cross-encoder reranking
- **🤖 LLM Integration** — OpenAI GPT models for intelligent responses, with local template-based fallback
- **📊 Local Embeddings** — Built-in TF-IDF feature-hashing embeddings when no API key is available
- **🐙 GitHub Integration** — Clone, index, and query any public GitHub repository
- **🖥️ Beautiful CLI** — Full-featured command-line interface with colored output
- **📂 Persistent Storage** — Index persisted to disk, incremental re-indexing supported

## Quick Start

```bash
# Install dependencies
npm install

# Set your OpenAI API key (optional — works with local fallback)
export OPENAI_API_KEY="sk-..."

# Index your project
npx tsx src/cli.ts index ./src

# Ask questions about your code
npx tsx src/cli.ts query "How does authentication work?"

# Search for specific code patterns
npx tsx src/cli.ts search "database connection"
```

## CLI Commands

| Command | Description |
|---------|-------------|
| `index [dir]` | Index a local directory (defaults to current dir) |
| `github <repo>` | Index a GitHub repository (e.g., `vercel/next.js`) |
| `query <question>` | Ask a question about indexed code |
| `search <terms>` | Search indexed code without LLM generation |
| `suggest <desc>` | Get code suggestions from natural language |
| `status` | Show system status and index statistics |
| `clear` | Clear the entire index |
| `help` | Show help message |

### Query Options

- `--doc` — Generate documentation
- `--review` — Review code
- `--test` — Generate tests
- `--json` — Output as JSON

### Suggestion Options

- `--fix` — Suggest bug fixes
- `--refactor` — Suggest refactoring
- `--doc` — Generate documentation

## Examples

```bash
# Index your project
npx tsx src/cli.ts index .

# Index a specific directory
npx tsx src/cli.ts index ./packages/core

# Index a GitHub repository
npx tsx src/cli.ts github microsoft/vscode

# Ask questions
npx tsx src/cli.ts query "How are API routes handled?"
npx tsx src/cli.ts query "Review the error handling in this codebase" --review
npx tsx src/cli.ts query "Generate tests for the database module" --test

# Search for code
npx tsx src/cli.ts search "authentication middleware"

# Get suggestions
npx tsx src/cli.ts suggest "Add input validation for user registration"
npx tsx src/cli.ts suggest "Refactor the payment processing logic" --refactor

# Check status
npx tsx src/cli.ts status
```

## Architecture

```
┌─────────────────────────────────────────────────────┐
│                     CLI Layer                        │
│           (src/cli.ts — commands & display)          │
├─────────────────────────────────────────────────────┤
│                    RAG Engine                        │
│          (src/rag-engine.ts — orchestrator)          │
├──────────┬──────────┬──────────┬────────────────────┤
│  Parser  │ Storage  │Retrieval │   Integrations      │
├──────────┼──────────┼──────────┼────────────────────┤
│ AST Parser│Vector   │Retriever │ Embeddings (OpenAI) │
│ Chunker  │ Store   │ Reranker │ GitHub API          │
│ Language │ Index   │ Context  │ File System         │
│ Registry │  (disk) │ Formatter│                     │
└──────────┴──────────┴──────────┴────────────────────┘
```

### Modules

| Module | File | Purpose |
|--------|------|---------|
| Models | `src/models.ts` | TypeScript types & interfaces |
| Config | `src/config.ts` | Configuration loading & validation |
| Language Registry | `src/parsers/language-registry.ts` | Language detection & grammar management |
| AST Parser | `src/parsers/ast-parser.ts` | tree-sitter based code parsing |
| Chunker | `src/parsers/chunker.ts` | Multi-level code chunking strategies |
| Embeddings | `src/integrations/embeddings.ts` | OpenAI + local TF-IDF embeddings |
| Vector Store | `src/storage/vector-store.ts` | Vector & keyword hybrid storage |
| Retriever | `src/retrieval/retriever.ts` | Hybrid search with reranking |
| Prompt Templates | `src/generation/prompt-templates.ts` | Task-specific prompt engineering |
| Generator | `src/generation/generator.ts` | LLM response generation with fallback |
| GitHub | `src/integrations/github.ts` | GitHub API integration |
| Indexer | `src/indexer.ts` | Orchestrates indexing pipeline |
| CLI | `src/cli.ts` | Command-line interface |

## Configuration

Configure via environment variables or a config file (`.coderagrc` or `code-rag.config.json`):

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `OPENAI_API_KEY` | — | OpenAI API key for LLM + embeddings |
| `ANTHROPIC_API_KEY` | — | Anthropic API key (alternative LLM) |
| `GITHUB_TOKEN` | — | GitHub token for higher API rate limits |
| `CODERRAG_MODEL` | `gpt-4o-mini` | LLM model name |
| `CODERRAG_EMBEDDING_MODEL` | `text-embedding-3-small` | Embedding model name |
| `CODERRAG_TOP_K` | `10` | Default number of search results |
| `CODERRAG_STORAGE_PATH` | `.code-rag` | Index storage directory |

### Config File Example (`.coderagrc`)

```json
{
  "llmModel": "gpt-4o",
  "topK": 15,
  "minScore": 0.2,
  "rerankResults": true,
  "chunkSize": 512,
  "excludePatterns": ["node_modules/**", ".git/**", "dist/**"],
  "storagePath": ".code-rag"
}
```

## How It Works

1. **Indexing** — Files are discovered, parsed into ASTs, and chunked into meaningful units (functions, classes, methods, file headers, doc comments)
2. **Embedding** — Each chunk is embedded into a vector space using OpenAI embeddings or local TF-IDF feature hashing
3. **Storage** — Vectors and metadata are stored in a persistent index on disk
4. **Querying** — Your question is embedded, then hybrid search (vector + BM25 keyword) retrieves relevant chunks
5. **Reranking** — Results are reranked using cross-encoder style scoring (identifier matching, term frequency, type boosting)
6. **Generation** — LLM generates an answer augmented with the retrieved code context
7. **Fallback** — If no LLM is configured, a template-based analysis is provided

## Development

```bash
# Type-check
npm run typecheck

# Build
npm run build

# Start CLI
npm start -- index ./src
npm start -- query "How does this work?"
```

## Requirements

- Node.js 18+
- npm or yarn

## License

MIT
