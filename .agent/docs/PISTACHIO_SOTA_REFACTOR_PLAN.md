# PISTACHIO_SOTA_REFACTOR_PLAN: Graph-Based Orchestration

This document outlines the execution plan to refactor Pistachio's multi-agent orchestration from procedural loops into a **State-of-the-Art (SOTA) Graph-Based State Machine**, specifically leveraging the **Vercel AI SDK**. 

## 1. Objectives
- **Resilience**: Enable seamless looping back to previous states (e.g., failed verification -> replan -> re-implement).
- **Maintainability**: Eliminate deeply nested loops in `orchestrator.ts` in favor of atomic, testable agent nodes.
- **Intervention**: Allow perfect "Pause/Resume" by making the entire execution state serializable and checkpointed.
- **Dynamic Planning**: Treat the execution plan as a living document that can be mutated mid-flight.

---

## 2. Future Vision: Graph-Based State Machine Orchestration

The industry standard for AI Code Agents in 2026 has shifted from procedural, linear scripts to **Graph-Based State Machines**.
In this paradigm, agents and tools are **Nodes**, and transitions between them are governed by conditional **Edges**. The state is passed along the graph, continuously mutated and saved (checkpointed).

### Why Graph-Based?
- **Cyclic Execution**: Code generation naturally requires loops (Write -> Test -> Fail -> Fix -> Test -> Pass).
- **Parallelism (DAG)**: Multiple agents can explore different files or execute independent tasks simultaneously.
- **Interrupts & HITL**: Execution can pause at any node to ask for human guidance, and perfectly resume because the state is fully serializable.
- **Dynamic Routing**: An agent discovering an architectural blocker can route the graph back to the "Planner" node instead of failing the whole pipeline.

### Frameworks Supporting This Vision
- **LangGraph** (LangChain): The current pioneer and industry standard for cyclic, stateful multi-agent workflows. First-class DAG support, streaming, and automatic SQLite/Redis checkpointing.
- **Microsoft Agent Framework (formerly AutoGen)**: Highly optimized for "Swarm" intelligence, connecting agents through typed conversational edges.
- **Vercel AI SDK (Workflows/Agents)**: Emerging native support for agents and workflow orchestration directly in the JavaScript/TypeScript ecosystem.
- **Apache Airflow / Prefect / Dagster**: Traditional data orchestration DAG tools adapting to trigger and manage LLM tasks, providing unparalleled observability and retry semantics.

---

## 3. Vercel AI SDK: Capabilities and Limitations

Since Pistachio is already deeply integrated with the **Vercel AI SDK**, we will adopt its orchestration patterns rather than introducing a heavy external framework like LangGraph.

### What Vercel AI SDK Supports:
- **Agent Abstraction**: Define reusable agents with specific models, system prompts, and tools (`createAgent()`).
- **Workflow Patterns**: Supports common agentic patterns out of the box: Sequential, Routing, Parallel Review, and Evaluator-Optimizer loops.
- **State Management**: Robust dual-state tracking (AI State vs. UI State) and native integration with React Server Components (via `useUIState` / `useAIState`).
- **Zustand Integration**: Best practices provided for wrapping state stores around AI workflows.

### What Vercel AI SDK Misses (Compared to LangGraph):
- **First-Class DAG Execution Engine**: While it supports parallel execution and routing, it lacks a dedicated, generic graph executor (nodes and edges mapped dynamically) that automatically resolves cyclic dependencies. We will need to stitch workflows together or build a lightweight wrapper to achieve LangGraph's level of edge routing.
- **Automatic Checkpointers**: LangGraph provides built-in checkpointers (SQLite/Postgres) that automatically save graph state at every node. In the AI SDK, we must manually persist our `SharedState` to our `SessionStore`.
- **Built-in Native Interrupts**: Pausing a graph mid-execution for human input is a core primitive in LangGraph. In AI SDK, we have to architect this via stream cancellation and state rehydration.

---

## 4. Phase 1: Formalize the Graph State
We must move from a mutable `SharedState` to a strictly typed `GraphState` that can be snapshotted at any transition.

### `src/core/orchestration/graph-types.ts` (NEW)
```typescript
export type NodeName = 'triage' | 'planner' | 'plan_reviewer' | 'executor' | 'critic' | 'code_reviewer' | 'end';

export interface GraphState {
  // Current position
  currentNode: NodeName;
  history: Array<{ node: NodeName; timestamp: number; outputSummary: string }>;
  
  // Core Data
  userTask: string;
  triage?: TriageResult;
  plan?: StructuredPlan;
  
  // Execution data
  stepResults: Map<number, StepExecutionResult>;
  reflections: ReflectionMemory;
  
  // Terminal state
  finalResult?: string;
  error?: string;
}
```

---

## 5. Phase 2: Vercel AI SDK Workflow Implementation

Instead of building a manual `GraphEngine`, we will define our orchestration as an AI SDK Workflow wrapper that implements the missing routing and checkpointing.

### `src/core/orchestration/workflow.ts` (NEW)
```typescript
import { Agent } from 'ai'; // Vercel AI SDK 6.x Agent abstraction

export class PistachioWorkflow {
  constructor(private sessionStore: SessionStore) {}

  async run(initialState: GraphState) {
    let state = initialState;
    
    while (state.currentNode !== 'end') {
      // 1. Check for Pause/Abort signals
      await this.handleInterrupts();

      // 2. Route to the correct Agent/Function based on Vercel AI SDK patterns
      state = await this.routeNode(state);

      // 3. Evaluate Next Node (The Edge logic)
      state.currentNode = this.evaluateEdges(state);

      // 4. Checkpoint to SessionStore (Manual implementation filling the AI SDK gap)
      await this.sessionStore.saveState(state);
    }
    return state;
  }

  private async routeNode(state: GraphState): Promise<GraphState> {
     switch(state.currentNode) {
         case 'planner': return await runPlannerAgent(state);
         case 'executor': return await runExecutorNode(state);
         case 'critic': return await runCriticNode(state);
         // ...
     }
  }
}
```

---

## 6. Phase 3: Atomic Node Implementations
Each role currently in `orchestrator.ts` becomes a standalone Agent/Node using the AI SDK.

### Files to Create in `src/core/orchestration/nodes/`:
1.  **`triageNode.ts`**: Classifies task and sets initial strategy.
2.  **`plannerNode.ts`**: Generates the initial implementation DAG.
3.  **`executorNode.ts`**: Wraps the `PipelineScheduler` to run available steps in parallel.
4.  **`criticNode.ts`**: Evaluates individual step results; decides if we need to loop back to the `implementer` or `planner`.
5.  **`reviewerNode.ts`**: Performs the final gate review.

---

## 7. Migration Roadmap
1. [x] Create `graph-types.ts` and formalize `GraphState`.
2. [x] Scaffold `workflow.ts` using Vercel AI SDK patterns and manual checkpointing.
3. [ ] Extract `runPlanner` into `plannerNode.ts`.
4. [ ] Extract `scheduler` logic into `executorNode.ts`.
5. [ ] Implement the first full cycle: `triage -> planner -> end`.
6. [ ] Implement loops and feedback (Critic nodes).
7. [ ] Final integration with `src/cli.ts`.

*Created: 2026-02-26*
*Status: Approved for Implementation.*