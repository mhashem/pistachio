# Three-Agent Pipeline Analysis: Planner → Expert → Implementer → Reviewer

## Overview

This document analyzes the **Plan → Review → Implement → Review** multi-agent pipeline pattern — a workflow where three specialized agents collaborate in sequence: a **Planner** that designs the approach, an **Expert/Reviewer** that validates the plan before execution, an **Implementer** that writes code, and then the same **Expert/Reviewer** that verifies the implementation matches the plan. The analysis draws from 8 major frameworks, 12+ open-source implementations, 6 academic papers, and maps findings to Pistachio's planned orchestration infrastructure.

---

## 1. The Pattern Defined

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         USER REQUEST                                    │
│                              │                                          │
│                              v                                          │
│  ┌────────────────────────────────────────────┐                         │
│  │            PHASE 1: PLANNING                │                         │
│  │                                             │                         │
│  │  ┌──────────┐     Structured Plan           │                         │
│  │  │ PLANNER  │───> (files, signatures,       │                         │
│  │  │          │      interfaces, criteria)     │                         │
│  │  └──────────┘                               │                         │
│  └─────────────────────┬──────────────────────┘                         │
│                        │                                                │
│                        v                                                │
│  ┌────────────────────────────────────────────┐                         │
│  │         PHASE 2: PLAN VALIDATION            │                         │
│  │                                             │                         │
│  │  ┌──────────┐     Checks: completeness,     │                         │
│  │  │ EXPERT   │     safety, correctness,       │                         │
│  │  │ REVIEWER │     architecture, up-to-date   │                         │
│  │  └──────────┘                               │                         │
│  │        │                                    │                         │
│  │        ├── APPROVE ──> proceed               │                         │
│  │        └── REJECT ───> back to Planner       │                         │
│  └─────────────────────┬──────────────────────┘                         │
│                        │ (approved plan)                                │
│                        v                                                │
│  ┌────────────────────────────────────────────────────────────────────┐ │
│  │              PHASE 3: IMPLEMENT + REVIEW LOOP                      │ │
│  │                                                                    │ │
│  │  ┌──────────────┐    code     ┌──────────────┐                     │ │
│  │  │ IMPLEMENTER  │───────────> │   EXPERT      │                     │ │
│  │  │              │             │   REVIEWER     │                     │ │
│  │  │ Input:       │             │               │                     │ │
│  │  │ - plan       │   feedback  │ Hard: build,  │                     │ │
│  │  │ - feedback   │ <─────────  │   tests, lint │                     │ │
│  │  │   (if retry) │             │ Soft: plan    │                     │ │
│  │  └──────────────┘             │   adherence,  │                     │ │
│  │         ^                     │   security,   │                     │ │
│  │         │                     │   quality     │                     │ │
│  │         └─────────────────────┘               │                     │ │
│  │          Loop max 3 iterations                │                     │ │
│  └────────────────────────────────┬──────────────┘                     │ │
│                                   │                                    │ │
│                                   v                                    │ │
│                          APPROVED OUTPUT                               │ │
│                    or ESCALATE TO HUMAN                                 │ │
└─────────────────────────────────────────────────────────────────────────┘
```

**What makes this pattern distinct from a simple sequential pipeline**: The Expert/Reviewer agent appears **twice** — once after planning (gate 1) and once after implementation (gate 2). It acts as a quality checkpoint that prevents both bad plans and bad code from progressing. This is the "double-gate" variant of the more common single-review pipeline.

---

## 2. How the Community Does It

### 2.1 MetaGPT — The Gold Standard (ICLR 2024)

MetaGPT models a complete software company with 5 agent roles operating through **Standardized Operating Procedures (SOPs)**:

| Phase | Agent | Input Artifact | Output Artifact |
|-------|-------|---------------|----------------|
| Requirements | Product Manager | User request | PRD with user stories, requirement pool |
| Architecture | Architect | PRD | System design: file lists, data structures, interfaces, sequence flows |
| Task Breakdown | Project Manager | System design | Task list (each file = separate task) |
| Implementation | Engineer | Task list + design docs | Source code per file |
| Verification | QA Engineer | Source code | Unit tests, bug reports, fix iterations |

**Core insight**: *What passes between agents matters more than the agents themselves.* MetaGPT mandates structured artifacts (not free-text summaries) between phases. This is cited as the primary reason it achieves **85.9–87.7% Pass@1** on code generation benchmarks — the highest among multi-agent systems.

**Communication**: All agents publish to and subscribe from a **shared message pool**. Agents filter messages by role profile (pub-sub, not direct messaging).

> **Source**: [MetaGPT Paper](https://arxiv.org/abs/2308.00352) | [GitHub](https://github.com/FoundationAgents/MetaGPT) | [IBM Analysis](https://www.ibm.com/think/topics/metagpt)

---

### 2.2 CrewAI — Context Chaining

CrewAI implements the pipeline via **sequential task execution with explicit context dependencies**:

```python
plan_task = Task(
    description="Create implementation plan for {feature}",
    agent=planner,
    expected_output="Detailed plan with file list, function signatures, data structures"
)
code_task = Task(
    description="Implement the plan",
    agent=coder,
    context=[plan_task],                    # receives planner's output
    expected_output="Complete source code"
)
review_task = Task(
    description="Review implementation against the plan",
    agent=reviewer,
    context=[plan_task, code_task],         # sees BOTH plan AND code
    expected_output="Review report with issues and approval status"
)

crew = Crew(
    agents=[planner, coder, reviewer],
    tasks=[plan_task, code_task, review_task],
    process=Process.sequential
)
```

**Key element**: The `context` parameter creates explicit data flow — the reviewer receives **both** the original plan and the implementation, enabling plan-adherence checking. If the reviewer flags errors, the crew routes code back to the coder for revision.

> **Source**: [CrewAI Docs](https://docs.crewai.com/en/guides/flows/first-flow) | [DigitalOcean Guide](https://www.digitalocean.com/community/tutorials/crewai-crash-course-role-based-agent-orchestration)

---

### 2.3 Google ADK — Sequential + Loop Composition

Google ADK provides the cleanest expression of nested orchestration:

```typescript
const codeWriter = new LlmAgent({ name: "CodeWriter", instruction: "Generate initial code..." });
const codeReviewer = new LlmAgent({ name: "CodeReviewer", instruction: "Review code, provide critique..." });
const codeRefactorer = new LlmAgent({ name: "CodeRefactorer", instruction: "Refactor based on review..." });

// Critic-Reviser loop with max iterations
const reviewLoop = new LoopAgent({
    name: "CriticReviserLoop",
    subAgents: [codeReviewer, codeRefactorer],
    maxIterations: 3
});

// Full pipeline
const pipeline = new SequentialAgent({
    name: "CodePipeline",
    subAgents: [codeWriter, reviewLoop]
});
```

The **SequentialAgent wrapping a LoopAgent** is the canonical ADK pattern for plan-implement-review with iterative refinement. The `LoopAgent` handles the "reviewer rejects → loop back" case natively. Termination via `setEscalate(true)` or `maxIterations`.

> **Source**: [ADK Multi-Agent Docs](https://google.github.io/adk-docs/agents/multi-agents/) | [ADK Loop Agents](https://google.github.io/adk-docs/agents/workflow-agents/loop-agents/)

---

### 2.4 LangGraph — State Machine with Conditional Routing

LangGraph makes the plan-execute-review loop explicit and inspectable as a directed graph:

```python
class PlanExecuteState(TypedDict):
    input: str
    plan: List[str]
    past_steps: Annotated[List[Tuple[str, str]], operator.add]
    response: str

workflow = StateGraph(PlanExecuteState)
workflow.add_node("planner", plan_step)
workflow.add_node("agent", execute_step)
workflow.add_node("replan", replan_step)          # Reviews progress, replans if needed
workflow.set_entry_point("planner")
workflow.add_edge("planner", "agent")
workflow.add_conditional_edges(
    "agent",
    should_end,                                    # Conditional routing
    {"agent": "agent", "replan": "replan"}
)
workflow.add_edge("replan", "agent")               # Loop back
```

**Advantage**: Different models for different nodes (stronger model for planning, cheaper for execution). Built-in `interrupt()` for human-in-the-loop plan approval.

> **Source**: [LangGraph Plan-and-Execute](https://medium.com/@ujjwal-basnet-ml/build-dynamic-plan-and-execute-agents-with-langgraph-1b4dfee9d08c) | [LangGraph HITL](https://www.marktechpost.com/2026/02/16/how-to-build-human-in-the-loop-plan-and-execute-ai-agents-with-explicit-user-approval-using-langgraph-and-streamlit/)

---

### 2.5 OpenAI Agents SDK — Structured Handoffs

OpenAI's production SDK enforces structured output at generation time:

```python
planner = Agent(
    name="Planner",
    instructions="Break down the task into implementation steps",
    output_type=PlanOutput,                        # Pydantic schema enforcement
    handoffs=[handoff(target=coder, on_handoff=transfer_plan)]
)

reviewer = Agent(
    name="Reviewer",
    instructions="Review code quality and correctness",
    output_type=ReviewResult,                      # Structured verdict
    handoffs=[handoff(target=coder, on_handoff=send_feedback)]  # Can loop back
)
```

**Key design**: `output_type` forces structured outputs via Pydantic at generation time. Handoffs are represented as tool calls. Context transfer is configurable: full history, filtered, or none.

> **Source**: [OpenAI Agents SDK Handoffs](https://openai.github.io/openai-agents-python/handoffs/) | [Orchestrating Agents Cookbook](https://cookbook.openai.com/examples/orchestrating_agents)

---

### 2.6 AutoGen — Group Chat with Manager-Directed Turn-Taking

Microsoft's AutoGen uses a **Group Chat Manager** LLM that selects who speaks next based on conversation state:

- All agents share a common message thread
- The Manager routes between Planner → Coder → Reviewer → Executor
- The `AutoGen_IterativeCoding` pattern demonstrates a coding loop with history and resume capability

> **Source**: [AutoGen Group Chat](https://microsoft.github.io/autogen/0.4.6/user-guide/core-user-guide/design-patterns/group-chat.html) | [AutoGen IterativeCoding](https://github.com/Andyinater/AutoGen_IterativeCoding)

---

### 2.7 ChatDev — Dialogue-Based Phases (ACL 2024)

ChatDev uses **multi-turn dialogues** between role-playing agent pairs instead of structured artifacts:

```
User Requirement
  → [CEO ↔ CTO] Design phase dialogue
    → [CTO ↔ Programmer] Coding phase dialogue
      → [Programmer ↔ Tester] Testing phase dialogue
        → [Tester ↔ Programmer] Debug loop (if tests fail)
```

**Key insight**: Natural language works better for design phases; programming language (actual code) works better for debugging phases. The **communication medium should match the phase**.

> **Source**: [ChatDev Paper](https://arxiv.org/abs/2307.07924) | [GitHub](https://github.com/OpenBMB/ChatDev)

---

### 2.8 Anthropic — Orchestrator-Worker Pattern

Anthropic's internal multi-agent research system and published guidance:

**Critical findings**:
1. Each subagent needs **four things**: an objective, an output format, guidance on tools/sources, and clear task boundaries
2. Without detailed task descriptions, agents duplicate work, leave gaps, or fail to find necessary information
3. The orchestrator should be **read-and-route only**: narrow tool permissions, responsible for global planning, delegation, and state
4. **Claude Opus as lead + Claude Sonnet as workers** outperformed single-agent by 90%+, linked to spreading reasoning across independent context windows

> **Source**: [Building Effective Agents](https://www.anthropic.com/research/building-effective-agents) | [Multi-Agent Research System](https://www.anthropic.com/engineering/multi-agent-research-system)

---

### 2.9 Real-World Agent Products

| System | Pipeline Architecture | Review Mechanism |
|--------|----------------------|------------------|
| **Devin** | Plan → Human approval gate → Autonomous execution → Writer-Reviewer loop → CI autofix | "One agent writes, the other pressure-tests" in a loop. CI is the verification gate. |
| **Cursor** | Plan mode (Markdown plans) → Up to 8 parallel agents in isolated git worktrees → Built-in diff review pass | "Analyzes proposed edits line-by-line and flags potential problems." Split planning/building across models. |
| **Aider** | Architect model → Editor model (two-model pipeline, not multi-agent) | Architect focuses on *what to change*; Editor focuses on *how to format edits*. o1-preview + DeepSeek = 85% benchmark. |
| **SWE-Agent** | State machine with fluid transitions (plan/search/edit/test) | Tests run each time the Plan state is initiated. MCTS-based SWE-Search enables backtracking. |
| **OpenHands** | Event stream architecture with `AgentDelegateAction` for hierarchical delegation | Code execution as verification. Modular packages (agent, tool, workspace). |
| **Spotify Agents** | Coding agents run tests, diagnose failures, fix issues | Iterate up to 5 times until tests pass |

---

## 3. Core Design Patterns

### 3.1 The Ralph Loop — External Verification Over Self-Assessment

Named by Geoffrey Huntley, this is the most important pattern for coding agents:

**Principle**: External verification (tests, build, lint) decides when work is complete — **never** the LLM's self-assessment.

```typescript
// Vercel's implementation (ralph-loop-agent)
const result = await runAgent({
    prompt: "Implement feature X",
    verifyCompletion: async (state) => {
        const buildResult = await exec("npm run build");
        const testResult = await exec("npm test");

        if (buildResult.exitCode !== 0) {
            return { complete: false, reason: buildResult.stderr };
        }
        if (testResult.exitCode !== 0) {
            return { complete: false, reason: testResult.stderr };
        }
        return { complete: true };
    }
});
```

> "Docker doesn't care how confident the LLM was — it only cares if the container runs."

**Source**: [Ralph GitHub](https://github.com/snarktank/ralph) | [Vercel Ralph Loop Agent](https://github.com/vercel-labs/ralph-loop-agent) | [Everything is a Ralph Loop](https://ghuntley.com/loop/)

---

### 3.2 Evaluator-Reflect-Refine Loop

The most common review pattern across all frameworks:

```
Generator → Output → Evaluator
    ^                     │
    │                     v
    └── Feedback ← Critique/Score

    Loop until: criteria met OR max iterations
```

The evaluator can be: the same LLM with a different prompt (self-reflection), a different/stronger LLM (cross-model evaluation), or an external tool (test runner, linter). AWS explicitly decouples generation and evaluation, allowing different models for each.

> **Source**: [AWS Evaluator Reflect-Refine Loop](https://docs.aws.amazon.com/prescriptive-guidance/latest/agentic-ai-patterns/evaluator-reflect-refine-loop-patterns.html)

---

### 3.3 Inner Loop / Outer Loop Separation

An architectural principle, not an implementation:

| Loop | Controller | Speed | Concerns |
|------|-----------|-------|----------|
| **Inner** | Agent | Fast | Perceive → Reason → Act → Observe. Tool use, compile errors, test results. |
| **Outer** | Human/Orchestrator | Slow | Routing, governance, observability, strategic decisions, architecture choices. |

The **Planner** operates at the outer loop level (strategic decomposition). The **Implementer** operates at the inner loop level (tactical tool use with fast feedback). The **Reviewer** bridges both — inner loop for automated tests, outer loop for human escalation.

> **Source**: [The Two Agentic Loops](https://planoai.dev/blog/the-two-agentic-loops-how-to-design-and-scale-agentic-apps) | [Simon Willison](https://simonwillison.net/2025/Sep/30/designing-agentic-loops/)

---

## 4. What Passes Between Agents (Handoff Protocols)

### 4.1 Three Handoff Models

| Model | Used By | Mechanism | Pros | Cons |
|-------|---------|-----------|------|------|
| **Shared State Object** | LangGraph, Open SWE | Typed dictionary agents read/write | Simple, explicit, inspectable | Schema agreement required |
| **Event Stream** | OpenHands | Append-only action/observation log | Flexible, audit-friendly, async | Agents must parse stream |
| **Context Window Isolation** | Claude Code, Anthropic | Each agent gets own context; parent provides task, receives summary | Prevents context pollution | Information loss at boundaries |

**Community consensus**: The **filesystem itself is the most robust shared state**. Agent A edits files. Agent B reads those files. Git diff captures changes. No custom state management needed.

### 4.2 What Must Travel Between Each Phase

**Planner → Expert Reviewer (Gate 1)**:
- Structured plan with file list, function signatures, interfaces
- Risk assessment and architecture decisions
- Acceptance criteria per component
- Dependencies between files/modules

**Expert Reviewer → Implementer** (after plan approval):
- The approved plan (possibly annotated with reviewer comments)
- Flagged areas requiring extra attention
- Any corrections to the original plan

**Implementer → Expert Reviewer (Gate 2)**:
- The original approved plan (for comparison)
- List of files modified (paths + nature of change)
- Build status output
- Test execution results (pass/fail with output)
- Implementation decisions and deviations from the plan

**Expert Reviewer → Implementer** (rejection feedback):
- Specific issues with **file path and line references**
- Severity classification (blocking vs. suggestion)
- The plan section that was violated
- Concrete fix direction ("Add an `if (token.exp < Date.now())` guard before line 47")

### 4.3 Best Practices (Community Consensus)

| Principle | Detail |
|-----------|--------|
| **Structured, not free-text** | JSON Schema-defined payloads with `schemaVersion` and `trace_id` |
| **Minimal but complete** | Only what the next agent needs — full conversation history confuses and inflates tokens |
| **Explicit boundaries** | Each agent needs: objective, output format, tool/source guidance, task boundaries |
| **Versioned schema** | Treat inter-agent transfer like a public API |
| **Configurable depth** | Options: full contents, summary only, or fresh start with new prompt |

> **What does NOT work**: "The code has some issues" or "Please review the error handling." Vague feedback causes the agent to make random changes hoping to satisfy the reviewer. Structured, file-specific feedback dramatically outperforms free-text.

---

## 5. How Expert/Reviewer Agents Should Work

### 5.1 Two-Stage Review (Community Best Practice)

The emerging consensus is a **hard-then-soft** verification pipeline:

```
         ┌─────────────────────┐
         │   HARD VERIFICATION  │  ← deterministic, unfakeable
         │                     │
         │  1. npm run build   │
         │  2. npm test        │
         │  3. tsc --noEmit    │
         │  4. eslint          │
         │                     │
         │  Any failure?       │
         │  → Loop back NOW    │
         │    (no LLM review)  │
         └─────────┬───────────┘
                   │ all pass
                   v
         ┌─────────────────────┐
         │   SOFT VERIFICATION  │  ← LLM judgment
         │                     │
         │  1. Plan adherence  │
         │  2. Security review │
         │  3. Architecture    │
         │  4. Edge cases      │
         │  5. Maintainability │
         │                     │
         │  Issues found?      │
         │  → Structured       │
         │    feedback to      │
         │    implementer      │
         └─────────────────────┘
```

**Why hard-first**: If the build fails or tests don't pass, there's no point running an expensive LLM review. The error output from tests/build is the feedback — inject it directly back to the implementer.

### 5.2 Reviewer Tool Access

**Reviewers should have a deliberately restricted tool set.** This is a strong pattern:

| Tool Category | Reviewer Access | Why |
|--------------|----------------|-----|
| Read files | Yes | Must read code being reviewed |
| Search/grep | Yes | Must find related code |
| Run tests | Yes | `run_shell_command` for `npm test`, `tsc`, `eslint` |
| Write files | **No** | Prevents reviewer from "fixing things itself" |
| Edit files | **No** | Forces it to articulate feedback instead |
| Create files | **No** | Same — feedback only |

**Rationale** (from Claude Code, Devin, Open SWE): If the reviewer can edit code, it will silently "fix" issues instead of reporting them. This defeats the purpose of the review — the implementer never learns what went wrong, and the fix may not align with the plan.

### 5.3 Plan-Adherence Checking (Gate 2)

The reviewer at Gate 2 should compare implementation against the original plan:

1. **Completeness**: Were all planned files created/modified?
2. **Interface compliance**: Do function signatures match the plan?
3. **Behavioral correctness**: Do tests cover the planned acceptance criteria?
4. **Deviation documentation**: Any deviations from plan should be justified
5. **Regression safety**: Did the changes break existing functionality?

---

## 6. Rejection Loops and Failure Recovery

### 6.1 Where Does Rejected Work Go?

**Almost always back to the implementer, NOT the planner.** This is a strong consensus across all surveyed systems:

- **Open SWE**: "Sends the task back to the Programmer with feedback for another iteration."
- **Devin**: "The agent writes. The reviewer catches. Bot triggers fire. Fixes get applied automatically."
- **Addy Osmani**: "Agent A implements, Agent B reviews, then Agent A (or fresh Agent C) applies the review feedback."

**Exception**: If the reviewer determines the **plan itself is flawed** (not just the implementation), some systems escalate back to planning. But this is an escape hatch, not the default path. Re-planning is expensive (both in tokens and time), and most failures are implementation errors.

### 6.2 Iteration Limits

| System | Max Iterations | On Exhaustion |
|--------|---------------|---------------|
| Google ADK LoopAgent | Configurable (typically 3–5) | Proceeds to next sequential step |
| Spotify Agents | 5 | Escalate to human |
| MetaGPT/ChatDev | Best-effort output | Warnings attached |
| LangGraph | Configurable recursion limit | Can `interrupt()` for human intervention |
| Ralph Loop | Unlimited (by design) | External kill signal |
| CrewAI | Returns final output | All review feedback attached |

**Practical guidance**: **2–3 review cycles** for implementation feedback. The third cycle is typically a "final check" rather than major rework. If three cycles don't converge, escalate to human.

### 6.3 Common Failure Modes

| Failure | Cause | Mitigation |
|---------|-------|------------|
| **Infinite review loop** | Reviewer and coder disagree on approach | Max iteration cap (3) + escalation |
| **Context drift** | Accumulated history confuses agents | Fresh context windows per agent |
| **Oscillation** | Fix X breaks Y, fix Y breaks X | Regression test suite as hard gate |
| **Plan-reality mismatch** | Plan doesn't account for discovered constraints | Replan step (optional) |
| **Token exhaustion** | Too many review rounds inflate context | Summarize-and-compress at handoff boundaries |
| **Duplicate work** | Vague task descriptions | Explicit, detailed subagent instructions |

### 6.4 Convergence Strategy

```
implement_review_loop(plan, max_iterations=3):
    for i in range(max_iterations):
        code = implementer.run(plan, feedback if i > 0)

        # Hard verification (deterministic)
        build = run("npm run build")
        tests = run("npm test")
        lint = run("eslint .")

        if any_failed([build, tests, lint]):
            feedback = format_hard_failures(build, tests, lint)
            continue  # loop back to implementer with error output

        # Soft verification (LLM judgment)
        review = reviewer.evaluate(plan, code, test_results)

        if review.approved:
            return code  # success

        feedback = review.structured_feedback

    # Max iterations reached — escalate
    return escalate_to_human(code, feedback)
```

---

## 7. The Double-Gate Architecture in Detail

The user's requested pattern is specifically a **double-gate** pipeline where the Expert/Reviewer validates **twice**: once after planning and once after implementation. This is more sophisticated than most community examples (which typically have a single review after implementation).

### 7.1 Why Two Gates?

| Gate | Purpose | What It Catches |
|------|---------|-----------------|
| **Gate 1** (after planning) | Prevent bad plans from becoming bad code | Incomplete requirements, security risks, architecture violations, outdated assumptions, missing edge cases |
| **Gate 2** (after implementation) | Prevent bad code from being accepted | Bugs, test failures, plan deviations, regressions, quality issues |

**Gate 1 is the cheaper investment**: Catching a flawed plan before implementation saves 10x the tokens vs. catching the same flaw after code is written. The Expert at Gate 1 checks: Is the plan complete? Is it safe? Is it architecturally sound? Are the assumptions up to date?

### 7.2 Expert Behavior at Each Gate

**Gate 1 — Plan Review**:
```
Input:  Planner's structured plan
Tools:  read_file, search_files, find_files, list_directory (read-only)
Checks:
  - Does the plan cover all aspects of the user's request?
  - Are the file paths and function signatures valid for this codebase?
  - Does the approach align with existing architecture patterns?
  - Are there security implications not addressed?
  - Are dependencies/imports up to date?
  - Is the plan feasible within the codebase's constraints?
Output: APPROVE (with optional notes) or REJECT (with specific issues)
```

**Gate 2 — Implementation Review**:
```
Input:  Approved plan + implementer's output + test results
Tools:  read_file, search_files, find_files, run_shell_command (read-only + test execution)
Checks:
  HARD (first):
    - npm run build passes
    - npm test passes
    - tsc --noEmit passes
    - eslint passes
  SOFT (only if hard passes):
    - Implementation matches the approved plan
    - No regressions in existing functionality
    - Code quality meets project standards
    - Security considerations addressed
    - Edge cases handled
Output: APPROVE or REJECT (with file:line references and fix directions)
```

### 7.3 Full Execution Flow

```
1. User Request arrives
2. PLANNER executes:
   - Explores codebase (read-only)
   - Produces structured plan (files, signatures, interfaces, criteria)
3. EXPERT REVIEWER (Gate 1):
   - Validates plan completeness, safety, architecture
   - If REJECT → feedback to PLANNER (max 2 plan revisions)
   - If APPROVE → proceed
4. IMPLEMENTER executes:
   - Receives approved plan
   - Writes code, runs initial builds
5. EXPERT REVIEWER (Gate 2):
   - Hard verification: build, tests, lint
   - Soft verification: plan adherence, quality, security
   - If REJECT → structured feedback to IMPLEMENTER (max 3 iterations)
   - If APPROVE → done
6. If max iterations exhausted → escalate to human with all context
```

---

## 8. How Pistachio's Planned Orchestration Maps to This

Based on the Sprint 54 orchestration plan (`.agent/MULTI_AGENT_ORCHESTRATION_PLAN.md`):

### 8.1 What Maps Directly

| Requirement | Pistachio Infrastructure | Status |
|-------------|------------------------|--------|
| Sequential agent execution | `runSequential()` | Planned (Sprint 54) |
| Dynamic prompts from previous output | `SequentialStep.prompt: (ctx, prev) => string` | Planned |
| Shared state between agents | `OrchestratorContext.sharedState` | Planned |
| Iterative review loop | `runLoop()` | Planned (single-agent) |
| Agent definitions via JSON | `.agent/agents/*.json` | Planned |
| Tool access control per agent | `toolStrategy: 'profile' \| 'inherit' \| 'explicit'` | Planned |
| Cancellation propagation | `AbortController` in `OrchestratorContext` | Planned |
| Session persistence | Child sessions in SQLite | Planned |
| Planner profile | `PLAN_PROFILE` (read-only, 15 steps) | Exists |
| Implementer profile | `BUILD_PROFILE` (full access, 25 steps) | Exists |

### 8.2 Gaps to Address

| Gap | Severity | Proposed Solution |
|-----|----------|------------------|
| **No Reviewer profile** | Medium | Create `REVIEW_PROFILE`: read-only + `run_shell_command` + 15 steps |
| **No structured output enforcement** | High | Add `outputSchema` to `AgentDefinition` (uses AI SDK's `output` option in `generateText`) |
| **`runLoop` is single-agent only** | Medium | Either: (a) nest `runSequential` inside `runLoop` (depth allows it), or (b) extend `LoopConfig` to accept `steps: SequentialStep[]` |
| **No conditional routing** | Medium | Add `shouldContinue` callback to `SequentialStep` for conditional step execution |
| **No plan-review gate** | Low | Implement as two `runSequential` calls: first for plan+review, second for implement+review loop |
| **No pipeline progress reporting** | Low | Add `onStepStart`/`onStepComplete` callbacks to `runSequential` |

### 8.3 Proposed Pistachio Implementation

```typescript
// The double-gate pipeline as composed orchestration patterns

// Phase 1: Plan + Review (gate 1)
const planResults = await runLoop(ctx, {
  agent: plannerDefinition,
  prompt: (ctx, iteration, prev) => {
    if (iteration === 0) return userRequest;
    return `Revise plan based on expert feedback:\n${prev?.output}`;
  },
  shouldStop: async (result, iteration, ctx) => {
    // Run expert reviewer on the plan
    const review = await runAgent(ctx, expertDefinition,
      `Review this plan for completeness, safety, and correctness:\n${result.output}`
    );
    ctx.sharedState.set('plan', result.output);
    ctx.sharedState.set('planReview', review.output);
    return review.output.includes('APPROVED');  // or structured signal
  },
  maxIterations: 3,
});

// Phase 2: Implement + Review (gate 2)
const implResults = await runLoop(ctx, {
  agent: implementerDefinition,
  prompt: (ctx, iteration, prev) => {
    const plan = ctx.sharedState.get('plan');
    if (iteration === 0) return `Implement this approved plan:\n${plan}`;
    return `Fix issues from review:\n${prev?.output}\n\nOriginal plan:\n${plan}`;
  },
  shouldStop: async (result, iteration, ctx) => {
    // Expert reviewer gate 2: hard + soft verification
    const review = await runAgent(ctx, expertDefinition,
      `Review this implementation against the plan.
       Run: npm run build, npm test, tsc --noEmit
       Plan:\n${ctx.sharedState.get('plan')}
       Implementation output:\n${result.output}`
    );
    return review.output.includes('APPROVED');
  },
  maxIterations: 3,
});
```

### 8.4 Agent Definition Files

```jsonc
// .agent/agents/planner.json
{
  "name": "planner",
  "description": "Explores codebase and produces structured implementation plans",
  "profile": "plan",
  "toolStrategy": "profile",
  "maxSteps": 15,
  "canSpawnSubagents": false,
  "contextExtension": {
    "instructions": "Output your plan as structured markdown with: ## Files to Create/Modify, ## Function Signatures, ## Interfaces, ## Acceptance Criteria, ## Risk Assessment. Be precise about file paths and function signatures."
  }
}

// .agent/agents/expert-reviewer.json
{
  "name": "expert-reviewer",
  "description": "Validates plans and implementations for correctness, safety, and quality",
  "profile": "review",                    // NEW profile needed
  "toolStrategy": "explicit",
  "explicitTools": [
    "read_file", "search_files", "find_files", "list_directory",
    "get_file_info", "diff_files", "run_shell_command"
  ],
  "maxSteps": 15,
  "canSpawnSubagents": false,
  "contextExtension": {
    "instructions": "You are a senior code reviewer. Your job is to validate plans and implementations. For plans: check completeness, safety, architecture alignment, and feasibility. For implementations: first run hard checks (build, tests, lint), then check plan adherence, security, and quality. Output APPROVED or REJECTED with specific file:line references and fix directions."
  }
}

// .agent/agents/implementer.json
{
  "name": "implementer",
  "description": "Implements code based on an approved plan",
  "profile": "build",
  "toolStrategy": "profile",
  "maxSteps": 25,
  "canSpawnSubagents": false,
  "contextExtension": {
    "instructions": "You are implementing an approved plan. Follow it step by step. After writing code, run the build and tests to verify your work. If you deviate from the plan, document why."
  }
}
```

---

## 9. Community Examples Worth Studying

| Project | Architecture | Key Insight |
|---------|-------------|-------------|
| **[Plandex](https://github.com/plandex-ai/plandex)** | Terminal-based, cumulative diff review sandbox | AI changes stay separate until explicitly applied. Built-in version control per plan update. |
| **[ComposioHQ Agent Orchestrator](https://github.com/ComposioHQ/agent-orchestrator)** | Planner layer + Executor layer, each agent gets own git worktree | Autonomous CI fix handling. All interfaces defined in core types. |
| **[Open SWE](https://github.com/langchain-ai/open-swe)** (LangChain) | Manager → Planner → Programmer → Reviewer in LangGraph | Full shared state, async coding, reviewer loops back to programmer. |
| **[CrossCheck](https://github.com/sburl/CrossCheck)** | Self-correcting system for AI coding loops | Multi-modal review backed by git hooks and branch protection. |
| **[PR-Agent](https://github.com/qodo-ai/pr-agent)** (Qodo) | AI-powered code review from multiple expert perspectives | Only invokes specialists actually needed. |
| **[OpenAgentsControl](https://github.com/darrenhinde/OpenAgentsControl)** | Plan-first with approval-based execution | Automatic testing, code review, and validation built in. |

---

## 10. Key Principles (Community Consensus)

These 8 principles emerge consistently across all surveyed systems:

1. **Structured artifacts between phases** — not free-text summaries. This is the single biggest differentiator between systems that work and systems that don't. (MetaGPT)

2. **External verification over self-assessment** — tests/build/lint as the arbiter, never LLM confidence. "Docker doesn't care how confident the LLM was." (Ralph Loop)

3. **Hard verification before soft review** — run tests first; LLM review only if tests pass. Saves tokens and provides actionable error output. (Spotify, Devin, Cursor)

4. **Capped iteration with escalation** — 2–3 max review rounds for implementation, then human. Prevents token waste and oscillation. (All frameworks)

5. **Fresh context windows per agent** — avoid context pollution from prior phases. Each agent should start with a clean context containing only what it needs. (Anthropic)

6. **Reviewers have restricted tools** — read-only + test execution. No write access. Forces articulation of feedback instead of silent fixes. (Claude Code, Open SWE, Devin)

7. **Feedback must be specific and actionable** — file paths, line numbers, severity, concrete fix direction. "Please review the error handling" doesn't work. (Universal)

8. **Communication medium matches the phase** — natural language for planning, code/diffs for implementation review, structured signals for routing decisions. (ChatDev, Google ADK)

---

## 11. Academic References

| Paper | Key Contribution |
|-------|-----------------|
| [MetaGPT (ICLR 2024)](https://arxiv.org/abs/2308.00352) | SOP-driven multi-agent software development with structured artifacts |
| [ChatDev (ACL 2024)](https://arxiv.org/abs/2307.07924) | Communicative agents with chat chain and dehallucination |
| [Plan-and-Solve (ACL 2023)](https://arxiv.org/abs/2305.04091) | Decompose-then-solve prompting for LLMs |
| [MASAI (2024)](https://arxiv.org/html/2406.11638v1) | Modular architecture for software-engineering AI agents |
| [Agentic AI Survey (2025)](https://arxiv.org/html/2510.25445v1) | Comprehensive survey: 143 studies, Jan 2018 – Mar 2025 |
| [Agent-Oriented Planning](https://openreview.net/forum?id=EqcLAU6gyU) | Planning decomposition in LLM agent systems |

---

## 12. Recommendation for Pistachio

The double-gate Planner → Expert → Implementer → Expert pipeline is well-supported by the community and maps cleanly to Pistachio's planned orchestration infrastructure with three additions:

1. **Create a REVIEW_PROFILE** — based on EXPLORE but with `run_shell_command` access for test execution. This is trivial.

2. **Add `outputSchema` to `AgentDefinition`** — forces structured output at the AI SDK level, preventing free-text handoff degradation. This is the highest-impact change.

3. **Extend `LoopConfig` to accept a `shouldStop` that can invoke another agent** — the current `shouldStop` is a pure function `(result, iteration, ctx) => boolean`. For the double-gate pattern, it needs to be async and able to call `runAgent()` internally. This is already possible if `shouldStop` is made `async`.

Everything else — sequential execution, shared state, tool filtering, cancellation, session persistence, depth limiting — is already planned in Sprint 54.
