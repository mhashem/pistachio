import * as fs from 'fs/promises';
import * as path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { ProjectContext, Skill } from '../types/agent.js';
import ignore from 'ignore';
import { CodebaseIndexer } from './indexer/index.js';
import type { SemanticIndex } from './indexer/semantic-index.js';
import { logger } from './logger.js';

const execAsync = promisify(exec);

export class ContextManager {
  private projectContext: ProjectContext = {};
  private skills: Skill[] = [];
  private indexer = new CodebaseIndexer();
  private workspaceFiles: string[] = [];
  private workspaceRoot: string = '';
  private semanticIndex: SemanticIndex | null = null;
  /** Tracks file mtimes at last scan — used by diffWorkspaceFiles(). */
  private fileMtimes = new Map<string, number>();

  /**
   * S7/P3.15: Load a shallow repo map (depth 1) initially.
   * Only lists root directories with file counts, not full content.
   * Use expandRepoMap() for on-demand deep loading of specific paths.
   */
  async loadShallowRepoMap(workspaceRoot: string): Promise<string> {
    const ig = ignore();
    ig.add(['node_modules', '.git', '.agent', 'dist', '.DS_Store']);

    try {
      const gitignoreContent = await fs.readFile(path.join(workspaceRoot, '.gitignore'), 'utf-8');
      ig.add(gitignoreContent);
    } catch {
      // No .gitignore
    }

    const entries = await fs.readdir(workspaceRoot, { withFileTypes: true });
    const lines: string[] = [];

    for (const entry of entries) {
      if (ig.ignores(entry.name) || ig.ignores(entry.name + '/')) continue;

      if (entry.isDirectory()) {
        try {
          const subEntries = await fs.readdir(path.join(workspaceRoot, entry.name));
          const fileCount = subEntries.length;
          lines.push(`📁 ${entry.name}/ (${fileCount} items)`);
        } catch {
          lines.push(`📁 ${entry.name}/`);
        }
      } else {
        lines.push(`📄 ${entry.name}`);
      }
    }

    return lines.join('\n');
  }

  /**
   * S7/P3.15: Deep-load repo map for a specific subdirectory.
   * Returns the indexer output for files under the given path.
   */
  async expandRepoMap(subPath: string): Promise<string> {
    if (!this.workspaceRoot) return '';
    const fullPath = path.join(this.workspaceRoot, subPath);

    try {
      const stats = await fs.stat(fullPath);
      if (!stats.isDirectory()) return '';
    } catch {
      return '';
    }

    // Get files under this path
    const subFiles = this.workspaceFiles.filter((f) => f.startsWith(subPath));
    if (subFiles.length === 0) return '';

    return this.indexer.index(this.workspaceRoot, subFiles);
  }

  async loadContext(workspaceRoot: string): Promise<void> {
    this.workspaceRoot = workspaceRoot;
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

    // Load instruction hierarchy (global → project root → .agent)
    const hierarchyInstructions = await this.loadInstructionHierarchy(workspaceRoot);
    if (hierarchyInstructions) {
      // Merge with any existing instructions (from INSTRUCTIONS.md / PROMPT.md)
      this.projectContext.instructions = this.projectContext.instructions
        ? `${hierarchyInstructions}\n\n${this.projectContext.instructions}`
        : hierarchyInstructions;
    }

    // Generate file tree after loading other context
    const { tree, files } = await this.getFileTreeAndList(workspaceRoot);
    this.projectContext.fileTree = tree;
    this.workspaceFiles = files;

    // Generate Repo Map
    const rawRepoMap = await this.indexer.index(workspaceRoot, files);
    this.projectContext.repoMap =
      rawRepoMap.length > 20000 ? rawRepoMap.slice(0, 20000) + '\n... (truncated)' : rawRepoMap;

    // Inject git context (non-fatal — gracefully absent for non-git workspaces)
    this.projectContext.gitContext = await this.loadGitContext(workspaceRoot);

    // Load persistent project memory (non-fatal — absent on first run)
    this.projectContext.memory = await this.loadMemory(workspaceRoot);
  }

  getProjectContext(): ProjectContext {
    return this.projectContext;
  }

  getSkills(): Skill[] {
    return this.skills;
  }

  getIndexer(): CodebaseIndexer {
    return this.indexer;
  }

  getWorkspaceFiles(): string[] {
    return this.workspaceFiles;
  }

  getSemanticIndex(): SemanticIndex | null {
    return this.semanticIndex;
  }

  setSemanticIndex(index: SemanticIndex): void {
    this.semanticIndex = index;
  }

  /**
   * Phase 4: Detect files changed since the last scan.
   * Compares mtimes to find externally-modified files (e.g., user edits during pause).
   */
  async diffWorkspaceFiles(): Promise<string[]> {
    if (!this.workspaceRoot) return [];
    const changed: string[] = [];

    for (const file of this.workspaceFiles) {
      try {
        const stat = await fs.stat(path.join(this.workspaceRoot, file));
        const prevMtime = this.fileMtimes.get(file);
        const currentMtime = stat.mtimeMs;

        if (prevMtime !== undefined && currentMtime > prevMtime) {
          changed.push(file);
        }
        this.fileMtimes.set(file, currentMtime);
      } catch {
        // File deleted or unreadable
      }
    }

    return changed;
  }

  /**
   * Snapshot current file mtimes (call before a pause to establish baseline).
   */
  async snapshotMtimes(): Promise<void> {
    if (!this.workspaceRoot) return;
    for (const file of this.workspaceFiles) {
      try {
        const stat = await fs.stat(path.join(this.workspaceRoot, file));
        this.fileMtimes.set(file, stat.mtimeMs);
      } catch {
        // Skip
      }
    }
  }

  private async getFileTreeAndList(dir: string): Promise<{ tree: string; files: string[] }> {
    const ig = ignore();
    ig.add(['node_modules', '.git', '.agent', 'dist', '.DS_Store']);

    try {
      const gitignoreContent = await fs.readFile(path.join(dir, '.gitignore'), 'utf-8');
      ig.add(gitignoreContent);
    } catch {
      // No .gitignore, that's fine
    }

    const allFiles: string[] = [];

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
        const relPath = path.join(relativePath, file.name);

        result += `${prefix}${connector}${file.name}${file.isDirectory() ? '/' : ''}\n`;

        if (file.isDirectory()) {
          const newPrefix = prefix + (isLast ? '    ' : '│   ');
          result += await buildTree(path.join(currentDir, file.name), newPrefix);
        } else {
          allFiles.push(relPath);
        }
      }
      return result;
    };

    const tree = await buildTree(dir);
    const cappedTree = tree.length > 10000 ? tree.slice(0, 10000) + '\n... (truncated)' : tree;
    return { tree: cappedTree, files: allFiles };
  }

  private async loadGitContext(workspaceRoot: string): Promise<string | undefined> {
    const run = async (cmd: string): Promise<string> => {
      const { stdout } = await execAsync(cmd, { cwd: workspaceRoot });
      return stdout.trim();
    };

    try {
      const [branch, status, log] = await Promise.all([
        run('git rev-parse --abbrev-ref HEAD'),
        run('git status --short'),
        run('git log --oneline -5'),
      ]);

      const lines: string[] = [`Branch: ${branch}`];
      if (status) {
        lines.push(`Status:\n${status}`);
      } else {
        lines.push('Status: clean');
      }
      if (log) {
        lines.push(`Recent commits:\n${log}`);
      }

      return lines.join('\n');
    } catch {
      // Not a git repo or git not available — silently skip
      return undefined;
    }
  }

  private async loadMemory(workspaceRoot: string): Promise<string | undefined> {
    const memPath = path.join(workspaceRoot, '.agent', 'memory.md');
    try {
      const content = await fs.readFile(memPath, 'utf-8');
      return content.trim() || undefined;
    } catch {
      return undefined;
    }
  }

  private async processAgentDir(dirPath: string): Promise<void> {
    const files = await fs.readdir(dirPath);

    for (const file of files) {
      const filePath = path.join(dirPath, file);
      if (file === 'PROJECT.md') {
        const projectContext = await this.parseProjectMd(filePath);
        this.projectContext = { ...this.projectContext, ...projectContext };
      } else if (file === 'SKILLS.md') {
        const newSkills = await this.parseSkillsMd(filePath);
        this.skills.push(...newSkills);
      } else if (file === 'AGENT_PERSONA.md') {
        this.projectContext.persona = await fs.readFile(filePath, 'utf-8');
      } else if (file === 'INSTRUCTIONS.md' || file === 'PROMPT.md') {
        this.projectContext.instructions = await fs.readFile(filePath, 'utf-8');
      }
    }
  }

  private async loadInstructionHierarchy(workspaceRoot: string): Promise<string | undefined> {
    const sections: string[] = [];

    // 1. Global instructions
    const globalPath = path.join(
      process.env.HOME || '~',
      '.config',
      'pistachio',
      'PISTACHIO.md',
    );
    const globalContent = await this.loadInstructionFile(globalPath, 0);
    if (globalContent) sections.push(`# Global Instructions\n${globalContent}`);

    // 2. Parent directory instructions (monorepo support)
    // Walk from parent of workspaceRoot upward, stop at git root or fs root (max 10 levels)
    // Resolve symlinks so gitRoot and walk paths use the same canonical form (macOS /var → /private/var)
    let gitRoot: string | undefined;
    let resolvedWorkspaceRoot: string;
    try {
      resolvedWorkspaceRoot = await fs.realpath(workspaceRoot);
    } catch {
      resolvedWorkspaceRoot = workspaceRoot;
    }
    try {
      const { stdout } = await execAsync('git rev-parse --show-toplevel', { cwd: workspaceRoot });
      gitRoot = stdout.trim();
    } catch {
      // Not a git repo
    }

    const parentInstructions: Array<{ dir: string; content: string }> = [];
    let currentDir = path.dirname(resolvedWorkspaceRoot);
    for (let i = 0; i < 10; i++) {
      // Stop at filesystem root
      if (currentDir === path.dirname(currentDir)) break;
      // Stop above git root (don't walk outside the repo)
      if (gitRoot && !currentDir.startsWith(gitRoot)) break;

      const parentPistachio = path.join(currentDir, 'PISTACHIO.md');
      const parentContent = await this.loadInstructionFile(parentPistachio, 0);
      if (parentContent) {
        parentInstructions.push({ dir: currentDir, content: parentContent });
      }
      currentDir = path.dirname(currentDir);
    }

    // Order root→leaf (reverse since we walked leaf→root)
    parentInstructions.reverse();
    for (const pi of parentInstructions) {
      const relDir = path.relative(gitRoot ?? '/', pi.dir);
      sections.push(`# Parent Instructions (${relDir || 'root'})\n${pi.content}`);
    }

    // 3. Project root PISTACHIO.md
    const projectPath = path.join(workspaceRoot, 'PISTACHIO.md');
    const projectContent = await this.loadInstructionFile(projectPath, 0);
    if (projectContent) sections.push(`# Project Instructions\n${projectContent}`);

    // 4. .agent/PISTACHIO.md
    const agentPath = path.join(workspaceRoot, '.agent', 'PISTACHIO.md');
    const agentContent = await this.loadInstructionFile(agentPath, 0);
    if (agentContent) sections.push(`# Agent Instructions\n${agentContent}`);

    return sections.length > 0 ? sections.join('\n\n') : undefined;
  }

  /**
   * Load an instruction file, resolving @imports up to maxDepth levels.
   * Lines matching `@path/to/file.md` are replaced with the imported file's content.
   */
  private async loadInstructionFile(filePath: string, depth: number): Promise<string | undefined> {
    if (depth > 3) return undefined; // prevent infinite recursion

    try {
      let content = await fs.readFile(filePath, 'utf-8');

      // Resolve @imports: lines that are just `@path/to/file.md`
      const importRegex = /^@(.+\.md)\s*$/gm;
      const imports = [...content.matchAll(importRegex)];

      for (const match of imports) {
        const importPath = path.resolve(path.dirname(filePath), match[1]);
        const imported = await this.loadInstructionFile(importPath, depth + 1);
        if (imported) {
          content = content.replace(match[0], imported);
        } else {
          content = content.replace(match[0], `<!-- import not found: ${match[1]} -->`);
        }
      }

      return content.trim() || undefined;
    } catch {
      return undefined; // file doesn't exist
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
