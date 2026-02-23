/**
 * Sprint 29 — SubagentTool tests.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ToolSet } from 'ai';
import { SubagentTool } from '../subagent.js';

// ── Hoisted shared state ──────────────────────────────────────────────────────
// vi.hoisted() runs before vi.mock() factories, making these values accessible
// inside the factory scope.

const state = vi.hoisted(() => ({
  capturedTools: {} as ToolSet,
  capturedContext: {} as any,
  chatFn: vi.fn<(prompt: string) => Promise<string>>().mockResolvedValue('Subagent result text.'),
}));

// ── Mocks ──────────────────────────────────────────────────────────────────────

vi.mock('../../core/logger.js', () => ({
  logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// Use a real function (not vi.fn().mockImplementation) so `new` works in ESM.
vi.mock('../../core/agent.js', () => {
  function MockAgentCoreV2(model: any, ctx: any, _skills: any, tools: ToolSet) {
    state.capturedContext = ctx;
    state.capturedTools = tools;
  }
  MockAgentCoreV2.prototype.chat = function (prompt: string) {
    return state.chatFn(prompt);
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

beforeEach(() => {
  vi.clearAllMocks();
  state.capturedTools = {};
  state.capturedContext = {};
  state.chatFn.mockResolvedValue('Subagent result text.');
});

// ── SubagentTool ──────────────────────────────────────────────────────────────

describe('SubagentTool', () => {
  it('has name "task_agent" and is safe', () => {
    const tool = new SubagentTool(mockModel, () => ({}));
    expect(tool.name).toBe('task_agent');
    expect(tool.isSafe).toBe(true);
  });

  it('returns the result of subAgent.chat(prompt)', async () => {
    const tool = new SubagentTool(mockModel, () => makeTools(['read_file']));
    const result = await tool.execute({
      description: 'read some files',
      prompt: 'Read all files in src/',
    });
    expect(result).toBe('Subagent result text.');
  });

  it('passes prompt directly to subAgent.chat', async () => {
    const promptText = 'Summarise all TypeScript interfaces in src/types/';
    const tool = new SubagentTool(mockModel, () => makeTools(['read_file', 'search_files']));
    await tool.execute({ description: 'analyse types', prompt: promptText });
    expect(state.chatFn).toHaveBeenCalledWith(promptText);
  });

  it('filters out task_agent from the subagent toolset to prevent recursion', async () => {
    const parentTools = makeTools(['read_file', 'task_agent', 'write_file']);
    const tool = new SubagentTool(mockModel, () => parentTools);
    await tool.execute({ description: 'test', prompt: 'do something' });
    expect(state.capturedTools).toHaveProperty('read_file');
    expect(state.capturedTools).toHaveProperty('write_file');
    expect(state.capturedTools).not.toHaveProperty('task_agent');
  });

  it('passes all non-task_agent tools through to the subagent', async () => {
    const parentTools = makeTools(['read_file', 'write_file', 'run_shell_command', 'task_agent']);
    const tool = new SubagentTool(mockModel, () => parentTools);
    await tool.execute({ description: 'multi-tool task', prompt: 'run tests' });
    expect(Object.keys(state.capturedTools)).toHaveLength(3);
    expect(state.capturedTools).not.toHaveProperty('task_agent');
  });

  it('works when parent toolset has no task_agent key', async () => {
    const parentTools = makeTools(['read_file', 'search_files']);
    const tool = new SubagentTool(mockModel, () => parentTools);
    await tool.execute({ description: 'safe', prompt: 'analyse' });
    expect(Object.keys(state.capturedTools)).toHaveLength(2);
  });

  it('uses a focused persona in the subagent context', async () => {
    const tool = new SubagentTool(mockModel, () => ({}));
    await tool.execute({ description: 'focus', prompt: 'do focused work' });
    expect(state.capturedContext.persona).toContain('Subagent');
    expect(state.capturedContext.persona).toContain('delegated task');
  });

  it('calls the lazy getter at execute() time, not at construction', async () => {
    const lateToolsRef: ToolSet = {};
    const getToolsFn = vi.fn(() => lateToolsRef);
    const tool = new SubagentTool(mockModel, getToolsFn);

    // Getter not called at construction time
    expect(getToolsFn).not.toHaveBeenCalled();

    // Populate ref after construction — simulates cli.ts Object.assign pattern
    Object.assign(lateToolsRef, makeTools(['read_file']));

    await tool.execute({ description: 'lazy test', prompt: 'check lazy loading' });
    expect(getToolsFn).toHaveBeenCalledOnce();
    expect(state.capturedTools).toHaveProperty('read_file');
  });
});
