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

  describe('Conciseness', () => {
    it('enforces concise output rules', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('fewer than 4 lines');
      expect(prompt).toContain('No preamble');
      expect(prompt).toContain('Minimize output tokens');
    });
  });

  describe('Task Protocol', () => {
    it('includes mandatory complexity assessment', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('Step 1 — Assess');
      expect(prompt).toContain('Step 2 — Route');
      expect(prompt).toContain('Step 3 — Phased Implementation');
      expect(prompt).toContain('plan_enter');
    });
  });

  describe('Mandatory Rules', () => {
    it('includes reading rules', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('NEVER guess file contents');
      expect(prompt).toContain('NEVER edit a file you have not read');
      expect(prompt).toContain('search_files');
    });

    it('includes anti-over-engineering rules', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('SMALLEST change');
      expect(prompt).toContain('Do NOT add features');
      expect(prompt).toContain('premature abstraction');
    });

    it('includes commit discipline when git context present', () => {
      const context: ProjectContext = { gitContext: 'Branch: main' };
      const prompt = builder.buildSystemPrompt(context, noSkills);
      expect(prompt).toContain('NEVER commit unless the user explicitly asks');
      expect(prompt).toContain('NEVER push unless the user explicitly asks');
      expect(prompt).toContain('git push --force');
    });

    it('omits git rules when no git context (G3)', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).not.toContain('NEVER commit unless');
      expect(prompt).not.toContain('git push --force');
    });

    it('includes verification rules', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('Run type checker');
      expect(prompt).toContain('Fix every failure');
    });
  });

  describe('Tool Usage', () => {
    it('includes tool usage guidelines', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('edit_file');
      expect(prompt).toContain('search_files');
      expect(prompt).toContain('write_file');
      expect(prompt).toContain('todo_write');
    });
  });

  describe('Safety', () => {
    it('includes HITL rules', () => {
      const prompt = builder.buildSystemPrompt(emptyContext, noSkills);
      expect(prompt).toContain('NEVER bypass HITL');
      expect(prompt).toContain('do NOT retry');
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

  describe('G12 — Provider-specific sections', () => {
    it('includes provider hints for anthropic', () => {
      const context: ProjectContext = { providerId: 'anthropic' };
      const prompt = builder.buildSystemPrompt(context, noSkills);
      expect(prompt).toContain('Provider Notes');
      expect(prompt).toContain('Extended thinking');
    });

    it('omits provider hints for unknown providers', () => {
      const context: ProjectContext = { providerId: 'unknown' };
      const prompt = builder.buildSystemPrompt(context, noSkills);
      expect(prompt).not.toContain('Provider Notes');
    });
  });

  describe('G13 — Split prompt', () => {
    it('splits into stable and dynamic parts', () => {
      const context: ProjectContext = { name: 'TestProject', gitContext: 'Branch: main' };
      const { stable, dynamic } = builder.buildSplitPrompt(context, noSkills);
      expect(stable).toContain('Task Protocol');
      expect(stable).toContain('Mandatory Rules');
      expect(dynamic).toContain('Project Context');
      expect(dynamic).toContain('Git Context');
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
