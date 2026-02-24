# Agent Lifecycle & Multi-Agent Orchestration

This document provides a deep dive into how OpenCode spawns, manages, and orchestrates multiple agents, with a specific focus on the `plan` and `build` workflows.

## 1. Agent Spawning & Sessions

In OpenCode, an "agent" is not a persistent process but a configuration applied to a **Session**.

- **Spawning**: When a user (or another agent) issues a prompt, they specify an `agent` (e.g., "build", "plan", "explore").
- **State Management**: The `SessionPrompt` creates a `User` message tagged with that agent's name. The `SessionProcessor` then loads the corresponding:
  - **System Prompt**: Specific instructions for that agent.
  - **Permissions**: Ruleset defining what tools and paths the agent can access.
  - **Model**: Preferred LLM for that agent's tasks.

## 2. Multi-Agent Orchestration (`TaskTool`)

OpenCode uses a hierarchical orchestration model. A "Primary" agent can delegate work to "Subagents" using the `task` tool.

### How it Works:
1. **Tool Call**: The assistant calls `task({ subagent_type: "explore", prompt: "..." })`.
2. **Sub-Session Creation**: The `TaskTool` (`packages/opencode/src/tool/task.ts`) creates a **new session** in the database with a `parentID` pointing to the caller's session.
3. **Recursive Execution**: The tool calls `SessionPrompt.prompt` on the new sub-session. This sub-session has its own message history and tool-loop.
4. **Result Capture**: Once the subagent finishes (reaches `idle` status), the final output is returned as the tool's result to the primary agent.

### Parallelism:
Primary agents are prompted to launch up to 3 subagents in parallel by emitting multiple `task` tool calls in a single response turn. The `SessionProcessor` executes these and feeds all results back.

## 3. Deep Dive: The `plan` Agent

The `plan` agent is designed for low-risk architectural planning and research.

- **Objective**: Create a detailed implementation plan in `.opencode/plans/` before any code is modified.
- **Workflow Phases**:
  - **Phase 1 (Explore)**: Uses `explore` subagents to map the codebase.
  - **Phase 2 (Design)**: Uses `general` subagents to draft implementation steps.
  - **Phase 3 (Final Plan)**: Writes the finalized plan to a Markdown file.
- **Enforcement**: Its permission ruleset (`packages/opencode/src/agent/agent.ts`) explicitly denies `edit` and `write` tools on all files except the plan file.

## 4. Deep Dive: The `build` Agent

The `build` agent is the "Primary Executor".

- **Objective**: Implement changes, fix bugs, and verify work via tests.
- **Permissions**: Broadest access (`allow` on most tools).
- **Activation**:
  - **Direct**: User runs `opencode run "..."`.
  - **Transition**: Via the `plan_exit` tool. When the `plan` agent finishes, the system creates a "synthetic" user message: *"The plan at [path] has been approved, you can now edit files. Execute the plan"*, which switches the session's active agent to `build`.

## 5. Orchestration Sequence Diagram (Simplified)

1. **User** -> `run` (Agent: `build`)
2. **Build Agent** -> `plan_enter` Tool
3. **System** -> Switch Session to `plan` Agent
4. **Plan Agent** -> `task` Tool (Subagent: `explore`)
5. **Explore Agent** -> Reads files, returns summary
6. **Plan Agent** -> `write` Tool (Writes to `plans/fix.md`)
7. **Plan Agent** -> `plan_exit` Tool
8. **User** -> Approves (Yes)
9. **System** -> Switch Session back to `build` Agent
10. **Build Agent** -> Reads `plans/fix.md` and begins `edit` calls.
