import { LLMProvider, LLMResponse, Message, ToolCall, ToolDefinition } from '../types/provider';
import { Content, GoogleGenerativeAI } from '@google/generative-ai';
import { logger } from '../core/logger';
import * as https from 'https';
import * as http from 'http';
import { URL } from 'url';
import { HttpsProxyAgent } from 'https-proxy-agent';

export class GeminiProvider implements LLMProvider {
  name = 'GeminiProvider';
  private genAI: GoogleGenerativeAI;
  private model: string;
  private baseUrl?: string;
  private queryParams?: string;
  private isVertex: boolean = false;
  private allowInsecureTLS: boolean = false;
  private proxy?: string;

  constructor(
    apiKey: string,
    model: string = 'gemini-1.5-pro',
    baseUrl?: string,
    allowInsecureTLS: boolean = false,
    proxy?: string,
  ) {
    this.genAI = new GoogleGenerativeAI(apiKey);
    this.model = model;
    this.baseUrl = baseUrl;
    this.allowInsecureTLS = allowInsecureTLS;
    this.proxy = proxy || process.env.HTTPS_PROXY || process.env.HTTP_PROXY;

    if (baseUrl) {
      this.isVertex =
        baseUrl.includes('proxy.example.com') ||
        baseUrl.includes('googleapis.com/v1/projects/');
      const [urlPart, queryPart] = baseUrl.split('?');
      this.queryParams = queryPart;

      if (urlPart.includes('/models/')) {
        this.model = urlPart.split('/models/')[1].split(':')[0];
      }
    }
  }

  async blockingResponse(messages: Message[], tools?: ToolDefinition[]): Promise<LLMResponse> {
    if (this.baseUrl) {
      return this.blockingCustomResponse(messages, tools);
    }
    const generativeModel = this.genAI.getGenerativeModel({
      model: this.model,
      tools: tools && tools.length > 0 ? [{ functionDeclarations: tools as any }] : undefined,
    });

    const systemMessage = messages.find((m) => m.role === 'system');
    const chatHistory = messages
      .filter((m) => m.role !== 'system')
      .map((m) => this.mapMessageToContent(m));

    // Remove the last user message as it will be sent via sendMessage
    const lastMessage = chatHistory.pop();

    const chat = generativeModel.startChat({
      history: chatHistory,
      systemInstruction: systemMessage?.content,
    });

    if (!lastMessage) {
      throw new Error('No messages to send');
    }

    const result = await chat.sendMessage(lastMessage.parts);
    const response = result.response;
    const content = response.text() || null;
    const functionCalls = response.functionCalls();

    const toolCalls: ToolCall[] | undefined = functionCalls?.map((fc) => ({
      id: Math.random().toString(36).substring(7),
      name: fc.name,
      arguments: fc.args,
    }));

    return {
      content,
      toolCalls,
    };
  }

  async *streamResponse(messages: Message[], tools?: ToolDefinition[]): AsyncIterable<string> {
    if (this.baseUrl) {
      throw new Error(
        'Streaming is not yet supported for custom Gemini endpoints. Please set GEMINI_STREAMING=blocking',
      );
    }
    const generativeModel = this.genAI.getGenerativeModel({
      model: this.model,
      tools: tools && tools.length > 0 ? [{ functionDeclarations: tools as any }] : undefined,
    });

    const systemMessage = messages.find((m) => m.role === 'system');
    const chatHistory = messages
      .filter((m) => m.role !== 'system')
      .map((m) => this.mapMessageToContent(m));

    const lastMessage = chatHistory.pop();
    if (!lastMessage) throw new Error('No messages to send');

    const chat = generativeModel.startChat({
      history: chatHistory,
      systemInstruction: systemMessage?.content,
    });

    const result = await chat.sendMessageStream(lastMessage.parts);
    for await (const chunk of result.stream) {
      const chunkText = chunk.text();
      if (chunkText) {
        yield chunkText;
      }
    }
  }

  private async blockingCustomResponse(
    messages: Message[],
    tools?: ToolDefinition[],
  ): Promise<LLMResponse> {
    const systemMessage = messages.find((m) => m.role === 'system');
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => this.mapMessageToContent(m));

    const body: any = {
      contents,
    };

    if (systemMessage) {
      body.system_instruction = { parts: [{ text: systemMessage.content }] };
    }

    if (tools && tools.length > 0) {
      body.tools = [{ function_declarations: tools }];
    }

    const baseUrlStr = this.baseUrl as string;
    const url = baseUrlStr.includes('?') ? baseUrlStr : `${baseUrlStr}?${this.queryParams || ''}`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (this.isVertex) {
      headers['Authorization'] = `Bearer ${(this.genAI as any).apiKey}`;
    } else {
      headers['x-goog-api-key'] = (this.genAI as any).apiKey;
    }

    try {
      logger.debug(`Fetching Gemini from: ${url}`);
      logger.debug('Request headers:', {
        ...headers,
        Authorization: headers['Authorization'] ? 'Bearer [REDACTED]' : undefined,
        'x-goog-api-key': headers['x-goog-api-key'] ? '[REDACTED]' : undefined,
      });
      logger.debug('Request body structure:', {
        contentsCount: contents.length,
        hasSystemInstruction: !!systemMessage,
        toolsCount: tools?.length || 0,
      });

      const responseData = await this.fetchWithTlsControl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });

      const data = JSON.parse(responseData);
      const candidate = data.candidates?.[0];
      const content = candidate?.content?.parts?.[0]?.text || null;
      const toolCalls = candidate?.content?.parts
        ?.filter((p: any) => p.functionCall)
        .map((p: any) => ({
          id: Math.random().toString(36).substring(7),
          name: p.functionCall.name,
          arguments: p.functionCall.args,
        }));

      return {
        content,
        toolCalls: toolCalls?.length > 0 ? toolCalls : undefined,
      };
    } catch (error: any) {
      logger.error(`Fetch failed for URL: ${url}. Error: ${error.message}`, {
        error: {
          message: error.message,
          name: error.name,
          stack: error.stack,
          cause: error.cause,
        },
      });
      throw error;
    }
  }

  private async fetchWithTlsControl(
    url: string,
    options: { method: string; headers: Record<string, string>; body: string },
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const parsedUrl = new URL(url);
      const requestOptions: https.RequestOptions = {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: options.method,
        headers: options.headers,
      };

      if (this.allowInsecureTLS) {
        // This is the key fix for UNRECOGNIZED_NAME and certificate issues
        requestOptions.rejectUnauthorized = false;
        // Disable SNI if name is unrecognized
        requestOptions.servername = undefined;
        (requestOptions as any).checkServerIdentity = () => undefined;
        logger.debug('TLS control: rejectUnauthorized=false, servername=undefined');
      }

      if (this.proxy) {
        logger.debug(`Using proxy: ${this.proxy}`);
        const proxyAgent = new HttpsProxyAgent(this.proxy, {
          rejectUnauthorized: this.allowInsecureTLS ? false : undefined,
          servername: this.allowInsecureTLS ? undefined : undefined,
        });
        requestOptions.agent = proxyAgent;
      }

      const req = (parsedUrl.protocol === 'https:' ? https : http).request(
        requestOptions,
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
              resolve(data);
            } else {
              reject(
                new Error(
                  `Custom Gemini API Error: ${res.statusCode} ${res.statusMessage} - ${data}`,
                ),
              );
            }
          });
        },
      );

      req.on('error', (e) => reject(e));
      req.write(options.body);
      req.end();
    });
  }

  private mapMessageToContent(m: Message): Content {
    // Tool result (from the agent after executing a function)
    if (m.role === 'tool') {
      return {
        role: 'function',
        parts: [
          {
            functionResponse: {
              name: m.name!,
              response: { result: m.content },
            },
          },
        ],
      };
    }

    // Assistant message that requested tool calls — map to model functionCall parts
    if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
      return {
        role: 'model',
        parts: m.tool_calls.map((tc) => ({
          functionCall: {
            name: tc.name,
            args: tc.arguments,
          },
        })),
      };
    }

    // Regular user or assistant text message
    return {
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    };
  }
}
