/**
 * Orchestration — Multi-Agent Pipeline (Reflexion + ReAct)
 *
 * Barrel exports for all types, functions, and constants.
 */

// Types
export type {
  ComplexityLevel,
  RiskLevel,
  ExecutionStrategy,
  TriageResult,
  AgentRole,
  Reflection,
  ReflectionMemory,
  PlanStep,
  StructuredPlan,
  ReviewIssue,
  ReviewVerdict,
  VerifierVerdict,
  StepStatus,
  StepExecutionResult,
  SharedState,
  AgentDefinition,
  OrchestratorConfig,
  PipelineEventType,
  PipelineEvent,
  PipelineEventHandler,
} from './types.js';

// Triage
export { triageTask, selectStrategy } from './triage.js';

// Reflexion
export {
  createReflectionMemory,
  addReflection,
  reflectionFromReview,
  reflectionFromError,
  getReflectionsFor,
  formatReflectionsForPrompt,
} from './reflexion.js';

// Prompts
export {
  buildPlannerPrompt,
  buildPlanReviewPrompt,
  buildCodeReviewPrompt,
  buildImplementerPrompt,
  buildVerifierPrompt,
} from './prompts.js';

// Profiles
export {
  REVIEWER_PROFILE,
  VERIFIER_PROFILE,
  PLANNER_DEFINITION,
  REVIEWER_DEFINITION,
  IMPLEMENTER_DEFINITION,
  VERIFIER_DEFINITION,
} from './profiles.js';

// Agent Factory
export { filterToolSet, createPipelineAgent } from './agent-factory.js';

// Orchestrator
export { orchestrate, type OrchestrateResult } from './orchestrator.js';

// Scheduler
export { PipelineScheduler, type SchedulerResult } from './scheduler.js';
