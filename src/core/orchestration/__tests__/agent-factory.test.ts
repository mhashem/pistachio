import { describe, it, expect, vi } from 'vitest';
import type { ToolSet } from 'ai';
import { jsonSchema, tool } from 'ai';
import { filterToolSet, createPipelineAgent } from '../agent-factory.js';
import { BUILD_PROFILE, PLAN_PROFILE } from '../../agent-profiles.js';
import { REVIEWER_PROFILE, PLANNER_DEFINITION, IMPLEMENTER_DEFINITION } from '../profiles.js';
import type { OrchestratorConfig } from '../types.js';
import type { LanguageModel } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';

vi.mock('../../logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function makeTool(name: string) {
  return tool({
    description: `Test tool: ${name}`,
    inputSchema: jsonSchema({ type: 'object', properties: {} }) as any,
    execute: async () => 'ok',
  });
}

function makeToolSet(): ToolSet {
  return {
    read_file: makeTool('read_file'),
    write_file: makeTool('write_file'),
    list_directory: makeTool('list_directory'),
    search_files: makeTool('search_files'),
    run_shell_command: makeTool('run_shell_command'),
    task_agent: makeTool('task_agent'),
    invalid: makeTool('invalid'),
    delete_file: makeTool('delete_file'),
  };
}

function makeModel(): LanguageModel {
  return new MockLanguageModelV3({
    doGenerate: async () =>
      ({
        content: [{ type: 'text', text: 'test response' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: { inputTokens: 10, outputTokens: 5 },
        warnings: [],
      }) as any,
  }) as LanguageModel;
}

describe('filterToolSet', () => {
  it('always excludes task_agent', () => {
    const tools = makeToolSet();
    const filtered = filterToolSet(tools, BUILD_PROFILE);
    expect(filtered).not.toHaveProperty('task_agent');
  });

  it('always includes invalid fallback', () => {
    const tools = makeToolSet();
    const filtered = filterToolSet(tools, PLAN_PROFILE);
    expect(filtered).toHaveProperty('invalid');
  });

  it('filters for PLAN_PROFILE — read-only tools allowed', () => {
    const tools = makeToolSet();
    const filtered = filterToolSet(tools, PLAN_PROFILE);
    expect(filtered).toHaveProperty('read_file');
    expect(filtered).toHaveProperty('list_directory');
    expect(filtered).toHaveProperty('search_files');
    // write_file is allowed in PLAN_PROFILE (for plan files)
    expect(filtered).toHaveProperty('write_file');
    // delete_file should be denied
    expect(filtered).not.toHaveProperty('delete_file');
  });

  it('filters for REVIEWER_PROFILE — read + shell allowed', () => {
    const tools = makeToolSet();
    const filtered = filterToolSet(tools, REVIEWER_PROFILE);
    expect(filtered).toHaveProperty('read_file');
    expect(filtered).toHaveProperty('run_shell_command');
    expect(filtered).toHaveProperty('search_files');
    // write_file should be denied for reviewer
    expect(filtered).not.toHaveProperty('write_file');
    // delete_file should be denied
    expect(filtered).not.toHaveProperty('delete_file');
  });

  it('filters for BUILD_PROFILE — all tools allowed except task_agent', () => {
    const tools = makeToolSet();
    const filtered = filterToolSet(tools, BUILD_PROFILE);
    expect(filtered).toHaveProperty('read_file');
    expect(filtered).toHaveProperty('write_file');
    expect(filtered).toHaveProperty('run_shell_command');
    expect(filtered).toHaveProperty('delete_file');
    expect(filtered).not.toHaveProperty('task_agent');
  });
});

describe('createPipelineAgent', () => {
  it('creates an AgentCoreV2 with correct profile', () => {
    const config: OrchestratorConfig = {
      model: makeModel(),
      context: {},
      skills: [],
      tools: makeToolSet(),
    };

    const agent = createPipelineAgent(PLANNER_DEFINITION, config, 'test-suffix');
    expect(agent).toBeDefined();
    expect(agent.profile).toBe(PLAN_PROFILE);
  });

  it('creates an AgentCoreV2 for implementer with build profile', () => {
    const config: OrchestratorConfig = {
      model: makeModel(),
      context: {},
      skills: [],
      tools: makeToolSet(),
    };

    const agent = createPipelineAgent(IMPLEMENTER_DEFINITION, config, 'test-suffix');
    expect(agent).toBeDefined();
    expect(agent.profile).toBe(BUILD_PROFILE);
  });

  it('creates child session when sessionStore is provided', () => {
    const mockCreate = vi.fn();
    const config: OrchestratorConfig = {
      model: makeModel(),
      context: {},
      skills: [],
      tools: makeToolSet(),
      sessionStore: { create: mockCreate } as any,
      parentSessionId: 'parent-123',
    };

    createPipelineAgent(PLANNER_DEFINITION, config, 'test-suffix');
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        agentName: 'plan',
        parentId: 'parent-123',
      }),
    );
  });
});
