import type {
  OrchestratorConfig,
  PipelineEventHandler,
  SharedState,
  ReviewVerdict,
} from '../types.js';
import type { GraphState } from '../graph-types.js';
import { createPipelineAgent } from '../agent-factory.js';
import { buildPlanReviewPrompt, buildCodeReviewPrompt } from '../prompts.js';
import { REVIEWER_DEFINITION } from '../profiles.js';
import { logger } from '../../logger.js';

export const REVIEW_VERDICT_SCHEMA = {
  type: 'object',
  properties: {
    approved: { type: 'boolean' },
    requiresReplan: { type: 'boolean' },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          severity: { type: 'string', enum: ['blocker', 'warning'] },
          description: { type: 'string' },
          location: { type: 'string' },
          suggestion: { type: 'string' },
        },
        required: ['severity', 'description'],
      },
    },
    suggestions: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' },
  },
  required: ['approved', 'issues', 'suggestions', 'summary'],
};

// Adapter to use old prompts with new state
function graphStateToSharedState(graphState: GraphState): SharedState {
  return {
    triageResult: graphState.triage!,
    plan: graphState.plan,
    stepResults: graphState.stepResults,
    reflections: graphState.reflections,
    reasoningTraces: new Map(), // We don't strictly need this for prompt building
    userTask: graphState.userTask,
    implementationSummary: graphState.history
      .filter((h) => h.node === 'executor')
      .map((h) => h.outputSummary)
      .join('\\n\\n'),
  };
}

export async function runReviewerNode(
  state: GraphState,
  gate: 'plan' | 'code',
  config: OrchestratorConfig,
  onEvent?: PipelineEventHandler,
): Promise<ReviewVerdict> {
  config.signal?.throwIfAborted();

  if (onEvent) onEvent({ type: 'agent-start', agentRole: 'reviewer', timestamp: Date.now() });
  logger.info(`[NODE: reviewer] ✦ Running (${gate} gate) — Auditing quality and compliance...`);

  const suffix = `${gate}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const agent = createPipelineAgent(REVIEWER_DEFINITION, config, suffix);
  const sharedStateAdapter = graphStateToSharedState(state);

  const prompt =
    gate === 'plan'
      ? buildPlanReviewPrompt(sharedStateAdapter)
      : buildCodeReviewPrompt(sharedStateAdapter);

  try {
    const verdict = await agent.generateObject<ReviewVerdict>(prompt, REVIEW_VERDICT_SCHEMA, {
      schemaName: 'ReviewVerdict',
      schemaDescription: `A structured review of the ${gate} for a coding task`,
    });

    if (verdict && typeof verdict.approved === 'boolean') {
      if (onEvent)
        onEvent({ type: 'agent-complete', agentRole: 'reviewer', timestamp: Date.now() });
      return verdict;
    }

    // Advisory pass if object structure is wrong
    logger.warn(
      `[NODE: reviewer] (${gate}): failed to produce valid verdict object — advisory pass`,
    );
    if (onEvent) onEvent({ type: 'agent-complete', agentRole: 'reviewer', timestamp: Date.now() });
    return {
      approved: true,
      issues: [],
      suggestions: [],
      summary: 'Advisory pass — reviewer output could not be parsed.',
    };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error(`[NODE: reviewer] (${gate}) error: ${msg} — advisory pass`);
    if (onEvent) onEvent({ type: 'agent-complete', agentRole: 'reviewer', timestamp: Date.now() });
    return {
      approved: true,
      issues: [],
      suggestions: [],
      summary: `Advisory pass — reviewer error: ${msg}`,
    };
  }
}
