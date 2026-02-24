/**
 * Orchestrator — Pipeline state machine for multi-agent execution.
 *
 * Three strategy executors + public `orchestrate()` function:
 * - `executeDirect`: Implementer only
 * - `executePlanImplementReview`: Planner → Implementer → Reviewer(code)
 * - `executeFullPipeline`: Planner → Reviewer(plan) → Implementer → Reviewer(code)
 *
 * Reflexion: On gate rejection, reflection memory is built and injected on retry.
 * Safety: Depth guard, abort signal, reviewer errors → advisory pass.
 */

import type {
  AgentRole,
  OrchestratorConfig,
  PipelineEvent,
  PipelineEventHandler,
  ReviewVerdict,
  SharedState,
  StructuredPlan,
} from './types.js';
import {
  createReflectionMemory,
  addReflection,
  reflectionFromReview,
  reflectionFromError,
} from './reflexion.js';
import { triageTask } from './triage.js';
import { createPipelineAgent } from './agent-factory.js';
import {
  buildPlannerPrompt,
  buildPlanReviewPrompt,
  buildCodeReviewPrompt,
  buildImplementerPrompt,
  buildVerifierPrompt,
} from './prompts.js';
import {
  PLANNER_DEFINITION,
  REVIEWER_DEFINITION,
  IMPLEMENTER_DEFINITION,
  VERIFIER_DEFINITION,
} from './profiles.js';
import { logger } from '../logger.js';

// ── Depth Guard ──────────────────────────────────────────────────────────────

const MAX_ORCHESTRATION_DEPTH = 2;
let orchestrationDepth = 0;

/** Exported for testing — resets the depth counter. */
export function _resetDepth(): void {
  orchestrationDepth = 0;
}

// ── Result Type ──────────────────────────────────────────────────────────────

export interface OrchestrateResult {
  result: string;
  state: SharedState;
}

// ── Event Emitter Helper ─────────────────────────────────────────────────────

function emit(
  onEvent: PipelineEventHandler | undefined,
  type: PipelineEvent['type'],
  data?: Partial<Omit<PipelineEvent, 'type' | 'timestamp'>>,
): void {
  onEvent?.({ type, timestamp: Date.now(), ...data });
}

// ── JSON Extraction Helper ───────────────────────────────────────────────────

export function extractJson<T>(text: string): T | null {
  // Try code-fenced JSON first
  const fenceMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  if (fenceMatch) {
    try {
      return JSON.parse(fenceMatch[1].trim()) as T;
    } catch {
      // Fall through
    }
  }

  // Try raw JSON object extraction
  const braceStart = text.indexOf('{');
  const braceEnd = text.lastIndexOf('}');
  if (braceStart !== -1 && braceEnd > braceStart) {
    try {
      return JSON.parse(text.slice(braceStart, braceEnd + 1)) as T;
    } catch {
      // Fall through
    }
  }

  return null;
}

// ── Stage Runners ────────────────────────────────────────────────────────────

async function runPlanner(
  config: OrchestratorConfig,
  state: SharedState,
  onEvent?: PipelineEventHandler,
): Promise<StructuredPlan | null> {
  const maxAttempts = PLANNER_DEFINITION.maxRetries + 1;

  for (let iteration = 1; iteration <= maxAttempts; iteration++) {
    config.signal?.throwIfAborted();

    emit(onEvent, 'agent-start', { agentRole: 'planner', iteration });

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const agent = createPipelineAgent(PLANNER_DEFINITION, config, suffix);
    const prompt = buildPlannerPrompt(state, iteration);

    try {
      const response = await agent.chat(prompt);
      state.reasoningTraces.get('planner')?.push(response);

      const plan = extractJson<StructuredPlan>(response);
      if (plan && plan.steps && plan.steps.length > 0) {
        emit(onEvent, 'agent-complete', { agentRole: 'planner', iteration });
        return plan;
      }

      logger.warn(`Planner iteration ${iteration}: failed to extract valid plan JSON`);
      addReflection(
        state.reflections,
        reflectionFromError('planner', iteration, 'Failed to produce valid JSON plan output'),
      );

      if (iteration < maxAttempts) {
        emit(onEvent, 'agent-retry', { agentRole: 'planner', iteration });
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error(`Planner iteration ${iteration} error: ${msg}`);
      addReflection(state.reflections, reflectionFromError('planner', iteration, msg));

      if (iteration < maxAttempts) {
        emit(onEvent, 'agent-retry', { agentRole: 'planner', iteration });
      }
    }
  }

  return null;
}

async function runReviewer(
  config: OrchestratorConfig,
  state: SharedState,
  gate: 'plan' | 'code',
  onEvent?: PipelineEventHandler,
): Promise<ReviewVerdict> {
  config.signal?.throwIfAborted();

  emit(onEvent, 'agent-start', { agentRole: 'reviewer' });

  const suffix = `${gate}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const agent = createPipelineAgent(REVIEWER_DEFINITION, config, suffix);
  const prompt = gate === 'plan' ? buildPlanReviewPrompt(state) : buildCodeReviewPrompt(state);

  try {
    const response = await agent.chat(prompt);
    state.reasoningTraces.get('reviewer')?.push(response);

    const verdict = extractJson<ReviewVerdict>(response);
    if (verdict && typeof verdict.approved === 'boolean') {
      emit(onEvent, 'agent-complete', { agentRole: 'reviewer' });
      return verdict;
    }

    // Parse failure → advisory pass
    logger.warn(`Reviewer (${gate}): failed to extract verdict JSON — advisory pass`);
    emit(onEvent, 'agent-complete', { agentRole: 'reviewer' });
    return {
      approved: true,
      issues: [],
      suggestions: [],
      summary: 'Advisory pass — reviewer output could not be parsed.',
    };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error(`Reviewer (${gate}) error: ${msg} — advisory pass`);
    emit(onEvent, 'agent-complete', { agentRole: 'reviewer' });
    return {
      approved: true,
      issues: [],
      suggestions: [],
      summary: `Advisory pass — reviewer error: ${msg}`,
    };
  }
}

async function runImplementer(
  config: OrchestratorConfig,
  state: SharedState,
  onEvent?: PipelineEventHandler,
): Promise<string> {
  const maxAttempts = IMPLEMENTER_DEFINITION.maxRetries + 1;

  for (let iteration = 1; iteration <= maxAttempts; iteration++) {
    config.signal?.throwIfAborted();

    emit(onEvent, 'agent-start', { agentRole: 'implementer', iteration });

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const agent = createPipelineAgent(IMPLEMENTER_DEFINITION, config, suffix);
    const prompt = buildImplementerPrompt(state, iteration);

    try {
      const response = await agent.chat(prompt);
      state.reasoningTraces.get('implementer')?.push(response);
      emit(onEvent, 'agent-complete', { agentRole: 'implementer', iteration });
      return response;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error(`Implementer iteration ${iteration} error: ${msg}`);
      addReflection(state.reflections, reflectionFromError('implementer', iteration, msg));

      if (iteration < maxAttempts) {
        emit(onEvent, 'agent-retry', { agentRole: 'implementer', iteration });
      }
    }
  }

  return 'Error: Implementer failed after all retry attempts.';
}

async function runVerifier(
  config: OrchestratorConfig,
  state: SharedState,
  onEvent?: PipelineEventHandler,
): Promise<string> {
  const maxAttempts = VERIFIER_DEFINITION.maxRetries + 1;

  for (let iteration = 1; iteration <= maxAttempts; iteration++) {
    config.signal?.throwIfAborted();

    emit(onEvent, 'agent-start', { agentRole: 'verifier', iteration });

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const agent = createPipelineAgent(VERIFIER_DEFINITION, config, suffix);
    const prompt = buildVerifierPrompt(state, iteration);

    try {
      const response = await agent.chat(prompt);
      state.reasoningTraces.get('verifier')?.push(response);
      emit(onEvent, 'agent-complete', { agentRole: 'verifier', iteration });
      return response;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error(`Verifier iteration ${iteration} error: ${msg}`);
      addReflection(state.reflections, reflectionFromError('verifier', iteration, msg));

      if (iteration < maxAttempts) {
        emit(onEvent, 'agent-retry', { agentRole: 'verifier', iteration });
      }
    }
  }

  return 'Error: Verifier failed after all retry attempts.';
}

// ── Strategy Executors ───────────────────────────────────────────────────────

async function executeDirect(
  config: OrchestratorConfig,
  state: SharedState,
  onEvent?: PipelineEventHandler,
): Promise<string> {
  emit(onEvent, 'agent-start', { agentRole: 'implementer', data: { stage: 'CODING' } });
  logger.info('[PIPELINE] ⠋ Stage: [CODING]');
  const result = await runImplementer(config, state, onEvent);
  state.implementationSummary = result;
  return result;
}

async function executePlanImplementReview(
  config: OrchestratorConfig,
  state: SharedState,
  onEvent?: PipelineEventHandler,
): Promise<string> {
  const maxCycles = config.maxPipelineRetries ?? 2;

  emit(onEvent, 'agent-start', { agentRole: 'planner', data: { stage: 'PLANNING' } });
  logger.info('[PIPELINE] ⠋ Stage: [PLANNING]');
  // Planner
  const plan = await runPlanner(config, state, onEvent);
  if (!plan) {
    return 'Error: Planner failed to produce a valid plan after all attempts.';
  }
  state.plan = plan;

  for (let cycle = 0; cycle <= maxCycles; cycle++) {
    config.signal?.throwIfAborted();

    emit(onEvent, 'agent-start', { agentRole: 'implementer', data: { stage: 'CODING' } });
    logger.info('[PIPELINE] ⠋ Stage: [CODING]');
    // Implementer
    const implResult = await runImplementer(config, state, onEvent);
    state.implementationSummary = implResult;

    emit(onEvent, 'agent-start', { agentRole: 'verifier', data: { stage: 'VERIFYING' } });
    logger.info('[PIPELINE] ⠋ Stage: [VERIFYING]');
    // Verifier
    const verifierResult = await runVerifier(config, state, onEvent);
    state.verificationSummary = verifierResult;

    emit(onEvent, 'agent-start', { agentRole: 'reviewer', data: { stage: 'REVIEWING' } });
    logger.info('[PIPELINE] ⠋ Stage: [REVIEWING]');
    // Code review
    const codeReview = await runReviewer(config, state, 'code', onEvent);
    state.codeReview = codeReview;

    if (codeReview.approved) {
      emit(onEvent, 'gate-pass', { agentRole: 'reviewer', data: { gate: 'code' } });
      return implResult;
    }

    emit(onEvent, 'gate-fail', { agentRole: 'reviewer', data: { gate: 'code' } });

    // Reflexion for implementer
    addReflection(state.reflections, reflectionFromReview('implementer', cycle + 1, codeReview));

    if (cycle < maxCycles) {
      logger.info(
        `↺ Self-Correcting: Pipeline code review rejected (cycle ${cycle + 1}/${maxCycles + 1}) — retrying implementer`,
      );
    }
  }

  return state.implementationSummary ?? 'Error: Pipeline exhausted all retry cycles.';
}

async function executeFullPipeline(
  config: OrchestratorConfig,
  state: SharedState,
  onEvent?: PipelineEventHandler,
): Promise<string> {
  const maxCycles = config.maxPipelineRetries ?? 2;
  let currentCycle = 0;

  while (currentCycle <= maxCycles) {
    config.signal?.throwIfAborted();
    currentCycle++;

    emit(onEvent, 'agent-start', { agentRole: 'planner', data: { stage: 'PLANNING' } });
    logger.info('[PIPELINE] ⠋ Stage: [PLANNING]');
    // ── Gate 1: Plan review ────────────────────────────────────────────────
    let planApproved = false;
    for (let planCycle = 0; planCycle <= maxCycles; planCycle++) {
      config.signal?.throwIfAborted();

      const plan = await runPlanner(config, state, onEvent);
      if (!plan) {
        return 'Error: Planner failed to produce a valid plan after all attempts.';
      }
      state.plan = plan;

      emit(onEvent, 'agent-start', { agentRole: 'reviewer', data: { stage: 'REVIEWING PLAN' } });
      logger.info('[PIPELINE] ⠋ Stage: [REVIEWING PLAN]');
      const planReview = await runReviewer(config, state, 'plan', onEvent);
      state.planReview = planReview;

      if (planReview.approved) {
        emit(onEvent, 'gate-pass', { agentRole: 'reviewer', data: { gate: 'plan' } });
        planApproved = true;
        break;
      }

      emit(onEvent, 'gate-fail', { agentRole: 'reviewer', data: { gate: 'plan' } });
      addReflection(state.reflections, reflectionFromReview('planner', planCycle + 1, planReview));

      if (planCycle === maxCycles) {
        // Plan never approved — proceed with best-effort plan
        logger.warn(
          'Full pipeline: plan never approved after all cycles — proceeding with last plan',
        );
      }
    }

    emit(onEvent, 'agent-start', { agentRole: 'implementer', data: { stage: 'CODING' } });
    logger.info('[PIPELINE] ⠋ Stage: [CODING]');
    // ── Gate 2: Code review ────────────────────────────────────────────────
    let codeApproved = false;
    let needsReplan = false;

    for (let codeCycle = 0; codeCycle <= maxCycles; codeCycle++) {
      config.signal?.throwIfAborted();

      const implResult = await runImplementer(config, state, onEvent);
      state.implementationSummary = implResult;

      emit(onEvent, 'agent-start', { agentRole: 'verifier', data: { stage: 'VERIFYING' } });
      logger.info('[PIPELINE] ⠋ Stage: [VERIFYING]');
      const verifierResult = await runVerifier(config, state, onEvent);
      state.verificationSummary = verifierResult;

      emit(onEvent, 'agent-start', { agentRole: 'reviewer', data: { stage: 'REVIEWING' } });
      logger.info('[PIPELINE] ⠋ Stage: [REVIEWING]');
      const codeReview = await runReviewer(config, state, 'code', onEvent);
      state.codeReview = codeReview;

      if (codeReview.approved) {
        emit(onEvent, 'gate-pass', { agentRole: 'reviewer', data: { gate: 'code' } });
        codeApproved = true;
        return implResult;
      }

      emit(onEvent, 'gate-fail', { agentRole: 'reviewer', data: { gate: 'code' } });

      if (codeReview.requiresReplan) {
        logger.warn('↺ Self-Correcting: Reviewer requested a replan due to fundamental flaws.');
        needsReplan = true;
        addReflection(
          state.reflections,
          reflectionFromReview('planner', currentCycle + 1, codeReview),
        );
        break;
      }

      addReflection(
        state.reflections,
        reflectionFromReview('implementer', codeCycle + 1, codeReview),
      );

      if (codeCycle < maxCycles) {
        logger.info(
          `↺ Self-Correcting: Code review rejected (cycle ${codeCycle + 1}/${maxCycles + 1}) — retrying implementer`,
        );
      }
    }

    if (!needsReplan && !codeApproved) {
      return (
        state.implementationSummary ??
        'Error: Pipeline exhausted all retry cycles without approval.'
      );
    }
  }

  return state.implementationSummary ?? 'Error: Pipeline exhausted all global retry cycles.';
}

// ── Public API ───────────────────────────────────────────────────────────────

export async function orchestrate(
  userTask: string,
  config: OrchestratorConfig,
  onEvent?: PipelineEventHandler,
): Promise<OrchestrateResult> {
  // Depth guard
  if (orchestrationDepth >= MAX_ORCHESTRATION_DEPTH) {
    const msg = `Orchestration depth limit reached (${MAX_ORCHESTRATION_DEPTH}). Falling back to direct execution.`;
    logger.warn(msg);
    return {
      result: msg,
      state: createInitialState(userTask),
    };
  }

  orchestrationDepth++;
  try {
    config.signal?.throwIfAborted();

    // Triage
    const triageResult = await triageTask(config.model, userTask, config.signal);
    const state = createInitialState(userTask, triageResult);

    emit(onEvent, 'triage-complete', { data: triageResult });

    let result: string;
    try {
      switch (triageResult.strategy) {
        case 'direct':
          result = await executeDirect(config, state, onEvent);
          break;
        case 'plan-implement-review':
          result = await executePlanImplementReview(config, state, onEvent);
          break;
        case 'full-pipeline':
          result = await executeFullPipeline(config, state, onEvent);
          break;
        default:
          result = await executeFullPipeline(config, state, onEvent);
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error(`Pipeline error: ${msg}`);
      emit(onEvent, 'pipeline-error', { data: msg });
      result = `Error during pipeline execution: ${msg}`;
    }

    state.finalResult = result;
    emit(onEvent, 'pipeline-complete', { data: { strategy: triageResult.strategy } });

    return { result, state };
  } catch (error: unknown) {
    // Catch abort errors and other fatal issues at the top level
    const msg = error instanceof Error ? error.message : String(error);
    logger.error(`Orchestration error: ${msg}`);
    emit(onEvent, 'pipeline-error', { data: msg });
    return {
      result: `Error during orchestration: ${msg}`,
      state: createInitialState(userTask),
    };
  } finally {
    orchestrationDepth--;
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function createInitialState(
  userTask: string,
  triageResult?: import('./types.js').TriageResult,
): SharedState {
  return {
    triageResult: triageResult ?? {
      complexity: 'complex',
      obvious: false,
      risk: 'high',
      rationale: 'Default triage',
      strategy: 'full-pipeline',
    },
    reflections: createReflectionMemory(),
    reasoningTraces: new Map([
      ['planner', []],
      ['reviewer', []],
      ['implementer', []],
      ['verifier', []],
    ]),
    userTask,
  };
}
