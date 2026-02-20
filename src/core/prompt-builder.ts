import { ProjectContext, Skill } from '../types/agent.js';

export class PromptBuilder {
  buildSystemPrompt(context: ProjectContext, skills: Skill[]): string {
    let prompt = '';

    if (context.persona) {
      prompt += `${context.persona}\n\n`;
    } else {
      prompt += `You are an AI Code Agent. Your goal is to assist the developer in their workspace.\n\n`;
    }

    if (context.instructions) {
      prompt += `### Custom Instructions\n${context.instructions}\n\n`;
    }

    if (context.name || context.description || context.fileTree) {
      prompt += `### Project Context\n`;
      if (context.name) prompt += `**Project:** ${context.name}\n`;
      if (context.description) prompt += `**Description:** ${context.description}\n`;
      if (context.fileTree) {
        prompt += `\n**Directory Structure:**\n\`\`\`\n${context.fileTree}\`\`\`\n`;
      }
      if (context.repoMap) {
        prompt += `\n**Repository Map (Signatures):**\n\`\`\`\n${context.repoMap}\`\`\`\n`;
      }
      prompt += `\n`;
    }

    if (skills.length > 0) {
      prompt += `### Available Skills\n`;
      prompt += `When a user's request matches one of these skills, follow its instructions strictly.\n\n`;

      for (const skill of skills) {
        prompt += `#### Skill: ${skill.name}\n`;
        prompt += `**Description:** ${skill.description}\n`;
        prompt += `**Instructions:**\n${skill.instructions}\n\n`;
      }
    }

    prompt += `### General Guidelines\n`;
    prompt += `1. Be concise and direct.\n`;
    prompt += `2. Use the provided tools to interact with the workspace.\n`;
    prompt += `3. Always verify assumptions by reading files.\n`;
    prompt += `4. If a task is complex, break it down into steps.\n`;

    return prompt;
  }
}
