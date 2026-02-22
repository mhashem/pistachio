/**
 * SubagentTool — spawn a focused subagent to execute a delegated task.
 *
 * Modelled after the OpenCode CLI Task tool architecture:
 *   - Each invocation creates an isolated AgentCoreV2 instance (own context window)
 *   - Subagent receives a filtered toolset (task_agent removed to prevent recursion)
 *   - One-shot execution: parent calls chat() once, receives a single result string
 *   - Stateless: no multi-turn conversation between parent and subagent
 *
 * Circular dependency solution: cli.ts passes a lazy `() => ToolSet` getter.
 * The getter is called only at execute() time, after the full ToolSet is built.
 *
 * Sprint 29 (v0.8.3).
 */
import type { LanguageModel, ToolSet } from 'ai';
import type { Tool } from '../types/tools.js';
import { AgentCoreV2 } from '../core/agent.js';
import type { ProjectContext } from '../types/agent.js';
import { logger } from '../core/logger.js';

/** System persona injected into every subagent instance. */
const SUBAGENT_PERSONA =
  'You are **Pistachio Subagent**, a focused AI agent executing a single delegated task. ' +
  'Complete the task autonomously using your available tools. ' +
  'When done, return a concise but complete result that the parent agent can act on.';

export class SubagentTool implements Tool {
  name = 'task_agent';
  description =
    'Spawn a focused subagent to execute a self-contained task autonomously. ' +
    'The subagent runs in its own context window with its own tool calls. ' +
    'Use this to delegate independent research, analysis, or file operations ' +
    'that can run in parallel or would bloat the current context. ' +
    'The subagent cannot communicate back mid-task — it returns a single result.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      description: {
        type: 'string',
        description: '3-5 word summary of what the subagent will do.',
      },
      prompt: {
        type: 'string',
        description:
          'Complete autonomous task instructions. Include all context the subagent needs — ' +
          'it cannot ask follow-up questions.',
      },
    },
    required: ['description', 'prompt'],
  };

  constructor(
    private model: LanguageModel,
    /** Lazy getter — called at execute() time to access the fully-built ToolSet. */
    private getTools: () => ToolSet,
  ) {}

  async execute({
    description,
    prompt,
  }: {
    description: string;
    prompt: string;
  }): Promise<string> {
    // Build filtered toolset: exclude task_agent to prevent infinite recursion
    const parentTools = this.getTools();
    const subTools: ToolSet = {};
    for (const [key, val] of Object.entries(parentTools)) {
      if (key !== 'task_agent') subTools[key] = val;
    }

    const subContext: ProjectContext = { persona: SUBAGENT_PERSONA };

    logger.info(`SubagentTool: spawning subagent — "${description}" (${Object.keys(subTools).length} tools)`);

    const subAgent = new AgentCoreV2(
      this.model,
      subContext,
      [],    // no skills — subagents execute, not customise
      subTools,
      { maxSteps: 10 },
    );

    const result = await subAgent.chat(prompt);

    logger.info(`SubagentTool: subagent "${description}" done — ${result.length} chars returned`);

    return result;
  }
}
