import type {
  OrchestratorConfig,
  PipelineEventHandler,
  StepExecutionResult,
  PlanStep,
} from '../types.js';
import type { GraphState } from '../graph-types.js';
import { runImplementerNode } from './implementerNode.js';
import { runVerifierNode } from './verifierNode.js';
import { logger } from '../../logger.js';

export async function runExecutorNode(
  state: GraphState,
  config: OrchestratorConfig,
  onEvent?: PipelineEventHandler,
): Promise<GraphState> {
  if (!state.plan || !state.plan.steps) {
    logger.warn('[NODE: executor] No plan found. Transitioning to error.');
    return { ...state, error: 'No execution plan provided.' };
  }

  const steps = state.plan.steps;
  const totalSteps = steps.length;
  let hasFailures = false;

  logger.info(`[NODE: executor] Starting sequential step loop (${totalSteps} total)`);

  for (const step of steps) {
    config.signal?.throwIfAborted();

    // Check if we already succeeded this step in a previous edge loop
    if (state.stepResults.get(step.order)?.success) {
      continue;
    }

    // Initialize step result
    state.stepResults.set(step.order, {
      step,
      status: 'running',
      implementationSummary: '',
      verificationSummary: '',
      timestamp: Date.now(),
      success: false,
    });

    if (onEvent) onEvent({ type: 'state-update', data: state, timestamp: Date.now() });

    try {
      // 1. IMPLEMENT
      const implSummary = await runImplementerNode(state, step, config, onEvent);

      // 2. VERIFY
      const verifierVerdict = await runVerifierNode(state, step, implSummary, config, onEvent);

      const success = verifierVerdict.passed;
      const verifierSummary = `[${success ? 'PASS' : 'FAIL'}] ${verifierVerdict.command}: ${verifierVerdict.summary}`;

      const result: StepExecutionResult = {
        step,
        status: success ? 'completed' : 'failed',
        implementationSummary: implSummary,
        verificationSummary: verifierSummary,
        timestamp: Date.now(),
        success,
      };

      state.stepResults.set(step.order, result);

      if (!success) {
        hasFailures = true;
        logger.warn(
          `[NODE: executor] Step ${step.order} failed verification. Breaking execution loop.`,
        );
        break; // Stop executing further steps and return state (critic node will handle retry/replan)
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error(`[NODE: executor] Step ${step.order} threw error: ${msg}`);

      state.stepResults.set(step.order, {
        step,
        status: 'failed',
        implementationSummary: 'Error during execution',
        verificationSummary: '',
        timestamp: Date.now(),
        success: false,
        error: msg,
      });
      hasFailures = true;
      break;
    } finally {
      if (onEvent) onEvent({ type: 'state-update', data: state, timestamp: Date.now() });
    }
  }

  // Update history
  const summaries = Array.from(state.stepResults.values()).map(
    (r) => `Step ${r.step.order}: ${r.status}`,
  );

  return {
    ...state,
    history: [
      ...state.history,
      {
        node: 'executor',
        timestamp: Date.now(),
        outputSummary: `Executor pass finished. Results: ${summaries.join(', ')}`,
      },
    ],
  };
}
