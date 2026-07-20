/**
 * @module commands/handlers
 * @description All slash command implementations extracted from App.tsx handleSubmit.
 * Each handler returns a CommandResult indicating whether the command was handled.
 */
import type { AgentCoreV2 } from '../../core/agent.js';
import type { SnapshotManager } from '../../snapshots/snapshot-manager.js';
import type { SessionStore } from '../../core/session-store.js';
import type { HookRunner } from '../../hooks/hook-runner.js';
import type { AgentRegistry } from '../../core/agent-registry.js';
import type { CustomCommand } from '../../core/command-loader.js';
import type { Skill } from '../../types/agent.js';
import type { Action, StaticItem } from '../state/types.js';
import type { ToolStatusFns, HistoryEntry } from '../helpers.js';
import { expandCommandTemplate } from '../../core/command-loader.js';

import { formatErrorMessage, isAuthError, logError } from '../helpers.js';
import { config } from '../../core/config.js';
import chalk from 'chalk';
import figures from 'figures';

export interface CommandContext {
  agent: AgentCoreV2;
  dispatch: React.Dispatch<Action>;
  setStaticItems: React.Dispatch<React.SetStateAction<StaticItem[]>>;
  state: {
    history: HistoryEntry[];
    planMode: boolean;
    vimMode: boolean;
  };
  snapshotManager?: SnapshotManager;
  sessionStore?: SessionStore;
  hookRunner?: HookRunner;
  agentRegistry?: AgentRegistry;
  customCommands: CustomCommand[];
  skills: Skill[];
  planModeRef?: { current: boolean };
  profileRef?: { current: any };

  providerName: string;
  modelName?: string;
  envVarCount: number;
  isStreaming: boolean;
  turnCounter: React.MutableRefObject<number>;
  ctrlCCount: React.MutableRefObject<number>;
  branchPoints: React.MutableRefObject<Map<string, { messages: any[]; history: HistoryEntry[] }>>;
  toolStatusFns: ToolStatusFns;
  todoStoreRef?: { current: import('../../tools/todo.js').TodoStore };
}

export interface CommandResult {
  handled: boolean;
}

type CommandHandler = (args: string, ctx: CommandContext) => Promise<CommandResult> | CommandResult;

// ---------------------------------------------------------------------------
// Individual command handlers
// ---------------------------------------------------------------------------

const helpHandler: CommandHandler = (_args, ctx) => {
  ctx.setStaticItems((prev) => [
    ...prev,
    {
      id: `help-${Date.now()}`,
      type: 'user' as const,
      content: [
        '',
        chalk.bold('Commands:'),
        `  ${chalk.green('/branch')}    Save/load conversation branch points`,
        `  ${chalk.green('/clear')}     Clear the terminal`,
        `  ${chalk.green('/commit')}    Auto-commit with AI-generated message`,
        `  ${chalk.green('/compact')}   Summarise history to free context window`,
        `  ${chalk.green('/help')}      Show this message`,
        `  ${chalk.green('/history')}   Show conversation history`,
        `  ${chalk.green('/init')}      Scaffold .agent/ directory for the project`,
        `  ${chalk.green('/export')}    Save session to .agent/sessions/`,
        `  ${chalk.green('/plan')}      Toggle plan mode (read-only)`,
        `  ${chalk.green('/redo')}      Redo previously undone file changes`,
        `  ${chalk.green('/restore')}   Restore workspace to a git checkpoint`,
        `  ${chalk.green('/resume')}    Load a previously exported session`,
        `  ${chalk.green('/rewind')}    List snapshots or rewind to a checkpoint`,
        `  ${chalk.green('/settings')}  Change provider, model, or preferences`,
        `  ${chalk.green('/skill')}     Invoke a skill (/skill <name> [args])`,
        `  ${chalk.green('/skills')}    List available skills`,
        `  ${chalk.green('/undo')}      Undo last turn's file changes`,
        `  ${chalk.green('/vim')}       Toggle vim-style keybindings`,
        `  ${chalk.green('exit')}       Quit Pistachio`,
        chalk.dim('\n  Tip: Shift+Enter for a new line · Enter to submit'),
        chalk.dim('  Tip: @path/to/file inlines a file · @https://... inlines a URL'),
        chalk.dim('  Tip: !command runs a shell command directly (e.g. !git status)\n'),
      ].join('\n'),
    },
  ]);
  return { handled: true };
};

const agentsHandler: CommandHandler = (_args, ctx) => {
  const profiles = ctx.agentRegistry?.listProfiles() ?? [];
  if (profiles.length === 0) {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `agents-${Date.now()}`,
        type: 'user' as const,
        content: chalk.dim('\n  No agent profiles registered.\n'),
      },
    ]);
  } else {
    const builtIn = profiles.filter((p) =>
      ['build', 'plan', 'explore', 'general'].includes(p.name),
    );
    const custom = profiles.filter(
      (p) => !['build', 'plan', 'explore', 'general'].includes(p.name),
    );

    const lines: string[] = ['', chalk.bold('Agent Profiles:')];
    if (builtIn.length > 0) {
      lines.push('', chalk.underline('  Built-in:'));
      for (const p of builtIn) {
        const steps = p.maxSteps ? chalk.dim(` (${p.maxSteps} steps)`) : '';
        lines.push(`  ${chalk.green(p.name.padEnd(16))} ${p.description}${steps}`);
      }
    }
    if (custom.length > 0) {
      lines.push('', chalk.underline('  Custom (.agent/agents/):'));
      for (const p of custom) {
        const steps = p.maxSteps ? chalk.dim(` (${p.maxSteps} steps)`) : '';
        const access = p.defaultToolAccess === 'deny' ? chalk.yellow(' [restricted]') : '';
        lines.push(`  ${chalk.cyan(p.name.padEnd(16))} ${p.description}${steps}${access}`);
      }
    }
    lines.push(
      '',
      chalk.dim('  Use custom agents via task_agent with subagent_type set to the agent name.'),
      '',
    );

    ctx.setStaticItems((prev) => [
      ...prev,
      { id: `agents-${Date.now()}`, type: 'user' as const, content: lines.join('\n') },
    ]);
  }
  return { handled: true };
};

const historyHandler: CommandHandler = (_args, ctx) => {
  const last10 = ctx.state.history.slice(-10);
  if (last10.length === 0) {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `hist-${Date.now()}`,
        type: 'user' as const,
        content: chalk.dim('\n  No history yet.\n'),
      },
    ]);
  } else {
    const lines = ['\n' + chalk.bold('Conversation history:')];
    for (const entry of last10) {
      const time = entry.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const label =
        entry.role === 'user'
          ? chalk.green.bold(`  You [${time}]`)
          : chalk.red.bold(`  Pistachio [${time}]`);
      const preview = entry.content.replace(/\n/g, ' ').slice(0, 120);
      const ellipsis = entry.content.length > 120 ? chalk.dim('\u2026') : '';
      lines.push(`${label}: ${chalk.dim(preview)}${ellipsis}`);
    }
    lines.push('');
    ctx.setStaticItems((prev) => [
      ...prev,
      { id: `hist-${Date.now()}`, type: 'user' as const, content: lines.join('\n') },
    ]);
  }
  return { handled: true };
};

const undoHandler: CommandHandler = async (_args, ctx) => {
  if (!ctx.snapshotManager) {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `undo-${Date.now()}`,
        type: 'user' as const,
        content: chalk.dim('\n  Undo not available.\n'),
      },
    ]);
    return { handled: true };
  }
  if (ctx.hookRunner) {
    const hookResult = await ctx.hookRunner.runHooks('PreUndo');
    if (hookResult.blocked) {
      ctx.setStaticItems((prev) => [
        ...prev,
        {
          id: `undo-${Date.now()}`,
          type: 'user' as const,
          content: chalk.yellow(`\n  Undo blocked by hook: ${hookResult.blockReason}\n`),
        },
      ]);
      return { handled: true };
    }
  }
  const result = await ctx.snapshotManager.undo();
  if (result) {
    const fileList = result.reverted.map((f) => chalk.cyan(f)).join(', ');
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `undo-${Date.now()}`,
        type: 'user' as const,
        content: `\n  ${chalk.green(figures.tick)} Reverted ${result.reverted.length} file(s) from turn ${result.turnIndex}: ${fileList}\n`,
      },
    ]);
    ctx.hookRunner?.runHooks('PostUndo').catch(() => {});
  } else {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `undo-${Date.now()}`,
        type: 'user' as const,
        content: chalk.dim('\n  Nothing to undo.\n'),
      },
    ]);
  }
  return { handled: true };
};

const redoHandler: CommandHandler = async (_args, ctx) => {
  if (!ctx.snapshotManager) {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `redo-${Date.now()}`,
        type: 'user' as const,
        content: chalk.dim('\n  Redo not available.\n'),
      },
    ]);
    return { handled: true };
  }
  const result = await ctx.snapshotManager.redo();
  if (result) {
    const fileList = result.restored.map((f) => chalk.cyan(f)).join(', ');
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `redo-${Date.now()}`,
        type: 'user' as const,
        content: `\n  ${chalk.green(figures.tick)} Restored ${result.restored.length} file(s) from turn ${result.turnIndex}: ${fileList}\n`,
      },
    ]);
  } else {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `redo-${Date.now()}`,
        type: 'user' as const,
        content: chalk.dim('\n  Nothing to redo.\n'),
      },
    ]);
  }
  return { handled: true };
};

const rewindHandler: CommandHandler = async (args, ctx) => {
  if (!ctx.snapshotManager) {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `rewind-${Date.now()}`,
        type: 'user' as const,
        content: chalk.dim('\n  Rewind not available.\n'),
      },
    ]);
    return { handled: true };
  }
  const undoStack = ctx.snapshotManager.getUndoStack();
  if (undoStack.length === 0) {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `rewind-${Date.now()}`,
        type: 'user' as const,
        content: chalk.dim('\n  No snapshots available to rewind to.\n'),
      },
    ]);
    return { handled: true };
  }

  if (!args) {
    const lines = ['\n' + chalk.bold('  Available snapshots:'), ''];
    undoStack.forEach((snap, i) => {
      const idx = i + 1;
      const time = new Date(snap.timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const files = snap.paths.map((p) => chalk.cyan(p)).join(', ');
      lines.push(
        `  ${chalk.yellow(`[${idx}]`)} Turn ${snap.turnIndex} ${chalk.dim(`(${time})`)} — ${files}`,
      );
    });
    lines.push('');
    lines.push(chalk.dim(`  Usage: /rewind <index> to undo back to that snapshot`));
    lines.push('');
    ctx.setStaticItems((prev) => [
      ...prev,
      { id: `rewind-${Date.now()}`, type: 'user' as const, content: lines.join('\n') },
    ]);
  } else {
    const targetIdx = parseInt(args, 10);
    if (isNaN(targetIdx) || targetIdx < 1 || targetIdx > undoStack.length) {
      ctx.setStaticItems((prev) => [
        ...prev,
        {
          id: `rewind-${Date.now()}`,
          type: 'user' as const,
          content: chalk.red(
            `\n  Invalid index: ${args}. Use /rewind to list available snapshots (1-${undoStack.length}).\n`,
          ),
        },
      ]);
      return { handled: true };
    }
    const undoCount = undoStack.length - targetIdx + 1;
    const allReverted: string[] = [];
    let lastTurnIndex = 0;
    for (let i = 0; i < undoCount; i++) {
      const result = await ctx.snapshotManager.undo();
      if (result) {
        allReverted.push(...result.reverted);
        lastTurnIndex = result.turnIndex;
      } else break;
    }
    if (allReverted.length > 0) {
      const uniqueFiles = [...new Set(allReverted)];
      const fileList = uniqueFiles.map((f) => chalk.cyan(f)).join(', ');
      ctx.setStaticItems((prev) => [
        ...prev,
        {
          id: `rewind-${Date.now()}`,
          type: 'user' as const,
          content: `\n  ${chalk.green(figures.tick)} Rewound ${undoCount} snapshot(s) back to turn ${lastTurnIndex}. Reverted ${uniqueFiles.length} file(s): ${fileList}\n`,
        },
      ]);
    } else {
      ctx.setStaticItems((prev) => [
        ...prev,
        {
          id: `rewind-${Date.now()}`,
          type: 'user' as const,
          content: chalk.dim('\n  Nothing was reverted.\n'),
        },
      ]);
    }
  }
  return { handled: true };
};

const restoreHandler: CommandHandler = async (args, ctx) => {
  if (!ctx.snapshotManager) {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `restore-${Date.now()}`,
        type: 'user' as const,
        content: chalk.dim('\n  Restore not available.\n'),
      },
    ]);
    return { handled: true };
  }
  const checkpoints = ctx.snapshotManager.getCheckpoints();
  if (checkpoints.length === 0) {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `restore-${Date.now()}`,
        type: 'user' as const,
        content: chalk.dim(
          '\n  No git checkpoints available. Checkpoints are created automatically before destructive commands.\n',
        ),
      },
    ]);
    return { handled: true };
  }

  if (!args) {
    const lines = ['\n' + chalk.bold('  Git Checkpoints:')];
    checkpoints.forEach((cp, i) => {
      const time = new Date(cp.timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      lines.push(
        `  ${chalk.green(`[${i}]`)} Turn ${cp.turnIndex} — ${time} — ${chalk.dim(cp.sha.slice(0, 8))}`,
      );
    });
    lines.push('');
    lines.push(chalk.dim('  Usage: /restore <index>'));
    lines.push('');
    ctx.setStaticItems((prev) => [
      ...prev,
      { id: `restore-${Date.now()}`, type: 'user' as const, content: lines.join('\n') },
    ]);
  } else {
    const idx = parseInt(args, 10);
    if (isNaN(idx) || idx < 0 || idx >= checkpoints.length) {
      ctx.setStaticItems((prev) => [
        ...prev,
        {
          id: `restore-${Date.now()}`,
          type: 'user' as const,
          content: chalk.red(
            `\n  ${figures.cross} Invalid checkpoint index: ${args}. Valid range: 0–${checkpoints.length - 1}\n`,
          ),
        },
      ]);
    } else {
      const cp = checkpoints[idx];
      const ok = await ctx.snapshotManager.restoreCheckpoint(cp.sha);
      if (ok) {
        ctx.setStaticItems((prev) => [
          ...prev,
          {
            id: `restore-${Date.now()}`,
            type: 'user' as const,
            content: chalk.green(
              `\n  ${figures.tick} Restored workspace to checkpoint [${idx}] (turn ${cp.turnIndex}, ${cp.sha.slice(0, 8)})\n`,
            ),
          },
        ]);
      } else {
        ctx.setStaticItems((prev) => [
          ...prev,
          {
            id: `restore-${Date.now()}`,
            type: 'user' as const,
            content: chalk.red(
              `\n  ${figures.cross} Failed to restore checkpoint. Check .agent/logs/debug.log\n`,
            ),
          },
        ]);
      }
    }
  }
  return { handled: true };
};

const contextHandler: CommandHandler = (_args, ctx) => {
  const ctxInfo = ctx.agent.getContextBreakdown();
  const pct = Math.round(ctxInfo.usedPct * 100);
  const barLen = 40;
  const contextWindow = ctxInfo.contextWindow || 1;

  const sysPct = ctxInfo.system / contextWindow;
  const msgPct = ctxInfo.messages / contextWindow;

  const sysChars = Math.round(sysPct * barLen);
  const msgChars = Math.round(msgPct * barLen);
  const freeChars = barLen - sysChars - msgChars;

  const colorBar =
    chalk.cyan('█'.repeat(sysChars)) +
    chalk.green('█'.repeat(msgChars)) +
    chalk.gray('░'.repeat(Math.max(0, freeChars)));

  const barColor = pct >= 90 ? chalk.red : pct >= 70 ? chalk.yellow : chalk.green;
  const totalTokens = ctxInfo.system + ctxInfo.messages;
  const lines = [
    '',
    chalk.bold('  Context Window:'),
    `  [${colorBar}] ${barColor(`${pct}%`)}`,
    '',
    `  ${chalk.cyan('█')} System prompt:     ${ctxInfo.system.toLocaleString()} tokens`,
    `  ${chalk.green('█')} Messages (${ctxInfo.messageCount}):     ${ctxInfo.messages.toLocaleString()} tokens`,
    `  Total used:        ${totalTokens.toLocaleString()} / ${contextWindow.toLocaleString()} tokens`,
    ...(ctxInfo.summary
      ? [
          `  ${chalk.magenta('█')} Summary:           ${ctxInfo.summary.slice(0, 100)}${ctxInfo.summary.length > 100 ? '…' : ''}`,
        ]
      : []),
    '',
  ];
  ctx.setStaticItems((prev) => [
    ...prev,
    { id: `context-${Date.now()}`, type: 'user' as const, content: lines.join('\n') },
  ]);
  return { handled: true };
};

const clearHandler: CommandHandler = (_args, ctx) => {
  ctx.setStaticItems([
    { id: 'banner', type: 'banner', providerName: ctx.providerName, envVarCount: ctx.envVarCount },
  ]);
  return { handled: true };
};

const copyHandler: CommandHandler = async (args, ctx) => {
  const lastAssistant = [...ctx.state.history].reverse().find((h) => h.role === 'assistant');
  if (!lastAssistant) {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `copy-${Date.now()}`,
        type: 'system' as const,
        content: chalk.yellow('  No assistant response to copy.'),
      },
    ]);
    return { handled: true };
  }
  let textToCopy = lastAssistant.content;
  if (args === 'code') {
    const codeBlocks = textToCopy.match(/```[\s\S]*?```/g);
    if (codeBlocks) {
      textToCopy = codeBlocks
        .map((b) => b.replace(/^```\w*\n?/, '').replace(/\n?```$/, ''))
        .join('\n\n');
    } else {
      ctx.setStaticItems((prev) => [
        ...prev,
        {
          id: `copy-${Date.now()}`,
          type: 'system' as const,
          content: chalk.yellow('  No code blocks found in last response.'),
        },
      ]);
      return { handled: true };
    }
  }
  try {
    const { execSync } = await import('child_process');
    const platform = process.platform;
    if (platform === 'darwin') {
      execSync('pbcopy', { input: textToCopy });
    } else {
      execSync('xclip -selection clipboard', { input: textToCopy });
    }
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `copy-${Date.now()}`,
        type: 'system' as const,
        content: chalk.green(`  ${figures.tick} Copied ${textToCopy.length} chars to clipboard.`),
      },
    ]);
  } catch {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `copy-${Date.now()}`,
        type: 'system' as const,
        content: chalk.red(
          '  Failed to copy to clipboard. Ensure pbcopy (macOS) or xclip (Linux) is available.',
        ),
      },
    ]);
  }
  return { handled: true };
};

const memoryHandler: CommandHandler = async (args, ctx) => {
  try {
    const fsP = await import('fs/promises');
    const pathM = await import('path');
    const memFile = pathM.join(process.cwd(), '.agent', 'memory.md');

    if (args === 'clear') {
      await fsP.writeFile(memFile, '', 'utf-8');
      ctx.setStaticItems((prev) => [
        ...prev,
        {
          id: `memory-${Date.now()}`,
          type: 'system' as const,
          content: chalk.green(`  ${figures.tick} Memory cleared.`),
        },
      ]);
    } else if (args === 'topics') {
      const memDir = pathM.join(process.cwd(), '.agent', 'memory');
      try {
        const files = await fsP.readdir(memDir);
        const mdFiles = files.filter((f: string) => f.endsWith('.md'));
        const lines =
          mdFiles.length > 0 ? mdFiles.map((f: string) => `    ${f}`) : ['    (no topic files)'];
        ctx.setStaticItems((prev) => [
          ...prev,
          {
            id: `memory-${Date.now()}`,
            type: 'system' as const,
            content: [chalk.bold('  Memory Topics:'), ...lines].join('\n'),
          },
        ]);
      } catch {
        ctx.setStaticItems((prev) => [
          ...prev,
          {
            id: `memory-${Date.now()}`,
            type: 'system' as const,
            content: chalk.yellow('  No .agent/memory/ directory found.'),
          },
        ]);
      }
    } else {
      try {
        const content = await fsP.readFile(memFile, 'utf-8');
        const lines = content.split('\n').length;
        const bytes = Buffer.byteLength(content, 'utf-8');
        ctx.setStaticItems((prev) => [
          ...prev,
          {
            id: `memory-${Date.now()}`,
            type: 'system' as const,
            content: [
              chalk.bold('  Memory:'),
              `    Lines: ${lines}  |  Size: ${(bytes / 1024).toFixed(1)}KB`,
              '',
              content.slice(0, 2000) + (content.length > 2000 ? '\n    ...(truncated)' : ''),
            ].join('\n'),
          },
        ]);
      } catch {
        ctx.setStaticItems((prev) => [
          ...prev,
          {
            id: `memory-${Date.now()}`,
            type: 'system' as const,
            content: chalk.yellow('  No memory file found. Use memory_write tool to create one.'),
          },
        ]);
      }
    }
  } catch (err) {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `memory-${Date.now()}`,
        type: 'system' as const,
        content: chalk.red(`  Memory error: ${err}`),
      },
    ]);
  }
  return { handled: true };
};

const diffHandler: CommandHandler = async (_args, ctx) => {
  try {
    const { execSync } = await import('child_process');
    const diff = execSync('git diff', { encoding: 'utf-8', maxBuffer: 1024 * 1024 });
    if (!diff.trim()) {
      ctx.setStaticItems((prev) => [
        ...prev,
        {
          id: `diff-${Date.now()}`,
          type: 'system' as const,
          content: chalk.yellow('  No uncommitted changes.'),
        },
      ]);
    } else {
      const coloredDiff = diff
        .split('\n')
        .map((line) => {
          if (line.startsWith('+') && !line.startsWith('+++')) return chalk.green(line);
          if (line.startsWith('-') && !line.startsWith('---')) return chalk.red(line);
          if (line.startsWith('@@')) return chalk.cyan(line);
          if (line.startsWith('diff ')) return chalk.bold(line);
          return line;
        })
        .join('\n');
      ctx.setStaticItems((prev) => [
        ...prev,
        {
          id: `diff-${Date.now()}`,
          type: 'user' as const,
          content: `\n${coloredDiff}\n`,
        },
      ]);
    }
  } catch {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `diff-${Date.now()}`,
        type: 'system' as const,
        content: chalk.red('  Failed to run git diff.'),
      },
    ]);
  }
  return { handled: true };
};

const initHandler: CommandHandler = async (_args, ctx) => {
  try {
    const fsP = await import('fs/promises');
    const pathM = await import('path');
    const root = process.cwd();
    const agentDir = pathM.join(root, '.agent');
    const created: string[] = [];

    await fsP.mkdir(agentDir, { recursive: true });

    let projectName = pathM.basename(root);
    let language = 'unknown';
    let buildSystem = '';
    let testFramework = '';

    const tryRead = async (f: string) => {
      try {
        return await fsP.readFile(pathM.join(root, f), 'utf-8');
      } catch {
        return null;
      }
    };

    const pkgJson = await tryRead('package.json');
    if (pkgJson) {
      try {
        const pkg = JSON.parse(pkgJson);
        projectName = pkg.name ?? projectName;
        language = 'TypeScript/JavaScript';
        buildSystem = pkg.scripts?.build ? `\`${pkg.scripts.build}\`` : 'npm';
        testFramework = pkg.scripts?.test ? `\`${pkg.scripts.test}\`` : '';
      } catch {
        /* invalid JSON */
      }
    } else if (await tryRead('Cargo.toml')) {
      language = 'Rust';
      buildSystem = 'cargo build';
      testFramework = 'cargo test';
    } else if (await tryRead('go.mod')) {
      language = 'Go';
      buildSystem = 'go build';
      testFramework = 'go test ./...';
    } else if (await tryRead('pyproject.toml')) {
      language = 'Python';
      buildSystem = 'pip install / poetry install';
      testFramework = 'pytest';
    }

    const projectMd = pathM.join(agentDir, 'PROJECT.md');
    try {
      await fsP.access(projectMd);
    } catch {
      await fsP.writeFile(
        projectMd,
        `# ${projectName}\n\n## Description\n\nDescribe your project here.\n\n## Stack\n\n- Language: ${language}\n- Build: ${buildSystem || 'N/A'}\n- Tests: ${testFramework || 'N/A'}\n`,
        'utf-8',
      );
      created.push('PROJECT.md');
    }

    const pistachioMd = pathM.join(agentDir, 'PISTACHIO.md');
    try {
      await fsP.access(pistachioMd);
    } catch {
      await fsP.writeFile(
        pistachioMd,
        `# Agent Instructions\n\nProject-specific instructions for the AI agent.\n\n## Conventions\n\n- Language: ${language}\n${buildSystem ? `- Build command: ${buildSystem}\n` : ''}${testFramework ? `- Test command: ${testFramework}\n` : ''}\n## Guidelines\n\n- Follow existing code style and patterns\n- Write tests for new functionality\n- Keep changes focused and minimal\n`,
        'utf-8',
      );
      created.push('PISTACHIO.md');
    }

    const instructionsMd = pathM.join(agentDir, 'INSTRUCTIONS.md');
    try {
      await fsP.access(instructionsMd);
    } catch {
      await fsP.writeFile(
        instructionsMd,
        `# Instructions\n\nCustom instructions that guide the agent's behavior.\n\n- Be concise and direct\n- Prefer editing existing files over creating new ones\n- Ask for clarification when requirements are ambiguous\n`,
        'utf-8',
      );
      created.push('INSTRUCTIONS.md');
    }

    const hooksJson = pathM.join(agentDir, 'hooks.json');
    try {
      await fsP.access(hooksJson);
    } catch {
      await fsP.writeFile(hooksJson, JSON.stringify({ hooks: [] }, null, 2) + '\n', 'utf-8');
      created.push('hooks.json');
    }

    const msg =
      created.length > 0
        ? `Scaffolded .agent/ with: ${created.join(', ')}`
        : '.agent/ already exists with all files — nothing to create.';

    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `init-${Date.now()}`,
        type: 'system',
        text: msg,
      },
    ]);
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `init-err-${Date.now()}`,
        type: 'system',
        text: `/init failed: ${errMsg}`,
      },
    ]);
  }
  return { handled: true };
};

const exportHandler: CommandHandler = async (_args, ctx) => {
  try {
    const fsPromises = await import('fs/promises');
    const pathMod = await import('path');
    const sessDir = pathMod.resolve('.agent', 'sessions');
    await fsPromises.mkdir(sessDir, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filePath = pathMod.join(sessDir, `session-${timestamp}.json`);
    const messages = ctx.agent.getMessages();
    await fsPromises.writeFile(filePath, JSON.stringify(messages, null, 2));
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `export-${Date.now()}`,
        type: 'user' as const,
        content: chalk.green(
          `\n  ${figures.tick} Session exported (${messages.length} messages): ${filePath}\n`,
        ),
      },
    ]);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `export-${Date.now()}`,
        type: 'user' as const,
        content: chalk.red(`\n  ${figures.cross} Export failed: ${msg}\n`),
      },
    ]);
  }
  return { handled: true };
};

const settingsHandler: CommandHandler = (_args, ctx) => {
  const lines = [
    '',
    chalk.bold('  Settings:'),
    `  ${chalk.green('provider')}          ${ctx.providerName}`,
    `  ${chalk.green('model')}             ${ctx.modelName ?? ctx.providerName}`,
    `  ${chalk.green('maxSteps')}          ${config.get('maxSteps') ?? 25}`,
    `  ${chalk.green('maxSessionCost')}    $${config.get('maxSessionCost') ?? 0}`,
    `  ${chalk.green('streaming')}         ${config.get('streaming') ?? true}`,
    `  ${chalk.green('compactionModel')}   ${config.get('compactionModel') ?? '(auto)'}`,
    '',
  ];
  ctx.setStaticItems((prev) => [
    ...prev,
    { id: `settings-${Date.now()}`, type: 'user' as const, content: lines.join('\n') },
  ]);
  return { handled: true };
};

const effortHandler: CommandHandler = (_args, ctx) => {
  const arg = _args.toLowerCase();
  const validLevels = ['quick', 'balanced', 'thorough'] as const;
  if (!arg) {
    const current = config.get('effortLevel') ?? 'balanced';
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `effort-${Date.now()}`,
        type: 'user' as const,
        content: `\n  ${chalk.bold('Effort level:')} ${chalk.green(current)}\n  ${chalk.dim('Usage: /effort quick | balanced | thorough')}\n`,
      },
    ]);
  } else if (validLevels.includes(arg as any)) {
    config.set('effortLevel', arg as 'quick' | 'balanced' | 'thorough');
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `effort-${Date.now()}`,
        type: 'user' as const,
        content: chalk.green(`\n  ${figures.tick} Effort level set to ${chalk.bold(arg)}\n`),
      },
    ]);
  } else {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `effort-${Date.now()}`,
        type: 'user' as const,
        content: chalk.red(
          `\n  ${figures.cross} Invalid effort level "${arg}". Use: quick, balanced, thorough\n`,
        ),
      },
    ]);
  }
  return { handled: true };
};

const compactHandler: CommandHandler = async (args, ctx) => {
  const focusText = args || undefined;
  const pct = Math.round(ctx.agent.getTokenUsagePct() * 100);
  ctx.setStaticItems((prev) => [
    ...prev,
    {
      id: `compact-start-${Date.now()}`,
      type: 'user' as const,
      content: chalk.dim(
        `\n  Compacting conversation (${pct}% of context used)${focusText ? ` — focus: "${focusText}"` : ''}…\n`,
      ),
    },
  ]);
  ctx.dispatch({ type: 'START_RUN' });
  try {
    const summary = await ctx.agent.compact(focusText);
    const newPct = Math.round(ctx.agent.getTokenUsagePct() * 100);
    ctx.dispatch({ type: 'FINISH_RUN', response: '' });
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `compact-done-${Date.now()}`,
        type: 'user' as const,
        content:
          chalk.green(`\n  ${figures.tick} Compaction complete. Context now ${newPct}% full.\n`) +
          chalk.dim(`  Summary: ${summary.slice(0, 160)}${summary.length > 160 ? '…' : ''}\n`),
      },
    ]);
  } catch (error: unknown) {
    logError(error, 'Compact');
    ctx.dispatch({
      type: 'SET_ERROR',
      message: formatErrorMessage(error),
      isAuth: isAuthError(error),
    });
  }
  return { handled: true };
};

const branchHandler: CommandHandler = (_args, ctx) => {
  const parts = _args.split(/\s+/);
  const subCmd = parts[0]?.toLowerCase();
  const branchName = parts[1] || parts[0];

  if (!subCmd || subCmd === 'list') {
    const names = [...ctx.branchPoints.current.keys()];
    const msg =
      names.length === 0
        ? chalk.dim('\n  No branch points saved. Use /branch save <name> to create one.\n')
        : '\n' +
          chalk.bold('  Branch points:') +
          '\n' +
          names.map((n) => `  ${chalk.green('•')} ${n}`).join('\n') +
          '\n';
    ctx.setStaticItems((prev) => [
      ...prev,
      { id: `branch-${Date.now()}`, type: 'user' as const, content: msg },
    ]);
  } else if (subCmd === 'save' && branchName && branchName !== 'save') {
    const snapshot = ctx.agent.getMessages();
    ctx.branchPoints.current.set(branchName, {
      messages: JSON.parse(JSON.stringify(snapshot)),
      history: [...ctx.state.history],
    });
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `branch-${Date.now()}`,
        type: 'user' as const,
        content: chalk.green(
          `\n  ${figures.tick} Branch point "${branchName}" saved (${snapshot.length} messages)\n`,
        ),
      },
    ]);
  } else if (subCmd === 'load' && branchName && branchName !== 'load') {
    const bp = ctx.branchPoints.current.get(branchName);
    if (!bp) {
      ctx.setStaticItems((prev) => [
        ...prev,
        {
          id: `branch-${Date.now()}`,
          type: 'user' as const,
          content: chalk.red(`\n  ${figures.cross} Branch point "${branchName}" not found.\n`),
        },
      ]);
    } else {
      ctx.agent.loadHistory(bp.messages);
      ctx.dispatch({ type: 'FINISH_RUN', response: '' });
      ctx.setStaticItems((prev) => [
        ...prev,
        {
          id: `branch-${Date.now()}`,
          type: 'user' as const,
          content:
            chalk.green(
              `\n  ${figures.tick} Restored branch point "${branchName}" (${bp.messages.length} messages)\n`,
            ) + chalk.dim('  Conversation forked — continue from this point.\n'),
        },
      ]);
    }
  } else {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `branch-${Date.now()}`,
        type: 'user' as const,
        content: chalk.dim(
          '\n  Usage: /branch save <name>  |  /branch load <name>  |  /branch list\n',
        ),
      },
    ]);
  }
  return { handled: true };
};

const commitHandler: CommandHandler = async (_args, ctx) => {
  ctx.dispatch({ type: 'START_RUN' });
  try {
    const response = await ctx.agent.chat(
      '[SYSTEM COMMAND — /commit]\n' +
        'The user wants to commit their current changes. Follow these steps:\n' +
        '1. Run git_status to see what changed\n' +
        '2. Run git_diff to see the actual changes\n' +
        '3. Based on the diff, generate a concise commit message (imperative mood, max 72 chars for subject line)\n' +
        '4. Run git_commit with that message\n' +
        '5. Report the result to the user\n' +
        'If there are no changes to commit, tell the user.',
    );
    if (response) {
      ctx.setStaticItems((prev) => [
        ...prev,
        { id: `assistant-commit-${Date.now()}`, type: 'assistant', content: response },
      ]);
    }
    ctx.dispatch({ type: 'FINISH_RUN', response });
  } catch (error: unknown) {
    logError(error, 'Commit');
    ctx.dispatch({
      type: 'SET_ERROR',
      message: formatErrorMessage(error),
      isAuth: isAuthError(error),
    });
  }
  return { handled: true };
};

const vimHandler: CommandHandler = (_args, ctx) => {
  ctx.dispatch({ type: 'TOGGLE_VIM_MODE' });
  const newMode = !ctx.state.vimMode;
  ctx.setStaticItems((prev) => [
    ...prev,
    {
      id: `vim-${Date.now()}`,
      type: 'user' as const,
      content: newMode
        ? chalk.yellow(
            `\n  ${figures.arrowRight} Vim mode ON — h/j/k/l navigation, i/a/o to insert, Esc for normal mode\n`,
          )
        : chalk.green(`\n  ${figures.arrowRight} Vim mode OFF — standard keybindings restored\n`),
    },
  ]);
  return { handled: true };
};

const planHandler: CommandHandler = (_args, ctx) => {
  ctx.dispatch({ type: 'TOGGLE_PLAN_MODE' });
  const newMode = !ctx.state.planMode;
  ctx.setStaticItems((prev) => [
    ...prev,
    {
      id: `plan-${Date.now()}`,
      type: 'user' as const,
      content: newMode
        ? chalk.yellow(
            `\n  ${figures.arrowRight} Plan mode ON — read-only exploration, file modifications blocked\n`,
          )
        : chalk.green(
            `\n  ${figures.arrowRight} Plan mode OFF — full agent capabilities restored\n`,
          ),
    },
  ]);
  return { handled: true };
};

const sessionsHandler: CommandHandler = (_args, ctx) => {
  let content: string;
  if (ctx.sessionStore) {
    try {
      const sessions = ctx.sessionStore.list(10);
      if (sessions.length === 0) {
        content = chalk.dim('  No sessions found.');
      } else {
        const lines = sessions.map((s, i) => {
          const status = s.status === 'active' ? chalk.green('●') : chalk.dim('○');
          const msgs = chalk.dim(`${s.message_count} msgs`);
          const date = chalk.dim(s.updated_at);
          return `  ${status} ${chalk.bold(`#${i + 1}`)} ${s.title}  ${msgs}  ${date}`;
        });
        content = '\n' + lines.join('\n') + '\n';
      }
    } catch {
      content = chalk.red('  Failed to list sessions.');
    }
  } else {
    content = chalk.dim('  Session store not available.');
  }
  ctx.setStaticItems((prev) => [
    ...prev,
    { id: `sessions-${Date.now()}`, type: 'user' as const, content },
  ]);
  return { handled: true };
};

const plansHandler: CommandHandler = async (_args, ctx) => {
  let content: string;
  try {
    const fsPromises = await import('fs/promises');
    const pathMod = await import('path');
    const plansDir = pathMod.resolve('.agent/plans');
    try {
      const files = await fsPromises.readdir(plansDir);
      const mdFiles = files
        .filter((f: string) => f.endsWith('.md'))
        .sort()
        .reverse();
      if (mdFiles.length === 0) {
        content = chalk.dim('  No plan files found in .agent/plans/');
      } else {
        const lines = mdFiles.map((f: string, i: number) => {
          const name = f.replace('.md', '');
          return `  ${chalk.dim(`${i + 1}.`)} ${chalk.bold(name)}  ${chalk.dim(`.agent/plans/${f}`)}`;
        });
        content = '\n' + lines.join('\n') + '\n';
      }
    } catch {
      content = chalk.dim('  No .agent/plans/ directory found.');
    }
  } catch {
    content = chalk.red('  Failed to list plans.');
  }
  ctx.setStaticItems((prev) => [
    ...prev,
    { id: `plans-${Date.now()}`, type: 'user' as const, content },
  ]);
  return { handled: true };
};

const skillsHandler: CommandHandler = (_args, ctx) => {
  if (ctx.skills.length === 0) {
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `skills-${Date.now()}`,
        type: 'user' as const,
        content:
          chalk.dim('\n  No skills loaded.\n') +
          chalk.dim('  Add skills in .agent/skills/<name>/SKILL.md\n'),
      },
    ]);
  } else {
    const lines = ['\n' + chalk.bold('Available skills:')];
    for (const skill of ctx.skills) {
      lines.push(`  ${chalk.green(skill.name)}  ${chalk.dim(skill.description)}`);
    }
    lines.push('');
    lines.push(chalk.dim('  Use /skill <name> to invoke a skill.'));
    lines.push('');
    ctx.setStaticItems((prev) => [
      ...prev,
      { id: `skills-${Date.now()}`, type: 'user' as const, content: lines.join('\n') },
    ]);
  }
  return { handled: true };
};

// ---------------------------------------------------------------------------
// Command registry
// ---------------------------------------------------------------------------

const COMMAND_MAP: Record<string, CommandHandler> = {
  '/help': helpHandler,
  '/agents': agentsHandler,
  '/history': historyHandler,
  '/undo': undoHandler,
  '/redo': redoHandler,
  '/rewind': rewindHandler,
  '/restore': restoreHandler,
  '/context': contextHandler,
  '/clear': clearHandler,
  '/copy': copyHandler,
  '/memory': memoryHandler,
  '/diff': diffHandler,
  '/init': initHandler,
  '/export': exportHandler,
  '/settings': settingsHandler,
  '/effort': effortHandler,
  '/compact': compactHandler,
  '/branch': branchHandler,
  '/commit': commitHandler,
  '/vim': vimHandler,
  '/plan': planHandler,
  '/sessions': sessionsHandler,
  '/plans': plansHandler,
  '/skills': skillsHandler,
};

/**
 * Try to handle a slash command. Returns { handled: true } if matched.
 * The caller should return early if handled.
 */
export async function handleCommand(input: string, ctx: CommandContext): Promise<CommandResult> {
  const trimmed = input.trim();
  const lower = trimmed.toLowerCase();

  // Exit commands
  if (lower === 'exit' || lower === 'quit' || lower === '/exit' || lower === '/quit') {
    return { handled: true }; // Caller handles exit()
  }

  // Exact match commands
  const spaceIdx = lower.indexOf(' ');
  const cmdName = spaceIdx !== -1 ? lower.slice(0, spaceIdx) : lower;
  const cmdArgs = spaceIdx !== -1 ? trimmed.slice(spaceIdx + 1).trim() : '';

  const handler = COMMAND_MAP[cmdName];
  if (handler) {
    return handler(cmdArgs, ctx);
  }

  // /skill <name> [args]
  if (lower.startsWith('/skill ')) {
    return handleSkillCommand(trimmed, ctx);
  }

  // Custom commands from .agent/commands/
  if (trimmed.startsWith('/')) {
    const customCmd = ctx.customCommands.find((c) => c.name === cmdName);
    if (customCmd) {
      return handleCustomCommand(trimmed, cmdArgs, customCmd, ctx);
    }

    // Unknown command
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `unknown-cmd-${Date.now()}`,
        type: 'user' as const,
        content:
          chalk.red(`\n  ${figures.cross} Unknown command: ${cmdName}\n`) +
          chalk.dim('  Type /help or use the arrow keys to see available commands.\n'),
      },
    ]);
    return { handled: true };
  }

  return { handled: false };
}

/** Handle /skill <name> [args] */
async function handleSkillCommand(trimmed: string, ctx: CommandContext): Promise<CommandResult> {
  const skillInput = trimmed.slice('/skill '.length).trim();
  const spIdx = skillInput.indexOf(' ');
  const skillName = spIdx !== -1 ? skillInput.slice(0, spIdx) : skillInput;
  const skillArgs = spIdx !== -1 ? skillInput.slice(spIdx + 1).trim() : '';

  const skill = ctx.skills.find((s) => s.name.toLowerCase() === skillName.toLowerCase());
  if (!skill) {
    const available = ctx.skills.length > 0 ? ctx.skills.map((s) => s.name).join(', ') : 'none';
    ctx.setStaticItems((prev) => [
      ...prev,
      {
        id: `skill-err-${Date.now()}`,
        type: 'user' as const,
        content:
          chalk.red(`\n  ${figures.cross} Unknown skill: ${skillName}\n`) +
          chalk.dim(`  Available: ${available}\n`),
      },
    ]);
    return { handled: true };
  }

  const skillPrompt = skillArgs
    ? `[SKILL: ${skill.name}]\n${skill.instructions}\n\n${skillArgs}`
    : `[SKILL: ${skill.name}]\n${skill.instructions}`;

  return runAgentTurn(trimmed, skillPrompt, ctx);
}

/** Handle custom commands from .agent/commands/ */
async function handleCustomCommand(
  trimmed: string,
  cmdArgs: string,
  customCmd: CustomCommand,
  ctx: CommandContext,
): Promise<CommandResult> {
  const expandedPrompt = expandCommandTemplate(customCmd.template, cmdArgs);
  return runAgentTurn(trimmed, expandedPrompt, ctx);
}

/** Shared agent turn execution for skills and custom commands. */
async function runAgentTurn(
  display: string,
  prompt: string,
  ctx: CommandContext,
): Promise<CommandResult> {
  ctx.ctrlCCount.current = 0;
  ctx.turnCounter.current++;
  const turnId = ctx.turnCounter.current;
  ctx.dispatch({ type: 'ADD_USER_MESSAGE', content: display });
  ctx.setStaticItems((prev) => [
    ...prev,
    { id: `user-${turnId}`, type: 'user-badge', text: display },
  ]);
  ctx.dispatch({ type: 'START_RUN' });
  ctx.snapshotManager?.startTurn();
  const startTime = Date.now();
  let fullResponse = '';
  try {
    if (ctx.state.planMode) {
      fullResponse = await ctx.agent.chat(
        `[PLAN MODE — read-only exploration, do NOT modify files]\n${prompt}`,
      );
    } else if (ctx.isStreaming) {
      const stream = ctx.agent.streamChat(prompt);
      for await (const chunk of stream) {
        fullResponse += chunk;
        ctx.dispatch({ type: 'STREAM_CHUNK', chunk });
      }
    } else {
      fullResponse = await ctx.agent.chat(prompt);
    }
  } catch (error: unknown) {
    logError(error, 'Chat');
    ctx.dispatch({
      type: 'SET_ERROR',
      message: formatErrorMessage(error),
      isAuth: isAuthError(error),
    });
    return { handled: true };
  }
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  if (fullResponse) {
    ctx.setStaticItems((prev) => [
      ...prev,
      { id: `assistant-${turnId}`, type: 'assistant', content: fullResponse },
      { id: `timing-${turnId}`, type: 'timing', elapsed },
    ]);
  }
  ctx.dispatch({ type: 'FINISH_RUN', response: fullResponse });
  return { handled: true };
}
