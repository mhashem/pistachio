import { LLMProvider, Message, ToolDefinition } from '../types/provider.js';
import { Tool } from '../types/tools.js';
import { ProjectContext, Skill } from '../types/agent.js';
import { PromptBuilder } from './prompt-builder.js';
import { logger } from './logger.js';
import { TokenManager } from './token-manager.js';

const MAX_TOKENS = 100000;

/**
 * Maximum characters kept from a single tool result before it is truncated.
 * Prevents large file reads (or shell output) from consuming the entire
 * context window in one shot.
 */
const MAX_TOOL_OUTPUT = 20_000;

/**
 * Maximum number of tool-call round-trips per user turn.
 * Prevents infinite loops where the LLM repeatedly calls the same tool
 * (e.g. reading a file that grows with every read because it is a live log).
 */
const MAX_TOOL_ITERATIONS = 10;

export class AgentCore {
  private messages: Message[] = [];
  private tools: Map<string, Tool> = new Map();
  private promptBuilder: PromptBuilder = new PromptBuilder();
  private tokenManager: TokenManager = new TokenManager();

  constructor(
    private provider: LLMProvider,
    private context: ProjectContext,
    private skills: Skill[],
    private onToolConfirmation?: (
      toolName: string,
      args: any,
      message?: string,
    ) => Promise<boolean>,
  ) {
    const systemPrompt = this.promptBuilder.buildSystemPrompt(this.context, this.skills);
    this.messages.push({ role: 'system', content: systemPrompt });
    logger.debug('AgentCore initialized with system prompt');
  }

  registerTool(tool: Tool) {
    this.tools.set(tool.name, tool);
    logger.debug(`Tool registered: ${tool.name}`);
  }

  async chat(userInput: string): Promise<string> {
    logger.info(`User: ${userInput}`);
    this.messages.push({ role: 'user', content: userInput });

    let prunedMessages = this.tokenManager.pruneMessages(this.messages, MAX_TOKENS);
    let response = await this.provider.blockingResponse(prunedMessages, this.getToolDefinitions());

    let toolIterations = 0;
    while (response.toolCalls && response.toolCalls.length > 0) {
      toolIterations++;
      if (toolIterations > MAX_TOOL_ITERATIONS) {
        logger.error(
          `Max tool iterations (${MAX_TOOL_ITERATIONS}) reached — breaking loop to prevent hang.`,
        );
        break;
      }

      logger.debug(`Tool calls received: ${JSON.stringify(response.toolCalls)}`);

      // Persist the assistant's tool-call request BEFORE executing tools.
      // OpenAI (and the spec) require: assistant(tool_calls) → tool → tool → …
      this.messages.push({
        role: 'assistant',
        content: response.content ?? '',
        tool_calls: response.toolCalls,
      });

      for (const toolCall of response.toolCalls) {
        const tool = this.tools.get(toolCall.name);
        if (tool) {
          try {
            if (!tool.isSafe && this.onToolConfirmation) {
              const message = tool.confirmMessage
                ? tool.confirmMessage(toolCall.arguments)
                : undefined;
              const confirmed = await this.onToolConfirmation(
                toolCall.name,
                toolCall.arguments,
                message,
              );
              if (!confirmed) {
                logger.info(`Tool execution cancelled by user: ${toolCall.name}`);
                this.messages.push({
                  role: 'tool',
                  content: 'Error: Execution cancelled by user.',
                  name: toolCall.name,
                  tool_call_id: toolCall.id,
                });
                continue;
              }
            }

            logger.info(
              `Executing tool: ${toolCall.name} with args: ${JSON.stringify(toolCall.arguments)}`,
            );
            const result = await tool.execute(toolCall.arguments);
            this.messages.push({
              role: 'tool',
              content: this.truncateToolOutput(result, toolCall.name),
              name: toolCall.name,
              tool_call_id: toolCall.id,
            });
          } catch (error: any) {
            logger.error(`Error executing tool ${toolCall.name}: ${error.message}`);
            this.messages.push({
              role: 'tool',
              content: `Error: ${error.message}`,
              name: toolCall.name,
              tool_call_id: toolCall.id,
            });
          }
        } else {
          logger.warn(`Tool not found: ${toolCall.name}`);
        }
      }

      prunedMessages = this.tokenManager.pruneMessages(this.messages, MAX_TOKENS);
      response = await this.provider.blockingResponse(prunedMessages, this.getToolDefinitions());
    }

    if (response.content) {
      logger.info(`Assistant: ${response.content}`);
      this.messages.push({ role: 'assistant', content: response.content });
      return response.content;
    }

    return "I'm not sure how to respond to that.";
  }

  async *streamChat(userInput: string): AsyncIterable<string> {
    logger.info(`User (stream): ${userInput}`);
    this.messages.push({ role: 'user', content: userInput });

    let prunedMessages = this.tokenManager.pruneMessages(this.messages, MAX_TOKENS);
    let response = await this.provider.blockingResponse(prunedMessages, this.getToolDefinitions());

    let toolIterations = 0;
    while (response.toolCalls && response.toolCalls.length > 0) {
      toolIterations++;
      if (toolIterations > MAX_TOOL_ITERATIONS) {
        logger.error(
          `Max tool iterations (${MAX_TOOL_ITERATIONS}) reached — breaking loop to prevent hang.`,
        );
        break;
      }

      logger.debug(`Tool calls received (stream): ${JSON.stringify(response.toolCalls)}`);

      // Persist the assistant's tool-call request BEFORE executing tools.
      this.messages.push({
        role: 'assistant',
        content: response.content ?? '',
        tool_calls: response.toolCalls,
      });

      for (const toolCall of response.toolCalls) {
        const tool = this.tools.get(toolCall.name);
        if (tool) {
          try {
            if (!tool.isSafe && this.onToolConfirmation) {
              const message = tool.confirmMessage
                ? tool.confirmMessage(toolCall.arguments)
                : undefined;
              const confirmed = await this.onToolConfirmation(
                toolCall.name,
                toolCall.arguments,
                message,
              );
              if (!confirmed) {
                logger.info(`Tool execution cancelled by user: ${toolCall.name}`);
                this.messages.push({
                  role: 'tool',
                  content: 'Error: Execution cancelled by user.',
                  name: toolCall.name,
                  tool_call_id: toolCall.id,
                });
                continue;
              }
            }

            logger.info(`Executing tool: ${toolCall.name}`);
            const result = await tool.execute(toolCall.arguments);
            this.messages.push({
              role: 'tool',
              content: this.truncateToolOutput(result, toolCall.name),
              name: toolCall.name,
              tool_call_id: toolCall.id,
            });
          } catch (error: any) {
            logger.error(`Error executing tool ${toolCall.name}: ${error.message}`);
            this.messages.push({
              role: 'tool',
              content: `Error: ${error.message}`,
              name: toolCall.name,
              tool_call_id: toolCall.id,
            });
          }
        }
      }

      prunedMessages = this.tokenManager.pruneMessages(this.messages, MAX_TOKENS);
      response = await this.provider.blockingResponse(prunedMessages, this.getToolDefinitions());
    }

    let fullContent = '';
    prunedMessages = this.tokenManager.pruneMessages(this.messages, MAX_TOKENS);
    for await (const chunk of this.provider.streamResponse(
      prunedMessages,
      this.getToolDefinitions(),
    )) {
      fullContent += chunk;
      yield chunk;
    }

    if (fullContent) {
      logger.info(`Assistant (stream): ${fullContent}`);
      this.messages.push({ role: 'assistant', content: fullContent });
    }
  }

  getMessages(): Message[] {
    return this.messages;
  }

  /**
   * Replaces the conversation history (everything after the system prompt)
   * with the provided messages. Used by /resume to restore a previous session.
   */
  loadHistory(messages: Message[]): void {
    const system = this.messages.find((m) => m.role === 'system');
    this.messages = system ? [system, ...messages] : [...messages];
    logger.debug(`History loaded: ${messages.length} messages restored`);
  }

  private truncateToolOutput(raw: unknown, toolName: string): string {
    const str = typeof raw === 'string' ? raw : JSON.stringify(raw);
    if (str.length <= MAX_TOOL_OUTPUT) return str;
    logger.debug(`Tool output truncated for ${toolName}: ${str.length} → ${MAX_TOOL_OUTPUT} chars`);
    return (
      str.slice(0, MAX_TOOL_OUTPUT) +
      `\n\n[Output truncated — ${str.length.toLocaleString()} chars total, showing first ${MAX_TOOL_OUTPUT.toLocaleString()}]`
    );
  }

  private getToolDefinitions(): ToolDefinition[] {
    return Array.from(this.tools.values()).map((t) => ({
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    }));
  }
}
