/**
 * S51 — LSP tools tests.
 *
 * Tests the LSP-powered tools with a mock LspClient.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs/promises';
import {
  LspDiagnosticsTool,
  LspHoverTool,
  LspDefinitionTool,
  LspReferencesTool,
  type LspClientRef,
} from '../lsp-tools.js';
import type { Diagnostic, Hover, Location, Position, LspClient } from '../../lsp/client.js';

// ── Mock LSP Client ──────────────────────────────────────────────────────────

function createMockLspClient(overrides: Partial<LspClient> = {}): LspClient {
  return {
    isRunning: true,
    language: 'TypeScript',
    start: vi.fn(),
    stop: vi.fn(),
    openFile: vi.fn(),
    closeFile: vi.fn(),
    hover: vi.fn(async () => null),
    definition: vi.fn(async () => []),
    references: vi.fn(async () => []),
    diagnostics: vi.fn(async () => []),
    ...overrides,
  } as unknown as LspClient;
}

// ── Tests ────────────────────────────────────────────────────────────────────

const WORKSPACE = '/test/workspace';

describe('LspDiagnosticsTool', () => {
  it('returns fallback message when no LSP is running', async () => {
    const ref: LspClientRef = { current: null };
    const tool = new LspDiagnosticsTool(WORKSPACE, ref);

    const result = await tool.execute({ path: 'src/test.ts' });
    expect(result).toContain('No language server');
    expect(result).toContain('tsc --noEmit');
  });

  it('returns "no diagnostics" for clean file', async () => {
    const client = createMockLspClient({
      diagnostics: vi.fn(async () => []),
    });
    const ref: LspClientRef = { current: client };
    const tool = new LspDiagnosticsTool(WORKSPACE, ref);

    // Create a temp file for reading
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-test-'));
    const tmpFile = path.join(tmpDir, 'clean.ts');
    await fs.writeFile(tmpFile, 'const x = 1;\n');

    const result = await tool.execute({ path: tmpFile });
    expect(result).toContain('No diagnostics');

    await fs.rm(tmpDir, { recursive: true });
  });

  it('formats diagnostics with severity and position', async () => {
    const diagnostics: Diagnostic[] = [
      {
        range: { start: { line: 5, character: 10 }, end: { line: 5, character: 15 } },
        severity: 1,
        message: 'Type error: string is not assignable to number',
        source: 'ts',
        code: 2322,
      },
      {
        range: { start: { line: 10, character: 0 }, end: { line: 10, character: 5 } },
        severity: 2,
        message: 'Unused variable',
        source: 'ts',
        code: 6133,
      },
    ];

    const client = createMockLspClient({
      diagnostics: vi.fn(async () => diagnostics),
    });
    const ref: LspClientRef = { current: client };
    const tool = new LspDiagnosticsTool(WORKSPACE, ref);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-test-'));
    const tmpFile = path.join(tmpDir, 'errors.ts');
    await fs.writeFile(tmpFile, 'const x: number = "hello";\n');

    const result = await tool.execute({ path: tmpFile });
    expect(result).toContain('2 diagnostic(s)');
    expect(result).toContain('1 error(s)');
    expect(result).toContain('1 warning(s)');
    expect(result).toContain('6:11 error');
    expect(result).toContain('Type error');
    expect(result).toContain('11:1 warning');
    expect(result).toContain('Unused variable');

    await fs.rm(tmpDir, { recursive: true });
  });

  it('has correct tool metadata', () => {
    const ref: LspClientRef = { current: null };
    const tool = new LspDiagnosticsTool(WORKSPACE, ref);
    expect(tool.name).toBe('lsp_diagnostics');
    expect(tool.isSafe).toBe(true);
    expect(tool.parameters.required).toContain('path');
  });
});

describe('LspHoverTool', () => {
  it('returns fallback message when no LSP is running', async () => {
    const ref: LspClientRef = { current: null };
    const tool = new LspHoverTool(WORKSPACE, ref);

    const result = await tool.execute({ path: 'src/test.ts', line: 1, character: 1 });
    expect(result).toContain('No language server');
  });

  it('returns type info for a valid hover', async () => {
    const hover: Hover = {
      contents: { kind: 'markdown', value: '```typescript\nconst x: number\n```' },
    };
    const client = createMockLspClient({
      hover: vi.fn(async () => hover),
    });
    const ref: LspClientRef = { current: client };
    const tool = new LspHoverTool(WORKSPACE, ref);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-test-'));
    const tmpFile = path.join(tmpDir, 'hover.ts');
    await fs.writeFile(tmpFile, 'const x = 42;\n');

    const result = await tool.execute({ path: tmpFile, line: 1, character: 7 });
    expect(result).toContain('Type info');
    expect(result).toContain('const x: number');

    // Verify position conversion (1-based → 0-based)
    expect(client.hover).toHaveBeenCalledWith(
      expect.any(String),
      { line: 0, character: 6 },
    );

    await fs.rm(tmpDir, { recursive: true });
  });

  it('returns "no type information" when hover is null', async () => {
    const client = createMockLspClient({
      hover: vi.fn(async () => null),
    });
    const ref: LspClientRef = { current: client };
    const tool = new LspHoverTool(WORKSPACE, ref);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-test-'));
    const tmpFile = path.join(tmpDir, 'empty.ts');
    await fs.writeFile(tmpFile, '\n');

    const result = await tool.execute({ path: tmpFile, line: 1, character: 1 });
    expect(result).toContain('No type information');

    await fs.rm(tmpDir, { recursive: true });
  });

  it('handles string hover contents', async () => {
    const hover: Hover = { contents: 'simple string type info' };
    const client = createMockLspClient({
      hover: vi.fn(async () => hover),
    });
    const ref: LspClientRef = { current: client };
    const tool = new LspHoverTool(WORKSPACE, ref);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-test-'));
    const tmpFile = path.join(tmpDir, 'string.ts');
    await fs.writeFile(tmpFile, 'const x = 1;\n');

    const result = await tool.execute({ path: tmpFile, line: 1, character: 1 });
    expect(result).toContain('simple string type info');

    await fs.rm(tmpDir, { recursive: true });
  });
});

describe('LspDefinitionTool', () => {
  it('returns fallback message when no LSP is running', async () => {
    const ref: LspClientRef = { current: null };
    const tool = new LspDefinitionTool(WORKSPACE, ref);

    const result = await tool.execute({ path: 'test.ts', line: 1, character: 1 });
    expect(result).toContain('No language server');
    expect(result).toContain('get_symbol_definition');
  });

  it('formats single definition result', async () => {
    const location: Location = {
      uri: `file://${WORKSPACE}/src/utils.ts`,
      range: { start: { line: 10, character: 0 }, end: { line: 10, character: 20 } },
    };
    const client = createMockLspClient({
      definition: vi.fn(async () => [location]),
    });
    const ref: LspClientRef = { current: client };
    const tool = new LspDefinitionTool(WORKSPACE, ref);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-test-'));
    const tmpFile = path.join(tmpDir, 'def.ts');
    await fs.writeFile(tmpFile, 'import { foo } from "./utils";\n');

    const result = await tool.execute({ path: tmpFile, line: 1, character: 10 });
    expect(result).toContain('Definition of symbol');
    expect(result).toContain('src/utils.ts:11:1');

    await fs.rm(tmpDir, { recursive: true });
  });

  it('formats multiple definition results', async () => {
    const locations: Location[] = [
      {
        uri: `file://${WORKSPACE}/src/a.ts`,
        range: { start: { line: 5, character: 0 }, end: { line: 5, character: 10 } },
      },
      {
        uri: `file://${WORKSPACE}/src/b.ts`,
        range: { start: { line: 15, character: 0 }, end: { line: 15, character: 10 } },
      },
    ];
    const client = createMockLspClient({
      definition: vi.fn(async () => locations),
    });
    const ref: LspClientRef = { current: client };
    const tool = new LspDefinitionTool(WORKSPACE, ref);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-test-'));
    const tmpFile = path.join(tmpDir, 'multi.ts');
    await fs.writeFile(tmpFile, 'const x = foo();\n');

    const result = await tool.execute({ path: tmpFile, line: 1, character: 11 });
    expect(result).toContain('Definitions found');
    expect(result).toContain('src/a.ts:6:1');
    expect(result).toContain('src/b.ts:16:1');

    await fs.rm(tmpDir, { recursive: true });
  });

  it('returns "no definition" when empty', async () => {
    const client = createMockLspClient({
      definition: vi.fn(async () => []),
    });
    const ref: LspClientRef = { current: client };
    const tool = new LspDefinitionTool(WORKSPACE, ref);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-test-'));
    const tmpFile = path.join(tmpDir, 'nodef.ts');
    await fs.writeFile(tmpFile, 'const x = 1;\n');

    const result = await tool.execute({ path: tmpFile, line: 1, character: 1 });
    expect(result).toContain('No definition found');

    await fs.rm(tmpDir, { recursive: true });
  });
});

describe('LspReferencesTool', () => {
  it('returns fallback message when no LSP is running', async () => {
    const ref: LspClientRef = { current: null };
    const tool = new LspReferencesTool(WORKSPACE, ref);

    const result = await tool.execute({ path: 'test.ts', line: 1, character: 1 });
    expect(result).toContain('No language server');
    expect(result).toContain('find_references');
  });

  it('formats reference results', async () => {
    const locations: Location[] = [
      {
        uri: `file://${WORKSPACE}/src/main.ts`,
        range: { start: { line: 5, character: 10 }, end: { line: 5, character: 20 } },
      },
      {
        uri: `file://${WORKSPACE}/src/utils.ts`,
        range: { start: { line: 20, character: 4 }, end: { line: 20, character: 14 } },
      },
      {
        uri: `file://${WORKSPACE}/tests/main.test.ts`,
        range: { start: { line: 8, character: 0 }, end: { line: 8, character: 10 } },
      },
    ];
    const client = createMockLspClient({
      references: vi.fn(async () => locations),
    });
    const ref: LspClientRef = { current: client };
    const tool = new LspReferencesTool(WORKSPACE, ref);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-test-'));
    const tmpFile = path.join(tmpDir, 'refs.ts');
    await fs.writeFile(tmpFile, 'export function myFunc() {}\n');

    const result = await tool.execute({ path: tmpFile, line: 1, character: 17 });
    expect(result).toContain('3 reference(s)');
    expect(result).toContain('src/main.ts:6:11');
    expect(result).toContain('src/utils.ts:21:5');
    expect(result).toContain('tests/main.test.ts:9:1');

    // Verify position conversion
    expect(client.references).toHaveBeenCalledWith(
      expect.any(String),
      { line: 0, character: 16 },
      true,
    );

    await fs.rm(tmpDir, { recursive: true });
  });

  it('returns "no references" when empty', async () => {
    const client = createMockLspClient({
      references: vi.fn(async () => []),
    });
    const ref: LspClientRef = { current: client };
    const tool = new LspReferencesTool(WORKSPACE, ref);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-test-'));
    const tmpFile = path.join(tmpDir, 'norefs.ts');
    await fs.writeFile(tmpFile, 'const x = 1;\n');

    const result = await tool.execute({ path: tmpFile, line: 1, character: 7 });
    expect(result).toContain('No references found');

    await fs.rm(tmpDir, { recursive: true });
  });

  it('passes include_declaration parameter', async () => {
    const client = createMockLspClient({
      references: vi.fn(async () => []),
    });
    const ref: LspClientRef = { current: client };
    const tool = new LspReferencesTool(WORKSPACE, ref);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-test-'));
    const tmpFile = path.join(tmpDir, 'nodecl.ts');
    await fs.writeFile(tmpFile, 'const x = 1;\n');

    await tool.execute({ path: tmpFile, line: 1, character: 7, include_declaration: false });
    expect(client.references).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Object),
      false,
    );

    await fs.rm(tmpDir, { recursive: true });
  });
});
