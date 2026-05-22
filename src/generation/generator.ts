// ============================================================
// generator.ts — LLM response generation augmented with code context
// ============================================================

import OpenAI from "openai";
import { RAGConfig, RAGResponse, SearchResult, SuggestionType, CodeSuggestion } from "../models.js";
import { getTemplate, getTemplateForSuggestionType, PromptTemplate } from "./prompt-templates.js";
import { Retriever } from "../retrieval/retriever.js";
import { EmbeddingEngine } from "../integrations/embeddings.js";

export class Generator {
  private config: RAGConfig;
  private openai: OpenAI | null = null;
  private retriever: Retriever;

  constructor(config: RAGConfig, retriever: Retriever) {
    this.config = config;

    if (config.llmProvider === "openai" && config.llmApiKey) {
      this.openai = new OpenAI({ apiKey: config.llmApiKey });
    }

    this.retriever = retriever;
  }

  /** Generate a response using RAG */
  async generate(
    query: string,
    type: string = "explain",
    topK?: number
  ): Promise<RAGResponse> {
    const startTime = Date.now();

    // 1. Retrieve relevant context
    const results = await this.retriever.retrieve(query, topK);

    // 2. Format context
    const context = this.retriever.formatContext(results);

    // 3. Get prompt template
    const template = getTemplate(type);

    // 4. Generate response
    const answer = await this.llmGenerate(
      template.systemPrompt,
      template.userPrompt(query, context)
    );

    const latencyMs = Date.now() - startTime;

    return {
      answer,
      sources: results,
      query,
      model: this.config.llmModel,
      tokensUsed: Math.ceil(answer.length / 3.5),
      latencyMs,
    };
  }

  /** Generate code suggestions from natural language */
  async suggest(query: string, type: SuggestionType = SuggestionType.CodeCompletion): Promise<CodeSuggestion[]> {
    const results = await this.retriever.retrieve(query, 5);
    const context = this.retriever.formatContext(results);
    const template = getTemplateForSuggestionType(type);

    const answer = await this.llmGenerate(
      template.systemPrompt,
      template.userPrompt(query, context)
    );

    // Parse the response into structured suggestions
    const suggestions = this.parseSuggestions(answer, results);

    return suggestions;
  }

  /** Generate response for a file-specific query */
  async generateInFile(query: string, filePath: string, type: string = "explain"): Promise<RAGResponse> {
    const startTime = Date.now();
    const results = await this.retriever.retrieveInFile(query, filePath);
    const context = this.retriever.formatContext(results);
    const template = getTemplate(type);

    const answer = await this.llmGenerate(
      template.systemPrompt,
      template.userPrompt(query, context)
    );

    return {
      answer,
      sources: results,
      query,
      model: this.config.llmModel,
      tokensUsed: Math.ceil(answer.length / 3.5),
      latencyMs: Date.now() - startTime,
    };
  }

  /** Make the actual LLM API call with fallback */
  private async llmGenerate(systemPrompt: string, userPrompt: string): Promise<string> {
    if (this.openai) {
      try {
        const response = await this.openai.chat.completions.create({
          model: this.config.llmModel,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          temperature: 0.3,
          max_tokens: 4096,
        });

        return response.choices[0]?.message?.content || "No response generated.";
      } catch (err) {
        console.error(`[generator] LLM API error:`, err);
        return this.fallbackGenerate(systemPrompt, userPrompt);
      }
    }

    return this.fallbackGenerate(systemPrompt, userPrompt);
  }

  /** Fallback: template-based response when no LLM is available */
  private fallbackGenerate(systemPrompt: string, userPrompt: string): string {
    // Extract context from the user prompt
    const contextMatch = userPrompt.match(/## Relevant Code Context\n([\s\S]*?)(?:\n##|$)/);
    const context = contextMatch ? contextMatch[1].trim() : "";

    const queryMatch = userPrompt.match(/## (?:Question|Request|Code to Review|Code to Test|Code to Document|Code to Refactor|Bug Description)\n([\s\S]*?)(?:\n##|$)/);
    const query = queryMatch ? queryMatch[1].trim() : "";

    if (!context) {
      return `## Analysis\n\nI need code context to provide a detailed answer. Here's what I can tell you about "${query}":\n\n- To provide better assistance, please make sure the codebase is indexed by running \`code-rag index\`.\n- If the repository is already indexed, try a more specific query.\n\n### Setup\n\`\`\`bash\n# Index your codebase\nnpx code-rag index ./path/to/project\n\n# Then ask your question\nnpx code-rag query "Your question here"\n\`\`\``;
    }

    // Count files in context
    const fileMatches = context.match(/\[File: ([^\]]+)\]/g);
    const fileCount = fileMatches ? fileMatches.length : 0;

    // Count code types in context
    const functionMatches = context.match(/Type: function/g);
    const classMatches = context.match(/Type: class/g);
    const funcCount = functionMatches ? functionMatches.length : 0;
    const clsCount = classMatches ? classMatches.length : 0;

    return `## Analysis: "${query}"\n\nBased on the retrieved code context, here is my analysis:\n\n### Overview\nI found **${fileCount} relevant code sections** (${funcCount} functions, ${clsCount} classes) related to your query.\n\n### Key Findings\n\n${this.generateAnalysis(context, query)}\n\n### Available Context Files\n${context.split('\n').filter(l => l.startsWith('[File:')).join('\n')}\n\n---\n\n> 💡 **Note:** For more detailed answers, configure an LLM provider by setting the \`OPENAI_API_KEY\` environment variable.`;
  }

  /** Generate template-based analysis from context */
  private generateAnalysis(context: string, query: string): string {
    const lines = context.split('\n');
    const codeBlocks: string[] = [];
    let currentBlock = "";

    for (const line of lines) {
      if (line.startsWith('[File:')) {
        if (currentBlock) codeBlocks.push(currentBlock);
        currentBlock = line + '\n';
      } else if (line.startsWith('```')) {
        currentBlock += line + '\n';
      } else {
        currentBlock += line + '\n';
      }
    }
    if (currentBlock) codeBlocks.push(currentBlock);

    const analysisPoints: string[] = [];

    for (const block of codeBlocks.slice(0, 5)) {
      const fileMatch = block.match(/\[File: ([^\]]+)\]/);
      const typeMatch = block.match(/Type: (\w+)/);
      const scoreMatch = block.match(/Score: ([\d.]+)/);
      const nameMatch = block.match(/name: (\w+)/);

      if (fileMatch) {
        const type = typeMatch ? typeMatch[1] : "code";
        const score = scoreMatch ? parseFloat(scoreMatch[1]) : 0;
        const name = nameMatch ? nameMatch[1] : fileMatch[1].split('/').pop();

        analysisPoints.push(
          `**${name}** (${type}, relevance: ${(score * 100).toFixed(0)}%)\n` +
          `- File: \`${fileMatch[1]}\`\n` +
          `- This code is relevant to your query about "${query.split(' ').slice(0, 5).join(' ')}..."\n`
        );
      }
    }

    if (analysisPoints.length === 0) {
      return "The retrieved context contains code that may be relevant, but I need an LLM provider to generate a detailed analysis.";
    }

    return analysisPoints.join('\n');
  }

  /** Parse LLM response into structured suggestion objects */
  private parseSuggestions(response: string, results: SearchResult[]): CodeSuggestion[] {
    const suggestions: CodeSuggestion[] = [];

    // Extract code blocks with file references
    const blockRegex = /```(?:\w+)?\n([\s\S]*?)```/g;
    let match: RegExpExecArray | null;
    let blockIndex = 0;

    while ((match = blockRegex.exec(response)) !== null) {
      const code = match[1].trim();
      if (code.length > 20) {
        suggestions.push({
          type: SuggestionType.CodeCompletion,
          title: `Suggestion ${blockIndex + 1}`,
          description: `Code suggestion based on context`,
          code,
          filePath: results[Math.min(blockIndex, results.length - 1)]?.chunk.filePath,
          relevanceScore: results[Math.min(blockIndex, results.length - 1)]?.score || 0.5,
        });
        blockIndex++;
      }
    }

    // If no code blocks found, create a general suggestion
    if (suggestions.length === 0) {
      suggestions.push({
        type: SuggestionType.Explanation,
        title: "Analysis",
        description: response.slice(0, 200),
        relevanceScore: 1.0,
      });
    }

    return suggestions;
  }

  /** Check if LLM is available */
  isAvailable(): boolean {
    return this.openai !== null;
  }
}
