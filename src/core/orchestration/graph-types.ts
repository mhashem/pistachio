import type {
  TriageResult,
  StructuredPlan,
  StepExecutionResult,
  ReflectionMemory,
  PipelineTokenBudget,
} from './types.js';

/**
 * The discrete nodes in the state-of-the-art orchestration graph.
 */
export type NodeName =
  | 'triage'
  | 'planner'
  | 'plan_reviewer'
  | 'executor'
  | 'critic'
  | 'code_reviewer'
  | 'end';

/**
 * An immutable execution history entry for a single node.
 */
export interface NodeHistoryEntry {
  node: NodeName;
  timestamp: number;
  outputSummary: string;
}

/**
 * The strictly-typed, serializable state object passed between nodes
 * in the orchestration graph.
 *
 * This replaces the mutable SharedState from the legacy procedural loop.
 */
export interface GraphState {
  // Current position and traversal log
  currentNode: NodeName;
  history: NodeHistoryEntry[];

  // Core Data
  userTask: string;
  triage?: TriageResult;
  plan?: StructuredPlan;

  // Execution data
  /** Map of step order -> result */
  stepResults: Map<number, StepExecutionResult>;
  reflections: ReflectionMemory;

  // Cross-pipeline constraints
  tokenBudget?: PipelineTokenBudget;

  // Terminal state
  finalResult?: string;
  error?: string;
}
