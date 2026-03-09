import type { OrchestratorConfig, PipelineEventHandler } from '../types.js';
import type { GraphState } from '../graph-types.js';
import { triageTask } from '../triage.js';
import { logger } from '../../logger.js';

export async function runTriageNode(
  state: GraphState,
  config: OrchestratorConfig,
  onEvent?: PipelineEventHandler,
): Promise<GraphState> {
  config.signal?.throwIfAborted();

  logger.info(`[NODE: triage] Analyzing task complexity...`);

  if (onEvent) {
    onEvent({
      type: 'agent-start',
      agentRole: 'planner', // Borrowing planner role for triage UI grouping
      timestamp: Date.now(),
    });
  }

  // Triage
  const triageResult = await triageTask(config.model, state.userTask, config.signal);

  if (onEvent) {
    onEvent({
      type: 'triage-complete',
      data: triageResult,
      timestamp: Date.now(),
    });
  }

  return {
    ...state,
    triage: triageResult,
  };
}
