import { describe, it, expect } from 'vitest';
import { PromptBuilder } from '../prompt-builder.js';
import type { ProjectContext, Skill } from '../../types/agent.js';

describe('PromptBuilder', () => {
  const builder = new PromptBuilder();
  const emptyContext: ProjectContext = {};
  const noSkills: Skill[] = [];

  describe('Section A — Identity & Role', () => {
    it('includes coding agent declaration', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('coding agent');
    });

    it('uses custom persona when provided', () => {
      const context: ProjectContext = { persona: 'You are Foobar, an elite agent.' };
      const prompt = builder.buildSystemPrompt(context, noSkills);
      expect(prompt).toContain('You are Foobar');
    });

    it('falls back to default persona when none provided', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('Pistachio');
    });
  });

  describe('Section B — The Agentic Loop', () => {
    it('includes the four loop phases', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('Phase 1');
      expect(prompt).toContain('Phase 2');
      expect(prompt).toContain('Phase 3');
      expect(prompt).toContain('Phase 4');
    });

    it('uses NEVER for file-content guessing', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('NEVER guess file contents');
    });

    it('requires stating a plan before writing', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('State your plan');
    });

    it('enforces narration before each tool call', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('ONE sentence explaining what you will do');
    });
  });

  describe('Section C — Tool Selection Guide', () => {
    it('includes tool selection table', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('Tool Selection Guide');
      expect(prompt).toContain('search_files');
      expect(prompt).toContain('read_file');
      expect(prompt).toContain('edit_file');
      expect(prompt).toContain('write_file');
    });
  });

  describe('Section D — Verification Mandate', () => {
    it('includes VERY IMPORTANT typecheck mandate', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('VERY IMPORTANT');
      expect(prompt).toContain('typecheck');
    });

    it('requires tests to pass', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('npm test');
    });
  });

  describe('Section E — Task-Type Workflows', () => {
    it('includes all five workflow types', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('Bug Fix');
      expect(prompt).toContain('New Feature');
      expect(prompt).toContain('Refactor');
      expect(prompt).toContain('Explain');
      expect(prompt).toContain('Design');
    });
  });

  describe('Section F — Project Context', () => {
    it('includes project name and description when provided', () => {
      const context: ProjectContext = {
        name: 'MyApp',
        description: 'A great app.',
      };
      const prompt = builder.buildSystemPrompt(context, noSkills);
      expect(prompt).toContain('MyApp');
      expect(prompt).toContain('A great app.');
    });

    it('includes file tree when provided', () => {
      const context: ProjectContext = { fileTree: 'src/\n  index.ts\n' };
      const prompt = builder.buildSystemPrompt(context, noSkills);
      expect(prompt).toContain('Directory Structure');
      expect(prompt).toContain('index.ts');
    });

    it('includes repo map when provided', () => {
      const context: ProjectContext = { repoMap: 'function foo(): void' };
      const prompt = builder.buildSystemPrompt(context, noSkills);
      expect(prompt).toContain('Repository Map');
      expect(prompt).toContain('function foo');
    });

    it('omits project section when no context fields are set', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).not.toContain('Project Context');
    });
  });

  describe('Section G — Git Context', () => {
    it('includes git context when provided', () => {
      const context: ProjectContext = { gitContext: 'Branch: main\nStatus: clean' };
      const prompt = builder.buildSystemPrompt(context, noSkills);
      expect(prompt).toContain('Git Context');
      expect(prompt).toContain('Branch: main');
    });

    it('omits git section when not provided', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).not.toContain('Git Context');
    });
  });

  describe('Section H — Custom Instructions', () => {
    it('includes custom instructions when provided', () => {
      const context: ProjectContext = { instructions: 'Always use tabs.' };
      const prompt = builder.buildSystemPrompt(context, noSkills);
      expect(prompt).toContain('Custom Instructions');
      expect(prompt).toContain('Always use tabs.');
    });
  });

  describe('Section I — Skills', () => {
    it('includes skills section when skills are provided', () => {
      const skills: Skill[] = [
        {
          name: 'MySkill',
          description: 'Does something.',
          instructions: 'Follow these steps.',
        },
      ];
      const prompt = builder.buildSystemPrompt(emptyContext, skills);
      expect(prompt).toContain('Available Skills');
      expect(prompt).toContain('MySkill');
      expect(prompt).toContain('Does something.');
      expect(prompt).toContain('Follow these steps.');
    });

    it('omits skills section when no skills provided', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).not.toContain('Available Skills');
    });
  });
});
