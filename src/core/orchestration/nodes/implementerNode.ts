import type { OrchestratorConfig, PipelineEventHandler, SharedState, PlanStep } from '../types.js';
import type { GraphState } from '../graph-types.js';
import { createPipelineAgent } from '../agent-factory.js';
import { buildImplementerPrompt } from '../prompts.js';
import { IMPLEMENTER_DEFINITION } from '../profiles.js';
import { logger } from '../../logger.js';
import { addReflection, reflectionFromError } from '../reflexion.js';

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

export async function runImplementerNode(
  state: GraphState,
  step: PlanStep,
  config: OrchestratorConfig,
  onEvent?: PipelineEventHandler,
): Promise<string> {
  const maxAttempts = IMPLEMENTER_DEFINITION.maxRetries + 1;
  const sharedStateAdapter = graphStateToSharedState(state);

  for (let iteration = 1; iteration <= maxAttempts; iteration++) {
    config.signal?.throwIfAborted();

    if (onEvent)
      onEvent({ type: 'agent-start', agentRole: 'implementer', iteration, timestamp: Date.now() });
    logger.info(
      `[NODE: implementer] ✦ Running (step ${step.order}, iteration ${iteration}/${maxAttempts}) — Executing surgical code changes...`,
    );

    const suffix = `${step.order}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const agent = createPipelineAgent(IMPLEMENTER_DEFINITION, config, suffix);
    const prompt = buildImplementerPrompt(sharedStateAdapter, step, iteration);

    try {
      const response = await agent.chat(prompt);
      if (onEvent)
        onEvent({
          type: 'agent-complete',
          agentRole: 'implementer',
          iteration,
          timestamp: Date.now(),
        });
      return response;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error(`[NODE: implementer] Iteration ${iteration} error: ${msg}`);
      addReflection(state.reflections, reflectionFromError('implementer', iteration, msg));

      if (iteration < maxAttempts && onEvent) {
        onEvent({
          type: 'agent-retry',
          agentRole: 'implementer',
          iteration,
          timestamp: Date.now(),
        });
      }
    }
  }

  return 'Error: Implementer failed after all retry attempts.';
}
