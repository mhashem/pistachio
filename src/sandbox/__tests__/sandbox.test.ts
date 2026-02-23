import { describe, expect, it, vi } from 'vitest';
import {
  sanitizeEnv,
  buildSeatbeltProfile,
  buildBwrapArgs,
  buildSandboxArgs,
  DEFAULT_SANDBOX_CONFIG,
  type SandboxConfig,
} from '../sandbox.js';

const baseConfig: SandboxConfig = {
  enabled: true,
  allowNetwork: false,
  additionalReadPaths: [],
  additionalWritePaths: [],
  destructivePatterns: [],
};

describe('sanitizeEnv', () => {
  it('removes known sensitive env vars', () => {
    const env = {
      PATH: '/usr/bin',
      HOME: '/home/user',
      GITHUB_TOKEN: 'ghp_secret',
      OPENAI_API_KEY: 'sk-secret',
      ANTHROPIC_API_KEY: 'sk-ant-secret',
      NPM_TOKEN: 'npm_token',
    };
    const sanitized = sanitizeEnv(env);
    expect(sanitized.PATH).toBe('/usr/bin');
    expect(sanitized.HOME).toBe('/home/user');
    expect(sanitized.GITHUB_TOKEN).toBeUndefined();
    expect(sanitized.OPENAI_API_KEY).toBeUndefined();
    expect(sanitized.ANTHROPIC_API_KEY).toBeUndefined();
    expect(sanitized.NPM_TOKEN).toBeUndefined();
  });

  it('does not mutate the original env object', () => {
    const env = { GITHUB_TOKEN: 'secret', PATH: '/usr/bin' };
    sanitizeEnv(env);
    expect(env.GITHUB_TOKEN).toBe('secret');
  });

  it('preserves non-sensitive vars', () => {
    const env = { NODE_ENV: 'test', PATH: '/usr/bin', CUSTOM_VAR: 'value' };
    const sanitized = sanitizeEnv(env);
    expect(sanitized.NODE_ENV).toBe('test');
    expect(sanitized.CUSTOM_VAR).toBe('value');
  });
});

describe('buildSeatbeltProfile', () => {
  it('generates deny-default SBPL profile', () => {
    const profile = buildSeatbeltProfile(baseConfig, '/workspace/project');
    expect(profile).toContain('(version 1)');
    expect(profile).toContain('(deny default)');
  });

  it('allows read/write to workspace root', () => {
    const profile = buildSeatbeltProfile(baseConfig, '/workspace/project');
    expect(profile).toContain('(allow file-read* (subpath "/workspace/project"))');
    expect(profile).toContain('(allow file-write* (subpath "/workspace/project"))');
  });

  it('allows network when configured', () => {
    const config = { ...baseConfig, allowNetwork: true };
    const profile = buildSeatbeltProfile(config, '/workspace');
    expect(profile).toContain('(allow network*)');
  });

  it('denies network by default', () => {
    const profile = buildSeatbeltProfile(baseConfig, '/workspace');
    expect(profile).not.toContain('(allow network*)');
  });

  it('includes additional read/write paths', () => {
    const config = {
      ...baseConfig,
      additionalReadPaths: ['/data/readonly'],
      additionalWritePaths: ['/data/writable'],
    };
    const profile = buildSeatbeltProfile(config, '/workspace');
    expect(profile).toContain('(allow file-read* (subpath "/data/readonly"))');
    expect(profile).toContain('(allow file-write* (subpath "/data/writable"))');
  });
});

describe('buildBwrapArgs', () => {
  it('includes ro-bind root and bind workspace', () => {
    const args = buildBwrapArgs(baseConfig, '/workspace');
    expect(args).toContain('--ro-bind');
    expect(args).toContain('--bind');
    expect(args).toContain('/workspace');
  });

  it('adds --unshare-net when network disabled', () => {
    const args = buildBwrapArgs(baseConfig, '/workspace');
    expect(args).toContain('--unshare-net');
  });

  it('omits --unshare-net when network allowed', () => {
    const config = { ...baseConfig, allowNetwork: true };
    const args = buildBwrapArgs(config, '/workspace');
    expect(args).not.toContain('--unshare-net');
  });
});

describe('buildSandboxArgs', () => {
  it('returns plain bash when sandbox disabled', () => {
    const disabled = { ...DEFAULT_SANDBOX_CONFIG, enabled: false };
    const result = buildSandboxArgs(disabled, '/workspace', 'ls -la');
    expect(result.cmd).toBe('bash');
    expect(result.args).toEqual(['-c', 'ls -la']);
  });

  it('sanitizes env when sandbox enabled', () => {
    // We can't easily test sandbox-exec/bwrap availability in CI,
    // but we can verify that env is sanitized when enabled
    const enabled = { ...baseConfig, enabled: true };
    const originalToken = process.env.GITHUB_TOKEN;
    process.env.GITHUB_TOKEN = 'test-secret';
    try {
      const result = buildSandboxArgs(enabled, '/workspace', 'echo test');
      expect(result.env.GITHUB_TOKEN).toBeUndefined();
    } finally {
      if (originalToken !== undefined) {
        process.env.GITHUB_TOKEN = originalToken;
      } else {
        delete process.env.GITHUB_TOKEN;
      }
    }
  });

  it('preserves env when sandbox disabled', () => {
    const disabled = { ...DEFAULT_SANDBOX_CONFIG, enabled: false };
    const originalToken = process.env.GITHUB_TOKEN;
    process.env.GITHUB_TOKEN = 'test-secret';
    try {
      const result = buildSandboxArgs(disabled, '/workspace', 'echo test');
      expect(result.env.GITHUB_TOKEN).toBe('test-secret');
    } finally {
      if (originalToken !== undefined) {
        process.env.GITHUB_TOKEN = originalToken;
      } else {
        delete process.env.GITHUB_TOKEN;
      }
    }
  });
});

describe('DEFAULT_SANDBOX_CONFIG', () => {
  it('has sandbox disabled by default', () => {
    expect(DEFAULT_SANDBOX_CONFIG.enabled).toBe(false);
    expect(DEFAULT_SANDBOX_CONFIG.allowNetwork).toBe(false);
    expect(DEFAULT_SANDBOX_CONFIG.additionalReadPaths).toEqual([]);
    expect(DEFAULT_SANDBOX_CONFIG.additionalWritePaths).toEqual([]);
    expect(DEFAULT_SANDBOX_CONFIG.destructivePatterns).toEqual([]);
  });
});
