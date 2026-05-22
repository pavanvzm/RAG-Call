// ============================================================
// code-utils.ts — Code analysis helpers (extraction, token counting, etc.)
// ============================================================

/**
 * Count approximate tokens in a text string.
 * This is a rough estimate (1 token ≈ 4 chars for English, fewer for code).
 */
export function estimateTokens(text: string): number {
  // More accurate for code: count words, symbols, and whitespace
  return Math.ceil(text.length / 3.5);
}

/** Truncate text to fit within a token budget */
export function truncateToTokens(text: string, maxTokens: number): string {
  const approxChars = maxTokens * 3.5;
  if (text.length <= approxChars) return text;
  return text.slice(0, Math.floor(approxChars)) + "\n// ... [truncated]";
}

/** Extract import statements from code */
export function extractImports(code: string): string[] {
  const imports: string[] = [];

  // JavaScript/TypeScript imports
  const jsImportRegex = /^(?:import|export)\s+.+?['"](.+?)['"]\s*;?$/gm;
  let match: RegExpExecArray | null;
  while ((match = jsImportRegex.exec(code)) !== null) {
    imports.push(match[0].trim());
  }

  // Python imports
  const pyImportRegex = /^(?:from\s+\S+\s+)?import\s+\S+/gm;
  while ((match = pyImportRegex.exec(code)) !== null) {
    imports.push(match[0].trim());
  }

  // Go imports
  const goImportRegex = /"(?:[\w./-]+)"/g;
  const importBlockRegex = /import\s*\(([^)]*)\)/gs;
  while ((match = importBlockRegex.exec(code)) !== null) {
    const block = match[1];
    const pkgs = block.match(/"(?:[\w./-]+)"/g);
    if (pkgs) imports.push(...pkgs.map((p) => `import ${p}`));
  }

  // Rust imports
  const rustImportRegex = /^use\s+.+?;/gm;
  while ((match = rustImportRegex.exec(code)) !== null) {
    imports.push(match[0].trim());
  }

  return imports;
}

/** Extract JSDoc / docstring comments from code */
export function extractDocComments(code: string): string[] {
  const comments: string[] = [];

  // JSDoc / multi-line comments (/** ... */)
  const jsDocRegex = /\/\*\*[\s\S]*?\*\//g;
  let match: RegExpExecArray | null;
  while ((match = jsDocRegex.exec(code)) !== null) {
    comments.push(match[0].trim());
  }

  // Python docstrings (""" ... """)
  const pyDocRegex = /"""[^"]*(?:"""|$)/gs;
  while ((match = pyDocRegex.exec(code)) !== null) {
    comments.push(match[0].trim());
  }

  // Single-line doc comments (/// for Rust, // for general)
  const lineDocRegex = /^\/\/\/\s?.+$/gm;
  while ((match = lineDocRegex.exec(code)) !== null) {
    comments.push(match[0].trim());
  }

  return comments;
}

/** Extract all function/class/method names from code using regex fallback */
export function extractIdentifiers(code: string): {
  functions: string[];
  classes: string[];
  interfaces: string[];
} {
  const functions: string[] = [];
  const classes: string[] = [];
  const interfaces: string[] = [];

  // JS/TS function declarations
  const funcRegex = /(?:export\s+)?(?:async\s+)?function\s+(\w+)/g;
  let match: RegExpExecArray | null;
  while ((match = funcRegex.exec(code)) !== null) {
    functions.push(match[1]);
  }

  // Arrow function assignments
  const arrowRegex = /(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?\(/g;
  while ((match = arrowRegex.exec(code)) !== null) {
    functions.push(match[1]);
  }

  // Methods in classes
  const methodRegex = /(?:async\s+)?(\w+)\s*\([^)]*\)\s*\{/g;
  while ((match = methodRegex.exec(code)) !== null) {
    if (!["if", "for", "while", "switch", "catch", "then", "else", "function"].includes(match[1])) {
      functions.push(match[1]);
    }
  }

  // Class declarations
  const classRegex = /(?:export\s+)?(?:abstract\s+)?class\s+(\w+)/g;
  while ((match = classRegex.exec(code)) !== null) {
    classes.push(match[1]);
  }

  // Interface declarations
  const interfaceRegex = /(?:export\s+)?interface\s+(\w+)/g;
  while ((match = interfaceRegex.exec(code)) !== null) {
    interfaces.push(match[1]);
  }

  // Python class/def
  const pyClassRegex = /^class\s+(\w+)/gm;
  while ((match = pyClassRegex.exec(code)) !== null) {
    classes.push(match[1]);
  }
  const pyFuncRegex = /^def\s+(\w+)\s*\(/gm;
  while ((match = pyFuncRegex.exec(code)) !== null) {
    functions.push(match[1]);
  }

  // Go func
  const goFuncRegex = /^func\s+(?:\(\w+\s+\*?\w+\)\s+)?(\w+)\s*\(/gm;
  while ((match = goFuncRegex.exec(code)) !== null) {
    functions.push(match[1]);
  }

  // Rust fn
  const rustFuncRegex = /^fn\s+(\w+)/gm;
  while ((match = rustFuncRegex.exec(code)) !== null) {
    functions.push(match[1]);
  }

  return { functions: [...new Set(functions)], classes: [...new Set(classes)], interfaces: [...new Set(interfaces)] };
}

/** Detect the programming paradigm / patterns used in code */
export function detectCodePatterns(code: string): string[] {
  const patterns: string[] = [];

  if (/React|useState|useEffect|useRef/.test(code)) patterns.push("react");
  if (/@Component|@Injectable|@NgModule/.test(code)) patterns.push("angular");
  if (/express\(|app\.(get|post|put|delete)/.test(code)) patterns.push("express");
  if (/async\s+function|await\s+/.test(code)) patterns.push("async");
  if (/class\s+\w+\s+extends/.test(code)) patterns.push("oop-inheritance");
  if (/interface\s+\w+/.test(code)) patterns.push("interface");
  if (/type\s+\w+\s*=/.test(code)) patterns.push("type-alias");
  if (/generic<|<\w+>/.test(code)) patterns.push("generics");
  if (/Promise<|new Promise/.test(code)) patterns.push("promises");
  if (/export\s+default/.test(code)) patterns.push("default-export");
  if (/module\.exports/.test(code)) patterns.push("commonjs");
  if (/import\s+\w+\s+from/.test(code)) patterns.push("esm");

  return patterns;
}

/** Generate a unique ID from content */
export function generateId(content: string): string {
  // Simple hash function
  let hash = 0;
  for (let i = 0; i < content.length; i++) {
    const char = content.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return Math.abs(hash).toString(36);
}

/** Format source location for display */
export function formatLocation(filePath: string, startLine: number, endLine: number): string {
  const pathParts = filePath.replace(/\\/g, "/").split("/");
  const shortPath = pathParts.slice(-3).join("/");
  return `${shortPath}:${startLine}-${endLine}`;
}
