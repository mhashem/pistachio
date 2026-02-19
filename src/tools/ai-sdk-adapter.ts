import { tool, jsonSchema } from 'ai';
import type { ToolSet } from 'ai';
import type { Tool } from '../types/tools.js';
import { logger } from '../core/logger.js';

/**
 * Maximum characters kept from a single tool result before truncation.
 */
const MAX_TOOL_OUTPUT = 20_000;

export type HitlFn = (
  toolName: string,
  args: unknown,
  message?: string,
) => Promise<boolean>;

export interface SpinnerFns {
  stop: () => void;
  start: (text: string) => void;
}

/**
 * Truncates tool output to MAX_TOOL_OUTPUT characters.
 */
function truncateToolOutput(raw: unknown, toolName: string): string {
  const str = typeof raw === 'string' ? raw : JSON.stringify(raw);
  if (str.length <= MAX_TOOL_OUTPUT) return str;
  logger.debug(`Tool output truncated for ${toolName}: ${str.length} → ${MAX_TOOL_OUTPUT} chars`);
  return (
    str.slice(0, MAX_TOOL_OUTPUT) +
    `\n\n[Output truncated — ${str.length.toLocaleString()} chars total, showing first ${MAX_TOOL_OUTPUT.toLocaleString()}]`
  );
}

/**
 * Converts a Pistachio Tool into an AI SDK tool definition.
 * Preserves isSafe/HITL semantics via execute wrapper.
 * Preserves spinner management and output truncation.
 */
export function adaptTool(
  t: Tool,
  hitlFn?: HitlFn,
  spinnerFns?: SpinnerFns,
) {
  return tool({
    description: t.description,
    inputSchema: jsonSchema(t.parameters) as any,
    execute: async (args: any) => {
      // 1. Stop global spinner for tool feedback
      spinnerFns?.stop();

      // 2. HITL check for unsafe tools
      if (!t.isSafe && hitlFn) {
        const msg = t.confirmMessage?.(args);
        const confirmed = await hitlFn(t.name, args, msg);
        if (!confirmed) {
          logger.info(`Tool execution cancelled by user: ${t.name}`);
          spinnerFns?.start('Thinking...');
          return 'Error: Execution cancelled by user.';
        }
      }

      try {
        logger.info(`Executing tool: ${t.name} with args: ${JSON.stringify(args)}`);
        const result = await t.execute(args);

        // 3. Resume global spinner
        spinnerFns?.start('Thinking...');

        // 4. Truncate output
        return truncateToolOutput(result, t.name);
      } catch (error: any) {
        logger.error(`Error executing tool ${t.name}: ${error.message}`);
        spinnerFns?.start('Thinking...');
        return `Error: ${error.message}`;
      }
    },
  });
}

/**
 * Converts a map of Pistachio Tools into AI SDK tools record.
 */
export function adaptTools(
  tools: Tool[],
  hitlFn?: HitlFn,
  spinnerFns?: SpinnerFns,
): ToolSet {
  const result: ToolSet = {};
  for (const t of tools) {
    result[t.name] = adaptTool(t, hitlFn, spinnerFns) as any;
  }
  return result;
}
