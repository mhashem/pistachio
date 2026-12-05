/**
 * @module adapter/index
 * @description Composes the middleware pipeline into adaptTool/adaptTools functions.
 * Wraps Pistachio tools as AI SDK tools.
 */
import type { ToolSet } from 'ai';
import { jsonSchema, tool } from 'ai';
import type { Tool } from '../../types/tools.js';
import type { HookRunner } from '../../hooks/hook-runner.js';
import type { SnapshotManager } from '../../snapshots/snapshot-manager.js';
import type { AgentProfile } from '../../core/agent-profiles.js';
import type { SpinnerFns, HitlFn } from './middleware.js';
import type { FeedbackEvent } from '../../ui/state/types.js';
import { logger } from '../../core/logger.js';
import { composeMiddleware, type ToolExecutionContext } from './middleware.js';
import { profileGate } from './profile-gate.js';
import { planGate } from './plan-gate.js';
import { hitlMiddleware } from './hitl.js';
import { preHooksMiddleware, postHooksMiddleware } from './hooks.js';
import { snapshotMiddleware } from './snapshots.js';
import { truncateToolOutput } from './output.js';

/** The middleware pipeline order. */
const PIPELINE = [
  profileGate,
  planGate,
  hitlMiddleware,
  preHooksMiddleware,
  snapshotMiddleware,
  postHooksMiddleware,
];

/** Core tool execution — runs the actual tool and processes output. */
async function executeTool(ctx: ToolExecutionContext): Promise<string> {
  const { tool: t, args, spinnerFns, imageBufferRef } = ctx;

  try {
    logger.info(`[Tool] ${t.name} — args: ${JSON.stringify(args).slice(0, 200)}`);
    const result = await t.execute(args, { abortSignal: ctx.abortSignal });

    // Detect image results from browser_screenshot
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

    spinnerFns?.start('Thinking...');

    const raw = typeof result === 'string' ? result : JSON.stringify(result);
    const output = truncateToolOutput(raw, t.name);
    if (output.length < raw.length) {
      ctx.emitFeedback?.({
        type: 'output-truncated',
        toolName: t.name,
        originalChars: raw.length,
        keptChars: output.length,
        timestamp: Date.now(),
      });
    }
    logger.info(
      `[Tool] ${t.name} — output (${output.length} chars): ${output.slice(0, 300)}${output.length > 300 ? '…' : ''}`,
    );
    return output;
  } catch (error: any) {
    logger.error(`[Tool] ${t.name} — error: ${error.message}`);

    // PostToolUseFailure hook (fire-and-forget)
    if (ctx.hookRunner) {
      ctx.hookRunner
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
}

// The AI SDK runs a step's tool calls concurrently; two edits to one file would
// read the same original and the second write would drop the first.
// ponytail: one queue for every non-isSafe tool; per-path locks if parallel writes ever matter.
let mutationQueue: Promise<unknown> = Promise.resolve();

function executeSerialized(ctx: ToolExecutionContext): Promise<string> {
  if (ctx.tool.isSafe) return executeTool(ctx);
  const run = mutationQueue.then(() => executeTool(ctx));
  mutationQueue = run.catch(() => {});
  return run;
}

const pipeline = composeMiddleware(PIPELINE, executeSerialized);

/**
 * Local models often send a non-string argument as a JSON string (qwen3-coder sent edit_file's
 * `edits` that way, with raw newlines inside the strings, in every attempt of a run), and tool
 * calls recovered from text carry only strings. Parse such values back; leave anything that
 * isn't JSON as is.
 */
export function repairArgs(t: Tool, args: unknown): unknown {
  if (!args || typeof args !== 'object') return args;
  const props: Record<string, { type?: unknown }> = t.parameters?.properties ?? {};
  const repaired = { ...(args as Record<string, unknown>) };
  for (const [key, value] of Object.entries(repaired)) {
    const type = props[key]?.type; // a type list like ["string", "null"] may legitimately be a string
    if (typeof value !== 'string' || typeof type !== 'string' || type === 'string') continue;
    try {
      repaired[key] = JSON.parse(escapeControlCharsInStrings(value));
    } catch {
      // not JSON: the tool reports its own error
    }
  }
  return repaired;
}

/** Escapes raw newlines/tabs inside JSON string literals (invalid JSON, common in model output). */
function escapeControlCharsInStrings(json: string): string {
  const escapes: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };
  let out = '';
  let inString = false;
  for (let i = 0; i < json.length; i++) {
    const ch = json[i];
    if (inString && ch === '\\') {
      out += ch + (json[++i] ?? '');
      continue;
    }
    if (ch === '"') inString = !inString;
    out += inString ? (escapes[ch] ?? ch) : ch;
  }
  return out;
}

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
  emitFeedback?: (event: FeedbackEvent) => void,
) {
  return tool({
    description: t.description,
    inputSchema: jsonSchema(t.parameters) as any,
    execute: async (_args: any, options?: { abortSignal?: AbortSignal }) => {
      // Phase 4: Cooperative pause — block until resumed
      if (pauseGate) {
        await pauseGate.waitIfPaused();
      }

      // Stop global spinner for tool feedback
      spinnerFns?.stop();

      const ctx: ToolExecutionContext = {
        tool: t,
        args: repairArgs(t, _args),
        abortSignal: options?.abortSignal,
        spinnerFns,
        hitlFn,
        hookRunner,
        snapshotManager,
        planModeRef,
        destructivePatterns,
        profileRef,
        pauseGate,
        imageBufferRef,
        emitFeedback,
      };

      return pipeline(ctx);
    },
  });
}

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
  emitFeedback?: (event: FeedbackEvent) => void,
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
      emitFeedback,
    ) as any;
  }

  // Built-in fallback tool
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
