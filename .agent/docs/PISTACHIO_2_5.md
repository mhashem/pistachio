# PISTACHIO_2.5: The Autonomous Coding Evolution

This document outlines the roadmap to elevate Pistachio from a sequential task executor to a proactive, self-correcting, and context-aware coding agent.

## 1. Orchestration Architecture: From Linear to Recursive

### 1.1 Recursive State Machine
Current flow is `Planner` → `Implementer` → `Reviewer`. We will evolve `src/core/orchestration/orchestrator.ts` to support backward transitions:
- **Reviewer → Planner**: If the reviewer detects an architectural mismatch or a missing dependency that invalidates the plan.
- **Implementer → Planner**: If the implementer discovers during coding that the proposed solution is technically infeasible.
- **Debugger Integration**: Introduce a `Debugger` role that triggers when shell commands fail, providing root-cause analysis reflections.

### 1.2 "Test-First" Verification Loop
Implementers should not submit code for review without proof of work.
- **Requirement**: The `IMPLEMENTER` definition will include a mandatory "Verification Phase".
- **Action**: The agent must either run an existing test or create a temporary smoke-test script. The output of this script becomes part of the `Reviewer` context.

## 2. Advanced Agent Definitions

We will refine `src/core/orchestration/profiles.ts` to include:

| Role | Responsibility | Model Preference |
| :--- | :--- | :--- |
| **Architect (Planner)** | High-level strategy, dependency mapping, and file structure. | Reasoning-heavy (e.g., 1.5 Pro) |
| **Coder (Implementer)** | Writing idiomatic, clean code and unit tests. | High-throughput (e.g., 1.5 Flash) |
| **Critic (Reviewer)** | Security, performance, style, and plan adherence. | High-precision / Low-temperature |
| **Inspector (Verifier)** | Running shell commands, interpreting logs, and verifying fixes. | Tool-use optimized |

## 3. Context Intelligence (Deep Understanding)

### 3.1 Semantic Project Mapping
Move beyond `grep` and `ls`:
- **Symbol Indexing**: Integrate `LSP-tools` into the `Planner` phase to generate a "Symbol Map" of relevant files.
- **Cross-File Dependency Analysis**: Ensure the `Planner` understands how a change in `src/core/agent.ts` impacts `src/cli.ts` before writing code.

## 4. UI/UX: The "War Room" CLI

### 4.1 Pipeline Transparency
Enhance `src/ui/CookingSpinner.tsx` and `TaskTracker.tsx`:
- **Stage Progress**: Display `[PLANNING] -> [CODING] -> [VERIFYING]`.
- **Reasoning Stream**: Allow users to toggle "Thought Mode" (`Ctrl+T`) to see the sub-agent's reasoning in real-time without cluttering the main chat.
- **Reflection Badges**: Display small indicators when an agent is "learning" (e.g., `↺ Self-Correcting: Retrying after failed test`).

## 5. Implementation Strategy

1.  **Phase A (Infrastructure)**: Update `SharedState` to include `VerificationResult` and `SymbolMap`.
2.  **Phase B (Orchestration)**: Refactor `orchestrate()` to handle recursive jumps and the `Verifier` role.
3.  **Phase C (Intelligence)**: Enhance `SubagentTool` to inject LSP-derived context automatically.
4.  **Phase D (UI)**: Update React components for the multi-stage progress view.

---
*Roadmap generated on Feb 24, 2026*
