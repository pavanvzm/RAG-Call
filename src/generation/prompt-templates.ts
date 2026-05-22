// ============================================================
// prompt-templates.ts — Prompt templates for various RAG tasks
// ============================================================

import { SuggestionType } from "../models.js";

export interface PromptTemplate {
  systemPrompt: string;
  userPrompt: (query: string, context: string) => string;
}

/** Generate system prompt for code RAG */
function baseSystemPrompt(): string {
  return `You are a Code-Aware AI assistant with deep understanding of programming languages, frameworks, and software engineering best practices.

CAPABILITIES:
- Analyze and explain code with full context awareness
- Generate production-quality code suggestions
- Provide documentation and test generation
- Identify bugs and suggest fixes
- Offer architectural recommendations

RULES:
1. Always cite specific file paths and line numbers when referencing code
2. Explain the reasoning behind your suggestions
3. Consider edge cases and error handling
4. Follow the existing code style and patterns from the provided context
5. If the context is insufficient, clearly state what additional information you need
6. Prefer production-ready, well-typed, documented code
7. Consider security implications of your suggestions`;
}

/** Templates for different query types */
export const TEMPLATES: Record<string, PromptTemplate> = {
  explain: {
    systemPrompt: baseSystemPrompt() + `\n\nYou are explaining code. Be clear and educational. Break down complex concepts.`,
    userPrompt: (query: string, context: string) =>
      `## Question\n${query}\n\n## Relevant Code Context\n${context}\n\nPlease explain how this code works, focusing on the user's question. Reference specific files and functions.`,
  },

  generate: {
    systemPrompt: baseSystemPrompt() + `\n\nYou are generating code. Produce complete, working implementations following existing patterns.`,
    userPrompt: (query: string, context: string) =>
      `## Request\n${query}\n\n## Existing Code Context (for reference)\n${context}\n\nGenerate the requested code following the existing patterns and conventions shown in the context. Include proper typing, error handling, and documentation.`,
  },

  review: {
    systemPrompt: baseSystemPrompt() + `\n\nYou are reviewing code. Be thorough and constructive. Identify bugs, security issues, and improvement opportunities.`,
    userPrompt: (query: string, context: string) =>
      `## Code to Review\n${query}\n\n## Related Context\n${context}\n\nReview the code thoroughly. Check for:\n1. Bugs and logic errors\n2. Security vulnerabilities\n3. Performance issues\n4. Style and convention violations\n5. Missing error handling\n6. Test coverage gaps`,
  },

  test: {
    systemPrompt: baseSystemPrompt() + `\n\nYou are generating tests. Create comprehensive test suites covering happy paths, edge cases, and error conditions.`,
    userPrompt: (query: string, context: string) =>
      `## Code to Test\n${query}\n\n## Dependencies & Context\n${context}\n\nGenerate comprehensive tests following the project's testing patterns. Include:\n- Unit tests for all functions/methods\n- Edge cases and boundary conditions\n- Error/exception scenarios\n- Mocking strategy if needed`,
  },

  document: {
    systemPrompt: baseSystemPrompt() + `\n\nYou are generating documentation. Write clear, comprehensive docs with examples.`,
    userPrompt: (query: string, context: string) =>
      `## Code to Document\n${query}\n\n## Context\n${context}\n\nGenerate clear documentation for this code following existing patterns. Include:\n- Overview / purpose\n- API reference (all parameters, return values)\n- Usage examples\n- Edge cases and notes`,
  },

  refactor: {
    systemPrompt: baseSystemPrompt() + `\n\nYou are suggesting refactors. Preserve behavior while improving code quality.`,
    userPrompt: (query: string, context: string) =>
      `## Code to Refactor\n${query}\n\n## Context\n${context}\n\nSuggest improvements for this code. Consider:\n- Readability and maintainability\n- Performance optimizations\n- Type safety improvements\n- Error handling robustness\n- Following SOLID principles\n- Reducing code duplication`,
  },

  debug: {
    systemPrompt: baseSystemPrompt() + `\n\nYou are debugging. Use systematic reasoning to identify and fix issues.`,
    userPrompt: (query: string, context: string) =>
      `## Bug Description\n${query}\n\n## Related Code Context\n${context}\n\nDebug this systematically:\n1. Analyze the symptoms\n2. Identify potential root causes\n3. Suggest fixes with explanations\n4. Consider edge cases that could be affected`,
  },

  architecture: {
    systemPrompt: baseSystemPrompt() + `\n\nYou are providing architectural advice. Consider trade-offs, scalability, and design patterns.`,
    userPrompt: (query: string, context: string) =>
      `## Question\n${query}\n\n## Current Codebase Context\n${context}\n\nProvide architectural guidance. Consider:\n- Design patterns that fit the existing codebase\n- Scalability and performance implications\n- Maintainability and team productivity\n- Technology choices and trade-offs\n- Migration strategy if applicable`,
  },
};

/** Get template for a suggestion type */
export function getTemplateForSuggestionType(type: SuggestionType): PromptTemplate {
  const mapping: Record<string, string> = {
    [SuggestionType.CodeCompletion]: "generate",
    [SuggestionType.Documentation]: "document",
    [SuggestionType.BugFix]: "debug",
    [SuggestionType.Refactor]: "refactor",
    [SuggestionType.TestGeneration]: "test",
    [SuggestionType.CodeReview]: "review",
    [SuggestionType.Explanation]: "explain",
  };

  const templateName = mapping[type] || "generate";
  return TEMPLATES[templateName] || TEMPLATES.generate;
}

/** Get template by type name */
export function getTemplate(type: string): PromptTemplate {
  return TEMPLATES[type] || TEMPLATES.explain;
}
