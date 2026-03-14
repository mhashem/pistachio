/**
 * Orchestration Types — Multi-Agent Pipeline
 *
 * All type definitions for the hybrid Reflexion + ReAct orchestration system.
 */

import type { LanguageModel, ToolSet } from 'ai';
import type { AgentProfile } from '../agent-profiles.js';
import type { ProjectContext, Skill } from '../../types/agent.js';
import type { LLMHooks } from '../../hooks/llm-hooks.js';
import type { SessionStore } from '../session-store.js';

// ── Triage ────────────────────────────────────────────────────────────────────

export type ComplexityLevel = 'trivial' | 'moderate' | 'complex';
export type RiskLevel = 'low' | 'medium' | 'high';
export type ExecutionStrategy = 'direct' | 'plan-implement-review' | 'full-pipeline';

export interface TriageResult {
  complexity: ComplexityLevel;
  obvious: boolean;
  risk: RiskLevel;
  rationale: string;
  strategy: ExecutionStrategy;
}

// ── Reflexion ─────────────────────────────────────────────────────────────────

export type AgentRole = 'planner' | 'reviewer' | 'implementer' | 'verifier';

export interface Reflection {
  agentRole: AgentRole;
  iteration: number;
  timestamp: number;
  successes: string[];
  failures: string[];
  reviewerFeedback?: string;
  lessons: string[];
}

export interface ReflectionMemory {
  entries: Reflection[];
  maxEntries: number;
}

// ── Structured Inter-Agent Artifacts ──────────────────────────────────────────

export interface PlanStep {
  order: number;
  description: string;
  files: string[];
  outcome: string;
  /** Orders of steps that MUST be completed before this one starts. */
  dependencies: number[];
  /** S6: Hierarchical sub-steps for complex tasks. */
  subSteps?: PlanStep[];
  /** S6: Conditional execution — only run if referenced step passed/failed. */
  condition?: { type: 'if-step-passed' | 'if-step-failed'; stepOrder: number };
}

export interface StructuredPlan {
  summary: string;
  steps: PlanStep[];
  newFiles: string[];
  modifiedFiles: string[];
  acceptanceCriteria: string[];
  signatures: string[];
}

export interface ReviewIssue {
  severity: 'blocker' | 'warning';
  description: string;
  location?: string;
  suggestion?: string;
}

export interface ReviewVerdict {
  approved: boolean;
  requiresReplan?: boolean;
  issues: ReviewIssue[];
  suggestions: string[];
  summary: string;
}

export interface VerifierVerdict {
  passed: boolean;
  command: string;
  output?: string;
  summary: string;
}

/** S4: Plan refinement — partial plan updates instead of full replan. */
export interface PlanRefinement {
  changedSteps: PlanStep[];
  removedStepOrders: number[];
  reason: string;
}

/** S5: Cross-pipeline token budget tracking. */
export interface PipelineTokenBudget {
  entries: { role: AgentRole; inputTokens: number; outputTokens: number; estimatedCost: number }[];
  totalInputTokens: number;
  totalOutputTokens: number;
  totalEstimatedCost: number;
  budgetLimit: number;
}

// ── Step Execution ──────────────────────────────────────────────────────────

export type StepStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';

export interface StepExecutionResult {
  step: PlanStep;
  status: StepStatus;
  implementationSummary: string;
  verificationSummary: string;
  timestamp: number;
  success: boolean;
  error?: string;
}

// ── Shared Pipeline State ─────────────────────────────────────────────────────

export interface SharedState {
  triageResult: TriageResult;
  plan?: StructuredPlan;
  planReview?: ReviewVerdict;
  /** Map of step order -> result */
  stepResults: Map<number, StepExecutionResult>;
  implementationSummary?: string;
  verificationSummary?: string;
  codeReview?: ReviewVerdict;
  reflections: ReflectionMemory;
  reasoningTraces: Map<AgentRole, string[]>;
  userTask: string;
  finalResult?: string;
  /** S5: Cross-pipeline token budget tracking. */
  tokenBudget?: PipelineTokenBudget;
}

// ── Agent Definition ──────────────────────────────────────────────────────────

export interface AgentDefinition {
  profile: AgentProfile;
  role: AgentRole;
  maxRetries: number;
}

// ── Pipeline Configuration ────────────────────────────────────────────────────

export interface OrchestratorConfig {
  model: LanguageModel;
  context: ProjectContext;
  skills: Skill[];
  tools: ToolSet;
  llmHooks?: LLMHooks;
  sessionStore?: SessionStore;
  parentSessionId?: string;
  signal?: AbortSignal;
  maxPipelineRetries?: number;
  /** S4: Per-role model overrides (e.g. verifier gets cheaper model). */
  roleModels?: Partial<Record<AgentRole, LanguageModel>>;
  /** S5: Maximum cost (USD) for the entire pipeline execution. */
  maxPipelineCost?: number;
  /** S6: Whether to rollback filesystem changes on step failure. */
  rollbackOnFailure?: boolean;
  /** I5: Snapshot manager for atomic rollback on step failure. */
  snapshotManager?: import('../../snapshots/snapshot-manager.js').SnapshotManager;
  /** Callback for granular feedback events (strategy, gate, retry, budget). */
  emitFeedback?: (event: import('../../ui/state/types.js').FeedbackEvent) => void;
}

// ── Observability ─────────────────────────────────────────────────────────────

export type PipelineEventType =
  | 'triage-complete'
  | 'agent-start'
  | 'agent-complete'
  | 'agent-retry'
  | 'gate-pass'
  | 'gate-fail'
  | 'state-update'
  | 'pipeline-complete'
  | 'pipeline-error'
  | 'modify-plan';

/** Phase 3: Plan mutation request from implementer mid-execution. */
export interface PlanMutation {
  action: 'add_step' | 'remove_step' | 'modify_step';
  step: Partial<PlanStep> & { order: number };
}

export interface PipelineEvent {
  type: PipelineEventType;
  agentRole?: AgentRole;
  iteration?: number;
  data?: unknown;
  timestamp: number;
}

export type PipelineEventHandler = (event: PipelineEvent) => void;
