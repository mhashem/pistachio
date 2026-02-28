/**
 * Semantic attribute constants for OpenTelemetry spans.
 *
 * Follows GenAI semantic conventions where applicable.
 * Pistachio-specific attributes use the `pistachio.` prefix.
 */

// GenAI conventions
export const GEN_AI_SYSTEM = 'gen_ai.system';
export const GEN_AI_REQUEST_MODEL = 'gen_ai.request.model';
export const GEN_AI_RESPONSE_MODEL = 'gen_ai.response.model';
export const GEN_AI_USAGE_INPUT_TOKENS = 'gen_ai.usage.input_tokens';
export const GEN_AI_USAGE_OUTPUT_TOKENS = 'gen_ai.usage.output_tokens';
export const GEN_AI_REQUEST_MAX_TOKENS = 'gen_ai.request.max_tokens';

// Pistachio-specific
export const PISTACHIO_TOOL_NAME = 'pistachio.tool.name';
export const PISTACHIO_TOOL_SAFE = 'pistachio.tool.is_safe';
export const PISTACHIO_PIPELINE_STAGE = 'pistachio.pipeline.stage';
export const PISTACHIO_PIPELINE_STRATEGY = 'pistachio.pipeline.strategy';
export const PISTACHIO_AGENT_ROLE = 'pistachio.agent.role';
export const PISTACHIO_AGENT_TURN = 'pistachio.agent.turn';
export const PISTACHIO_SESSION_ID = 'pistachio.session.id';
export const PISTACHIO_STEP_COUNT = 'pistachio.step.count';
export const PISTACHIO_FINISH_REASON = 'pistachio.finish_reason';
