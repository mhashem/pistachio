# State-of-the-Art (SOTA) AI Code Agent Architecture: Research & Refactoring Plan

Based on deep research into the architectures of leading AI engineering agents in 2026 (Claude Code, SWE-agent, Devin, OpenHands) and a comprehensive analysis of Pistachio's current codebase, this document outlines the "perfect" lifecycle for an AI Code Agent and a concrete plan to refactor Pistachio to meet this standard.

---

## 1. The Paradigm Shift: From Procedural Loops to State Graphs

### The Problem with Pistachio's Current Design
Currently, Pistachio's orchestration (`src/core/orchestration/orchestrator.ts`) relies on **procedural, nested `for`/`while` loops**. 
- It uses a `executeFullPipeline` function that runs `Triage -> Plan -> (Loop: Implement -> Verify) -> Review`.
- **Drawbacks**: Nested loops are brittle. If an agent at Step 4 discovers that Step 2 was fundamentally flawed, escaping the loop, updating the plan, and resuming is highly complex and error-prone. The state is difficult to serialize, making "pause and resume" (human intervention) clumsy.

### The SOTA Solution: Graph-Based Orchestration
The industry has standardized on **State Machine / Graph-Based Architectures** (heavily inspired by frameworks like LangGraph). 
- The lifecycle is modeled as **Nodes** (Agents/Functions) and **Edges** (Conditional Transitions).
- The state is a single, immutable, serializable object passed between nodes.
- **Benefits**: Infinite flexibility. An agent can loop back to *any* previous state based on specific edge conditions without wrestling with JavaScript execution contexts.

---

## 2. The Ideal AI Code Agent Lifecycle (ADLC)

A perfect, resilient coding agent operates on an asynchronous, continuous loop:

1. **Context Initialization (The 'Observe' Node)**
   - Gathers Git state, file tree, semantic index (RAG), and recent errors.
2. **Triage & Routing (The 'Router' Node)**
   - Determines task complexity. Routes to a specific sub-graph (e.g., *Direct Execution* vs *Deep Architectural Planning*).
3. **DAG Generation (The 'Planner' Node)**
   - Generates a Directed Acyclic Graph (DAG) of discrete steps.
   - *SOTA Trait*: The plan is treated as a living document, not a static contract.
4. **Execution Engine (The 'Scheduler' Node)**
   - Picks up the next available independent step from the DAG.
   - Dispatches to an **Implementer Node**.
5. **Continuous Verification & Reflection (The 'Critic' Nodes)**
   - Immediately tests the implementation. 
   - *SOTA Trait*: Instead of failing the whole pipeline if verification fails, the Critic generates a "Reflection" and routes back to the Implementer. If the Implementer fails 3 times, the Critic routes *back to the Planner* for a localized DAG mutation (Dynamic Replanning).
6. **Human-in-the-Loop (HITL) Interrupts**
   - At any node transition, the execution can yield to the user for approval or manual code edits, then effortlessly resume the graph.

---

## 3. Refactoring Plan for Pistachio

To achieve this maintainable, SOTA design, we must refactor `src/core/orchestration`.

### Phase 1: Formalize the State Object
Currently, `SharedState` is a mutable object passed around.
- **Action**: Refactor `src/core/orchestration/types.ts` to define a strictly typed, serializable `GraphState`. 
- **Requirement**: The state must track the `currentNode`, `executionHistory`, and the `dynamicPlan`.

### Phase 2: Break Down the Monolith (`orchestrator.ts`)
The `orchestrator.ts` file (600+ lines) must be dismantled into atomic "Node" functions.
- **Action**: Create a new directory `src/core/orchestration/nodes/`.
- **Nodes to create**:
  - `plannerNode.ts`
  - `implementerNode.ts`
  - `verifierNode.ts`
  - `reviewerNode.ts`
  - `refinementNode.ts`

### Phase 3: Implement the Graph Engine
Replace the nested `while` loops with a discrete event loop that evaluates transitions based on the output of the previous Node.

**Proposed Engine Skeleton (`src/core/orchestration/graph.ts`):**
```typescript
type NodeName = 'triage' | 'planner' | 'implementer' | 'verifier' | 'reviewer' | 'end';

interface Edge {
  condition: (state: GraphState) => NodeName;
}

export class OrchestrationGraph {
  private nodes = new Map<NodeName, NodeFunction>();
  private edges = new Map<NodeName, Edge>();

  async run(initialState: GraphState) {
    let currentState = initialState;
    let currentNode: NodeName = 'triage';

    while (currentNode !== 'end') {
      // 1. Check for Human Intervention / Pause
      await this.checkInterrupts();

      // 2. Execute Node
      const nodeFn = this.nodes.get(currentNode);
      currentState = await nodeFn(currentState);

      // 3. Evaluate Next Node (Routing)
      const edge = this.edges.get(currentNode);
      currentNode = edge.condition(currentState);
      
      // 4. Checkpoint State to SQLite
      this.checkpoint(currentState);
    }
  }
}
```

### Phase 4: Enhance the Agent-Computer Interface (ACI)
To support the Graph, the tools must return highly structured, semantic context.
- **Action**: Ensure tools like `run_shell_command` return explicit metadata (Exit Code: 0, Output: ..., Warnings: ...) so the **Critic** node can make definitive routing decisions (e.g., `if (exitCode !== 0) routeTo('implementer')`).

### Phase 5: Implement Dynamic Replanning
- **Action**: Within the `verifierNode`, if a step fundamentally cannot be completed, transition the graph to a `replannerNode`. This node uses the `modify_plan` tool to dynamically rewrite the DAG dependencies based on the newfound roadblocks, rather than throwing a fatal error.

---

## Conclusion
By migrating Pistachio from a procedural pipeline to a formalized **State Graph Architecture**, we unlock the ability to pause, resume, dynamically replan, and seamlessly integrate multi-agent swarm intelligence. This aligns Pistachio perfectly with the 2026 standards set by top-tier coding agents.
