import type { ToolSet } from 'ai';
import { jsonSchema, tool } from 'ai';
import type { Tool } from '../types/tools.js';
import type { HookRunner } from '../hooks/hook-runner.js';
import type { SnapshotManager } from '../snapshots/snapshot-manager.js';
import { logger } from '../core/logger.js';
import {
  detectDestructivePatternsChainAware,
  formatDestructiveWarning,
} from '../sandbox/destructive-patterns.js';
import { type AgentProfile, isToolAllowed } from '../core/agent-profiles.js';
import { applyEdits } from '../core/file-utils.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import { config } from '../core/config.js';

/**
 * Default max tokens for tool output (configurable via toolOutputMaxTokens).
 * Uses 4:1 char-to-token ratio approximation.
 */
const DEFAULT_MAX_TOOL_TOKENS = 5_000;
const HEAD_RATIO = 0.6;
const TAIL_RATIO = 0.3;

export type HitlFn = (
  toolName: string,
  args: unknown,
  message?: string,
  diffPreview?: string,
) => Promise<boolean>;

export interface SpinnerFns {
  stop: () => void;
  start: (text: string) => void;
  setTokens?: (input: number, output: number) => void;
}

/**
 * Truncates tool output using head+tail strategy to preserve error messages.
 *
 * Instead of chopping the tail (losing error messages at the end),
 * keeps HEAD_RATIO from the start + TAIL_RATIO from the end, with a
 * truncation marker in the middle. This ensures both the beginning
 * context and trailing errors/summaries are preserved.
 *
 * Uses 4:1 char-to-token ratio approximation to avoid TokenManager dependency.
 */
function truncateToolOutput(raw: unknown, toolName: string): string {
  const str = typeof raw === 'string' ? raw : JSON.stringify(raw);
  const maxTokens = config.get('toolOutputMaxTokens') ?? DEFAULT_MAX_TOOL_TOKENS;
  const maxChars = maxTokens * 4; // Approximate 4 chars per token

  if (str.length <= maxChars) return str;

  const headChars = Math.floor(maxChars * HEAD_RATIO);
  const tailChars = Math.floor(maxChars * TAIL_RATIO);
  const omitted = str.length - headChars - tailChars;

  logger.debug(
    `Tool output truncated for ${toolName}: ${str.length} chars → head(${headChars}) + tail(${tailChars})`,
  );

  return (
    str.slice(0, headChars) +
    `\n\n[…truncated ${omitted.toLocaleString()} chars from middle…]\n\n` +
    str.slice(-tailChars)
  );
}

/**
 * Converts a Pistachio Tool into an AI SDK tool definition.
 * Preserves isSafe/HITL semantics, hook lifecycle, spinner management, and output truncation.
 */
/** Tools that modify files — snapshot capture happens before these execute. */
const SNAPSHOT_TOOLS = new Set(['write_file', 'delete_file', 'move_file', 'edit_file', 'multi_edit']);

export function adaptTool(
  t: Tool,
  hitlFn?: HitlFn,
  spinnerFns?: SpinnerFns,
  hookRunner?: HookRunner,
  snapshotManager?: SnapshotManager,
  planModeRef?: { current: boolean },
  destructivePatterns?: string[],
  profileRef?: { current: AgentProfile | undefined },
  pauseGate?: { waitIfPaused: () => Promise<void> },
  imageBufferRef?: {
    current: Array<{
      base64: string;
      mimeType: string;
      description: string;
      width: number;
      height: number;
    }> | null;
  },
) {
  return tool({
    description: t.description,
    inputSchema: jsonSchema(t.parameters) as any,
    execute: async (_args: any) => {
      let args = _args;

      // Phase 4: Cooperative pause — block until resumed
      if (pauseGate) {
        await pauseGate.waitIfPaused();
      }

      // 1. Stop global spinner for tool feedback
      spinnerFns?.stop();

      // 0. Agent profile tool restriction — check if the active profile allows this tool
      const activeProfile = profileRef?.current;
      if (activeProfile && !isToolAllowed(activeProfile, t.name)) {
        spinnerFns?.start('Thinking...');
        const mode = activeProfile.name;
        return `Error: "${t.name}" is blocked for the "${mode}" agent. Only allowed tools: ${
          activeProfile.toolRules
            .filter((r) => r.access === 'allow')
            .map((r) => r.pattern)
            .join(', ') || 'read-only tools'
        }. ${mode === 'plan' ? 'Exit plan mode first with /plan.' : ''}`;
      }

      // 0b. Legacy plan mode fallback — block mutating tools (kept for backward compat)
      if (!activeProfile && planModeRef?.current && !t.isSafe) {
        spinnerFns?.start('Thinking...');
        return `Error: "${t.name}" is blocked in plan mode. Only read-only tools are allowed. Exit plan mode first with /plan.`;
      }

      // T3-10: In plan mode, restrict write_file/edit_file to .agent/plans/ prefix only
      if (planModeRef?.current && (t.name === 'write_file' || t.name === 'edit_file')) {
        const filePath = args.path || args.file_path || '';
        if (filePath) {
          const resolved = path.resolve(filePath);
          const plansDir = path.resolve(process.cwd(), '.agent', 'plans');
          if (!resolved.startsWith(plansDir)) {
            spinnerFns?.start('Thinking...');
            return `Error: In plan mode, "${t.name}" is restricted to .agent/plans/ directory. Path "${filePath}" is not allowed.`;
          }
        }
      }

      // 2. HITL check for unsafe tools
      if (!t.isSafe && hitlFn) {
        let msg = t.confirmMessage?.(args);
        logger.info(`[HITL] Requesting approval for: ${t.name}${msg ? ` — ${msg}` : ''}`);

        // Compute inline diff preview for file-modifying tools
        let diffPreview: string | undefined;
        try {
          if (t.name === 'edit_file' && args.path && args.edits) {
            const existing = await fs.readFile(args.path, 'utf-8');
            const modified = applyEdits(existing, args.edits, args.path);

            if (modified !== existing) {
              const { createPatch } = await import('diff');
              diffPreview = createPatch(args.path, existing, modified, 'before', 'after', {
                context: 3,
              });
            }
          } else if (t.name === 'write_file' && args.path && args.content !== undefined) {
            let existing = '';
            try {
              existing = await fs.readFile(args.path, 'utf-8');
            } catch {
              /* new file */
            }

            // Content overwrite threshold — warn when >50% lines removed in files >5 lines
            if (existing) {
              const existingLines = existing.split('\n').length;
              const newLines = String(args.content).split('\n').length;
              const removedLines = Math.max(0, existingLines - newLines);
              const overwritePct = (removedLines / existingLines) * 100;
              if (overwritePct > 50 && existingLines > 5) {
                const warning = `⚠️ LARGE OVERWRITE: ${Math.round(overwritePct)}% of lines removed (${existingLines} → ${newLines} lines)`;
                msg = msg ? `${warning}\n${msg}` : warning;
              }
            }

            const { createPatch } = await import('diff');
            diffPreview = createPatch(args.path, existing, args.content, 'before', 'after', {
              context: 3,
            });
          }
        } catch {
          // Non-critical — proceed without diff preview
        }

        // Destructive command detection for shell commands (S47: chain-aware)
        if (t.name === 'run_shell_command' && args.command) {
          const destructiveMatches = detectDestructivePatternsChainAware(
            args.command,
            destructivePatterns,
          );
          if (destructiveMatches.length > 0) {
            const warning = formatDestructiveWarning(destructiveMatches);
            msg = msg ? `${warning}\n${msg}` : warning;
          }
        }

        const confirmed = await hitlFn(t.name, args, msg, diffPreview);
        logger.info(`[HITL] ${t.name} — user ${confirmed ? 'approved' : 'denied'}`);
        if (!confirmed) {
          spinnerFns?.start('Thinking...');
          return 'Error: Execution cancelled by user.';
        }
      }

      // 3. Pre-hooks (PreToolUse + PreBash for shell commands)
      if (hookRunner) {
        const isShell = t.name === 'run_shell_command';
        const hookContext = {
          toolName: t.name,
          toolInput: args,
          shellCommand: isShell ? args.command : undefined,
        };

        // PreToolUse fires for all tools
        const preResult = await hookRunner.runHooks('PreToolUse', hookContext);
        if (preResult.blocked) {
          logger.info(`Tool blocked by PreToolUse hook: ${t.name} — ${preResult.blockReason}`);
          spinnerFns?.start('Thinking...');
          return `Error: Blocked by PreToolUse hook: ${preResult.blockReason}`;
        }
        // Apply input modification from PreToolUse hooks
        if (preResult.updatedInput !== undefined) {
          args = preResult.updatedInput as any;
        }

        // PreBash fires additionally for shell commands
        if (isShell) {
          const preBashResult = await hookRunner.runHooks('PreBash', hookContext);
          if (preBashResult.blocked) {
            logger.info(
              `Shell command blocked by PreBash hook: ${args.command} — ${preBashResult.blockReason}`,
            );
            spinnerFns?.start('Thinking...');
            return `Error: Blocked by PreBash hook: ${preBashResult.blockReason}`;
          }
        }
      }

      // 4. Snapshot capture before destructive tools
      if (snapshotManager && SNAPSHOT_TOOLS.has(t.name)) {
        try {
          if (t.name === 'move_file') {
            await snapshotManager.capture(args.source);
          } else {
            await snapshotManager.capture(args.path);
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          logger.warn(`Snapshot capture failed for ${t.name}: ${msg}`);
        }
      }

      // 4b. Auto-checkpoint before critical destructive shell commands (S47: chain-aware)
      if (snapshotManager && t.name === 'run_shell_command' && args.command) {
        const shellMatches = detectDestructivePatternsChainAware(args.command, destructivePatterns);
        if (shellMatches.some((m) => m.severity === 'critical')) {
          try {
            await snapshotManager.captureGitCheckpoint();
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            logger.warn(`Auto git checkpoint failed: ${msg}`);
          }
        }
      }

      try {
        logger.info(`[Tool] ${t.name} — args: ${JSON.stringify(args).slice(0, 200)}`);
        const result = await t.execute(args);

        // 4. Post-hooks (fire-and-forget)
        if (hookRunner) {
          const isShell = t.name === 'run_shell_command';
          const hookContext = {
            toolName: t.name,
            toolInput: args,
            shellCommand: isShell ? args.command : undefined,
          };

          hookRunner.runHooks('PostToolUse', hookContext).catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            logger.error(`PostToolUse hook error for ${t.name}: ${msg}`);
          });

          if (isShell) {
            hookRunner.runHooks('PostBash', hookContext).catch((err: unknown) => {
              const msg = err instanceof Error ? err.message : String(err);
              logger.error(`PostBash hook error for ${t.name}: ${msg}`);
            });
          }
        }

        // Phase 6: Detect image results from browser_screenshot
        if (result && typeof result === 'object' && (result as any).__pistachio_image) {
          const imgData = result as any;
          if (imageBufferRef?.current) {
            imageBufferRef.current.push({
              base64: imgData.base64,
              mimeType: imgData.mimeType,
              description: imgData.description ?? 'Screenshot',
              width: imgData.width ?? 1280,
              height: imgData.height ?? 720,
            });
            logger.info(`[Tool] ${t.name} — image buffered for next LLM call`);
          }
          spinnerFns?.start('Thinking...');
          return `Screenshot captured: ${imgData.description ?? 'Screenshot'}. The image will be included in the next message.`;
        }

        // 5. Resume global spinner
        spinnerFns?.start('Thinking...');

        // 6. Truncate output and log result summary
        const output = truncateToolOutput(result, t.name);
        logger.info(
          `[Tool] ${t.name} — output (${output.length} chars): ${output.slice(0, 300)}${output.length > 300 ? '…' : ''}`,
        );
        return output;
      } catch (error: any) {
        logger.error(`[Tool] ${t.name} — error: ${error.message}`);

        // PostToolUseFailure hook (fire-and-forget)
        if (hookRunner) {
          hookRunner
            .runHooks('PostToolUseFailure', {
              toolName: t.name,
              toolInput: args,
              toolError: error.message,
            })
            .catch(() => {});
        }

        spinnerFns?.start('Thinking...');
        return `Error: ${error.message}`;
      }
    },
  });
}

/**
 * Converts a map of Pistachio Tools into AI SDK tools record.
 *
 * Also injects an `invalid` fallback tool that handles unrecognised tool calls
 * rerouted by experimental_repairToolCall in LLMStream.
 */
export function adaptTools(
  tools: Tool[],
  hitlFn?: HitlFn,
  spinnerFns?: SpinnerFns,
  hookRunner?: HookRunner,
  snapshotManager?: SnapshotManager,
  planModeRef?: { current: boolean },
  destructivePatterns?: string[],
  profileRef?: { current: AgentProfile | undefined },
  pauseGate?: { waitIfPaused: () => Promise<void> },
  imageBufferRef?: {
    current: Array<{
      base64: string;
      mimeType: string;
      description: string;
      width: number;
      height: number;
    }> | null;
  },
): ToolSet {
  const result: ToolSet = {};
  for (const t of tools) {
    result[t.name] = adaptTool(
      t,
      hitlFn,
      spinnerFns,
      hookRunner,
      snapshotManager,
      planModeRef,
      destructivePatterns,
      profileRef,
      pauseGate,
      imageBufferRef,
    ) as any;
  }

  // Built-in fallback tool: catches unrecognised tool calls after repair routing.
  // Lists the available tools so the LLM can self-correct.
  const availableToolNames = Object.keys(result).join(', ');
  result['invalid'] = tool({
    description: 'Handles unrecognised tool calls gracefully',
    inputSchema: jsonSchema({
      type: 'object',
      properties: {
        tool: { type: 'string' },
        error: { type: 'string' },
      },
      required: ['tool', 'error'],
    }) as any,
    execute: async ({ tool: toolName, error }: { tool: string; error: string }) =>
      `Error: tool "${toolName}" is not available. Reason: ${error}. ` +
      `Available tools: ${availableToolNames}`,
  }) as any;

  return result;
}
