/**
 * Higher-level span wrappers that enrich with domain-specific attributes.
 *
 * Each wrapper calls withSpan() from tracer.ts, adding semantic attributes
 * appropriate for the traced operation.
 */

import { withSpan } from './tracer.js';
import {
  GEN_AI_REQUEST_MODEL,
  GEN_AI_SYSTEM,
  GEN_AI_USAGE_INPUT_TOKENS,
  GEN_AI_USAGE_OUTPUT_TOKENS,
  PISTACHIO_AGENT_ROLE,
  PISTACHIO_AGENT_TURN,
  PISTACHIO_FINISH_REASON,
  PISTACHIO_PIPELINE_STAGE,
  PISTACHIO_STEP_COUNT,
  PISTACHIO_TOOL_NAME,
  PISTACHIO_TOOL_SAFE,
} from './attributes.js';

/**
 * Trace an agent turn (user message → response).
 */
export async function traceAgentTurn<T>(
  role: string,
  turn: number,
  fn: () => Promise<T>,
): Promise<T> {
  return withSpan(
    'agent.turn',
    {
      [PISTACHIO_AGENT_ROLE]: role,
      [PISTACHIO_AGENT_TURN]: turn,
    },
    fn,
  );
}

/**
 * Trace an LLM call (generate or stream).
 */
export async function traceLLMCall<T>(
  provider: string,
  model: string,
  turn: number,
  fn: () => Promise<T>,
): Promise<T> {
  return withSpan(
    'llm.call',
    {
      [GEN_AI_SYSTEM]: provider,
      [GEN_AI_REQUEST_MODEL]: model,
      [PISTACHIO_AGENT_TURN]: turn,
    },
    fn,
  );
}

/**
 * Trace a tool execution.
 */
export async function traceToolExecution<T>(
  toolName: string,
  isSafe: boolean,
  fn: () => Promise<T>,
): Promise<T> {
  return withSpan(
    'tool.execute',
    {
      [PISTACHIO_TOOL_NAME]: toolName,
      [PISTACHIO_TOOL_SAFE]: isSafe,
    },
    fn,
  );
}

/**
 * Trace a pipeline stage (planner, reviewer, implementer, verifier).
 */
export async function tracePipelineStage<T>(
  stage: string,
  role: string,
  fn: () => Promise<T>,
): Promise<T> {
  return withSpan(
    'pipeline.stage',
    {
      [PISTACHIO_PIPELINE_STAGE]: stage,
      [PISTACHIO_AGENT_ROLE]: role,
    },
    fn,
  );
}
