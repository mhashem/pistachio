import type {
  OrchestratorConfig,
  PipelineEventHandler,
  SharedState,
  PlanStep,
  VerifierVerdict,
} from '../types.js';
import type { GraphState } from '../graph-types.js';
import { createPipelineAgent } from '../agent-factory.js';
import { buildVerifierPrompt } from '../prompts.js';
import { VERIFIER_DEFINITION } from '../profiles.js';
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

/**
 * S4: Heuristic check for obvious failure indicators in output.
 * Acts as a safety net: if structured output says "passed: true"
 * but the output clearly contains failure indicators, override.
 */
function containsObviousFailure(output: string): boolean {
  if (!output) return false;
  const lower = output.toLowerCase();
  const failPatterns = [
    /\bFAIL\b/, // Test frameworks
    /exit\s*(code|status)\s*[1-9]/i,
    /\berror\b.*\b(compil|build|test)\b/i,
    /\b\d+ failing\b/i,
    /\bcommand failed\b/i,
    /\btsc.*error\b/i,
  ];
  return failPatterns.some((p) => p.test(output));
}

const VERIFIER_VERDICT_SCHEMA = {
  type: 'object',
  properties: {
    passed: {
      type: 'boolean',
      description: 'Whether the verification passed (true) or failed (false)',
    },
    command: { type: 'string', description: 'The exact command that was run to verify' },
    output: {
      type: 'string',
      description: 'The relevant output or error message from the command',
    },
    summary: { type: 'string', description: 'One-line summary of the verification result' },
  },
  required: ['passed', 'command', 'summary'],
};

export async function runVerifierNode(
  state: GraphState,
  step: PlanStep,
  implementationSummary: string,
  config: OrchestratorConfig,
  onEvent?: PipelineEventHandler,
): Promise<VerifierVerdict> {
  const maxAttempts = VERIFIER_DEFINITION.maxRetries + 1;
  const sharedStateAdapter = graphStateToSharedState(state);

  for (let iteration = 1; iteration <= maxAttempts; iteration++) {
    config.signal?.throwIfAborted();

    if (onEvent)
      onEvent({ type: 'agent-start', agentRole: 'verifier', iteration, timestamp: Date.now() });
    logger.info(
      `[NODE: verifier] ✦ Running (step ${step.order}, iteration ${iteration}/${maxAttempts}) — Empirically validating changes...`,
    );

    const suffix = `${step.order}-v-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const agent = createPipelineAgent(VERIFIER_DEFINITION, config, suffix);
    const prompt = buildVerifierPrompt(sharedStateAdapter, step, implementationSummary, iteration);

    try {
      const verdict = await agent.generateObject<VerifierVerdict>(prompt, VERIFIER_VERDICT_SCHEMA, {
        schemaName: 'VerifierVerdict',
        schemaDescription: 'A structured evaluation of a single implemented step',
      });

      // Safety net heuristic
      if (verdict.passed && verdict.output && containsObviousFailure(verdict.output)) {
        logger.warn(
          `[NODE: verifier] Verdict claimed 'passed' but output contains failure indicators. Overriding to failed.`,
        );
        verdict.passed = false;
        verdict.summary = 'Heuristic override: Output contains errors. ' + verdict.summary;
      }

      if (onEvent)
        onEvent({
          type: 'agent-complete',
          agentRole: 'verifier',
          iteration,
          timestamp: Date.now(),
        });
      return verdict;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error(`[NODE: verifier] Iteration ${iteration} error: ${msg}`);
      addReflection(state.reflections, reflectionFromError('verifier', iteration, msg));

      if (iteration < maxAttempts && onEvent) {
        onEvent({ type: 'agent-retry', agentRole: 'verifier', iteration, timestamp: Date.now() });
      }
    }
  }

  return { passed: false, command: 'none', summary: 'Verifier failed after all retry attempts.' };
}
