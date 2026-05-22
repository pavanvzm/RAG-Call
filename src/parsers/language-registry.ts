// ============================================================
// language-registry.ts — Language detection & grammar management
// ============================================================

import * as path from "node:path";
import * as fs from "node:fs";
import { Parser, Language as WtsLanguage, Tree } from "web-tree-sitter";
import { Language } from "../models.js";

/** Language grammar configuration */
interface GrammarConfig {
  language: Language;
  extensions: string[];
  wasmFileName: string;
  /** URL to download the WASM file from tree-sitter releases */
  wasmUrl: string;
  /** Whether the grammar is available */
  available: boolean;
}

const GRAMMAR_REPO_BASE = "https://github.com/tree-sitter";

// In web-tree-sitter, language WASM files need to be loaded.
// The standard naming is: tree-sitter-<language>.wasm
// We'll look for them in the wasm/ directory relative to the project.

const GRAMMAR_CONFIGS: GrammarConfig[] = [
  {
    language: Language.TypeScript,
    extensions: [".ts", ".tsx"],
    wasmFileName: "tree-sitter-typescript.wasm",
    wasmUrl: `${GRAMMAR_REPO_BASE}/tree-sitter-typescript/releases/latest/download/tree-sitter-typescript.wasm`,
    available: false,
  },
  {
    language: Language.JavaScript,
    extensions: [".js", ".jsx", ".mjs", ".cjs"],
    wasmFileName: "tree-sitter-javascript.wasm",
    wasmUrl: `${GRAMMAR_REPO_BASE}/tree-sitter-javascript/releases/latest/download/tree-sitter-javascript.wasm`,
    available: false,
  },
  {
    language: Language.Python,
    extensions: [".py"],
    wasmFileName: "tree-sitter-python.wasm",
    wasmUrl: `${GRAMMAR_REPO_BASE}/tree-sitter-python/releases/latest/download/tree-sitter-python.wasm`,
    available: false,
  },
  {
    language: Language.Go,
    extensions: [".go"],
    wasmFileName: "tree-sitter-go.wasm",
    wasmUrl: `${GRAMMAR_REPO_BASE}/tree-sitter-go/releases/latest/download/tree-sitter-go.wasm`,
    available: false,
  },
  {
    language: Language.Rust,
    extensions: [".rs"],
    wasmFileName: "tree-sitter-rust.wasm",
    wasmUrl: `${GRAMMAR_REPO_BASE}/tree-sitter-rust/releases/latest/download/tree-sitter-rust.wasm`,
    available: false,
  },
  {
    language: Language.Java,
    extensions: [".java"],
    wasmFileName: "tree-sitter-java.wasm",
    wasmUrl: `${GRAMMAR_REPO_BASE}/tree-sitter-java/releases/latest/download/tree-sitter-java.wasm`,
    available: false,
  },
  {
    language: Language.CSharp,
    extensions: [".cs"],
    wasmFileName: "tree-sitter-c-sharp.wasm",
    wasmUrl: `${GRAMMAR_REPO_BASE}/tree-sitter-c-sharp/releases/latest/download/tree-sitter-c-sharp.wasm`,
    available: false,
  },
  {
    language: Language.Ruby,
    extensions: [".rb"],
    wasmFileName: "tree-sitter-ruby.wasm",
    wasmUrl: `${GRAMMAR_REPO_BASE}/tree-sitter-ruby/releases/latest/download/tree-sitter-ruby.wasm`,
    available: false,
  },
  {
    language: Language.PHP,
    extensions: [".php"],
    wasmFileName: "tree-sitter-php.wasm",
    wasmUrl: `${GRAMMAR_REPO_BASE}/tree-sitter-php/releases/latest/download/tree-sitter-php.wasm`,
    available: false,
  },
];

/** File extension to language map (built from configs) */
const EXT_TO_LANG: Record<string, Language> = {};
for (const gc of GRAMMAR_CONFIGS) {
  for (const ext of gc.extensions) {
    EXT_TO_LANG[ext] = gc.language;
  }
}

export class LanguageRegistry {
  private initialized = false;
  private parsers = new Map<Language, Parser>();
  private languageObjects = new Map<Language, WtsLanguage>();
  private wasmDir: string;
  private grammarMap = new Map<Language, GrammarConfig>();

  constructor(wasmDir?: string) {
    this.wasmDir = wasmDir || path.join(process.cwd(), "wasm");
    for (const gc of GRAMMAR_CONFIGS) {
      this.grammarMap.set(gc.language, { ...gc });
    }
  }

  /** Initialize web-tree-sitter and load all available grammars */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    await Parser.init();

    // Try to load each available grammar
    for (const [lang, config] of this.grammarMap) {
      try {
        const wasmPath = path.join(this.wasmDir, config.wasmFileName);
        if (fs.existsSync(wasmPath)) {
          const language = await WtsLanguage.load(wasmPath);
          const parser = new Parser();
          parser.setLanguage(language);
          this.parsers.set(lang, parser);
          this.languageObjects.set(lang, language);
          config.available = true;
          console.debug(`[parser] Loaded grammar for ${lang}`);
        } else {
          console.debug(`[parser] Grammar file not found: ${wasmPath} (${lang})`);
        }
      } catch (err) {
        console.debug(`[parser] Failed to load grammar for ${lang}:`, err);
      }
    }

    this.initialized = true;
    console.debug(`[parser] Initialized with ${this.parsers.size} language grammars`);
  }

  /** Check if a grammar is available for a language */
  isLanguageAvailable(language: Language): boolean {
    const config = this.grammarMap.get(language);
    return config?.available ?? false;
  }

  /** Check if a file can be parsed */
  canParseFile(filePath: string): boolean {
    const lang = this.getLanguageFromFile(filePath);
    return lang !== Language.Unknown && this.isLanguageAvailable(lang);
  }

  /** Parse a file and return the AST tree */
  parseFile(filePath: string, content: string): Tree | null {
    const lang = this.getLanguageFromFile(filePath);
    const parser = this.parsers.get(lang);
    if (!parser) return null;
    try {
      return parser.parse(content);
    } catch (err) {
      console.error(`[parser] Failed to parse ${filePath}:`, err);
      return null;
    }
  }

  /** Get parser for a specific language */
  getParser(language: Language): Parser | undefined {
    return this.parsers.get(language);
  }

  /** Get language object for a specific language */
  getLanguageObject(language: Language): WtsLanguage | undefined {
    return this.languageObjects.get(language);
  }

  /** Get language from file extension */
  getLanguageFromFile(filePath: string): Language {
    const ext = path.extname(filePath).toLowerCase();
    return EXT_TO_LANG[ext] || Language.Unknown;
  }

  /** Get supported languages */
  getSupportedLanguages(): Language[] {
    return [...this.grammarMap.keys()];
  }

  /** Get available languages */
  getAvailableLanguages(): Language[] {
    return [...this.parsers.keys()];
  }

  /** Get download URLs for missing grammars */
  getMissingGrammars(): { language: Language; url: string; fileName: string }[] {
    const missing: { language: Language; url: string; fileName: string }[] = [];
    for (const [lang, config] of this.grammarMap) {
      if (!config.available) {
        missing.push({
          language: lang,
          url: config.wasmUrl,
          fileName: config.wasmFileName,
        });
      }
    }
    return missing;
  }
}

/** Global language registry instance */
let _registry: LanguageRegistry | null = null;

export function getLanguageRegistry(wasmDir?: string): LanguageRegistry {
  if (!_registry) {
    _registry = new LanguageRegistry(wasmDir);
  }
  return _registry;
}

export function resetLanguageRegistry(): void {
  _registry = null;
}
