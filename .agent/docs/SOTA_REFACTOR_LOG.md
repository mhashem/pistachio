# State-of-the-Art (SOTA) Architecture Refactoring Log

This document details the research, planning, and execution phases undertaken to refactor Pistachio into a State-of-the-Art Graph-Based State Machine, aligning it with top-tier 2026 AI Code Agents (Claude Code, Devin, SWE-agent).

## Phase 1: Deep Research & Paradigm Shift

### The Old Paradigm
Pistachio's original orchestration (`src/core/orchestration/orchestrator.ts`) relied on **procedural, nested `for`/`while` loops**.
- Flow: `Triage -> Plan -> (Loop: Implement -> Verify) -> Review`.
- Flaws: Extremely brittle. Difficult to implement dynamic replanning, localized retries, or true pause/resume interventions. The mutable `SharedState` could not be easily checkpointed.

### The SOTA Paradigm
The industry standard has shifted to **Graph-Based State Machines** (e.g., LangGraph, Vercel AI SDK Workflows).
- Flow: Nodes (Agents/Functions) connected by Edges (Conditional Transitions).
- Benefits: Infinite flexibility for cyclic execution, parallelism (DAG), deterministic Human-in-the-Loop interrupts, and fully serializable state.

## Phase 2: Architectural Blueprints

We generated two key documents to guide the transition:
1.  **`SOTA_AGENT_ARCHITECTURE_RESEARCH.md`**: The theoretical foundation comparing Pistachio to industry leaders and outlining the 5-phase graph migration plan.
2.  **`PISTACHIO_SOTA_REFACTOR_PLAN.md`**: The technical blueprint. After evaluating frameworks, we decided to leverage our existing investment in the **Vercel AI SDK**, using its Agent/Workflow abstractions combined with a custom `PistachioWorkflow` engine to handle checkpointing and cyclic routing, rather than importing the heavy LangChain/LangGraph ecosystem.

## Phase 3: Execution - Dismantling the Monolith

We executed the refactor, breaking the 600+ line `orchestrator.ts` monolith into atomic, testable nodes.

### 1. Formalizing State (`src/core/orchestration/graph-types.ts`)
- Created `GraphState` interface with a `currentNode` pointer and an immutable `NodeHistoryEntry` array.
- Defined `NodeName` types: `triage`, `planner`, `plan_reviewer`, `executor`, `critic`, `code_reviewer`, `end`.

### 2. The Engine (`src/core/orchestration/workflow.ts`)
- Created `PistachioWorkflow`, an asynchronous event loop that executes the `currentNode`, routes to the next node via `evaluateEdges`, and handles `pause()`/`resume()` interrupts.

### 3. Atomic Nodes (`src/core/orchestration/nodes/`)
- Extracted legacy functions into discrete node handlers:
  - `triageNode.ts`
  - `plannerNode.ts`
  - `reviewerNode.ts` (handles both Plan and Code reviews)
  - `implementerNode.ts`
  - `verifierNode.ts`
  - `executorNode.ts` (manages the step-by-step DAG execution)
- **NEW**: Created `criticNode.ts`. This node evaluates execution results, generates reflections for failed steps, and prepares the state for dynamic routing (retry vs. replan).

## Phase 4: Dynamic Edge Routing

The `evaluateEdges` function in `workflow.ts` was implemented to handle the new cyclic possibilities:
- Triage -> Planner or Executor
- Planner -> Plan Reviewer -> Executor
- Executor -> **Critic**
- Critic -> Code Reviewer (if success) or **End** (safety fallback to prevent infinite loops during this initial phase).

## Next Steps

While the graph skeleton is fully operational, future work will involve:
1.  **Enabling True Cyclic Edges**: Allowing the Critic node to route *back* to the Executor (for retries) or the Planner (for dynamic replanning) based on failure severity.
2.  **SQLite Checkpointing**: Implementing the `saveState` logic in the workflow engine to enable persistent pause/resume across CLI sessions.
3.  **UI Graph Vis**: Updating the `ink` UI to visually render the current graph position to the user.
