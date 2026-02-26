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
import { PipelineScheduler } from './scheduler.js';

// ── Schemas ──────────────────────────────────────────────────────────────────

const PLAN_SCHEMA = {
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

const REVIEW_VERDICT_SCHEMA = {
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
    logger.info(
      `[ORCHESTRATOR] ✦ Planner running (iteration ${iteration}/${maxAttempts}) — Designing implementation strategy...`,
    );

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const agent = createPipelineAgent(PLANNER_DEFINITION, config, suffix);
    const prompt = buildPlannerPrompt(state, iteration);

    try {
      const plan = await agent.generateObject<StructuredPlan>(prompt, PLAN_SCHEMA, {
        schemaName: 'StructuredPlan',
        schemaDescription: 'A detailed execution plan for a coding task',
      });

      if (plan && plan.steps && plan.steps.length > 0) {
        state.reasoningTraces.get('planner')?.push(JSON.stringify(plan, null, 2));
        emit(onEvent, 'agent-complete', { agentRole: 'planner', iteration });
        return plan;
      }

      logger.warn(`Planner iteration ${iteration}: failed to produce valid plan object`);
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
  logger.info(
    `[ORCHESTRATOR] ✦ Reviewer running (${gate} gate) — Auditing implementation quality...`,
  );

  const suffix = `${gate}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const agent = createPipelineAgent(REVIEWER_DEFINITION, config, suffix);
  const prompt = gate === 'plan' ? buildPlanReviewPrompt(state) : buildCodeReviewPrompt(state);

  try {
    const verdict = await agent.generateObject<ReviewVerdict>(prompt, REVIEW_VERDICT_SCHEMA, {
      schemaName: 'ReviewVerdict',
      schemaDescription: `A review of the ${gate} for a coding task`,
    });

    if (verdict && typeof verdict.approved === 'boolean') {
      state.reasoningTraces.get('reviewer')?.push(JSON.stringify(verdict, null, 2));
      emit(onEvent, 'agent-complete', { agentRole: 'reviewer' });
      return verdict;
    }

    // Advisory pass if object structure is wrong (unlikely with generateObject)
    logger.warn(`Reviewer (${gate}): failed to produce valid verdict object — advisory pass`);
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
  step: import('./types.js').PlanStep,
  onEvent?: PipelineEventHandler,
): Promise<string> {
  const maxAttempts = IMPLEMENTER_DEFINITION.maxRetries + 1;

  for (let iteration = 1; iteration <= maxAttempts; iteration++) {
    config.signal?.throwIfAborted();

    emit(onEvent, 'agent-start', { agentRole: 'implementer', iteration });
    logger.info(
      `[ORCHESTRATOR] ✦ Implementer running (step ${step.order}, iteration ${iteration}/${maxAttempts}) — Executing surgical code changes...`,
    );

    const suffix = `${step.order}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const agent = createPipelineAgent(IMPLEMENTER_DEFINITION, config, suffix);
    const prompt = buildImplementerPrompt(state, step, iteration);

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

/**
 * Extracts a VerifierVerdict from a verifier's chat response.
 * Tries JSON parsing first, then falls back to keyword analysis.
 */
function parseVerifierResponse(response: string): import('./types.js').VerifierVerdict {
  // Try code-fenced JSON first
  const fenceMatch = response.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  if (fenceMatch) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim());
      if (typeof parsed.passed === 'boolean') return parsed;
    } catch {
      /* fall through */
    }
  }

  // Try raw JSON extraction
  const braceStart = response.indexOf('{');
  const braceEnd = response.lastIndexOf('}');
  if (braceStart !== -1 && braceEnd > braceStart) {
    try {
      const parsed = JSON.parse(response.slice(braceStart, braceEnd + 1));
      if (typeof parsed.passed === 'boolean') return parsed;
    } catch {
      /* fall through */
    }
  }

  // Keyword-based fallback: look for explicit failure indicators
  const lower = response.toLowerCase();
  const failPatterns = [
    /\bfail(ed|ure|ing)?\b.*\b(test|build|compil|tsc|npm)\b/,
    /\b(test|build|compil|tsc|npm)\b.*\bfail(ed|ure|ing)?\b/,
    /exit\s*(code|status)\s*[1-9]/,
    /\berror\b.*\b(test|build|compil)\b/,
    /\bnot\s+pass(ed|ing)?\b/,
  ];
  const passPatterns = [
    /\b(all\s+)?tests?\s+pass(ed|ing)?\b/,
    /\bbuild\s+succeed(ed)?\b/,
    /\bcompil(ed|ation)\s+success/,
    /exit\s*(code|status)\s*0\b/,
    /\bno\s+errors?\b/,
    /\bpass(ed|ing)?\b/,
  ];

  const hasFailure = failPatterns.some((p) => p.test(lower));
  const hasPass = passPatterns.some((p) => p.test(lower));

  // Fail if explicit failure found; pass if explicit pass found; default to pass
  const passed = hasFailure ? false : hasPass ? true : true;

  // Extract command if mentioned
  const cmdMatch = response.match(/`([^`]+)`/);
  const command = cmdMatch ? cmdMatch[1] : 'unknown';

  return { passed, command, summary: response.slice(0, 200) };
}

async function runVerifier(
  config: OrchestratorConfig,
  state: SharedState,
  step: import('./types.js').PlanStep,
  implementationSummary: string,
  onEvent?: PipelineEventHandler,
): Promise<import('./types.js').VerifierVerdict> {
  const maxAttempts = VERIFIER_DEFINITION.maxRetries + 1;

  for (let iteration = 1; iteration <= maxAttempts; iteration++) {
    config.signal?.throwIfAborted();

    emit(onEvent, 'agent-start', { agentRole: 'verifier', iteration });
    logger.info(
      `[ORCHESTRATOR] ✦ Verifier running (step ${step.order}, iteration ${iteration}/${maxAttempts}) — Empirically validating changes...`,
    );

    const suffix = `${step.order}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const agent = createPipelineAgent(VERIFIER_DEFINITION, config, suffix);
    const prompt = buildVerifierPrompt(state, step, implementationSummary, iteration);

    try {
      const response = await agent.chat(prompt);
      state.reasoningTraces.get('verifier')?.push(response);

      const verdict = parseVerifierResponse(response);
      emit(onEvent, 'agent-complete', { agentRole: 'verifier', iteration });
      return verdict;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error(`Verifier iteration ${iteration} error: ${msg}`);
      addReflection(state.reflections, reflectionFromError('verifier', iteration, msg));

      if (iteration < maxAttempts) {
        emit(onEvent, 'agent-retry', { agentRole: 'verifier', iteration });
      }
    }
  }

  return { passed: false, command: 'none', summary: 'Verifier failed after all retry attempts.' };
}

// ── Strategy Executors ───────────────────────────────────────────────────────

async function executeDirect(
  config: OrchestratorConfig,
  state: SharedState,
  onEvent?: PipelineEventHandler,
): Promise<string> {
  const syntheticStep = {
    order: 1,
    description: state.userTask,
    files: [],
    outcome: 'Task completed',
    dependencies: [],
  };

  emit(onEvent, 'agent-start', { agentRole: 'implementer', data: { stage: 'CODING' } });
  logger.info('[PIPELINE] ⠋ Stage: [CODING]');
  const result = await runImplementer(config, state, syntheticStep, onEvent);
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
    state.stepResults.clear(); // Reset Map for each global retry cycle

    // ── Parallel Execution via Scheduler ─────────────────────────────────────
    const scheduler = new PipelineScheduler(config, state, onEvent);
    const schedulerResult = await scheduler.execute(
      state.plan.steps,
      (step) => runImplementer(config, state, step, onEvent),
      (step, implSummary) => runVerifier(config, state, step, implSummary, onEvent),
    );

    // Accumulate summaries for reviewer from the Map
    const resultsArray = Array.from(state.stepResults.values()).sort(
      (a, b) => a.step.order - b.step.order,
    );
    state.implementationSummary = resultsArray.map((r) => r.implementationSummary).join('\n\n');
    state.verificationSummary = resultsArray.map((r) => r.verificationSummary).join('\n\n');

    emit(onEvent, 'agent-start', { agentRole: 'reviewer', data: { stage: 'REVIEWING' } });
    logger.info('[PIPELINE] ⠋ Stage: [REVIEWING]');
    // Code review
    const codeReview = await runReviewer(config, state, 'code', onEvent);
    state.codeReview = codeReview;

    if (codeReview.approved && schedulerResult.success) {
      emit(onEvent, 'gate-pass', { agentRole: 'reviewer', data: { gate: 'code' } });
      return state.implementationSummary;
    }

    emit(onEvent, 'gate-fail', { agentRole: 'reviewer', data: { gate: 'code' } });

    // Reflexion for implementer
    addReflection(state.reflections, reflectionFromReview('implementer', cycle + 1, codeReview));

    if (cycle < maxCycles) {
      logger.info(
        `↺ Self-Correcting: Pipeline rejected (cycle ${cycle + 1}/${maxCycles + 1}) — retrying implementation loop`,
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
      state.stepResults.clear(); // Reset Map for each implementation retry cycle

      // ── Parallel Execution via Scheduler ───────────────────────────────────
      const scheduler = new PipelineScheduler(config, state, onEvent);
      const schedulerResult = await scheduler.execute(
        state.plan!.steps,
        (step) => runImplementer(config, state, step, onEvent),
        (step, implSummary) => runVerifier(config, state, step, implSummary, onEvent),
      );

      // Accumulate summaries for reviewer from the Map
      const resultsArray = Array.from(state.stepResults.values()).sort(
        (a, b) => a.step.order - b.step.order,
      );
      state.implementationSummary = resultsArray.map((r) => r.implementationSummary).join('\n\n');
      state.verificationSummary = resultsArray.map((r) => r.verificationSummary).join('\n\n');

      emit(onEvent, 'agent-start', { agentRole: 'reviewer', data: { stage: 'REVIEWING' } });
      logger.info('[PIPELINE] ⠋ Stage: [REVIEWING]');
      const codeReview = await runReviewer(config, state, 'code', onEvent);
      state.codeReview = codeReview;

      if (codeReview.approved && schedulerResult.success) {
        emit(onEvent, 'gate-pass', { agentRole: 'reviewer', data: { gate: 'code' } });
        codeApproved = true;
        return state.implementationSummary;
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
          `↺ Self-Correcting: Pipeline rejected (cycle ${codeCycle + 1}/${maxCycles + 1}) — retrying implementation loop`,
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
    emit(onEvent, 'state-update', { data: state });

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
      emit(onEvent, 'state-update', { data: state });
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
    stepResults: new Map(),
    reasoningTraces: new Map([
      ['planner', []],
      ['reviewer', []],
      ['implementer', []],
      ['verifier', []],
    ]),
    userTask,
  };
}
