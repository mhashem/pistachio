/**
 * HookRunner — executes shell commands at lifecycle events.
 *
 * Config loaded from:
 *   1. ~/.config/pistachio/hooks.json (global)
 *   2. .agent/hooks.json (project-level)
 * Arrays are concatenated (global first, then project).
 */

import { spawn } from 'child_process';
import { readFileSync, existsSync } from 'fs';
import * as path from 'path';
import { logger } from '../core/logger.js';
import type {
  HookCommand,
  HookCommandUnion,
  HookEntry,
  HookEventResult,
  HookEventType,
  HookHttpCommand,
  HookPromptCommand,
  HookResult,
  HooksConfig,
  HookStdinPayload,
} from './types.js';

const DEFAULT_TIMEOUT = 30_000;

/** Pre-type events can block execution; Post-type events cannot. */
const BLOCKING_EVENTS: Set<HookEventType> = new Set([
  'PreToolUse',
  'PreBash',
  'UserPromptSubmit',
  'PreUndo',
]);

/** For PreBash/PostBash, matchers test the shell command string. For others, the tool name. */
const SHELL_EVENTS: Set<HookEventType> = new Set(['PreBash', 'PostBash']);

export class HookRunner {
  private entries: Partial<Record<HookEventType, HookEntry[]>>;
  private sessionId: string;

  constructor(sessionId: string) {
    this.sessionId = sessionId;
    this.entries = this.loadConfig();
  }

  /** Quick check if any hooks are configured for an event type. */
  hasHooks(event: HookEventType): boolean {
    const entries = this.entries[event];
    return !!entries && entries.length > 0;
  }

  /** Run all matching hooks for an event. Returns aggregate result. */
  async runHooks(
    event: HookEventType,
    context?: {
      toolName?: string;
      toolInput?: unknown;
      shellCommand?: string;
      toolOutput?: string;
      toolError?: string;
      userPrompt?: string;
    },
  ): Promise<HookEventResult> {
    const entries = this.entries[event] || [];
    const results: HookResult[] = [];
    const isBlocking = BLOCKING_EVENTS.has(event);
    const isShellEvent = SHELL_EVENTS.has(event);

    // Determine match target: shell command for Bash events, tool name otherwise
    const matchTarget = isShellEvent ? (context?.shellCommand ?? '') : (context?.toolName ?? '');

    const payload: HookStdinPayload = {
      session_id: this.sessionId,
      event,
      ...(context?.toolName && { tool_name: context.toolName }),
      ...(context?.toolInput !== undefined && { tool_input: context.toolInput }),
      ...(context?.shellCommand && { shell_command: context.shellCommand }),
      ...(context?.toolOutput !== undefined && { tool_output: context.toolOutput }),
      ...(context?.toolError !== undefined && { tool_error: context.toolError }),
      ...(context?.userPrompt !== undefined && { user_prompt: context.userPrompt }),
    };

    for (const entry of entries) {
      if (!this.matches(entry.matcher, matchTarget)) continue;

      for (const cmd of entry.hooks) {
        try {
          // Async hooks: fire and forget
          if (cmd.async) {
            this.executeHook(cmd, payload).catch((err: unknown) => {
              const msg = err instanceof Error ? err.message : String(err);
              logger.warn(`Async hook error: ${JSON.stringify(cmd).slice(0, 80)} — ${msg}`);
            });
            continue;
          }

          const result = await this.executeHook(cmd, payload);

          // Check for input modification via stdout JSON
          if (result.stdout.trim()) {
            try {
              const parsed = JSON.parse(result.stdout.trim());
              if (parsed.updatedInput !== undefined) {
                result.updatedInput = parsed.updatedInput;
              }
            } catch {
              // stdout wasn't JSON — that's fine, ignore
            }
          }

          results.push(result);

          const hookLabel =
            cmd.type === 'command' ? cmd.command : cmd.type === 'http' ? cmd.url : 'prompt';

          if (isBlocking && result.exitCode === 2) {
            logger.info(`Hook blocked ${event}: ${hookLabel} — ${result.stderr}`);
            return {
              blocked: true,
              blockReason: result.stderr || 'exit code 2',
              results,
            };
          }

          if (result.exitCode !== 0) {
            logger.warn(`Hook ${hookLabel} exited with code ${result.exitCode}: ${result.stderr}`);
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          const hookLabel =
            cmd.type === 'command' ? cmd.command : cmd.type === 'http' ? cmd.url : 'prompt';
          logger.error(`Hook execution error: ${hookLabel} — ${msg}`);
          results.push({ exitCode: 1, stdout: '', stderr: msg, timedOut: false });
        }
      }
    }

    // Capture the last updatedInput from any result
    let lastUpdatedInput: unknown;
    for (let i = results.length - 1; i >= 0; i--) {
      if (results[i].updatedInput !== undefined) {
        lastUpdatedInput = results[i].updatedInput;
        break;
      }
    }
    return {
      blocked: false,
      results,
      ...(lastUpdatedInput !== undefined && { updatedInput: lastUpdatedInput }),
    };
  }

  /** Check if a target string matches a matcher regex. */
  private matches(matcher: string | undefined, target: string): boolean {
    if (matcher === undefined) return true;
    try {
      return new RegExp(matcher).test(target);
    } catch {
      logger.warn(`Invalid hook matcher regex: ${matcher}`);
      return false;
    }
  }

  /** Dispatch to the correct handler based on hook command type. */
  private executeHook(cmd: HookCommandUnion, payload: HookStdinPayload): Promise<HookResult> {
    switch (cmd.type) {
      case 'http':
        return this.executeHttpHook(cmd, payload);
      case 'prompt':
        return this.executePromptHook(cmd, payload);
      case 'command':
      default:
        return this.executeCommand(cmd as HookCommand, payload);
    }
  }

  /** Execute an HTTP hook — sends payload to a URL and interprets JSON response. */
  private async executeHttpHook(
    cmd: HookHttpCommand,
    payload: HookStdinPayload,
  ): Promise<HookResult> {
    const timeout = cmd.timeout ?? 15_000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetch(cmd.url, {
        method: cmd.method ?? 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...cmd.headers,
        },
        body: cmd.method === 'GET' ? undefined : JSON.stringify(payload),
        signal: controller.signal,
      });

      clearTimeout(timer);
      const text = await response.text();
      let exitCode = response.ok ? 0 : 1;
      let updatedInput: unknown;

      try {
        const parsed = JSON.parse(text);
        if (parsed.block === true) exitCode = 2;
        if (parsed.updatedInput !== undefined) updatedInput = parsed.updatedInput;
      } catch {
        // Response wasn't JSON — that's fine
      }

      return { exitCode, stdout: text, stderr: '', timedOut: false, updatedInput };
    } catch (err: unknown) {
      clearTimeout(timer);
      const isTimeout = (err as any)?.name === 'AbortError';
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`HTTP hook ${isTimeout ? 'timed out' : 'failed'}: ${cmd.url} — ${msg}`);
      return { exitCode: 1, stdout: '', stderr: msg, timedOut: isTimeout };
    }
  }

  /** Execute a prompt hook — uses LLM to evaluate whether action should proceed. */
  private async executePromptHook(
    cmd: HookPromptCommand,
    payload: HookStdinPayload,
  ): Promise<HookResult> {
    try {
      // Resolve template placeholders
      let prompt = cmd.prompt;
      // Function replacers keep $& / $$ in commands and tool input literal
      prompt = prompt.replace(/\{\{tool_name\}\}/g, () => payload.tool_name ?? '');
      prompt = prompt.replace(/\{\{tool_input\}\}/g, () =>
        JSON.stringify(payload.tool_input ?? ''),
      );
      prompt = prompt.replace(/\{\{shell_command\}\}/g, () => payload.shell_command ?? '');
      prompt = prompt.replace(/\{\{event\}\}/g, () => payload.event);

      // Dynamic import to avoid circular deps
      const { LLMStream } = await import('../core/llm-stream.js');
      const { createModel } = await import('../providers/ai-sdk/index.js');
      const { config } = await import('../core/config.js');

      // Use cheapest available model
      const provider = (config.get('provider') ?? 'gemini') as
        | 'openai'
        | 'claude'
        | 'gemini'
        | 'mock'
        | 'ollama';
      const modelId = provider === 'gemini' ? 'gemini-2.0-flash-lite' : config.get('model');
      const model = createModel({ provider, model: modelId });

      const result = await LLMStream.generateObject<{ allow: boolean; reason: string }>({
        model,
        system:
          'You are a code safety reviewer. Respond with JSON: {"allow": boolean, "reason": string}. Be concise.',
        messages: [{ role: 'user', content: prompt }],
        schema: {
          type: 'object',
          properties: {
            allow: { type: 'boolean' },
            reason: { type: 'string' },
          },
          required: ['allow', 'reason'],
        },
        schemaName: 'HookDecision',
        turn: 0,
      });

      const decision = result.object;
      return {
        exitCode: decision.allow ? 0 : 2,
        stdout: JSON.stringify(decision),
        stderr: decision.allow ? '' : decision.reason,
        timedOut: false,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(`Prompt hook failed: ${msg}`);
      // On failure, allow the action (fail-open)
      return { exitCode: 0, stdout: '', stderr: msg, timedOut: false };
    }
  }

  /** Execute a single hook command with stdin payload and timeout. */
  private executeCommand(cmd: HookCommand, payload: HookStdinPayload): Promise<HookResult> {
    const timeout = cmd.timeout ?? DEFAULT_TIMEOUT;

    return new Promise<HookResult>((resolve) => {
      const child = spawn('sh', ['-c', cmd.command], {
        env: { ...process.env },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      let resolved = false;

      const timer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          child.kill();
          logger.warn(`Hook timed out after ${timeout}ms: ${cmd.command}`);
          resolve({ exitCode: 1, stdout, stderr, timedOut: true });
        }
      }, timeout);

      child.stdout.on('data', (data: Buffer) => {
        stdout += data.toString();
      });

      child.stderr.on('data', (data: Buffer) => {
        stderr += data.toString();
      });

      child.stdin.write(JSON.stringify(payload));
      child.stdin.end();

      child.on('close', (code: number | null) => {
        if (!resolved) {
          resolved = true;
          clearTimeout(timer);
          resolve({ exitCode: code ?? 1, stdout, stderr, timedOut: false });
        }
      });
    });
  }

  /** Load and concatenate global + project hook configs. */
  private loadConfig(): Partial<Record<HookEventType, HookEntry[]>> {
    const globalPath = path.join(process.env.HOME || '~', '.config', 'pistachio', 'hooks.json');
    const projectPath = path.join(process.cwd(), '.agent', 'hooks.json');

    const globalConfig = this.loadFile(globalPath);
    const projectConfig = this.loadFile(projectPath);

    // Concatenate entries per event type (global first)
    const result: Partial<Record<HookEventType, HookEntry[]>> = {};
    const allEvents: HookEventType[] = [
      'PreToolUse',
      'PostToolUse',
      'PostToolUseFailure',
      'PreBash',
      'PostBash',
      'SessionStart',
      'SessionEnd',
      'UserPromptSubmit',
      'PreCompact',
      'PostCompact',
      'PreUndo',
      'PostUndo',
      'SubagentStart',
      'SubagentStop',
      'Stop',
    ];

    for (const event of allEvents) {
      const globalEntries = globalConfig.hooks?.[event] || [];
      const projectEntries = projectConfig.hooks?.[event] || [];
      const combined = [...globalEntries, ...projectEntries];
      if (combined.length > 0) {
        result[event] = combined;
      }
    }

    const hookCount = Object.values(result).reduce((sum, arr) => sum + (arr?.length || 0), 0);
    if (hookCount > 0) {
      logger.info(`Loaded ${hookCount} hook entries from config`);
    }

    return result;
  }

  /** Load a single hooks.json file. Returns empty config on missing/invalid. */
  private loadFile(filePath: string): HooksConfig {
    try {
      if (!existsSync(filePath)) return {};
      const raw = readFileSync(filePath, 'utf-8');
      return JSON.parse(raw) as HooksConfig;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`Failed to load hooks config at ${filePath}: ${msg}`);
      return {};
    }
  }
}
