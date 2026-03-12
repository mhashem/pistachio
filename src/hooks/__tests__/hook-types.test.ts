import { describe, expect, it } from 'vitest';
import type {
  HookCommandUnion,
  HookHttpCommand,
  HookPromptCommand,
  HookCommand,
} from '../types.js';

describe('Hook command types', () => {
  it('HookCommand is assignable to HookCommandUnion', () => {
    const cmd: HookCommand = { type: 'command', command: 'echo hello' };
    const union: HookCommandUnion = cmd;
    expect(union.type).toBe('command');
  });

  it('HookHttpCommand is assignable to HookCommandUnion', () => {
    const cmd: HookHttpCommand = {
      type: 'http',
      url: 'https://example.com/hook',
      method: 'POST',
      headers: { Authorization: 'Bearer token' },
      timeout: 5000,
    };
    const union: HookCommandUnion = cmd;
    expect(union.type).toBe('http');
  });

  it('HookPromptCommand is assignable to HookCommandUnion', () => {
    const cmd: HookPromptCommand = {
      type: 'prompt',
      prompt: 'Should {{tool_name}} be allowed to {{tool_input}}?',
      timeout: 10000,
    };
    const union: HookCommandUnion = cmd;
    expect(union.type).toBe('prompt');
  });

  it('HookHttpCommand accepts optional fields', () => {
    const cmd: HookHttpCommand = {
      type: 'http',
      url: 'https://example.com',
    };
    expect(cmd.method).toBeUndefined();
    expect(cmd.headers).toBeUndefined();
    expect(cmd.timeout).toBeUndefined();
    expect(cmd.async).toBeUndefined();
  });

  it('HookPromptCommand accepts async field', () => {
    const cmd: HookPromptCommand = {
      type: 'prompt',
      prompt: 'Check safety.',
      async: true,
    };
    expect(cmd.async).toBe(true);
  });
});
