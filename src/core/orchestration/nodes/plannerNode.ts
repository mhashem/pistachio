import type {
  OrchestratorConfig,
  PipelineEventHandler,
  StructuredPlan,
  SharedState,
} from '../types.js';
import type { GraphState } from '../graph-types.js';
import { createPipelineAgent } from '../agent-factory.js';
import { buildPlannerPrompt } from '../prompts.js';
import { PLANNER_DEFINITION } from '../profiles.js';
import { logger } from '../../logger.js';
import { addReflection, reflectionFromError } from '../reflexion.js';

export const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          order: { type: 'number' },
          description: { type: 'string' },
          files: { type: 'array', items: { type: 'string' } },
          outcome: { type: 'string' },
          dependencies: {
            type: 'array',
            items: { type: 'number' },
            description: 'Orders of steps that must finish before this one starts',
          },
        },
        required: ['order', 'description', 'files', 'outcome', 'dependencies'],
      },
    },
    newFiles: { type: 'array', items: { type: 'string' } },
    modifiedFiles: { type: 'array', items: { type: 'string' } },
    acceptanceCriteria: { type: 'array', items: { type: 'string' } },
    signatures: { type: 'array', items: { type: 'string' } },
  },
  required: ['summary', 'steps', 'newFiles', 'modifiedFiles', 'acceptanceCriteria', 'signatures'],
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
    // Add other fields as needed
  };
}

export async function runPlannerNode(
  state: GraphState,
  config: OrchestratorConfig,
  onEvent?: PipelineEventHandler,
): Promise<GraphState> {
  const maxAttempts = PLANNER_DEFINITION.maxRetries + 1;
  const sharedStateAdapter = graphStateToSharedState(state);

  for (let iteration = 1; iteration <= maxAttempts; iteration++) {
    config.signal?.throwIfAborted();

    if (onEvent)
      onEvent({ type: 'agent-start', agentRole: 'planner', iteration, timestamp: Date.now() });
    logger.info(`[NODE: planner] ✦ Running (iteration ${iteration}/${maxAttempts})...`);

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const agent = createPipelineAgent(PLANNER_DEFINITION, config, suffix);
    const prompt = buildPlannerPrompt(sharedStateAdapter, iteration);

    try {
      const plan = await agent.generateObject<StructuredPlan>(prompt, PLAN_SCHEMA, {
        schemaName: 'StructuredPlan',
        schemaDescription: 'A detailed execution plan for a coding task',
      });

      if (plan && plan.steps && plan.steps.length > 0) {
        if (onEvent)
          onEvent({
            type: 'agent-complete',
            agentRole: 'planner',
            iteration,
            timestamp: Date.now(),
          });
        return {
          ...state,
          plan,
        };
      }

      logger.warn(`[NODE: planner] Iteration ${iteration}: failed to produce valid plan object`);
      addReflection(
        state.reflections,
        reflectionFromError('planner', iteration, 'Failed to produce valid JSON plan output'),
      );

      if (iteration < maxAttempts && onEvent) {
        onEvent({ type: 'agent-retry', agentRole: 'planner', iteration, timestamp: Date.now() });
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error(`[NODE: planner] Iteration ${iteration} error: ${msg}`);
      addReflection(state.reflections, reflectionFromError('planner', iteration, msg));

      if (iteration < maxAttempts && onEvent) {
        onEvent({ type: 'agent-retry', agentRole: 'planner', iteration, timestamp: Date.now() });
      }
    }
  }

  return {
    ...state,
    error: 'Planner failed to produce a valid plan after all attempts.',
  };
}
