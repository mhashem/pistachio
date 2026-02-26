# G_AGENT_CONTINUATION_STRATEGY: Solving the "Silent Stall"

## 1. Problem Analysis
The provided logs show the agent performing a large task (writing multiple Java files). At Step 25, it hits the `maxSteps` limit.
- **Current Behavior**: 
  1. `LLMStream` detects `stepCount >= maxSteps`.
  2. `App.tsx` intercepts this via `onMaxStepsReached`.
  3. `App.tsx` injects a "SYSTEM NOTICE" asking the agent to stop and ask for guidance.
  4. The model responds (e.g., "Let's create the ListResourcesResponse:").
  5. `agent.chat` completes and returns this text.
  6. `App.tsx` dispatches `FINISH_RUN`, which sets the phase to `idle`.
- **The Glitch**: The agent is now idle, but the task is half-finished. The user has to manually type "continue" or similar to keep going, which breaks the flow of an "autonomous" agent.

## 2. Research: How Code Agents *Should* Work
Modern agentic loops (like those in Aider or OpenDevin) handle budget exhaustion in two ways:
1. **Continuation Gate**: If the agent was in the middle of a high-entropy tool loop (writing code) and hit a limit, the UI should explicitly offer a "Continue" action that resumes the loop without requiring a new user prompt.
2. **Stateful Interruption**: Budget exhaustion should not be a "finish" event; it's an "interrupt" event. The state should reflect that the agent *wants* to do more but is forbidden by safety constraints.

## 3. The Plan

### A. Phase 1: State & logic (src/core)
- **Agent Capability**: Add a `wasInterrupted` flag to the result of `agent.chat` and `agent.streamChat`. This allows the UI to know *why* the turn ended.
- **Resume Method**: Ensure `AgentCoreV2` can be "resumed" with a simple internal prompt (e.g., "Please continue with the next steps in your plan.") that doesn't increment the user turn counter but does reset the step budget for that request.

### B. Phase 2: Interrupted UI (src/ui)
- **New AppPhase**: Introduce `{ type: 'interrupted'; lastResponse: string }`.
- **The "Resume" Component**: When in the `interrupted` phase, display a specialized block:
  - If a loop was detected: "Agent hit a loop. [Provide Guidance]"
  - If it was just a long task: "Agent reached the step limit (25). [Continue Execution] [Provide Guidance]"
- **Automatic Continuation (Optional)**: Add a setting `autoContinue: boolean`. If true, the agent automatically triggers a new turn (up to a certain global limit) if it was in the middle of a `write_file` or `edit_file` sequence.

### C. Phase 3: Prompt Hardening
- **Forced Questioning**: Update the `SYSTEM NOTICE` in `App.tsx` to be even more aggressive. If the model fails to ask a question after being told to, the UI should highlight this failure.

## 4. Implementation Steps
1. [ ] Update `StreamMeta` in `llm-stream.ts` to include `interrupted: boolean`.
2. [ ] Update `AgentCoreV2` to pass this flag back to the UI.
3. [ ] Modify `App.tsx` `AppState` and `reducer` to handle the `interrupted` phase.
4. [ ] Create a `ContinuationGate.tsx` component.
5. [ ] Update `handleSubmit` to handle "Resume" logic.

---
*Created: 2026-02-26*
*Status: Research & Plan Complete. Awaiting Directive.*
