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
  PlanRefinement,
  PlanStep,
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
  buildRefinementPrompt,
} from './prompts.js';
import {
  PLANNER_DEFINITION,
  REVIEWER_DEFINITION,
  IMPLEMENTER_DEFINITION,
  VERIFIER_DEFINITION,
} from './profiles.js';
import { logger } from '../logger.js';
import { session } from '../session.js';
import { config as appConfig } from '../config.js';
import { getModelCapabilities } from '../model-registry.js';
import { PipelineScheduler, PipelineStallError } from './scheduler.js';
import type { PipelineTokenBudget } from './types.js';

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
      const verdict = await agent.generateObject<import('./types.js').VerifierVerdict>(
        prompt,
        VERIFIER_VERDICT_SCHEMA,
        { schemaName: 'VerifierVerdict', schemaDescription: 'Verification result for a plan step' },
      );

      state.reasoningTraces.get('verifier')?.push(JSON.stringify(verdict, null, 2));

      // S4: Safety net — override "passed: true" if output clearly contains failure indicators
      if (verdict && verdict.passed && verdict.output && containsObviousFailure(verdict.output)) {
        logger.warn(
          `[ORCHESTRATOR] Verifier reported passed but output contains failure indicators — overriding to failed`,
        );
        verdict.passed = false;
        verdict.summary = `[OVERRIDDEN] Output contains failure indicators: ${verdict.summary}`;
      }

      if (verdict && typeof verdict.passed === 'boolean') {
        emit(onEvent, 'agent-complete', { agentRole: 'verifier', iteration });
        return verdict;
      }

      logger.warn(`Verifier iteration ${iteration}: failed to produce valid verdict object`);
      addReflection(
        state.reflections,
        reflectionFromError('verifier', iteration, 'Failed to produce valid verdict output'),
      );

      if (iteration < maxAttempts) {
        emit(onEvent, 'agent-retry', { agentRole: 'verifier', iteration });
      }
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

// ── Token Budget Tracking (S5: P2.9) ────────────────────────────────────

function createTokenBudget(budgetLimit: number): PipelineTokenBudget {
  return {
    entries: [],
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalEstimatedCost: 0,
    budgetLimit,
  };
}

/**
 * Snapshots the session's last-call token usage into the pipeline budget.
 * Returns true if the budget has been exceeded.
 */
export function recordAgentUsage(
  budget: PipelineTokenBudget,
  role: AgentRole,
  config: OrchestratorConfig,
): boolean {
  const inputTokens = session.lastInputTokens;
  const outputTokens = session.lastOutputTokens;

  // Estimate cost for this call using model registry
  const modelId = (config.model as any)?.modelId ?? 'unknown';
  const providerId = (config.model as any)?.provider ?? 'unknown';
  const caps = getModelCapabilities(modelId, providerId);
  const estimatedCost =
    (inputTokens / 1_000_000) * caps.inputPrice + (outputTokens / 1_000_000) * caps.outputPrice;

  budget.entries.push({ role, inputTokens, outputTokens, estimatedCost });
  budget.totalInputTokens += inputTokens;
  budget.totalOutputTokens += outputTokens;
  budget.totalEstimatedCost += estimatedCost;

  // S7/P3.19: Check per-role budget limits
  const roleBudgets = appConfig.get('orchestrationBudgets') as Record<
    string,
    { maxTokens?: number; maxCost?: number }
  >;
  if (roleBudgets && roleBudgets[role]) {
    const roleBudget = roleBudgets[role];
    const roleEntries = budget.entries.filter((e) => e.role === role);
    const roleTokens = roleEntries.reduce((s, e) => s + e.inputTokens + e.outputTokens, 0);
    const roleCost = roleEntries.reduce((s, e) => s + e.estimatedCost, 0);

    if (roleBudget.maxTokens && roleTokens > roleBudget.maxTokens) {
      logger.warn(
        `[ORCHESTRATOR] Per-role budget exceeded for ${role}: ${roleTokens} tokens > ${roleBudget.maxTokens}`,
      );
      return true;
    }
    if (roleBudget.maxCost && roleCost > roleBudget.maxCost) {
      logger.warn(
        `[ORCHESTRATOR] Per-role cost exceeded for ${role}: $${roleCost.toFixed(4)} > $${roleBudget.maxCost}`,
      );
      return true;
    }

    // Emit budget-warning at 80% of role budget
    if (roleBudget.maxTokens && roleTokens > roleBudget.maxTokens * 0.8) {
      config.emitFeedback?.({ type: 'budget-warning', role, budgetType: 'tokens', actual: roleTokens, limit: roleBudget.maxTokens, timestamp: Date.now() });
    }
    if (roleBudget.maxCost && roleCost > roleBudget.maxCost * 0.8) {
      config.emitFeedback?.({ type: 'budget-warning', role, budgetType: 'cost', actual: roleCost, limit: roleBudget.maxCost, timestamp: Date.now() });
    }
  }

  // Check global pipeline budget
  if (budget.budgetLimit > 0 && budget.totalEstimatedCost > budget.budgetLimit) {
    logger.warn(
      `[ORCHESTRATOR] Pipeline budget exceeded: $${budget.totalEstimatedCost.toFixed(4)} > $${budget.budgetLimit.toFixed(4)}`,
    );
    return true;
  }
  return false;
}

// ── Plan Refinement (S4: P1.8) ──────────────────────────────────────────

const PLAN_REFINEMENT_SCHEMA = {
  type: 'object',
  properties: {
    changedSteps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          order: { type: 'number' },
          description: { type: 'string' },
          files: { type: 'array', items: { type: 'string' } },
          outcome: { type: 'string' },
          dependencies: { type: 'array', items: { type: 'number' } },
        },
        required: ['order', 'description', 'files', 'outcome', 'dependencies'],
      },
    },
    removedStepOrders: { type: 'array', items: { type: 'number' } },
    reason: { type: 'string' },
  },
  required: ['changedSteps', 'removedStepOrders', 'reason'],
};

/**
 * Checks whether reviewer feedback targets specific steps (vs general complaints).
 */
function hasSpecificStepFeedback(review: ReviewVerdict): boolean {
  return review.issues.some((issue) => issue.location && issue.location.length > 0);
}

/**
 * Merges a PlanRefinement into an existing StructuredPlan.
 * Replaces changed steps, removes listed steps, re-validates DAG integrity.
 */
function mergePlanRefinement(plan: StructuredPlan, refinement: PlanRefinement): StructuredPlan {
  const removedSet = new Set(refinement.removedStepOrders);
  const changedMap = new Map(refinement.changedSteps.map((s) => [s.order, s]));

  // Remove, then replace/add changed steps
  let steps = plan.steps.filter((s) => !removedSet.has(s.order));
  steps = steps.map((s) => changedMap.get(s.order) ?? s);

  // Add any new steps from refinement that don't exist in current plan
  const existingOrders = new Set(steps.map((s) => s.order));
  for (const changed of refinement.changedSteps) {
    if (!existingOrders.has(changed.order)) {
      steps.push(changed);
    }
  }

  // Sort by order
  steps.sort((a, b) => a.order - b.order);

  // Re-validate: remove dangling dependencies
  const validOrders = new Set(steps.map((s) => s.order));
  for (const step of steps) {
    step.dependencies = step.dependencies.filter((d) => validOrders.has(d));
  }

  return { ...plan, steps };
}

/**
 * S4: Runs plan refinement — partial plan update instead of full replan.
 */
async function runPlanRefinement(
  config: OrchestratorConfig,
  state: SharedState,
  reviewFeedback: ReviewVerdict,
  onEvent?: PipelineEventHandler,
): Promise<StructuredPlan | null> {
  config.signal?.throwIfAborted();

  emit(onEvent, 'agent-start', { agentRole: 'planner', data: { stage: 'REFINING PLAN' } });
  logger.info(
    '[ORCHESTRATOR] ✦ Planner running (refinement mode) — Adjusting plan based on feedback...',
  );

  const suffix = `refine-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const agent = createPipelineAgent(PLANNER_DEFINITION, config, suffix);
  const prompt = buildRefinementPrompt(state, reviewFeedback);

  try {
    const refinement = await agent.generateObject<PlanRefinement>(prompt, PLAN_REFINEMENT_SCHEMA, {
      schemaName: 'PlanRefinement',
      schemaDescription: 'Partial plan update based on reviewer feedback',
    });

    if (refinement && refinement.changedSteps && state.plan) {
      const refined = mergePlanRefinement(state.plan, refinement);
      logger.info(
        `[ORCHESTRATOR] Plan refined: ${refinement.changedSteps.length} steps changed, ${refinement.removedStepOrders.length} removed. Reason: ${refinement.reason}`,
      );
      emit(onEvent, 'agent-complete', { agentRole: 'planner' });
      return refined;
    }

    logger.warn('Plan refinement failed to produce valid output — falling back to full replan');
    return null;
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.warn(`Plan refinement error: ${msg} — falling back to full replan`);
    return null;
  }
}

// ── Budget Guard Helper (T1-2) ───────────────────────────────────────────────

/**
 * Records agent usage and returns a budget-exceeded message if the limit is hit.
 * Returns null if within budget (or no budget configured).
 */
function checkBudgetOrAbort(
  state: SharedState,
  role: AgentRole,
  config: OrchestratorConfig,
): string | null {
  if (state.tokenBudget && recordAgentUsage(state.tokenBudget, role, config)) {
    logger.warn(`[ORCHESTRATOR] Budget exceeded after ${role}`);
    return `Pipeline budget exceeded after ${role} ($${state.tokenBudget.totalEstimatedCost.toFixed(4)}).`;
  }
  return null;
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

  // T1-2: Budget check after implementer
  const budgetMsg = checkBudgetOrAbort(state, 'implementer', config);
  if (budgetMsg) return `${result}\n\n${budgetMsg}`;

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

  // S5: Track planner budget
  if (state.tokenBudget && recordAgentUsage(state.tokenBudget, 'planner', config)) {
    return `Pipeline budget exceeded after planning ($${state.tokenBudget.totalEstimatedCost.toFixed(4)}).`;
  }

  for (let cycle = 0; cycle <= maxCycles; cycle++) {
    config.signal?.throwIfAborted();
    state.stepResults.clear(); // Reset Map for each global retry cycle

    // ── Parallel Execution via Scheduler ─────────────────────────────────────
    let schedulerResult;
    try {
      const scheduler = new PipelineScheduler(config, state, onEvent);
      schedulerResult = await scheduler.execute(
        state.plan.steps,
        (step) => runImplementer(config, state, step, onEvent),
        (step, implSummary) => runVerifier(config, state, step, implSummary, onEvent),
      );
    } catch (error: unknown) {
      if (error instanceof PipelineStallError) {
        return `Error: ${error.message}`;
      }
      throw error;
    }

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
      config.emitFeedback?.({ type: 'gate-result', gate: 'code', passed: true, timestamp: Date.now() });
      return state.implementationSummary;
    }

    emit(onEvent, 'gate-fail', { agentRole: 'reviewer', data: { gate: 'code' } });
    config.emitFeedback?.({ type: 'gate-result', gate: 'code', passed: false, feedback: codeReview.summary, timestamp: Date.now() });

    // Reflexion for implementer
    addReflection(state.reflections, reflectionFromReview('implementer', cycle + 1, codeReview));

    if (cycle < maxCycles) {
      config.emitFeedback?.({ type: 'retry-cycle', gate: 'code', cycle: cycle + 1, maxCycles: maxCycles + 1, timestamp: Date.now() });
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

      // T1-2: Budget check after planner
      const plannerBudget = checkBudgetOrAbort(state, 'planner', config);
      if (plannerBudget) return plannerBudget;

      emit(onEvent, 'agent-start', { agentRole: 'reviewer', data: { stage: 'REVIEWING PLAN' } });
      logger.info('[PIPELINE] ⠋ Stage: [REVIEWING PLAN]');
      const planReview = await runReviewer(config, state, 'plan', onEvent);
      state.planReview = planReview;

      // T1-2: Budget check after plan reviewer
      const planReviewBudget = checkBudgetOrAbort(state, 'reviewer', config);
      if (planReviewBudget) return planReviewBudget;

      if (planReview.approved) {
        emit(onEvent, 'gate-pass', { agentRole: 'reviewer', data: { gate: 'plan' } });
        config.emitFeedback?.({ type: 'gate-result', gate: 'plan', passed: true, timestamp: Date.now() });
        planApproved = true;
        break;
      }

      emit(onEvent, 'gate-fail', { agentRole: 'reviewer', data: { gate: 'plan' } });
      config.emitFeedback?.({ type: 'gate-result', gate: 'plan', passed: false, feedback: planReview.summary, timestamp: Date.now() });
      config.emitFeedback?.({ type: 'retry-cycle', gate: 'plan', cycle: planCycle + 1, maxCycles: maxCycles + 1, timestamp: Date.now() });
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
      let schedulerResult;
      try {
        const scheduler = new PipelineScheduler(config, state, onEvent);
        schedulerResult = await scheduler.execute(
          state.plan!.steps,
          (step) => runImplementer(config, state, step, onEvent),
          (step, implSummary) => runVerifier(config, state, step, implSummary, onEvent),
        );
      } catch (error: unknown) {
        if (error instanceof PipelineStallError) {
          return `Error: ${error.message}`;
        }
        throw error;
      }

      // Accumulate summaries for reviewer from the Map
      const resultsArray = Array.from(state.stepResults.values()).sort(
        (a, b) => a.step.order - b.step.order,
      );
      state.implementationSummary = resultsArray.map((r) => r.implementationSummary).join('\n\n');
      state.verificationSummary = resultsArray.map((r) => r.verificationSummary).join('\n\n');

      // S7/P3.20: Adaptive planning — if partial success, try to adapt remaining plan
      if (!schedulerResult.success && schedulerResult.failedSteps.length > 0 && state.plan) {
        const failedDescs = schedulerResult.failedSteps
          .map((order) => {
            const r = state.stepResults.get(order);
            return r ? `Step ${order}: ${r.implementationSummary.slice(0, 100)}` : `Step ${order}`;
          })
          .join('; ');

        const adaptiveReview: ReviewVerdict = {
          approved: false,
          requiresReplan: true,
          issues: schedulerResult.failedSteps.map((order) => ({
            severity: 'blocker' as const,
            description: `Step ${order} failed during execution`,
            location: state.stepResults.get(order)?.step.files.join(', '),
          })),
          suggestions: ['Adapt plan to account for failed steps'],
          summary: `${schedulerResult.failedSteps.length} steps failed: ${failedDescs}`,
        };

        logger.info(
          '[ORCHESTRATOR] Adaptive planning: attempting to refine plan after partial failure...',
        );
        const refinedPlan = await runPlanRefinement(config, state, adaptiveReview, onEvent);
        if (refinedPlan) {
          state.plan = refinedPlan;
          logger.info('[ORCHESTRATOR] Adaptive planning: plan refined, continuing with next cycle');
          continue; // Retry with refined plan
        }
      }

      emit(onEvent, 'agent-start', { agentRole: 'reviewer', data: { stage: 'REVIEWING' } });
      logger.info('[PIPELINE] ⠋ Stage: [REVIEWING]');
      const codeReview = await runReviewer(config, state, 'code', onEvent);
      state.codeReview = codeReview;

      // T1-2: Budget check after code reviewer
      const codeReviewBudget = checkBudgetOrAbort(state, 'reviewer', config);
      if (codeReviewBudget) {
        return state.implementationSummary
          ? `${state.implementationSummary}\n\n${codeReviewBudget}`
          : codeReviewBudget;
      }

      if (codeReview.approved && schedulerResult.success) {
        emit(onEvent, 'gate-pass', { agentRole: 'reviewer', data: { gate: 'code' } });
        config.emitFeedback?.({ type: 'gate-result', gate: 'code', passed: true, timestamp: Date.now() });
        codeApproved = true;
        return state.implementationSummary;
      }

      emit(onEvent, 'gate-fail', { agentRole: 'reviewer', data: { gate: 'code' } });
      config.emitFeedback?.({ type: 'gate-result', gate: 'code', passed: false, feedback: codeReview.summary, timestamp: Date.now() });

      if (codeReview.requiresReplan) {
        addReflection(
          state.reflections,
          reflectionFromReview('planner', currentCycle + 1, codeReview),
        );

        // S4: Try plan refinement if reviewer has specific step feedback
        if (hasSpecificStepFeedback(codeReview) && state.plan) {
          logger.info('↺ Self-Correcting: Attempting plan refinement instead of full replan...');
          const refinedPlan = await runPlanRefinement(config, state, codeReview, onEvent);
          if (refinedPlan) {
            state.plan = refinedPlan;
            // Continue to next code cycle with refined plan (don't break to outer loop)
            continue;
          }
        }

        logger.warn('↺ Self-Correcting: Reviewer requested a replan due to fundamental flaws.');
        needsReplan = true;
        break;
      }

      addReflection(
        state.reflections,
        reflectionFromReview('implementer', codeCycle + 1, codeReview),
      );

      if (codeCycle < maxCycles) {
        config.emitFeedback?.({ type: 'retry-cycle', gate: 'code', cycle: codeCycle + 1, maxCycles: maxCycles + 1, timestamp: Date.now() });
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
    const state = createInitialState(userTask, triageResult, config.maxPipelineCost);

    emit(onEvent, 'triage-complete', { data: triageResult });
    emit(onEvent, 'state-update', { data: state });
    config.emitFeedback?.({ type: 'strategy-selected', strategy: triageResult.strategy, rationale: triageResult.rationale, timestamp: Date.now() });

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
  maxPipelineCost?: number,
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
    tokenBudget: maxPipelineCost ? createTokenBudget(maxPipelineCost) : undefined,
  };
}
