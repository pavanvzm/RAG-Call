// ============================================================
// chunker.ts — Code chunking strategies (function-level, class-level, file-level)
// ============================================================

import { CodeChunk, CodeElement, Language, RAGConfig } from "../models.js";
import { estimateTokens, extractImports, generateId } from "../utils/code-utils.js";
import { ParseResult } from "./ast-parser.js";

export interface ChunkResult {
  chunks: CodeChunk[];
  stats: {
    totalChunks: number;
    functionChunks: number;
    classChunks: number;
    fileChunks: number;
  };
}

export class CodeChunker {
  private config: RAGConfig;

  constructor(config: RAGConfig) {
    this.config = config;
  }

  /** Chunk a parsed file into CodeChunks */
  chunkFile(parseResult: ParseResult, content: string): ChunkResult {
    const chunks: CodeChunk[] = [];
    const { filePath, language, elements, imports, exports, docComments } = parseResult;

    let functionChunks = 0;
    let classChunks = 0;
    let fileChunks = 0;

    // 1. Create function-level chunks
    const functions = elements.filter((e) => e.elementType === "function");
    for (const func of functions) {
      const chunk = this.createFunctionChunk(func, content, filePath, language, imports);
      if (chunk && chunk.tokens <= this.config.chunkSize * 2) {
        chunks.push(chunk);
        functionChunks++;
      }
    }

    // 2. Create class-level chunks
    const classes = elements.filter((e) => e.elementType === "class");
    for (const cls of classes) {
      const chunk = this.createClassChunk(cls, elements, content, filePath, language, imports);
      if (chunk) {
        chunks.push(chunk);
        classChunks++;
      }
    }

    // 3. Create method-level chunks (methods not already covered by class chunks)
    const methods = elements.filter((e) => e.elementType === "method");
    const classNames = new Set(classes.map((c) => c.name));
    for (const method of methods) {
      const parentClass = method.name.split(".")[0];
      // If the class is already chunked, skip individual methods (they're in the class chunk)
      if (!classNames.has(parentClass)) {
        const chunk = this.createFunctionChunk(method, content, filePath, language, imports);
        if (chunk && chunk.tokens <= this.config.chunkSize * 2) {
          chunks.push(chunk);
          functionChunks++;
        }
      }
    }

    // 4. Create file-level chunk for the overall context (if the file is small enough)
    const totalTokens = estimateTokens(content);
    if (totalTokens <= this.config.chunkSize * 3) {
      chunks.push({
        id: generateId(`${filePath}:file`),
        content,
        summary: `File: ${filePath} — complete file context`,
        filePath,
        language,
        startLine: 1,
        endLine: content.split("\n").length,
        chunkType: "file-header",
        elements,
        imports,
        exports,
        tokens: totalTokens,
        metadata: { type: "file", docComments: docComments.length },
      });
      fileChunks++;
    }

    // 5. Create doc-comment chunks (for documentation queries)
    if (docComments.length > 0) {
      for (const doc of docComments.slice(0, 5)) {
        // Limit doc chunks
        const lines = doc.split("\n");
        const firstLine = lines[1]?.replace(/^\s*\*\s?/, "") || "Documentation";
        chunks.push({
          id: generateId(`${filePath}:doc:${doc.slice(0, 50)}`),
          content: doc,
          summary: `Doc comment: ${firstLine.slice(0, 80)}`,
          filePath,
          language,
          startLine: 1,
          endLine: lines.length,
          chunkType: "doc-comment",
          elements: [],
          imports,
          exports,
          tokens: estimateTokens(doc),
          metadata: { type: "documentation" },
        });
      }
    }

    return {
      chunks,
      stats: {
        totalChunks: chunks.length,
        functionChunks,
        classChunks,
        fileChunks,
      },
    };
  }

  /** Create a chunk for a single function/method */
  private createFunctionChunk(
    element: CodeElement,
    content: string,
    filePath: string,
    language: Language,
    imports: string[]
  ): CodeChunk | null {
    if (!element.code) return null;

    const code = element.code;
    const summary = element.docComment
      ? this.summarizeDocComment(element.docComment) || `${element.elementType}: ${element.signature}`
      : `${element.elementType}: ${element.signature}`;

    // Add context: surrounding comments + import context
    let contextualContent = code;

    // Prepend doc comment if exists
    if (element.docComment) {
      contextualContent = `${element.docComment}\n${contextualContent}`;
    }

    return {
      id: generateId(element.id),
      content: contextualContent,
      summary,
      filePath,
      language,
      startLine: element.startLine,
      endLine: element.endLine,
      chunkType: element.elementType === "method" ? "method" : "function",
      elements: [element],
      imports,
      exports: [],
      tokens: estimateTokens(contextualContent),
      metadata: {
        name: element.name,
        signature: element.signature,
        hasDocComment: !!element.docComment,
      },
    };
  }

  /** Create a chunk for an entire class with its methods */
  private createClassChunk(
    cls: CodeElement,
    allElements: CodeElement[],
    content: string,
    filePath: string,
    language: Language,
    imports: string[]
  ): CodeChunk | null {
    if (!cls.code) return null;

    // Collect all methods belonging to this class
    const classMethods = allElements.filter(
      (e) => e.elementType === "method" && e.name.startsWith(cls.name + ".")
    );

    let chunkContent = cls.code;
    const summary = cls.docComment
      ? this.summarizeDocComment(cls.docComment) || `Class: ${cls.name}`
      : `Class: ${cls.signature || cls.name}`;

    return {
      id: generateId(`${filePath}:class:${cls.name}`),
      content: chunkContent,
      summary,
      filePath,
      language,
      startLine: cls.startLine,
      endLine: cls.endLine,
      chunkType: "class",
      elements: [cls, ...classMethods],
      imports,
      exports: [],
      tokens: estimateTokens(chunkContent),
      metadata: {
        name: cls.name,
        kind: "class",
        methodCount: classMethods.length,
      },
    };
  }

  /** Summarize a doc comment */
  private summarizeDocComment(docComment: string): string {
    // Extract the first meaningful line from JSDoc
    const lines = docComment.split("\n");
    for (const line of lines) {
      const clean = line.replace(/^\s*(\/\*\*|\*\/|\*|"")?\s*/, "").trim();
      if (clean && !clean.startsWith("@") && !clean.startsWith("```")) {
        return clean.slice(0, 120);
      }
    }
    return "";
  }
}
