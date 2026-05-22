// ============================================================
// ast-parser.ts — AST-based code understanding using tree-sitter
// ============================================================

import { Parser, Node as SyntaxNode, Tree } from "web-tree-sitter";
import { Language, CodeElement, ASTNode } from "../models.js";
import { getLanguageRegistry, LanguageRegistry } from "./language-registry.js";

/** Re-export web-tree-sitter types used by the parser */
export type { SyntaxNode };

export interface ParseResult {
  filePath: string;
  language: Language;
  elements: CodeElement[];
  imports: string[];
  exports: string[];
  docComments: string[];
  astNodeCount: number;
}

export class ASTParser {
  private registry: LanguageRegistry;

  constructor(registry?: LanguageRegistry) {
    this.registry = registry || getLanguageRegistry();
  }

  /** Parse a single file and extract all code elements */
  async parseFile(filePath: string, content: string): Promise<ParseResult | null> {
    const tree = this.registry.parseFile(filePath, content);
    if (!tree) return null;

    const language = this.registry.getLanguageFromFile(filePath);
    const rootNode = tree.rootNode;

    const elements: CodeElement[] = [];
    const imports: string[] = [];
    const exports: string[] = [];
    const docComments: string[] = [];

    // Walk the AST and extract relevant nodes
    this.walkNode(rootNode, content, filePath, language, elements, imports, exports, docComments, 0);

    return {
      filePath,
      language,
      elements,
      imports: [...new Set(imports)],
      exports: [...new Set(exports)],
      docComments,
      astNodeCount: this.countNodes(rootNode),
    };
  }

  /** Walk the AST tree and extract code elements */
  private walkNode(
    node: SyntaxNode,
    content: string,
    filePath: string,
    language: Language,
    elements: CodeElement[],
    imports: string[],
    exports: string[],
    docComments: string[],
    depth: number
  ): void {
    const nodeType = node.type;
    const nodeText = content.slice(node.startIndex, node.endIndex);

    // Extract doc comments
    if (nodeType === "comment" || nodeType.startsWith("comment_")) {
      if (nodeText.startsWith("/**") || nodeText.startsWith("///") || nodeText.includes('"""')) {
        docComments.push(nodeText);
      }
      return;
    }

    // Extract function declarations
    if (this.isFunctionNode(nodeType)) {
      const name = this.getNodeName(node, content);
      if (name && name !== "anonymous") {
        elements.push({
          id: `${filePath}:${name}:${node.startPosition.row}`,
          name,
          elementType: "function",
          signature: this.getSignature(node, content),
          code: nodeText,
          docComment: this.getPrecedingDocComment(node, content),
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
          filePath,
          language,
        });
      }
    }

    // Extract class declarations
    if (this.isClassNode(nodeType)) {
      const name = this.getNodeName(node, content);
      if (name) {
        elements.push({
          id: `${filePath}:${name}:${node.startPosition.row}`,
          name,
          elementType: "class",
          signature: this.getSignature(node, content),
          code: nodeText,
          docComment: this.getPrecedingDocComment(node, content),
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
          filePath,
          language,
        });

        // Extract methods inside class
        for (let i = 0; i < node.childCount; i++) {
          const child = node.child(i);
          if (child) {
            this.extractMethod(child, content, filePath, language, name, elements, docComments);
          }
        }
      }
    }

    // Extract interface/type declarations
    if (this.isInterfaceNode(nodeType)) {
      const name = this.getNodeName(node, content);
      if (name) {
        elements.push({
          id: `${filePath}:${name}:${node.startPosition.row}`,
          name,
          elementType: "interface",
          signature: this.getSignature(node, content),
          code: nodeText,
          docComment: this.getPrecedingDocComment(node, content),
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
          filePath,
          language,
        });
      }
    }

    // Extract enum declarations
    if (this.isEnumNode(nodeType)) {
      const name = this.getNodeName(node, content);
      if (name) {
        elements.push({
          id: `${filePath}:${name}:${node.startPosition.row}`,
          name,
          elementType: "enum",
          signature: this.getSignature(node, content),
          code: nodeText,
          docComment: this.getPrecedingDocComment(node, content),
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
          filePath,
          language,
        });
      }
    }

    // Extract variable declarations (top-level)
    if (this.isVariableNode(nodeType) && depth < 3) {
      const name = this.getNodeName(node, content);
      if (name) {
        elements.push({
          id: `${filePath}:${name}:${node.startPosition.row}`,
          name,
          elementType: "variable",
          signature: `const ${name}`,
          code: nodeText,
          docComment: this.getPrecedingDocComment(node, content),
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
          filePath,
          language,
        });
      }
    }

    // Extract imports
    if (this.isImportNode(nodeType)) {
      imports.push(nodeText.trim());
      return;
    }

    // Extract exports
    if (this.isExportNode(nodeType)) {
      exports.push(nodeText.trim());
    }

    // Recurse into children
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i);
      if (child) {
        this.walkNode(child, content, filePath, language, elements, imports, exports, docComments, depth + 1);
      }
    }
  }

  /** Extract method from inside a class */
  private extractMethod(
    node: SyntaxNode,
    content: string,
    filePath: string,
    language: Language,
    className: string,
    elements: CodeElement[],
    docComments: string[]
  ): void {
    if (this.isMethodNode(node.type)) {
      const name = this.getNodeName(node, content);
      if (name) {
        elements.push({
          id: `${filePath}:${className}.${name}:${node.startPosition.row}`,
          name: `${className}.${name}`,
          elementType: "method",
          signature: this.getSignature(node, content),
          code: content.slice(node.startIndex, node.endIndex),
          docComment: this.getPrecedingDocComment(node, content),
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
          filePath,
          language,
        });
      }
    }
  }

  /** Check if a node type represents a function */
  private isFunctionNode(nodeType: string): boolean {
    const functionTypes = [
      "function_declaration", "function_definition", "method_definition",
      "arrow_function", "generator_function_declaration",
      "function_item", // Rust
      "func_declaration", "func_literal", // Go
    ];
    return functionTypes.includes(nodeType);
  }

  /** Check if a node type represents a class */
  private isClassNode(nodeType: string): boolean {
    const classTypes = [
      "class_declaration", "class_definition",
      "impl_item", // Rust impl blocks
    ];
    return classTypes.includes(nodeType);
  }

  /** Check if a node type represents an interface */
  private isInterfaceNode(nodeType: string): boolean {
    const interfaceTypes = [
      "interface_declaration", "type_alias_declaration",
      "trait_item", // Rust
    ];
    return interfaceTypes.includes(nodeType);
  }

  /** Check if a node type represents an enum */
  private isEnumNode(nodeType: string): boolean {
    return ["enum_declaration", "enum_definition"].includes(nodeType);
  }

  /** Check if a node type is a method */
  private isMethodNode(nodeType: string): boolean {
    return ["method_definition", "public_method", "private_method", "protected_method"].includes(nodeType);
  }

  /** Check if a node is a variable declaration */
  private isVariableNode(nodeType: string): boolean {
    return ["variable_declaration", "lexical_declaration", "var_declaration"].includes(nodeType);
  }

  /** Check if a node is an import */
  private isImportNode(nodeType: string): boolean {
    return ["import_statement", "import_declaration", "import_from", "use_declaration"].includes(nodeType);
  }

  /** Check if a node is an export */
  private isExportNode(nodeType: string): boolean {
    return ["export_statement", "export_clause", "module_exports"].includes(nodeType);
  }

  /** Get the name of a node */
  private getNodeName(node: SyntaxNode, content: string): string {
    // Try common child patterns for names
    const namePatterns = ["name", "function_name", "class_name", "method_name", "type_name", "interface_name"];

    for (const pattern of namePatterns) {
      const child = node.childForFieldName(pattern) || this.findChildByType(node, pattern);
      if (child) {
        return content.slice(child.startIndex, child.endIndex);
      }
    }

    // Try first identifier child
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i);
      if (child && child.type === "identifier") {
        return content.slice(child.startIndex, child.endIndex);
      }
    }

    return "";
  }

  /** Get the signature of a node (name + params) */
  private getSignature(node: SyntaxNode, content: string): string {
    const params = node.childForFieldName("parameters") ||
      node.childForFieldName("formal_parameters") ||
      node.childForFieldName("function_parameters") ||
      this.findChildByType(node, "parameters", "formal_parameters", "parameter_list");

    const returnType = node.childForFieldName("return_type") ||
      node.childForFieldName("type_annotation");

    let sig = this.getNodeName(node, content);

    if (params) {
      sig += content.slice(params.startIndex, params.endIndex);
    } else {
      sig += "()";
    }

    if (returnType) {
      sig += `: ${content.slice(returnType.startIndex, returnType.endIndex)}`;
    }

    return sig;
  }

  /** Get doc comment preceding a node */
  private getPrecedingDocComment(node: SyntaxNode, content: string): string {
    const prevSibling = node.previousSibling;
    if (prevSibling && (prevSibling.type === "comment" || prevSibling.type.startsWith("comment_"))) {
      const text = content.slice(prevSibling.startIndex, prevSibling.endIndex);
      if (text.startsWith("/**") || text.startsWith("///")) {
        return text;
      }
    }

    // Check for preceding comments (skip blank lines)
    const nodeStart = node.startIndex;
    const beforeNode = content.slice(Math.max(0, nodeStart - 500), nodeStart);
    const lines = beforeNode.split("\n");
    const relevantLines: string[] = [];

    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (line.startsWith("///") || line.startsWith("/**") || line.startsWith("*") || line.endsWith("*/") || line.startsWith('"""')) {
        relevantLines.unshift(line);
      } else if (line === "" && relevantLines.length > 0) {
        continue;
      } else if (relevantLines.length > 0) {
        break;
      }
    }

    return relevantLines.join("\n");
  }

  /** Find a child node by type names */
  private findChildByType(node: SyntaxNode, ...typeNames: string[]): SyntaxNode | null {
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i);
      if (child && typeNames.includes(child.type)) {
        return child;
      }
    }
    return null;
  }

  /** Count nodes in a tree (for stats) */
  private countNodes(node: SyntaxNode): number {
    let count = 1;
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i);
      if (child) {
        count += this.countNodes(child);
      }
    }
    return count;
  }
}
