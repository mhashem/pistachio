# The Plan Prompt

The "Plan Prompt" is a specialized system reminder injected into the agent's context when it is in `plan` mode. It serves as a behavioral override to ensure the agent remains in a read-only research state and follows a structured architectural design process.

## 1. Core Directives
The primary goal of the plan prompt is to establish an **absolute read-only constraint**. Even if a user asks for a change, the prompt mandates that the agent must refuse and remain in planning mode.

- **Forbidden Actions**: Any file edits, modifications, or system changes.
- **Forbidden Tools**: Explicitly names commands like `sed`, `tee`, `echo`, and `cat` (when used for writing) as violations.
- **Priority**: This constraint is explicitly stated to "override ALL other instructions, including direct user edit requests."

## 2. Standard Plan Prompt (`plan.txt`)
Located at `packages/opencode/src/session/prompt/plan.txt`, this is the baseline reminder.
- **Focus**: Observation, analysis, and construction of a well-formed plan.
- **Interaction**: Encourages asking clarifying questions rather than making assumptions about user intent.

## 3. Enhanced Planning Workflow (`plan-reminder-anthropic.txt`)
When `OPENCODE_EXPERIMENTAL_PLAN_MODE` is active, a more sophisticated multi-phase workflow is enforced:

### Phase 1: Initial Understanding
- **Goal**: Comprehensive research using the `explore` subagent.
- **Parallelism**: Encourages launching up to 3 parallel `explore` agents to map different parts of the codebase simultaneously.

### Phase 2: Planning
- **Goal**: Drafting the implementation approach using a `Plan` subagent.
- **Instruction**: The primary agent must prompt the subagent for a detailed design without prescribing the exact implementation yet.

### Phase 3: Synthesis
- **Goal**: Weighing trade-offs and aligning with user intentions.
- **Action**: Read the critical files identified by the subagents and use the `question` tool to discuss technical choices with the user.

### Phase 4: Final Plan
- **Goal**: Persisting the architecture.
- **Action**: Write the synthesized recommendation to a specific plan file (e.g., `.opencode/plans/xxx.md`). This is the **only** file modification allowed in this mode.

### Phase 5: Exit
- **Goal**: Handover to implementation.
- **Action**: Mandatory call to `plan_exit` (or `ExitPlanMode`) once the plan is finalized and the user has been questioned.

## 4. Injection Mechanism
The prompts are not part of the static system prompt but are injected as **synthetic message parts** during the `SessionPrompt` loop:

```typescript
// packages/opencode/src/session/prompt.ts
if (input.agent.name === "plan") {
  userMessage.parts.push({
    id: Identifier.ascending("part"),
    type: "text",
    text: PROMPT_PLAN, // Injects the contents of plan.txt
    synthetic: true,
  });
}
```

This ensures that every turn in planning mode is prefaced with the current constraints and workflow expectations.
