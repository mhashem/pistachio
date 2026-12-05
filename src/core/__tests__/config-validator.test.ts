/**
 * S52 — Config validator tests.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { validateConfig } from '../config-validator.js';

// Mock the config module
vi.mock('../config.js', () => {
  const store = new Map<string, any>();
  store.set('provider', 'gemini');
  store.set('model', 'gemini-1.5-pro');
  store.set('maxSteps', 25);
  store.set('ollamaHost', 'http://localhost:11434');
  store.set('sandbox', {
    enabled: false,
    allowNetwork: false,
    additionalReadPaths: [],
    additionalWritePaths: [],
    destructivePatterns: [],
  });

  return {
    config: {
      get: vi.fn((key: string) => store.get(key)),
      set: vi.fn((key: string, val: any) => store.set(key, val)),
      _store: store,
    },
  };
});

// Get the mocked config for test manipulation
import { config } from '../config.js';
const mockStore = (config as any)._store as Map<string, any>;

describe('validateConfig', () => {
  beforeEach(() => {
    // Reset to valid defaults
    mockStore.set('provider', 'gemini');
    mockStore.set('model', 'gemini-1.5-pro');
    mockStore.set('apiKey', undefined);
    mockStore.set('maxSteps', 25);
    mockStore.set('proxy', undefined);
    mockStore.set('ollamaHost', 'http://localhost:11434');
    mockStore.set('sandbox', {
      enabled: false,
      allowNetwork: false,
      additionalReadPaths: [],
      additionalWritePaths: [],
      destructivePatterns: [],
    });
    mockStore.set('streaming', true);
    mockStore.set('geminiOAuth2', undefined);
    mockStore.set('geminiBaseURL', undefined);
    // Clean env vars
    delete process.env.GEMINI_OAUTH2_TOKEN_URL;
    delete process.env.GEMINI_OAUTH2_CLIENT_ID;
    delete process.env.GEMINI_OAUTH2_CLIENT_SECRET;
    delete process.env.GEMINI_BASE_URL;
  });

  it('returns empty array for valid config with OAuth2', () => {
    mockStore.set('geminiOAuth2', {
      tokenUrl: 'https://auth.example.com/token',
      clientId: 'id',
      clientSecret: 'secret',
    });
    const issues = validateConfig();
    const errors = issues.filter((i) => i.level === 'error');
    expect(errors).toHaveLength(0);
  });

  it('errors when gemini provider has no OAuth2 config', () => {
    const issues = validateConfig();
    const oauth2Issues = issues.filter((i) => i.key === 'geminiOAuth2');
    expect(oauth2Issues.some((i) => i.level === 'error')).toBe(true);
    expect(oauth2Issues.some((i) => i.message.includes('Gemini requires OAuth2'))).toBe(true);
  });

  it('checks the provider this run uses (--provider), not only the stored one', () => {
    // stored provider is gemini without OAuth2; `--provider ollama` must not report that
    expect(validateConfig('ollama').filter((i) => i.level === 'error')).toEqual([]);
  });

  it('warns for missing API key on non-gemini cloud provider', () => {
    mockStore.set('provider', 'openai');
    mockStore.set('apiKey', undefined);
    delete process.env.OPENAI_API_KEY;
    const issues = validateConfig();
    const apiKeyIssues = issues.filter((i) => i.key === 'apiKey');
    expect(apiKeyIssues).toHaveLength(1);
    expect(apiKeyIssues[0].level).toBe('warning');
    expect(apiKeyIssues[0].message).toContain('No API key');
  });

  it('no API key warning for gemini (uses OAuth2 instead)', () => {
    mockStore.set('geminiOAuth2', {
      tokenUrl: 'https://auth.example.com/token',
      clientId: 'id',
      clientSecret: 'secret',
    });
    const issues = validateConfig();
    const apiKeyIssues = issues.filter((i) => i.key === 'apiKey');
    expect(apiKeyIssues).toHaveLength(0);
  });

  it('warns for unknown provider', () => {
    mockStore.set('provider', 'myCustomProvider');
    const issues = validateConfig();
    const providerIssues = issues.filter((i) => i.key === 'provider');
    expect(providerIssues).toHaveLength(1);
    expect(providerIssues[0].level).toBe('warning');
    expect(providerIssues[0].message).toContain('Unknown provider');
  });

  it('errors for empty provider', () => {
    mockStore.set('provider', '');
    const issues = validateConfig();
    const providerIssues = issues.filter((i) => i.key === 'provider');
    expect(providerIssues.some((i) => i.level === 'error')).toBe(true);
  });

  it('errors for maxSteps < 1', () => {
    mockStore.set('maxSteps', 0);
    const issues = validateConfig();
    const maxStepsIssues = issues.filter((i) => i.key === 'maxSteps');
    expect(maxStepsIssues).toHaveLength(1);
    expect(maxStepsIssues[0].level).toBe('error');
  });

  it('warns for maxSteps > 100', () => {
    mockStore.set('maxSteps', 200);
    const issues = validateConfig();
    const maxStepsIssues = issues.filter((i) => i.key === 'maxSteps');
    expect(maxStepsIssues).toHaveLength(1);
    expect(maxStepsIssues[0].level).toBe('warning');
    expect(maxStepsIssues[0].message).toContain('very high');
  });

  it('errors for invalid proxy URL', () => {
    mockStore.set('proxy', 'not-a-url');
    const issues = validateConfig();
    const proxyIssues = issues.filter((i) => i.key === 'proxy');
    expect(proxyIssues).toHaveLength(1);
    expect(proxyIssues[0].level).toBe('error');
    expect(proxyIssues[0].message).toContain('Invalid proxy URL');
  });

  it('accepts valid proxy URL', () => {
    mockStore.set('proxy', 'http://proxy.example.com:8080');
    const issues = validateConfig();
    const proxyIssues = issues.filter((i) => i.key === 'proxy');
    expect(proxyIssues).toHaveLength(0);
  });

  it('warns for relative sandbox paths', () => {
    mockStore.set('sandbox', {
      enabled: true,
      allowNetwork: false,
      additionalReadPaths: ['relative/path'],
      additionalWritePaths: [],
      destructivePatterns: [],
    });
    const issues = validateConfig();
    const sandboxIssues = issues.filter((i) => i.key === 'sandbox.additionalReadPaths');
    expect(sandboxIssues).toHaveLength(1);
    expect(sandboxIssues[0].level).toBe('warning');
    expect(sandboxIssues[0].message).toContain('absolute paths');
  });

  it('no API key warning for ollama', () => {
    mockStore.set('provider', 'ollama');
    mockStore.set('apiKey', undefined);
    const issues = validateConfig();
    const apiKeyIssues = issues.filter((i) => i.key === 'apiKey');
    expect(apiKeyIssues).toHaveLength(0);
  });

  it('validates ollama host URL', () => {
    mockStore.set('provider', 'ollama');
    mockStore.set('ollamaHost', 'not-a-url');
    const issues = validateConfig();
    const hostIssues = issues.filter((i) => i.key === 'ollamaHost');
    expect(hostIssues).toHaveLength(1);
    expect(hostIssues[0].level).toBe('error');
  });

  // --- OAuth2 validation ---

  it('errors for incomplete OAuth2 config (missing clientSecret)', () => {
    mockStore.set('geminiOAuth2', {
      tokenUrl: 'https://auth.example.com/token',
      clientId: 'my-client',
    });
    const issues = validateConfig();
    const oauth2Issues = issues.filter(
      (i) => i.key === 'geminiOAuth2' && i.message.includes('Incomplete'),
    );
    expect(oauth2Issues).toHaveLength(1);
    expect(oauth2Issues[0].level).toBe('error');
    expect(oauth2Issues[0].message).toContain('clientSecret');
    mockStore.set('geminiOAuth2', undefined);
  });

  it('errors for invalid OAuth2 token URL', () => {
    mockStore.set('geminiOAuth2', {
      tokenUrl: 'not-a-url',
      clientId: 'id',
      clientSecret: 'secret',
    });
    const issues = validateConfig();
    const oauth2Issues = issues.filter((i) => i.key === 'geminiOAuth2');
    expect(oauth2Issues).toHaveLength(1);
    expect(oauth2Issues[0].level).toBe('error');
    expect(oauth2Issues[0].message).toContain('Invalid OAuth2 token URL');
    mockStore.set('geminiOAuth2', undefined);
  });

  it('no issues for complete OAuth2 config', () => {
    mockStore.set('geminiOAuth2', {
      tokenUrl: 'https://auth.example.com/token',
      clientId: 'id',
      clientSecret: 'secret',
    });
    const issues = validateConfig();
    const oauth2Errors = issues.filter((i) => i.key === 'geminiOAuth2' && i.level === 'error');
    expect(oauth2Errors).toHaveLength(0);
    mockStore.set('geminiOAuth2', undefined);
  });

  it('errors for invalid geminiBaseURL', () => {
    mockStore.set('geminiBaseURL', 'not-a-url');
    const issues = validateConfig();
    const urlIssues = issues.filter((i) => i.key === 'geminiBaseURL');
    expect(urlIssues).toHaveLength(1);
    expect(urlIssues[0].level).toBe('error');
    expect(urlIssues[0].message).toContain('Invalid geminiBaseURL');
    mockStore.set('geminiBaseURL', undefined);
  });

  it('accepts valid geminiBaseURL', () => {
    mockStore.set('geminiBaseURL', 'https://proxy.corp.com/vertex');
    const issues = validateConfig();
    const urlIssues = issues.filter((i) => i.key === 'geminiBaseURL');
    expect(urlIssues).toHaveLength(0);
    mockStore.set('geminiBaseURL', undefined);
  });

  // --- streaming validation ---

  it('no issues when streaming is true (default)', () => {
    mockStore.set('streaming', true);
    const issues = validateConfig();
    expect(issues.filter((i) => i.key === 'streaming')).toHaveLength(0);
  });

  it('no error when streaming is false', () => {
    mockStore.set('streaming', false);
    const issues = validateConfig();
    expect(issues.filter((i) => i.key === 'streaming')).toHaveLength(0);
  });
});
