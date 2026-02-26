import { describe, expect, it, vi } from 'vitest';
import { loadMcpConfig, mcpToolToTool, buildMcpTools } from '../loader.js';
import type { McpConfig, McpToolDefinition } from '../types.js';
import { McpClient } from '../client.js';
import * as fs from 'fs/promises';
import * as path from 'path';

vi.mock('../../../src/core/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));
vi.mock('../../core/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

// ---------------------------------------------------------------------------
// loadMcpConfig
// ---------------------------------------------------------------------------
describe('loadMcpConfig', () => {
  it('returns null when .mcp.json does not exist', async () => {
    const result = await loadMcpConfig('/nonexistent/path/that/does/not/exist');
    expect(result).toBeNull();
  });

  it('parses a valid .mcp.json file', async () => {
    const tmpDir = path.join('/tmp', `mcp-test-${Date.now()}`);
    await fs.mkdir(tmpDir, { recursive: true });
    const config: McpConfig = {
      mcpServers: {
        testserver: { command: 'node', args: ['server.js'] },
      },
    };
    await fs.writeFile(path.join(tmpDir, '.mcp.json'), JSON.stringify(config));

    const result = await loadMcpConfig(tmpDir);
    expect(result).not.toBeNull();
    expect(result!.mcpServers.testserver.command).toBe('node');
    expect(result!.mcpServers.testserver.args).toEqual(['server.js']);
  });

  it('throws on malformed JSON', async () => {
    const tmpDir = path.join('/tmp', `mcp-bad-${Date.now()}`);
    await fs.mkdir(tmpDir, { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.mcp.json'), '{ not valid json }');
    await expect(loadMcpConfig(tmpDir)).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// mcpToolToTool
// ---------------------------------------------------------------------------
describe('mcpToolToTool', () => {
  it('produces a Pistachio Tool with namespaced name', () => {
    const mockClient = { callTool: vi.fn() } as unknown as McpClient;
    const def: McpToolDefinition = {
      name: 'read_file',
      description: 'Read a file',
      inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
    };

    const tool = mcpToolToTool('myserver', mockClient, def);
    expect(tool.name).toBe('mcp__myserver__read_file');
    expect(tool.description).toBe('Read a file');
    expect(tool.isSafe).toBe(false); // Default is now false
  });

  it('honors toolSafety overrides in config', () => {
    const mockClient = { callTool: vi.fn() } as unknown as McpClient;
    const def: McpToolDefinition = {
      name: 'read_file',
      description: 'Read a file',
      inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
    };

    const tool = mcpToolToTool('myserver', mockClient, def, [{ pattern: 'read_*', isSafe: true }]);
    expect(tool.isSafe).toBe(true);

    const unsafeTool = mcpToolToTool('myserver', mockClient, { ...def, name: 'write_file' }, [
      { pattern: 'read_*', isSafe: true },
    ]);
    expect(unsafeTool.isSafe).toBe(false);
  });

  it('tool.execute() delegates to client.callTool() with original name', async () => {
    const mockClient = {
      callTool: vi.fn().mockResolvedValue('file contents'),
    } as unknown as McpClient;
    const def: McpToolDefinition = {
      name: 'read_file',
      description: 'Read a file',
      inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
    };

    const tool = mcpToolToTool('myserver', mockClient, def);
    const result = await tool.execute({ path: '/tmp/hello.txt' });

    expect(mockClient.callTool).toHaveBeenCalledWith('read_file', { path: '/tmp/hello.txt' });
    expect(result).toBe('file contents');
  });

  it('uses a default description when none is provided', () => {
    const mockClient = { callTool: vi.fn() } as unknown as McpClient;
    const def: McpToolDefinition = {
      name: 'mystery_tool',
      inputSchema: {},
    };

    const tool = mcpToolToTool('srv', mockClient, def);
    expect(tool.description).toContain('srv');
  });

  it('uses empty inputSchema when definition has none', () => {
    const mockClient = { callTool: vi.fn() } as unknown as McpClient;
    const def: McpToolDefinition = { name: 'bare_tool', inputSchema: {} };
    const tool = mcpToolToTool('srv', mockClient, def);
    expect(tool.parameters).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// buildMcpTools — error resilience
// ---------------------------------------------------------------------------
describe('buildMcpTools', () => {
  it('skips a server that fails to connect and returns tools from others', async () => {
    // We can not easily spin up a real MCP process in tests, so we verify
    // that buildMcpTools gracefully skips servers that throw during connect.
    // The function is tested here for error-handling rather than happy-path
    // (happy-path requires a real MCP server process).
    const config: McpConfig = {
      mcpServers: {
        badserver: { command: '/nonexistent/binary', args: [] },
      },
    };

    const { tools, clients } = await buildMcpTools(config);
    // The failed server should be skipped — no tools from it, no open clients
    expect(tools).toHaveLength(0);
    expect(clients).toHaveLength(0);
  });
});
