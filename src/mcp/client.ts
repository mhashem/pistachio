/**
 * McpClient — stdio transport client for the Model Context Protocol.
 *
 * Spawns an MCP server process, communicates via newline-delimited JSON-RPC 2.0
 * over stdin/stdout, and exposes a simple async API for listing and calling tools.
 *
 * Lifecycle:
 *   const client = new McpClient('npx', ['-y', '@modelcontextprotocol/server-filesystem', '/tmp']);
 *   await client.connect();
 *   const tools = await client.listTools();
 *   const result = await client.callTool('read_file', { path: '/tmp/hello.txt' });
 *   client.close();
 */

import { spawn, type ChildProcess } from 'child_process';
import { VERSION } from '../version.js';
import { logger } from '../core/logger.js';
import type {
  JsonRpcRequest,
  JsonRpcNotification,
  JsonRpcResponse,
  McpInitializeParams,
  McpToolDefinition,
  McpToolCallResult,
} from './types.js';

const MCP_PROTOCOL_VERSION = '2024-11-05';
const DEFAULT_TIMEOUT_MS = 30_000;

export class McpClient {
  private process: ChildProcess | null = null;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  private buffer = '';

  constructor(
    private readonly command: string,
    private readonly args: string[] = [],
    private readonly env: Record<string, string> = {},
  ) {}

  /**
   * Spawns the server process, performs the MCP initialize handshake,
   * and sends `notifications/initialized`. Must be called before any other method.
   */
  async connect(): Promise<void> {
    this.process = spawn(this.command, this.args, {
      env: { ...process.env, ...this.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    // Route stdout through the line-buffered JSON parser
    this.process.stdout!.on('data', (chunk: Buffer) => this.handleChunk(chunk));

    this.process.stderr!.on('data', (chunk: Buffer) => {
      logger.debug(`MCP server stderr: ${chunk.toString().trim()}`);
    });

    this.process.on('error', (err) => {
      logger.error(`MCP process error: ${err.message}`);
      this.rejectAll(err);
    });

    this.process.on('close', (code) => {
      logger.debug(`MCP process closed with code ${code}`);
      this.rejectAll(new Error(`MCP server process exited with code ${code}`));
    });

    // Initialize handshake
    const params: McpInitializeParams = {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'pistachio', version: VERSION },
    };
    await this.sendRequest('initialize', params);

    // Send the required post-init notification (no id → fire-and-forget)
    this.sendNotification('notifications/initialized');

    logger.info(`MCP client connected: ${this.command} ${this.args.join(' ')}`);
  }

  /**
   * Returns the list of tools exposed by the MCP server.
   */
  async listTools(): Promise<McpToolDefinition[]> {
    const result = (await this.sendRequest('tools/list', {})) as { tools: McpToolDefinition[] };
    return result.tools ?? [];
  }

  /**
   * Calls a named tool with the provided arguments.
   * Returns the concatenated text content from the server response.
   */
  async callTool(name: string, toolArguments: Record<string, unknown>): Promise<string> {
    const result = (await this.sendRequest('tools/call', {
      name,
      arguments: toolArguments,
    })) as McpToolCallResult;

    if (result.isError) {
      const errText = result.content.map((b) => b.text ?? '').join('\n');
      throw new Error(`MCP tool error: ${errText}`);
    }

    return result.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text ?? '')
      .join('\n');
  }

  /**
   * Terminates the server process and cleans up pending requests.
   */
  close(): void {
    if (this.process) {
      this.process.kill();
      this.process = null;
    }
    this.rejectAll(new Error('MCP client closed'));
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private sendRequest(method: string, params: unknown): Promise<unknown> {
    const id = this.nextId++;
    const req: JsonRpcRequest = { jsonrpc: '2.0', id, method, params };

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request timed out: ${method}`));
      }, DEFAULT_TIMEOUT_MS);

      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });

      this.writeMessage(req);
    });
  }

  private sendNotification(method: string, params?: unknown): void {
    const notif: JsonRpcNotification = { jsonrpc: '2.0', method, params };
    this.writeMessage(notif);
  }

  private writeMessage(msg: unknown): void {
    if (!this.process?.stdin) {
      throw new Error('MCP process not running');
    }
    this.process.stdin.write(JSON.stringify(msg) + '\n');
  }

  private handleChunk(chunk: Buffer): void {
    this.buffer += chunk.toString();
    const lines = this.buffer.split('\n');
    // Keep the last (potentially incomplete) line in the buffer
    this.buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const msg = JSON.parse(trimmed) as JsonRpcResponse;
        this.handleResponse(msg);
      } catch {
        logger.debug(`MCP: could not parse line: ${trimmed}`);
      }
    }
  }

  private handleResponse(msg: JsonRpcResponse): void {
    // Ignore notifications (no id)
    if (msg.id === undefined) return;

    const handler = this.pending.get(msg.id);
    if (!handler) {
      logger.debug(`MCP: no pending handler for id ${msg.id}`);
      return;
    }
    this.pending.delete(msg.id);

    if (msg.error) {
      handler.reject(new Error(`MCP error ${msg.error.code}: ${msg.error.message}`));
    } else {
      handler.resolve(msg.result);
    }
  }

  private rejectAll(err: Error): void {
    for (const handler of this.pending.values()) {
      handler.reject(err);
    }
    this.pending.clear();
  }
}
