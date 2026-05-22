// ============================================================
// cli.ts — Command-line interface for Code-Aware RAG
// ============================================================

import * as path from "node:path";
import { CodeRAGEngine } from "./rag-engine.js";
import { loadConfig, getConfig } from "./config.js";
import { SuggestionType } from "./models.js";

export class CLI {
  private engine: CodeRAGEngine;

  constructor(engine: CodeRAGEngine) {
    this.engine = engine;
  }

  /** Index a directory */
  async handleIndex(dirPath: string): Promise<void> {
    console.log("");
    console.log("  ╔══════════════════════════════════════════╗");
    console.log("  ║    Code-Aware RAG — Indexing Engine      ║");
    console.log("  ╚══════════════════════════════════════════╝");
    console.log("");

    await this.engine.indexDirectory(dirPath);
  }

  /** Index a GitHub repository */
  async handleGitHub(repoArg: string, targetDir?: string): Promise<void> {
    console.log("");
    console.log("  ╔══════════════════════════════════════════╗");
    console.log("  ║    Code-Aware RAG — GitHub Integration   ║");
    console.log("  ╚══════════════════════════════════════════╝");
    console.log("");

    await this.engine.indexGitHub(repoArg, targetDir);
  }

  /** Query the RAG system */
  async handleQuery(query: string, options: { type?: string; topK?: number; json?: boolean }): Promise<void> {
    console.log("");
    console.log("  ╔══════════════════════════════════════════╗");
    console.log("  ║    Code-Aware RAG — Query Engine         ║");
    console.log("  ╚══════════════════════════════════════════╝");
    console.log("");

    const response = await this.engine.query(query, options.type || "explain", options.topK);

    if (options.json) {
      console.log(JSON.stringify(response, null, 2));
      return;
    }

    console.log(`\n  Query: "${response.query}"`);
    console.log(`  Model: ${response.model} | Latency: ${response.latencyMs}ms`);
    console.log(`  Sources: ${response.sources.length}\n`);
    console.log("  ── Answer ────────────────────────────────\n");
    console.log(response.answer);
    console.log("");

    if (response.sources.length > 0) {
      console.log("  ── Sources ──────────────────────────────\n");
      for (const source of response.sources.slice(0, 5)) {
        const shortPath = source.chunk.filePath.split(/[/\\]/).slice(-3).join("/");
        console.log(`  [${(source.score * 100).toFixed(0)}%] ${shortPath}:${source.chunk.startLine}-${source.chunk.endLine}`);
        console.log(`       ${source.chunk.summary.slice(0, 100)}`);
        console.log("");
      }
    }
  }

  /** Search without generation */
  async handleSearch(query: string, options: { topK?: number; json?: boolean }): Promise<void> {
    const results = await this.engine.search(query, options.topK);

    if (options.json) {
      console.log(JSON.stringify(results, null, 2));
      return;
    }

    console.log(`\n  Found ${results.length} relevant code sections:\n`);

    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      const shortPath = r.chunk.filePath.split(/[/\\]/).slice(-3).join("/");
      console.log(`  ${i + 1}. [${(r.score * 100).toFixed(0)}%] ${shortPath}:${r.chunk.startLine}-${r.chunk.endLine}`);
      console.log(`     ${r.chunk.summary.slice(0, 120)}`);
      if (r.chunk.chunkType === "function" || r.chunk.chunkType === "class") {
        const name = r.chunk.metadata?.name || "";
        if (name) console.log(`     🔹 ${r.chunk.chunkType}: ${name}`);
      }
      console.log("");
    }
  }

  /** Get suggestions */
  async handleSuggest(query: string, options: { type?: string; json?: boolean }): Promise<void> {
    const type = (options.type as SuggestionType) || SuggestionType.CodeCompletion;
    const suggestions = await this.engine.suggest(query, type);

    if (options.json) {
      console.log(JSON.stringify(suggestions, null, 2));
      return;
    }

    console.log(`\n  Generated ${suggestions.length} suggestions:\n`);

    for (let i = 0; i < suggestions.length; i++) {
      const s = suggestions[i];
      console.log(`  ${i + 1}. ${s.title}`);
      console.log(`     ${s.description.slice(0, 150)}`);
      if (s.filePath) {
        const shortPath = s.filePath.split(/[/\\]/).slice(-3).join("/");
        console.log(`     📁 ${shortPath}${s.lineNumber ? `:${s.lineNumber}` : ""}`);
      }
      if (s.code) {
        const lines = s.code.split("\n");
        const display = lines.slice(0, 8).join("\n       ");
        console.log(`     ── Code ──\n       ${display}`);
        if (lines.length > 8) console.log("       ...");
      }
      console.log("");
    }
  }

  /** Check status */
  async handleStatus(): Promise<void> {
    const status = await this.engine.getStatus();

    console.log("");
    console.log("  ╔══════════════════════════════════════════╗");
    console.log("  ║    Code-Aware RAG — Status               ║");
    console.log("  ╚══════════════════════════════════════════╝");
    console.log("");
    console.log(`  🟢 Initialized:     ${status.initialized ? "Yes" : "No"}`);
    console.log(`  📊 Indexed chunks:  ${status.indexedChunks}`);
    console.log(`  🤖 LLM available:   ${status.llmAvailable ? "Yes (OpenAI)" : "No (template fallback)"}`);
    console.log(`  🔤 Embed provider:  ${status.embedProvider}`);
    console.log(`  🧠 Memory usage:    ${status.memoryUsage}`);

    if (status.availableLanguages.length > 0) {
      console.log(`  🌐 Parsers loaded:  ${status.availableLanguages.join(", ")}`);
    } else {
      console.log(`  🌐 Parsers loaded:  None (using regex fallback)`);
      console.log(`  💡 Tip: Download tree-sitter WASM grammars to`);
      console.log(`        enable AST-level code understanding.`);
    }

    if (status.stats) {
      console.log("");
      console.log(`  ── Index Statistics ──`);
      console.log(`  Files:     ${status.stats.fileCount}`);
      console.log(`  Chunks:    ${status.stats.chunkCount}`);
      console.log(`  Languages: ${Object.keys(status.stats.languages).join(", ")}`);
    }

    const config = this.engine.getConfig();
    console.log("");
    console.log(`  ── Configuration ──`);
    console.log(`  LLM Model:       ${config.llmModel}`);
    console.log(`  Embedding Model: ${config.embeddingModel}`);
    console.log(`  Top-K:           ${config.topK}`);
    console.log(`  Chunk Size:      ${config.chunkSize} tokens`);
    console.log(`  Storage Path:    ${config.storagePath}`);
    console.log("");
  }
}

/** Main CLI entry point */
export async function runCLI(args: string[]): Promise<void> {
  const command = args[0] || "help";

  try {
    const config = loadConfig();
    const engine = new CodeRAGEngine(config);
    await engine.initialize();
    const cli = new CLI(engine);

    switch (command) {
      case "index":
        await cli.handleIndex(args[1] || ".");
        break;

      case "github":
        if (!args[1]) {
          console.log("  Usage: code-rag github <owner/repo> [target-dir]");
          console.log("  Example: code-rag github vercel/next.js");
          return;
        }
        await cli.handleGitHub(args[1], args[2]);
        break;

      case "query":
      case "ask":
        if (!args[1]) {
          console.log("  Usage: code-rag query <your question>");
          console.log("  Example: code-rag query 'How does authentication work?'");
          return;
        }
        await cli.handleQuery(args.slice(1).join(" "), {
          type: args.includes("--doc") ? "document" :
                args.includes("--review") ? "review" :
                args.includes("--test") ? "test" : "explain",
          json: args.includes("--json"),
        });
        break;

      case "search":
        if (!args[1]) {
          console.log("  Usage: code-rag search <search terms>");
          return;
        }
        await cli.handleSearch(args.slice(1).join(" "), {
          json: args.includes("--json"),
        });
        break;

      case "suggest":
        if (!args[1]) {
          console.log("  Usage: code-rag suggest <description of what to build>");
          return;
        }
        await cli.handleSuggest(args.slice(1).join(" "), {
          type: args.includes("--doc") ? "documentation" :
                args.includes("--fix") ? "bug-fix" :
                args.includes("--refactor") ? "refactor" : "code-completion",
          json: args.includes("--json"),
        });
        break;

      case "status":
      case "info":
        await cli.handleStatus();
        break;

      case "help":
      case "--help":
      case "-h":
        printHelp();
        break;

      case "clear":
        await engine.clearIndex();
        console.log("  ✅ Index cleared.");
        break;

      default:
        console.log(`  Unknown command: ${command}\n`);
        printHelp();
    }
  } catch (err) {
    console.error(`\n  ❌ Error:`, err);
    process.exit(1);
  }
}

function printHelp(): void {
  console.log(`
  ╔══════════════════════════════════════════╗
  ║    Code-Aware RAG for Software Dev       ║
  ║    AST-based code understanding + NLP     ║
  ╚══════════════════════════════════════════╝

  USAGE
    code-rag <command> [options]

  COMMANDS

    📦 Indexing
      index [dir]          Index a local directory for RAG queries
                           (defaults to current directory)

      github <repo> [dir]  Index a GitHub repository (owner/repo or full URL)

    🔍 Querying
      ask|query <q>        Ask a question about the indexed codebase
        --doc              Generate documentation
        --review           Review code
        --test             Generate tests
        --json             Output as JSON

      search <terms>       Search indexed code without LLM generation
        --json             Output as JSON

    💡 Suggestions
      suggest <desc>       Get code suggestions from natural language
        --doc              Generate documentation
        --fix              Suggest bug fixes
        --refactor         Suggest refactoring
        --json             Output as JSON

    ℹ️  System
      status|info          Show system status and index statistics
      clear                Clear the entire index
      help                 Show this help message

  EXAMPLES
    code-rag index ./src
    code-rag github vercel/next.js
    code-rag query "How is authentication handled?"
    code-rag search "database connection pool"
    code-rag suggest "Add input validation" --fix

  CONFIGURATION
    Set OPENAI_API_KEY for AI-powered responses
    Set GITHUB_TOKEN for higher API rate limits
    Create .coderagrc for custom configuration

  Learn more: https://github.com/code-rag
`);
}

// Allow running directly
const isMainModule = process.argv[1]?.endsWith("cli.js") || process.argv[1]?.endsWith("cli.ts");
if (isMainModule) {
  runCLI(process.argv.slice(2));
}
