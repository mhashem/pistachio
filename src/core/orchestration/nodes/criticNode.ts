import type { GraphState } from '../graph-types.js';
import type { OrchestratorConfig, PipelineEventHandler } from '../types.js';
import { logger } from '../../logger.js';
import { addReflection, reflectionFromError } from '../reflexion.js';

/**
 * Critic Node
 * Evaluates the results from the Executor node.
 * If there are failures, it generates reflections and determines if we should:
 * 1. Retry the implementation (minor fix)
 * 2. Route back to the Planner (architectural roadblock)
 * 3. Give up (max retries reached)
 */
export async function runCriticNode(
  state: GraphState,
  config: OrchestratorConfig,
  onEvent?: PipelineEventHandler,
): Promise<GraphState> {
  logger.info(`[NODE: critic] ✦ Analyzing executor results...`);

  const results = Array.from(state.stepResults.values());
  const failures = results.filter((r) => !r.success);

  if (failures.length === 0) {
    logger.info(`[NODE: critic] All steps passed. Proceeding to code review.`);
    return state;
  }

  logger.warn(`[NODE: critic] Detected ${failures.length} failed steps.`);

  // Basic reflection generation based on failures
  for (const failure of failures) {
    const errorMsg = failure.error || failure.verificationSummary || 'Unknown failure';
    addReflection(
      state.reflections,
      reflectionFromError('implementer', 1, `Step ${failure.step.order} failed: ${errorMsg}`),
    );
  }

  // Update history
  const updatedHistory = [
    ...state.history,
    {
      node: 'critic' as const,
      timestamp: Date.now(),
      outputSummary: `Generated reflections for ${failures.length} failed steps.`,
    },
  ];

  return {
    ...state,
    history: updatedHistory,
  };
}
