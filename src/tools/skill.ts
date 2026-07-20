import type { Tool } from '../types/tools.js';
import type { Skill } from '../types/agent.js';

/**
 * LLM tool: invoke a registered skill by name.
 * Returns the skill's instructions for the model to follow.
 */
export class InvokeSkillTool implements Tool {
  name = 'invoke_skill';
  description =
    'Invoke a registered skill by name. Returns the skill instructions for you to follow.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      skill: { type: 'string', description: 'Skill name (e.g. "commit", "review-pr").' },
      args: { type: 'string', description: 'Optional arguments to pass to the skill.' },
    },
    required: ['skill'],
  };

  constructor(private skillsRef: { current: Skill[] }) {}

  async execute(args: { skill: string; args?: string }): Promise<string> {
    const found = this.skillsRef.current.find(
      (s) => s.name === args.skill || s.name.endsWith(`:${args.skill}`),
    );

    if (!found) {
      const available = this.skillsRef.current.map((s) => s.name).join(', ');
      return `Skill "${args.skill}" not found. Available: ${available || '(none)'}`;
    }

    return `[Skill: ${found.name}]\n\n${found.instructions}${args.args ? `\n\nArguments: ${args.args}` : ''}`;
  }
}
