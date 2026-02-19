import {LLMProvider, Message, ToolDefinition} from '../types/provider';
import {Tool} from '../types/tools';
import {ProjectContext, Skill} from '../types/agent';
import {PromptBuilder} from './prompt-builder';
import {logger} from './logger';
import {TokenManager} from './token-manager';

const MAX_TOKENS = 100000; // 100k tokens limit for context window management

export class AgentCore {
  private messages: Message[] = [];
  private tools: Map<string, Tool> = new Map();
  private promptBuilder: PromptBuilder = new PromptBuilder();
  private tokenManager: TokenManager = new TokenManager();

  constructor(
    private provider: LLMProvider,
    private context: ProjectContext,
    private skills: Skill[],
    private onToolConfirmation?: (toolName: string, args: any, message?: string) => Promise<boolean>,
  ) {
    const systemPrompt = this.promptBuilder.buildSystemPrompt(this.context, this.skills);
    this.messages.push({role: 'system', content: systemPrompt});
    logger.debug('AgentCore initialized with system prompt');
  }

  registerTool(tool: Tool) {
    this.tools.set(tool.name, tool);
    logger.debug(`Tool registered: ${tool.name}`);
  }

  async chat(userInput: string): Promise<string> {
    logger.info(`User: ${userInput}`);
    this.messages.push({role: 'user', content: userInput});

    let prunedMessages = this.tokenManager.pruneMessages(this.messages, MAX_TOKENS);
    let response = await this.provider.blockingResponse(prunedMessages, this.getToolDefinitions());

    while (response.toolCalls && response.toolCalls.length > 0) {
      logger.debug(`Tool calls received: ${JSON.stringify(response.toolCalls)}`);
      // Handle tool calls
      for (const toolCall of response.toolCalls) {
        const tool = this.tools.get(toolCall.name);
        if (tool) {
          try {
            // HITL Check
            if (!tool.isSafe && this.onToolConfirmation) {
              const message = tool.confirmMessage ? tool.confirmMessage(toolCall.arguments) : undefined;
              const confirmed = await this.onToolConfirmation(toolCall.name, toolCall.arguments, message);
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
              content: typeof result === 'string' ? result : JSON.stringify(result),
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

      // Get next response from provider after tool results
      prunedMessages = this.tokenManager.pruneMessages(this.messages, MAX_TOKENS);
      response = await this.provider.blockingResponse(prunedMessages, this.getToolDefinitions());
    }

    if (response.content) {
      logger.info(`Assistant: ${response.content}`);
      this.messages.push({role: 'assistant', content: response.content});
      return response.content;
    }

    return "I'm not sure how to respond to that.";
  }

  async* streamChat(userInput: string): AsyncIterable<string> {
    logger.info(`User (stream): ${userInput}`);
    this.messages.push({role: 'user', content: userInput});

    let prunedMessages = this.tokenManager.pruneMessages(this.messages, MAX_TOKENS);
    let response = await this.provider.blockingResponse(prunedMessages, this.getToolDefinitions());

    while (response.toolCalls && response.toolCalls.length > 0) {
      logger.debug(`Tool calls received (stream): ${JSON.stringify(response.toolCalls)}`);
      for (const toolCall of response.toolCalls) {
        const tool = this.tools.get(toolCall.name);
        if (tool) {
          try {
            // HITL Check
            if (!tool.isSafe && this.onToolConfirmation) {
              const message = tool.confirmMessage ? tool.confirmMessage(toolCall.arguments) : undefined;
              const confirmed = await this.onToolConfirmation(toolCall.name, toolCall.arguments, message);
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
              content: typeof result === 'string' ? result : JSON.stringify(result),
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
      this.messages.push({role: 'assistant', content: fullContent});
    }
  }

  getMessages(): Message[] {
    return this.messages;
  }

  private getToolDefinitions(): ToolDefinition[] {
    return Array.from(this.tools.values()).map((t) => ({
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    }));
  }
}
