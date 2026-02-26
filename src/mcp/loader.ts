/**
 * MCP configuration loader and tool builder.
 *
 * Reads `.mcp.json` from the project root, starts each configured MCP server,
 * and returns Pistachio Tool[] ready for registration with the AI SDK adapter.
 *
 * Tool names follow the convention:  mcp__{serverName}__{toolName}
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import { logger } from '../core/logger.js';
import type { Tool } from '../types/tools.js';
import type { McpConfig, McpToolDefinition } from './types.js';
import { McpClient } from './client.js';

/** Name of the config file loaded from the project root. */
export const MCP_CONFIG_FILE = '.mcp.json';

/**
 * Attempts to read and parse `.mcp.json` from `cwd`.
 * Returns null if the file is absent; throws on malformed JSON.
 */
export async function loadMcpConfig(cwd: string): Promise<McpConfig | null> {
  const filePath = path.join(cwd, MCP_CONFIG_FILE);
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(raw) as McpConfig;
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/**
 * Converts a glob-like pattern (e.g. "read_*") to a RegExp.
 */
function globToRegex(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const regex = escaped.replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${regex}$`);
}

/**
 * Converts a single MCP tool definition to a Pistachio Tool.
 *
 * - `isSafe = false` by default (safety must be explicitly opted-in via .mcp.json).
 * - Name is namespaced: `mcp__{serverName}__{toolName}`.
 * - execute() calls `client.callTool()`.
 */
export function mcpToolToTool(
  serverName: string,
  client: McpClient,
  def: McpToolDefinition,
  toolSafetyConfig?: Array<{ pattern: string; isSafe: boolean }>,
): Tool {
  // Default to false for security. Users must opt-in via .mcp.json
  let isSafe = false;

  // Apply safety overrides from config
  if (toolSafetyConfig) {
    for (const rule of toolSafetyConfig) {
      if (globToRegex(rule.pattern).test(def.name)) {
        isSafe = rule.isSafe;
      }
    }
  }

  return {
    name: `mcp__${serverName}__${def.name}`,
    description: def.description ?? `MCP tool from server "${serverName}"`,
    parameters: (def.inputSchema as any) ?? { type: 'object', properties: {} },
    isSafe,
    confirmMessage: (args: any) =>
      `MCP tool call: ${serverName}/${def.name} args=${JSON.stringify(args)}`,
    execute: async (args: Record<string, unknown>) => {
      logger.debug(`MCP tool call: ${serverName}/${def.name} args=${JSON.stringify(args)}`);
      return client.callTool(def.name, args);
    },
  };
}

/**
 * Starts all MCP servers defined in `config`, fetches their tool lists,
 * and returns a flat array of Pistachio Tools plus the active clients
 * (so the caller can close them on exit).
 */
export async function buildMcpTools(
  config: McpConfig,
): Promise<{ tools: Tool[]; clients: McpClient[] }> {
  const tools: Tool[] = [];
  const clients: McpClient[] = [];

  for (const [serverName, serverCfg] of Object.entries(config.mcpServers)) {
    const client = new McpClient(serverCfg.command, serverCfg.args ?? [], serverCfg.env ?? {});
    try {
      await client.connect();
      const defs = await client.listTools();
      const serverTools = defs.map((def) =>
        mcpToolToTool(serverName, client, def, serverCfg.toolSafety),
      );
      tools.push(...serverTools);
      clients.push(client);
      logger.info(
        `MCP: server "${serverName}" connected — ${serverTools.length} tool(s) registered`,
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(`MCP: failed to connect to server "${serverName}": ${msg}`);
      client.close();
      // Non-fatal — continue with other servers
    }
  }

  return { tools, clients };
}
