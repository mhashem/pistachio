/**
 * Sprint 29 → S46 — SubagentTool tests.
 *
 * Tests the enhanced sub-agent framework with agent profiles,
 * parallel execution limits, and session persistence.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ToolSet } from 'ai';
import { SubagentTool } from '../subagent.js';

// ── Hoisted shared state ──────────────────────────────────────────────────────

const state = vi.hoisted(() => ({
  capturedTools: {} as ToolSet,
  capturedContext: {} as any,
  capturedOptions: {} as any,
  chatFn: vi.fn<(prompt: string) => Promise<string>>().mockResolvedValue('Subagent result text.'),
  abortFn: vi.fn(),
}));

// ── Mocks ──────────────────────────────────────────────────────────────────────

vi.mock('../../core/logger.js', () => ({
  logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// Use a real function (not vi.fn().mockImplementation) so `new` works in ESM.
vi.mock('../../core/agent.js', () => {
  function MockAgentCoreV2(model: any, ctx: any, _skills: any, tools: ToolSet, options: any) {
    state.capturedContext = ctx;
    state.capturedTools = tools;
    state.capturedOptions = options ?? {};
  }
  MockAgentCoreV2.prototype.chat = function (prompt: string) {
    return state.chatFn(prompt);
  };
  MockAgentCoreV2.prototype.abort = function () {
    state.abortFn();
  };
  return { AgentCoreV2: MockAgentCoreV2 };
});

// ── Helpers ───────────────────────────────────────────────────────────────────

const mockModel = {} as any;

function makeTools(names: string[]): ToolSet {
  const ts: ToolSet = {};
  for (const n of names) ts[n] = { execute: vi.fn() } as any;
  return ts;
}

function createTool(overrides: Partial<ConstructorParameters<typeof SubagentTool>[1]> = {}) {
  return new SubagentTool(mockModel, {
    getTools: () => makeTools(['read_file', 'write_file', 'search_files', 'task_agent']),
    ...overrides,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  state.capturedTools = {};
  state.capturedContext = {};
  state.capturedOptions = {};
  state.chatFn.mockResolvedValue('Subagent result text.');
});

// ── SubagentTool ──────────────────────────────────────────────────────────────

describe('SubagentTool', () => {
  it('has name "task_agent" and is safe', () => {
    const tool = createTool();
    expect(tool.name).toBe('task_agent');
    expect(tool.isSafe).toBe(true);
  });

  it('returns the result of subAgent.chat(prompt)', async () => {
    const tool = createTool();
    const result = await tool.execute({
      subagent_type: 'general',
      description: 'read some files',
      prompt: 'Read all files in src/',
    });
    expect(result).toBe('[subagent:general] Subagent result text.');
  });

  it('passes prompt directly to subAgent.chat', async () => {
    const promptText = 'Summarise all TypeScript interfaces in src/types/';
    const tool = createTool();
    await tool.execute({
      subagent_type: 'general',
      description: 'analyse types',
      prompt: promptText,
    });
    expect(state.chatFn).toHaveBeenCalledWith(promptText);
  });

  it('always filters out task_agent from subagent toolset (depth limit)', async () => {
    const tool = createTool();
    await tool.execute({ subagent_type: 'general', description: 'test', prompt: 'do something' });
    expect(state.capturedTools).toHaveProperty('read_file');
    expect(state.capturedTools).toHaveProperty('write_file');
    expect(state.capturedTools).not.toHaveProperty('task_agent');
  });
});

describe('Agent profiles', () => {
  it('explore type should only get read-only tools', async () => {
    const parentTools = makeTools([
      'read_file',
      'write_file',
      'search_files',
      'list_directory',
      'run_shell_command',
      'edit_file',
      'task_agent',
    ]);
    const tool = new SubagentTool(mockModel, { getTools: () => parentTools });
    await tool.execute({ subagent_type: 'explore', description: 'explore', prompt: 'look around' });

    expect(state.capturedTools).toHaveProperty('read_file');
    expect(state.capturedTools).toHaveProperty('search_files');
    expect(state.capturedTools).toHaveProperty('list_directory');
    expect(state.capturedTools).not.toHaveProperty('write_file');
    expect(state.capturedTools).not.toHaveProperty('edit_file');
    expect(state.capturedTools).not.toHaveProperty('run_shell_command');
    expect(state.capturedTools).not.toHaveProperty('task_agent');
  });

  it('general type should get broad tools minus task_agent', async () => {
    const parentTools = makeTools(['read_file', 'write_file', 'run_shell_command', 'task_agent']);
    const tool = new SubagentTool(mockModel, { getTools: () => parentTools });
    await tool.execute({
      subagent_type: 'general',
      description: 'build',
      prompt: 'implement feature',
    });

    expect(state.capturedTools).toHaveProperty('read_file');
    expect(state.capturedTools).toHaveProperty('write_file');
    expect(state.capturedTools).toHaveProperty('run_shell_command');
    expect(state.capturedTools).not.toHaveProperty('task_agent');
  });

  it('should use explore profile settings (maxSteps=50)', async () => {
    const tool = createTool();
    await tool.execute({ subagent_type: 'explore', description: 'scan', prompt: 'scan code' });
    expect(state.capturedOptions.profile?.name).toBe('explore');
    expect(state.capturedOptions.maxSteps).toBe(50);
  });

  it('should use general profile settings (maxSteps=50)', async () => {
    const tool = createTool();
    await tool.execute({ subagent_type: 'general', description: 'fix', prompt: 'fix bug' });
    expect(state.capturedOptions.profile?.name).toBe('general');
    expect(state.capturedOptions.maxSteps).toBe(50);
  });

  it('should default to general profile for unknown types', async () => {
    const tool = createTool();
    await tool.execute({ subagent_type: 'unknown_type', description: 'test', prompt: 'test' });
    expect(state.capturedOptions.profile?.name).toBe('general');
  });
});

describe('Lazy tool getter', () => {
  it('calls the lazy getter at execute() time, not at construction', async () => {
    const lateToolsRef: ToolSet = {};
    const getToolsFn = vi.fn(() => lateToolsRef);
    const tool = new SubagentTool(mockModel, { getTools: getToolsFn });

    // Getter not called at construction time
    expect(getToolsFn).not.toHaveBeenCalled();

    // Populate ref after construction — simulates cli.ts Object.assign pattern
    Object.assign(lateToolsRef, makeTools(['read_file']));

    await tool.execute({
      subagent_type: 'general',
      description: 'lazy test',
      prompt: 'check lazy loading',
    });
    expect(getToolsFn).toHaveBeenCalledOnce();
    expect(state.capturedTools).toHaveProperty('read_file');
  });
});

describe('Error handling', () => {
  it('should return error message when subagent.chat throws', async () => {
    state.chatFn.mockRejectedValue(new Error('LLM API timeout'));
    const tool = createTool();
    const result = await tool.execute({
      subagent_type: 'general',
      description: 'failing task',
      prompt: 'do something',
    });
    expect(result).toContain('Error');
    expect(result).toContain('LLM API timeout');
  });
});

describe('Cancellation', () => {
  it('stops the child agent when the parent turn is cancelled', async () => {
    let finish!: (text: string) => void;
    state.chatFn.mockImplementation(() => new Promise<string>((resolve) => (finish = resolve)));
    state.abortFn.mockImplementation(() => finish(''));
    const parent = new AbortController();

    const pending = createTool().execute(
      { subagent_type: 'explore', description: 'map auth', prompt: 'p' },
      { abortSignal: parent.signal },
    );
    parent.abort();
    await pending;

    expect(state.abortFn).toHaveBeenCalledTimes(1);
  });
});
