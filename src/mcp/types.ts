/**
 * MCP (Model Context Protocol) type definitions.
 *
 * Based on MCP specification 2024-11-05.
 * https://modelcontextprotocol.io/specification
 */

// ---------------------------------------------------------------------------
// Config (.mcp.json)
// ---------------------------------------------------------------------------

export interface McpServerConfig {
  /** Executable to launch the MCP server (e.g. "npx", "node", "python"). */
  command: string;
  /** Arguments passed to the command. */
  args?: string[];
  /** Additional environment variables merged with process.env. */
  env?: Record<string, string>;
  /**
   * Tool safety overrides.
   * - pattern: Glob pattern matching tool names (e.g. "read_*").
   * - isSafe: Whether matched tools bypass HITL confirmation.
   */
  toolSafety?: Array<{ pattern: string; isSafe: boolean }>;
}

export interface McpConfig {
  /** Map of server name → startup config. */
  mcpServers: Record<string, McpServerConfig>;
}

// ---------------------------------------------------------------------------
// JSON-RPC 2.0 wire types
// ---------------------------------------------------------------------------

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: number;
  method: string;
  params?: unknown;
}

export interface JsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

// ---------------------------------------------------------------------------
// MCP protocol payloads
// ---------------------------------------------------------------------------

export interface McpInitializeParams {
  protocolVersion: string;
  capabilities: Record<string, unknown>;
  clientInfo: { name: string; version: string };
}

export interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

export interface McpToolsListResult {
  tools: McpToolDefinition[];
}

export interface McpContentBlock {
  type: 'text' | 'image' | 'resource';
  text?: string;
}

export interface McpToolCallResult {
  content: McpContentBlock[];
  isError?: boolean;
}
