import { describe, expect, it } from 'vitest';
import { InvokeSkillTool } from '../skill.js';
import type { Skill } from '../../types/agent.js';

describe('InvokeSkillTool', () => {
  const skills: Skill[] = [
    {
      name: 'commit',
      description: 'Git commit',
      instructions: 'Create a git commit with changes.',
    },
    {
      name: 'my-plugin:review-pr',
      description: 'Review PR',
      instructions: 'Review the pull request carefully.',
    },
  ];

  const skillsRef = { current: skills };

  it('finds skill by exact name', async () => {
    const tool = new InvokeSkillTool(skillsRef);
    const result = await tool.execute({ skill: 'commit' });
    expect(result).toContain('[Skill: commit]');
    expect(result).toContain('Create a git commit with changes.');
  });

  it('finds skill by suffix (short name)', async () => {
    const tool = new InvokeSkillTool(skillsRef);
    const result = await tool.execute({ skill: 'review-pr' });
    expect(result).toContain('[Skill: my-plugin:review-pr]');
    expect(result).toContain('Review the pull request carefully.');
  });

  it('includes arguments when provided', async () => {
    const tool = new InvokeSkillTool(skillsRef);
    const result = await tool.execute({ skill: 'commit', args: '-m "Fix bug"' });
    expect(result).toContain('Arguments: -m "Fix bug"');
  });

  it('returns error for unknown skill', async () => {
    const tool = new InvokeSkillTool(skillsRef);
    const result = await tool.execute({ skill: 'unknown' });
    expect(result).toContain('not found');
    expect(result).toContain('commit');
  });

  it('handles empty skills list', async () => {
    const tool = new InvokeSkillTool({ current: [] });
    const result = await tool.execute({ skill: 'anything' });
    expect(result).toContain('not found');
    expect(result).toContain('(none)');
  });

  it('is marked as safe', () => {
    const tool = new InvokeSkillTool(skillsRef);
    expect(tool.isSafe).toBe(true);
  });
});
