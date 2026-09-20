import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import type { ProjectContext, Skill } from './context-manager.js';
import type { AgentProfile } from './agent-profiles.js';
import { config } from './config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class PromptBuilder {
  private template: string;

  constructor() {
    const templatePath = path.join(__dirname, 'templates', 'system-prompt.md');
    try {
      this.template = fs.readFileSync(templatePath, 'utf-8');
    } catch (e) {
      // Fallback in case building/packaging missed the file
      this.template = 'You are a coding agent.\n{{PROFILE_EXTENSION}}\n{{GIT_RULES}}\n{{MEMORY_USAGE}}';
    }
  }

  buildSystemPrompt(
    context: ProjectContext,
    skills: Skill[] = [],
    profile?: AgentProfile,
  ): string {
    let prompt = this.template;

    // Apply template substitutions
    const gitRules = context.gitContext ? 
`### Git & Deployment
- NEVER commit unless the user explicitly asks.
- NEVER push unless the user explicitly asks.
- NEVER run \`git push --force\`, \`git reset --hard\`, or \`git clean -f\` without explicit instruction.
- Prefer specific file staging over \`git add -A\` or \`git add .\`` : '';
    
    const memoryUsage = config.get('autoMemory')?.enabled !== false ? 
'\n**Memory:** Use `memory_write` to save project-specific discoveries (build commands, patterns, fixes). Use `memory_read` to check notes from previous sessions.' : '';

    prompt = prompt
      .replace('{{GIT_RULES}}', gitRules)
      .replace('{{PROFILE_EXTENSION}}', profile?.systemPromptExtension || '')
      .replace('{{MEMORY_USAGE}}', memoryUsage);

    const parts = [prompt];

    // Dynamic Context Sections
    if (context.name || context.description || context.fileTree || context.repoMap) {
      const ctxParts: string[] = ['\n## Project Context'];
      if (context.name) ctxParts.push(`**Project:** ${context.name}`);
      if (context.description) ctxParts.push(`**Description:** ${context.description}`);
      if (context.fileTree) ctxParts.push(`\n**Directory Structure:**\n\`\`\`\n${context.fileTree}\`\`\``);
      if (context.repoMap) ctxParts.push(`\n**Repository Map (Signatures):**\n\`\`\`\n${context.repoMap}\`\`\``);
      parts.push(ctxParts.join('\n'));
    }

    if (context.memory) {
      parts.push(`\n## Project Memory\nThe following notes were saved by you in previous sessions. Trust them as ground truth for this project.\n\n${context.memory}`);
    }

    if (context.gitContext) {
      parts.push(`\n## Git Context\n${context.gitContext}`);
    }

    if (context.instructions) {
      parts.push(`\n## Custom Instructions\n${context.instructions}`);
    }

    if (context.providerId) {
      const providerHints = this.getProviderHints(context.providerId);
      if (providerHints) {
        parts.push(`\n## Provider Notes\n${providerHints}`);
      }
    }

    if (skills.length > 0) {
      const skillParts: string[] = [
        '\n## Available Skills',
        'When a user request matches one of these skills, follow its instructions exactly.\n',
      ];
      for (const skill of skills) {
        skillParts.push(`### Skill: ${skill.name}`);
        skillParts.push(`**Description:** ${skill.description}`);
        skillParts.push(`**Instructions:**\n${skill.instructions}\n`);
      }
      parts.push(skillParts.join('\n'));
    }

    return parts.join('\n');
  }

  buildSplitPrompt(
    context: ProjectContext,
    skills: Skill[],
    profile?: AgentProfile,
  ): { stable: string; dynamic: string } {
    const full = this.buildSystemPrompt(context, skills, profile);
    const dynamicMarkers = [
      '## Project Context',
      '## Project Memory',
      '## Git Context',
      '## Custom Instructions',
      '## Provider Notes',
      '## Available Skills',
    ];
    let splitIdx = full.length;
    for (const marker of dynamicMarkers) {
      const idx = full.indexOf(marker);
      if (idx !== -1 && idx < splitIdx) splitIdx = idx;
    }
    return {
      stable: full.slice(0, splitIdx).trimEnd(),
      dynamic: full.slice(splitIdx).trim(),
    };
  }

  private getProviderHints(providerId: string): string | null {
    switch (providerId) {
      case 'anthropic':
        return '- Extended thinking is available. Use it for complex reasoning.\n- Prefer structured tool use over free-form JSON in responses.';
      case 'openai':
        return '- Do NOT reference "extended thinking" or "artifacts" — not supported.\n- Use function calling for structured outputs.';
      case 'google':
        return '- Do NOT reference "extended thinking" — not supported.\n- Grounding and code execution are available.';
      default:
        return null;
    }
  }
}
