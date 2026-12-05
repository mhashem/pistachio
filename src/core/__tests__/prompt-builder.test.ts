import { describe, it, expect } from 'vitest';
import { PromptBuilder } from '../prompt-builder.js';
import type { ProjectContext, Skill } from '../../types/agent.js';

describe('PromptBuilder', () => {
  const builder = new PromptBuilder();
  const emptyContext: ProjectContext = {};
  const noSkills: Skill[] = [];

  it('includes core persona', () => {
    const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
    expect(prompt).toContain('You are **Pistachio**, an AI coding agent CLI');
    expect(prompt).toContain('Lazy & Efficient');
  });

  it('includes basic rules', () => {
    const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
    expect(prompt).toContain('NEVER edit a file you have not read');
    expect(prompt).toContain('SMALLEST change');
    expect(prompt).toContain('Run type checker');
  });

  it('includes git rules conditionally', () => {
    const promptNoGit = builder.buildSystemPrompt(emptyContext, noSkills);
    expect(promptNoGit).not.toContain('git push --force');

    const promptWithGit = builder.buildSystemPrompt({ gitContext: 'Branch: main' }, noSkills);
    expect(promptWithGit).toContain('git push --force');
  });

  it('includes project context conditionally', () => {
    const promptNoContext = builder.buildSystemPrompt(emptyContext, noSkills);
    expect(promptNoContext).not.toContain('Project Context');

    const promptWithContext = builder.buildSystemPrompt({ name: 'TestApp' }, noSkills);
    expect(promptWithContext).toContain('## Project Context');
    expect(promptWithContext).toContain('TestApp');
  });

  it('includes memory conditionally', () => {
    const promptWithMem = builder.buildSystemPrompt({ memory: 'We use tabs.' }, noSkills);
    expect(promptWithMem).toContain('## Project Memory');
    expect(promptWithMem).toContain('We use tabs.');
  });

  it('lists skills by name and description; invoke_skill returns the instructions', () => {
    const prompt = builder.buildSystemPrompt(emptyContext, [
      { name: 'TestSkill', description: 'desc', instructions: 'long instructions' },
    ]);
    expect(prompt).toContain('## Available Skills');
    expect(prompt).toContain('- **TestSkill**: desc');
    expect(prompt).toContain('invoke_skill');
    expect(prompt).not.toContain('long instructions');
  });

  it('states the working directory, platform and date', () => {
    const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
    expect(prompt).toContain(`- Working directory: ${process.cwd()}`);
    expect(prompt).toContain(`- Platform: ${process.platform}`);
    expect(prompt).toMatch(/- Date: \d{4}-\d{2}-\d{2}/);
  });
});
