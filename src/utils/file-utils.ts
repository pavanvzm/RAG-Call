// ============================================================
// file-utils.ts — File system crawling & reading utilities
// ============================================================

import * as fs from "node:fs";
import * as path from "node:path";
import fastGlob from "fast-glob";
import { Language } from "../models.js";

/** Extension-to-language mapping */
const EXT_TO_LANG: Record<string, Language> = {
  ".ts": Language.TypeScript,
  ".tsx": Language.TypeScript,
  ".js": Language.JavaScript,
  ".jsx": Language.JavaScript,
  ".mjs": Language.JavaScript,
  ".cjs": Language.JavaScript,
  ".py": Language.Python,
  ".go": Language.Go,
  ".rs": Language.Rust,
  ".java": Language.Java,
  ".cs": Language.CSharp,
  ".rb": Language.Ruby,
  ".php": Language.PHP,
  ".c": Language.C,
  ".cpp": Language.CPP,
  ".h": Language.C,
  ".hpp": Language.CPP,
  ".sol": Language.Solidity,
};

/** Get language from file extension */
export function getLanguageFromFile(filePath: string): Language {
  const ext = path.extname(filePath).toLowerCase();
  return EXT_TO_LANG[ext] || Language.Unknown;
}

/** Check if a language is supported by our parsers */
export function isLanguageSupported(filePath: string): boolean {
  return getLanguageFromFile(filePath) !== Language.Unknown;
}

/** Find all code files in a directory */
export async function findCodeFiles(
  rootDir: string,
  includePatterns: string[],
  excludePatterns: string[]
): Promise<string[]> {
  const patterns = includePatterns.length > 0 ? includePatterns : ["**/*"];
  const ignore = excludePatterns.length > 0 ? excludePatterns : [];

  return fastGlob(patterns, {
    cwd: rootDir,
    ignore,
    absolute: true,
    onlyFiles: true,
    dot: false,
  });
}

/** Read file contents with encoding detection */
export function readFile(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, "utf-8");
  } catch {
    return null;
  }
}

/** Get file metadata */
export function getFileMeta(filePath: string): { size: number; lines: number; modified: Date } | null {
  try {
    const stat = fs.statSync(filePath);
    const content = fs.readFileSync(filePath, "utf-8");
    return {
      size: stat.size,
      lines: content.split("\n").length,
      modified: stat.mtime,
    };
  } catch {
    return null;
  }
}

/** Check if a file should be included based on size and patterns */
export function shouldIncludeFile(filePath: string, maxSize: number): boolean {
  const meta = getFileMeta(filePath);
  if (!meta) return false;
  if (meta.size > maxSize) return false;
  if (meta.lines > 10000) return false; // skip extremely large files
  return true;
}

/** Ensure a directory exists */
export function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

/** List all subdirectories */
export function listSubdirs(dirPath: string): string[] {
  try {
    return fs.readdirSync(dirPath).filter((f) => {
      try {
        return fs.statSync(path.join(dirPath, f)).isDirectory();
      } catch {
        return false;
      }
    });
  } catch {
    return [];
  }
}

/** Write JSON data atomically */
export function writeJSON(filePath: string, data: unknown): void {
  ensureDir(path.dirname(filePath));
  const tmpPath = filePath + ".tmp";
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf-8");
  fs.renameSync(tmpPath, filePath);
}

/** Read JSON data */
export function readJSON<T = unknown>(filePath: string): T | null {
  try {
    const content = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
}
