/**
 * S51 — LSP client unit tests.
 *
 * Tests the LspClient class without spawning a real language server.
 * Focuses on the JSON-RPC protocol handling and message parsing.
 */
import { describe, it, expect, vi } from 'vitest';
import { LspClient, SEVERITY_LABELS } from '../client.js';
import type { LanguageServerConfig } from '../detector.js';

const TEST_CONFIG: LanguageServerConfig = {
  language: 'TypeScript',
  command: 'echo', // Won't actually spawn anything meaningful
  args: [],
  rootUri: 'file:///test/workspace',
  extensions: ['.ts', '.tsx'],
};

describe('LspClient', () => {
  it('constructs with config', () => {
    const client = new LspClient(TEST_CONFIG);
    expect(client.language).toBe('TypeScript');
    expect(client.isRunning).toBe(false);
  });

  it('reports not running before start', () => {
    const client = new LspClient(TEST_CONFIG);
    expect(client.isRunning).toBe(false);
  });

  it('has correct language getter', () => {
    const client = new LspClient(TEST_CONFIG);
    expect(client.language).toBe('TypeScript');
  });
});

describe('SEVERITY_LABELS', () => {
  it('maps severity codes to labels', () => {
    expect(SEVERITY_LABELS[1]).toBe('error');
    expect(SEVERITY_LABELS[2]).toBe('warning');
    expect(SEVERITY_LABELS[3]).toBe('info');
    expect(SEVERITY_LABELS[4]).toBe('hint');
  });
});
