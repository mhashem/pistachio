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
  | 'pipeline-error';

export interface PipelineEvent {
  type: PipelineEventType;
  agentRole?: AgentRole;
  iteration?: number;
  data?: unknown;
  timestamp: number;
}

export type PipelineEventHandler = (event: PipelineEvent) => void;
