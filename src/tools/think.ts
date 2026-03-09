/**
 * ThinkTool — No-op scratchpad tool for explicit LLM reasoning.
 *
 * Provides a structured way for the model to "think out loud" about
 * complex problems without taking any action. The thought is acknowledged
 * but not persisted or displayed — it exists only in the model's context.
 */
import type { Tool } from '../types/tools.js';

export class ThinkTool implements Tool {
  name = 'think';
  description =
    'Use this tool to think through a problem step-by-step before acting. ' +
    'Record your reasoning, analysis, or plan in the thought parameter. ' +
    'This tool takes no action — it is a scratchpad for structured thinking.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      thought: {
        type: 'string',
        description:
          'Your step-by-step reasoning, analysis, or plan. Be thorough and explicit.',
      },
    },
    required: ['thought'],
  };

  async execute({ thought }: { thought: string }): Promise<string> {
    return `Thought acknowledged (${thought.length} chars). Continue with your next action.`;
  }
}
