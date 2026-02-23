/**
 * S51 — LSP client.
 *
 * Connects to a language server via stdio using JSON-RPC 2.0.
 * Supports the subset of LSP needed for code intelligence:
 * - initialize / initialized handshake
 * - textDocument/didOpen
 * - textDocument/hover (type info)
 * - textDocument/definition (go-to-definition)
 * - textDocument/references (find references)
 * - textDocument/diagnostic (pull diagnostics)
 * - workspace/diagnostic (workspace-wide diagnostics)
 */
import { spawn, type ChildProcess } from 'child_process';
import { logger } from '../core/logger.js';
import type { LanguageServerConfig } from './detector.js';

// ── JSON-RPC types ──────────────────────────────────────────────────────────

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: number;
  method: string;
  params?: unknown;
}

interface JsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: unknown;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

// ── LSP types (minimal subset) ──────────────────────────────────────────────

export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface Location {
  uri: string;
  range: Range;
}

export interface Diagnostic {
  range: Range;
  severity?: number;
  code?: number | string;
  source?: string;
  message: string;
}

export interface Hover {
  contents: string | { kind: string; value: string } | Array<string | { kind: string; value: string }>;
  range?: Range;
}

export type DiagnosticSeverity = 1 | 2 | 3 | 4; // Error, Warning, Info, Hint

export const SEVERITY_LABELS: Record<number, string> = {
  1: 'error',
  2: 'warning',
  3: 'info',
  4: 'hint',
};

// ── LSP Client ──────────────────────────────────────────────────────────────

export class LspClient {
  private process: ChildProcess | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private buffer = '';
  private initialized = false;
  private config: LanguageServerConfig;
  private openFiles = new Set<string>();

  constructor(config: LanguageServerConfig) {
    this.config = config;
  }

  get isRunning(): boolean {
    return this.process !== null && !this.process.killed;
  }

  get language(): string {
    return this.config.language;
  }

  /**
   * Start the language server and perform the initialize handshake.
   */
  async start(): Promise<void> {
    if (this.process) return;

    this.process = spawn(this.config.command, this.config.args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env },
    });

    this.process.stdout!.on('data', (data: Buffer) => {
      this.handleData(data.toString());
    });

    this.process.stderr!.on('data', (data: Buffer) => {
      logger.debug(`LSP stderr [${this.config.language}]: ${data.toString().trim()}`);
    });

    this.process.on('exit', (code) => {
      logger.info(`LSP [${this.config.language}] exited with code ${code}`);
      this.process = null;
      this.initialized = false;
      // Reject all pending requests
      for (const [, p] of this.pending) {
        p.reject(new Error('Language server exited'));
      }
      this.pending.clear();
    });

    // Initialize handshake
    const initResult = await this.request('initialize', {
      processId: process.pid,
      rootUri: this.config.rootUri,
      capabilities: {
        textDocument: {
          hover: { contentFormat: ['markdown', 'plaintext'] },
          definition: { linkSupport: false },
          references: {},
          diagnostic: { dynamicRegistration: false },
          publishDiagnostics: { relatedInformation: true },
        },
        workspace: {
          diagnostics: { refreshSupport: false },
        },
      },
      initializationOptions: this.config.initOptions,
    });

    // Send initialized notification
    this.notify('initialized', {});
    this.initialized = true;

    logger.info(`LSP [${this.config.language}] initialized`);
    return;
  }

  /**
   * Stop the language server gracefully.
   */
  async stop(): Promise<void> {
    if (!this.process) return;

    try {
      await this.request('shutdown', null);
      this.notify('exit', null);
    } catch {
      // Server may already be dead
    }

    // Force kill after 2 seconds
    const proc = this.process;
    setTimeout(() => {
      if (proc && !proc.killed) proc.kill('SIGKILL');
    }, 2000);

    this.process = null;
    this.initialized = false;
    this.openFiles.clear();
  }

  /**
   * Open a file in the language server.
   * Must be called before requesting diagnostics, hover, etc. for a file.
   */
  async openFile(uri: string, content: string, languageId?: string): Promise<void> {
    if (this.openFiles.has(uri)) return;

    this.notify('textDocument/didOpen', {
      textDocument: {
        uri,
        languageId: languageId ?? this.inferLanguageId(uri),
        version: 1,
        text: content,
      },
    });

    this.openFiles.add(uri);
  }

  /**
   * Close a file in the language server.
   */
  async closeFile(uri: string): Promise<void> {
    if (!this.openFiles.has(uri)) return;

    this.notify('textDocument/didClose', {
      textDocument: { uri },
    });

    this.openFiles.delete(uri);
  }

  /**
   * Get hover information (type info) at a position.
   */
  async hover(uri: string, position: Position): Promise<Hover | null> {
    const result = await this.request('textDocument/hover', {
      textDocument: { uri },
      position,
    });
    return (result as Hover) ?? null;
  }

  /**
   * Go to definition of a symbol at a position.
   */
  async definition(uri: string, position: Position): Promise<Location[]> {
    const result = await this.request('textDocument/definition', {
      textDocument: { uri },
      position,
    });

    if (!result) return [];
    if (Array.isArray(result)) return result as Location[];
    return [result as Location];
  }

  /**
   * Find all references to a symbol at a position.
   */
  async references(uri: string, position: Position, includeDeclaration = true): Promise<Location[]> {
    const result = await this.request('textDocument/references', {
      textDocument: { uri },
      position,
      context: { includeDeclaration },
    });

    if (!result) return [];
    return result as Location[];
  }

  /**
   * Get diagnostics for a file (pull model).
   * Falls back to an empty array if the server doesn't support pull diagnostics.
   */
  async diagnostics(uri: string): Promise<Diagnostic[]> {
    try {
      const result = await this.request('textDocument/diagnostic', {
        textDocument: { uri },
      });

      const report = result as { kind: string; items: Diagnostic[] } | null;
      return report?.items ?? [];
    } catch {
      // Server may not support pull diagnostics
      return [];
    }
  }

  // ── JSON-RPC transport ──────────────────────────────────────────────────────

  private request(method: string, params: unknown): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.process?.stdin) {
        return reject(new Error('Language server not running'));
      }

      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });

      const msg: JsonRpcRequest = { jsonrpc: '2.0', id, method, params: params ?? undefined };
      this.send(msg);

      // Timeout after 30 seconds
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`LSP request timed out: ${method}`));
        }
      }, 30000);
    });
  }

  private notify(method: string, params: unknown): void {
    if (!this.process?.stdin) return;

    const msg: JsonRpcNotification = { jsonrpc: '2.0', method, params: params ?? undefined };
    this.send(msg);
  }

  private send(msg: JsonRpcRequest | JsonRpcNotification): void {
    const body = JSON.stringify(msg);
    const header = `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n`;
    this.process!.stdin!.write(header + body);
  }

  private handleData(data: string): void {
    this.buffer += data;

    while (true) {
      // Find the Content-Length header
      const headerEnd = this.buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) break;

      const headerPart = this.buffer.slice(0, headerEnd);
      const match = headerPart.match(/Content-Length:\s*(\d+)/i);
      if (!match) {
        // Malformed — skip to after the header
        this.buffer = this.buffer.slice(headerEnd + 4);
        continue;
      }

      const contentLength = parseInt(match[1], 10);
      const bodyStart = headerEnd + 4;

      if (this.buffer.length < bodyStart + contentLength) break; // Incomplete body

      const body = this.buffer.slice(bodyStart, bodyStart + contentLength);
      this.buffer = this.buffer.slice(bodyStart + contentLength);

      try {
        const msg = JSON.parse(body);
        this.handleMessage(msg);
      } catch (err) {
        logger.debug(`LSP parse error: ${err}`);
      }
    }
  }

  private handleMessage(msg: any): void {
    // Response to a request
    if ('id' in msg && msg.id != null) {
      const pending = this.pending.get(msg.id);
      if (pending) {
        this.pending.delete(msg.id);
        if (msg.error) {
          pending.reject(new Error(`LSP error: ${msg.error.message} (${msg.error.code})`));
        } else {
          pending.resolve(msg.result);
        }
      }
      return;
    }

    // Server notification (e.g., diagnostics push)
    if (msg.method === 'textDocument/publishDiagnostics') {
      // Could store and surface these, but for now just log
      logger.debug(`LSP diagnostics: ${msg.params?.uri} — ${msg.params?.diagnostics?.length ?? 0} issues`);
    }
  }

  private inferLanguageId(uri: string): string {
    const ext = uri.split('.').pop()?.toLowerCase();
    const map: Record<string, string> = {
      ts: 'typescript',
      tsx: 'typescriptreact',
      js: 'javascript',
      jsx: 'javascriptreact',
      py: 'python',
      go: 'go',
      rs: 'rust',
    };
    return map[ext ?? ''] ?? 'plaintext';
  }
}
