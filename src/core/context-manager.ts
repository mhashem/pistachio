import * as fs from 'fs/promises';
import * as path from 'path';
import { ProjectContext, Skill } from '../types/agent.js';
import ignore from 'ignore';

export class ContextManager {
  private projectContext: ProjectContext = {};
  private skills: Skill[] = [];

  async loadContext(workspaceRoot: string): Promise<void> {
    const agentDirs = ['.agent', '.agents'];

    for (const dir of agentDirs) {
      const fullPath = path.join(workspaceRoot, dir);
      try {
        const stats = await fs.stat(fullPath);
        if (stats.isDirectory()) {
          await this.processAgentDir(fullPath);
        }
      } catch {
        // Directory doesn't exist, skip
      }
    }

    // Generate file tree after loading other context
    this.projectContext.fileTree = await this.getFileTree(workspaceRoot);
  }

  getProjectContext(): ProjectContext {
    return this.projectContext;
  }

  getSkills(): Skill[] {
    return this.skills;
  }

  private async getFileTree(dir: string): Promise<string> {
    const ig = ignore();
    ig.add(['node_modules', '.git', '.agent', 'dist', '.DS_Store']);

    try {
      const gitignoreContent = await fs.readFile(path.join(dir, '.gitignore'), 'utf-8');
      ig.add(gitignoreContent);
    } catch {
      // No .gitignore, that's fine
    }

    const buildTree = async (currentDir: string, prefix = ''): Promise<string> => {
      let result = '';
      const files = await fs.readdir(currentDir, { withFileTypes: true });
      const relativePath = path.relative(dir, currentDir);

      const filteredFiles = files.filter((f) => {
        const filePath = path.join(relativePath, f.name);
        return !ig.ignores(filePath) && !ig.ignores(filePath + '/');
      });

      for (let i = 0; i < filteredFiles.length; i++) {
        const file = filteredFiles[i];
        const isLast = i === filteredFiles.length - 1;
        const connector = isLast ? '└── ' : '├── ';

        result += `${prefix}${connector}${file.name}${file.isDirectory() ? '/' : ''}\n`;

        if (file.isDirectory()) {
          const newPrefix = prefix + (isLast ? '    ' : '│   ');
          result += await buildTree(path.join(currentDir, file.name), newPrefix);
        }
      }
      return result;
    };

    return await buildTree(dir);
  }

  private async processAgentDir(dirPath: string): Promise<void> {
    const files = await fs.readdir(dirPath);

    for (const file of files) {
      const filePath = path.join(dirPath, file);
      if (file === 'PROJECT.md' || file === 'PISTACHIO.md') {
        this.projectContext = await this.parseProjectMd(filePath);
      } else if (file === 'SKILLS.md') {
        const newSkills = await this.parseSkillsMd(filePath);
        this.skills.push(...newSkills);
      }
    }
  }

  private async parseProjectMd(filePath: string): Promise<ProjectContext> {
    const content = await fs.readFile(filePath, 'utf-8');
    // Simple parser for demonstration; could be more robust
    const context: ProjectContext = {};

    const lines = content.split('\n');
    let currentSection = '';

    for (const line of lines) {
      if (line.startsWith('# ')) {
        context.name = line.replace('# ', '').trim();
      } else if (line.startsWith('## ')) {
        currentSection = line.replace('## ', '').trim().toLowerCase();
      } else if (line.trim() && currentSection === 'description') {
        context.description = (context.description || '') + line.trim() + ' ';
      }
    }

    return context;
  }

  private async parseSkillsMd(filePath: string): Promise<Skill[]> {
    const content = await fs.readFile(filePath, 'utf-8');
    const skills: Skill[] = [];

    // Split by H2 headers (## Skill Name)
    const sections = content.split('\n## ');

    for (const section of sections.slice(1)) {
      const lines = section.split('\n');
      const name = lines[0]?.trim().replace(/^\[|\]$/g, '') || 'Unknown Skill';

      const fullSection = lines.join('\n');

      // Extract Description (content between ### Description and the next ### or end)
      let description = '';
      const descMatch = fullSection.match(/### Description\s+([\s\S]*?)(?=###|$)/i);
      if (descMatch) {
        description = descMatch[1].trim();
      }

      // Extract Instructions (content after ### Instructions)
      let instructions = '';
      const instMatch = fullSection.match(/### Instructions\s+([\s\S]*?)(?=###|$)/i);
      if (instMatch) {
        instructions = instMatch[1].trim();
      }

      // If no specific sections found, fallback to previous simple behavior
      if (!description && !instructions) {
        const instructionsIndex = lines.findIndex((l) => l.toLowerCase().includes('instructions'));
        if (instructionsIndex !== -1) {
          description = lines.slice(1, instructionsIndex).join(' ').trim();
          instructions = lines
            .slice(instructionsIndex + 1)
            .join('\n')
            .trim();
        } else {
          description = lines.slice(1).join('\n').trim();
        }
      }

      skills.push({
        name,
        description,
        instructions,
      });
    }

    return skills;
  }
}
