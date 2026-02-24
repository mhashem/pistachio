# Pistachio Elevation Plan — v0.7 → v0.9+

> **Scope**: Sprints 21–34 · Multi-tier elevation plan based on OPENCODE_PATTERNS_ANALYSIS.md,
> Claude Code Task tool deep-dive, Gemini CLI subagent architecture research, and production
> multi-agent pattern synthesis.
> **Current state**: v0.1.31 · 480 tests · 33 suites · 27 core tools
> **Goal**: Bring Pistachio from strong single-agent foundations to a production-grade
> multi-agent orchestration system on par with Claude Code and Gemini CLI.

---

# Part 0 — Research Intelligence

> This section captures the deep research conducted before designing Tier 6 (Sprints 30–34).
> It is the evidence base for every architectural decision in the multi-agent plan.
> Three independent research agents ran in parallel for ~15 minutes each.

---

## Research 1 — Claude Code: Multi-Agent Task Tool Architecture

*Source: 14 GitHub issues analyzed, full system prompt extraction (Piebald-AI), changelog mining,
community deep-dives, Anthropic engineering blog, AICosts.ai production crisis analysis.*

---

### 1.1 Task Tool Schema

The Task tool is one of Claude Code's 18 built-in tools. Its schema (recovered via internal
tool-description interception):

```json
{
  "required": ["description", "prompt", "subagent_type"],
  "properties": {
    "description":    { "type": "string", "description": "3-5 word summary" },
    "prompt":         { "type": "string", "description": "Complete task instructions" },
    "subagent_type":  { "type": "string", "description": "Agent type from registry" },
    "run_in_background": { "type": "boolean" },
    "team_name":      { "type": "string" },
    "name":           { "type": "string" }
  }
}
```

When `team_name` + `name` are provided, the tool switches from spawning a lightweight
subprocess to creating an Agent Teams teammate (long-lived session with inbox messaging).

### 1.2 SubagentType Resolution Chain

Resolution is a lookup against a registry built at session start:
1. **Hardcoded built-ins**: `general-purpose`, `explore`, `Plan`, `claude-code-guide`, `statusline-setup`
2. **Project-scope**: `.claude/agents/<name>.md` — file `name` frontmatter becomes the lookup key
3. **User-scope**: `~/.claude/agents/<name>.md` — lower priority when names collide
4. **Programmatic**: Agent SDK `query()` with inline `agents:` option — no file needed
5. **Plugin-namespaced**: `compound:review:architecture-strategist` (colon-separated hierarchy)

### 1.3 What a Subagent Context Window Contains

| Subagent Type | System Prompt Size | Tools | Model |
|--------------|-------------------|-------|-------|
| `general-purpose` | ~20k tokens (full parent prompt) | All tools (inherits parent) | Opus/Sonnet |
| `explore` (built-in) | ~516 tokens | Glob, Grep, Read, Bash (restricted) | Haiku |
| `Plan` (built-in) | ~633 tokens | Read-only | Haiku |
| Custom `.md` agent | Markdown body | Controlled by `tools:` / `disallowedTools:` frontmatter | Configurable |

**Critical**: The parent agent's **conversation history is never transmitted** to the subagent.
The subagent starts with a blank message history. Only the system prompt and the `prompt`
field are injected. This is the **Context Amnesia Problem** — every subagent must receive
a fully self-contained brief in its `prompt` parameter.

**Startup overhead**: Each Task invocation carries ~20k tokens overhead (system prompt +
tool specifications) **before any actual work begins**. Empirically measured at
`~160k tokens` for work that takes `~3k` in the main context (53× overhead ratio for
simple tasks).

### 1.4 Tool Filtering Mechanism

**Allowlist** (`tools:` frontmatter — only listed tools available):
```yaml
tools: Read, Glob, Grep
```

**Denylist** (`disallowedTools:` frontmatter — everything except listed):
```yaml
disallowedTools: Bash, Write
```

**Why Explore is read-only**: Dual enforcement — explicit prohibition in system prompt AND
read-only tools not registered for that agent type. Both layers must be broken to enable
writes, making it structurally impossible for the model to accidentally use write tools.

**MCP inheritance**: MCP tools inherited by default; `mcpServers:` frontmatter overrides.

**Permission propagation bug** ([#25526](https://github.com/anthropics/claude-code/issues/25526)):
subagents cannot use `Bash` even when the parent session has a `Bash(*)` allow rule —
permissions don't always fully propagate.

### 1.5 Output Flow: Subagent → Parent

1. Subagent's final text output captured as the Task tool result
2. Returned as `tool_result` block in parent's conversation turn
3. Structure: `{ result: string, usage: {input, output, cost}, duration_ms, tool_uses }`
4. Parent sees only the final synthesized answer — NOT intermediate tool calls or reasoning
5. Subagent's internal context is discarded on completion

**Background tasks** (`run_in_background: true`):
- Tool returns immediately: `{ agent_id: "abc123", status: "running" }`
- Parent polls with `AgentOutput(agent_id)`: `{ status, output, progress: {completed, total} }`
- Known bug ([#14118](https://github.com/anthropics/claude-code/issues/14118)): background
  subagent tool calls appear in parent's context window, violating context isolation.

### 1.6 Agent Manifest Registry

5 built-in types discovered at session start + scanning:
- `~/.claude/agents/*.md` (user-scope)
- `.claude/agents/*.md` (project-scope, current directory)

The `claude agents` CLI lists all discovered agents. `/agents` slash command provides
interactive TUI to view, create, and edit agents. Manual file additions require restart
or `/agents` to force reload.

**`memory:` frontmatter field** (subagent long-term memory):
```yaml
memory: ~/.claude/agents/memory/senior-architect
```
Subagent's system prompt includes the first 200 lines of `MEMORY.md` from that directory.
`Read`/`Write`/`Edit` tools are auto-enabled for memory management. This is the primary
mechanism for subagent knowledge accumulation across sessions.

### 1.7 Concurrent Execution Model

- **Mechanism**: `Promise.all()` inside the agent's run loop for parallel tool execution
- **Cap**: 10 concurrent subagents maximum; additional tasks queued
- **Batch semantics**: All-or-nothing — waits for the entire batch before proceeding.
  No dynamic work-stealing. Confirmed by community testing.
- **Cost explosion case** ([AICosts.ai](https://www.aicosts.ai/blog/claude-code-subagent-cost-explosion-887k-tokens-minute-crisis)):
  enterprise team running 10 subagents on 60-second API rate limit cycle → 887,000 tokens/minute
- **Anthropic's internal research system**: 3–5 subagents, orchestrator uses extended thinking
  to plan parallelization. Opus 4 orchestrator + Sonnet 4 subagents. Outperformed
  single-agent Opus 4 by 90.2%. Token usage explains 80% of performance variance.

### 1.8 Error Handling

Parent receives structured failure:
```json
{ "type": "tool_result", "is_error": true, "content": "Error: <description>" }
```
No automatic retry in base Task tool. Retry decisions are the parent model's responsibility.

**Context limit failure cascade**: When multiple subagents simultaneously fill their context
windows → "Context low - Run /compact to compact & continue" errors requiring manual
intervention. Tracked in [#4890](https://github.com/anthropics/claude-code/issues/4890),
[#5677](https://github.com/anthropics/claude-code/issues/5677).
Feature request for auto-compact-and-continue: [#23966](https://github.com/anthropics/claude-code/issues/23966).

### 1.9 Isolation Guarantees

| Resource | Isolated? | Notes |
|---------|-----------|-------|
| Context window | ✅ Yes | Fresh history per subagent |
| Filesystem | ❌ No | Shared by default (intentional — coordination via files) |
| Git working tree | ❌ No | Unless `isolation: worktree` configured |
| MCP tools | ❌ No | Inherited by default |
| CLAUDE.md | ❌ No | Same file read by all agents (shared project context) |
| Background tool calls | ❌ No | Bug: exposed in parent context ([#14118](https://github.com/anthropics/claude-code/issues/14118)) |

### 1.10 Worktree Isolation

`isolation: worktree` in agent frontmatter:
```yaml
isolation: worktree
```
1. `git worktree add .claude/worktrees/<name> -b worktree-<name>` at Task invocation time
2. Subagent's cwd = worktree path (NOT parent's cwd)
3. No-changes on finish → auto-remove worktree + branch
4. Changes on finish → keep; Claude prompts to keep or remove
5. **Known bug** ([#26725](https://github.com/anthropics/claude-code/issues/26725)):
   stale worktrees NOT cleaned up on crash/Ctrl+C. `git branch -D` fails on checked-out
   branches — requires `git worktree remove` + `git worktree prune`.
6. No native `cwd` parameter on Task tool ([#12748](https://github.com/anthropics/claude-code/issues/12748)).

### 1.11 Native OpenTelemetry Support

```bash
CLAUDE_CODE_ENABLE_TELEMETRY=1
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
OTEL_LOG_USER_PROMPTS=1    # include prompt content (off by default)
```
All tool calls, token usage, costs, durations emitted as OTEL spans. `prompt.id` attribute
ties all activity from a single user prompt together.

**Subagent observability gap** ([#14784](https://github.com/anthropics/claude-code/issues/14784)):
`subagent_type` parameter NOT emitted as structured OTEL attribute — impossible to build
dashboards showing which agent types are consuming tokens or failing.

**Lifecycle hooks** (13 events):
```
Setup, SessionStart, SessionEnd, UserPromptSubmit,
PreToolUse, PermissionRequest, PostToolUse, PostToolUseFailure,
Stop, SubagentStart, SubagentStop, Notification, PreCompact
```
`SubagentStart` receives `{ agent_id, agent_type }`.
`SubagentStop` receives `{ agent_id, agent_type, stop_hook_active }`.
`SubagentStart` hook can inject additional context into the subagent's conversation.
`SubagentStop` hook can prevent subagent from stopping (useful for forcing compaction).

### 1.12 Token Budget Management

- **No native cross-agent budget control** — each subagent context is independently managed
- **`maxTurns` as budget proxy** — limits reasoning steps, bounds token consumption
- **Prompt caching** — ~92% prefix cache hit rate ([LMCache analysis](https://blog.lmcache.ai/en/2025/12/23/context-engineering-reuse-pattern-under-the-hood-of-claude-code/))
- **Cache invalidation warning**: Adding or removing a tool invalidates the entire cache
  prefix, dramatically increasing costs for that session
- **Empirical data**: subagents consume 160k tokens for work taking 3k in main context
  (53× overhead ratio); Agent Teams with 5 teammates = ~7× more tokens than solo

### 1.13 Session and Agent Persistence

```bash
claude -c              # Continue most recent session
claude -r <session_id> # Resume specific session
```

Agent SDK programmatic resume:
```typescript
query({ prompt: "...", resume: sessionId })            // resume
query({ prompt: "...", resume: sessionId, forkSession: true })  // fork
```

**Memory field** enables per-subagent long-term persistence (see §1.6).
**Subagent histories are NOT persisted** — only the final result survives.

### 1.14 Agent Teams (Experimental)

Enabled via `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`. Architecture:

```
Team Lead
  ├── TeamCreate(team_name="my-team")
  ├── Task(team_name, name="reviewer", subagent_type="...")
  └── Task(team_name, name="implementer", subagent_type="...")
       ↕ (via inbox JSON files — direct peer communication)
  Teammate A (separate session)
  Teammate B (separate session)
```

Key distinction: teammates communicate **directly with each other** via inbox files.
The lead does not mediate every message.
Storage: `~/.claude/teams/<team-name>/config.json` and `~/.claude/tasks/<team-name>/<task-id>.json`.
**Cost**: ~7× more tokens than single-agent session. **Constraints**: one team per lead
session; no nested teams; experimental.

---

## Research 2 — Gemini CLI: Subagent Architecture

*Source: 20+ source files analyzed from `google-gemini/gemini-cli`, 20+ GitHub issues/PRs,
official docs, release changelogs v0.8.1 → v0.27.0.*

---

### 2.1 Core Abstraction: AgentDefinition

Subagents are not separate processes. They are `AgentDefinition` objects — typed blueprints
— executed by an in-process runtime:

**LocalAgentDefinition** (most subagents):
- Executed inside current process by `LocalAgentExecutor`
- Has own `PromptConfig`, `ModelConfig`, `RunConfig`, `ToolConfig`, `InputConfig`, `OutputConfig`

**RemoteAgentDefinition**:
- Connects to external HTTP service via A2A protocol
- Defined with `agent_card_url` + optional auth config

### 2.2 The `delegate_to_agent` Tool (Discriminated Union)

Primary orchestration tool — uses a **Zod discriminated union** keyed by `agent_name`:

```typescript
z.discriminatedUnion('agent_name', [
  z.object({ agent_name: z.literal('codebase_investigator'), query: z.string() }),
  z.object({ agent_name: z.literal('generalist'), request: z.string() }),
  z.object({ agent_name: z.literal('cli_help'), question: z.string() }),
  // ... dynamically built for all registered agents
])
```

Tool description is dynamically regenerated as agents are registered/removed.
Implemented via `SubagentTool` class (`packages/core/src/agents/subagent-tool.ts`)
extending `BaseDeclarativeTool`. Refactored from multiple per-agent wrapper tools in
[PR #14769](https://github.com/google-gemini/gemini-cli/pull/14769).

### 2.3 Built-in Agents

| Agent | Tools | MaxTurns | Timeout | Temp | Model |
|-------|-------|---------|---------|------|-------|
| `codebase_investigator` | LS, READ_FILE, GLOB, GREP (read-only) | 10 | 3 min | 0.1 | Flash |
| `cli_help` | `get_internal_docs` (custom) | 10 | 3 min | 0.1 | Flash |
| `generalist` | All tools from global registry | 20 | 10 min | default | inherit |

The `generalist` agent has access to ALL tools including `delegate_to_agent` — enabling
nested agent delegation with natural bounds via `maxTurns`/`maxTimeMinutes`.

### 2.4 Context Passing (Not History — Environment Only)

`LocalAgentExecutor` assembles context from:
1. **System prompt** — agent's own `PromptConfig.systemPrompt`, optionally templated
   with `${key}` placeholders resolved from `AgentInputs`
2. **Input parameters** — validated `AgentInputs` record (key-value, typed by Zod schema)
3. **Model config** — inherited or per-agent override
4. **Tool registry** — agent-specific filtered subset

**No conversation history transmitted**. Deliberate design — documented in issue #3132:
> "The SubAgent enables context isolation, allowing complex, iterative operations to execute
> in a clean, separate history object, which fundamentally improves LLM reliability for
> the main agent."

### 2.5 Subagent Turn Loop (Streaming, Blocking to Parent)

`LocalAgentExecutor.run()` loop:
```typescript
while (true) {
  const reason = checkTermination(turnCounter, maxTurns);
  if (reason) {
    if (reason === 'MAX_TURNS') await executeFinalWarningTurn(combinedSignal);  // 60s grace
    break;
  }
  if (combinedSignal.aborted) break;
  const turnResult = await executeTurn(currentMessage, ...);
  if (turnResult.status === 'stop') break;  // complete_task was called
  currentMessage = turnResult.nextMessage;
  turnCounter++;
}
```

Each turn: streams response (`for await (const resp of responseStream)`), extracts
`THOUGHT_CHUNK` events as real-time thought bubbles in terminal UI, collects `functionCall`
parts, executes tools via `scheduleAgentTools()`, assembles `functionResponse` for next turn.

**`AgentTerminateMode` enum** (6 states):
```
GOAL                    → agent called complete_task (success)
MAX_TURNS               → exceeded maxTurns (grace period fired)
TIMEOUT                 → exceeded maxTimeMinutes
ABORTED                 → external AbortSignal fired
ERROR                   → unhandled error
ERROR_NO_COMPLETE_TASK_CALL → loop ended but complete_task never called
```

**Grace period recovery**: When `MAX_TURNS` hit, `executeFinalWarningTurn()` gives the
agent 60 seconds to produce a `complete_task` call before hard termination.

**`complete_task` tool**: Subagents must explicitly call this to signal success and return
structured output. Private mandatory tool injected by `LocalAgentExecutor` — NOT in the
main agent's registry.

Parent call to `delegate_to_agent` **blocks** until subagent completes. However,
intermediate `THOUGHT_CHUNK` events stream to the terminal UI in real time as thought bubbles:
`"🤖💭 {thinking text}"`.

### 2.6 Cancellation: Combined AbortSignal

```typescript
combinedSignal = AbortSignal.any([timeoutSignal, externalAbortSignal])
```
Timeout abort via `AbortController` with `setTimeout(maxTimeMinutes * 60 * 1000)`.
External abort via Ctrl+C or programmatic cancel.
**Critical fix**: abort must escape the retry delay immediately (was a bug in
[#11223](https://github.com/google-gemini/gemini-cli/issues/11223) — abort didn't interrupt
exponential backoff sleep).

### 2.7 AgentRegistry

Central singleton (`packages/core/src/agents/registry.ts`). Maintains:
- `agents: Map<string, AgentDefinition>` — active/enabled agents
- `allDefinitions: Map<string, AgentDefinition>` — all discovered

**Discovery sources (priority order)**:
1. Hardcoded built-ins (CodebaseInvestigator, CliHelp, Generalist)
2. Extension-provided agents
3. User-level: `~/.gemini/agents/*.md`
4. Project-level: `.gemini/agents/*.md` (requires folder trust)
5. Remote A2A agents from configured URLs

**SHA-256 hash trust model**:
- New/changed agent files → `unacknowledgedAgents` map → user must explicitly approve
- Project-level agents require folder trust first (prevents malicious auto-loading)
- User-level agents (`~/.gemini/agents/`) trusted automatically
- Remote agents default to `ASK_USER` policy; local agents default to `ALLOW`

**Model config aliasing**: Each agent's model registered as `${agentName}-config` alias,
allowing `model: "inherit"` resolution relative to global model.

### 2.8 Agent Manifest Format (`.gemini/agents/*.md`)

```yaml
---
name: my-agent           # required: slug (lowercase, hyphens/underscores)
kind: local              # optional: 'local' (default) or 'remote'
description: "..."       # required
display_name: "My Agent" # optional
tools:                   # optional: allowlist
  - read_file
  - glob
model: gemini-2.5-pro    # optional or 'inherit'
temperature: 0.1         # optional
max_turns: 10            # optional positive integer
timeout_mins: 5          # optional positive integer
---

# System Prompt

You are a specialized agent for...
${task}                  # template variables filled from AgentInputs
```

For remote agents:
```yaml
kind: remote
agent_card_url: https://my-agent.example.com/.well-known/agent.json
auth: { scheme: Bearer, token: "..." }
```

Files prefixed with `_` are ignored. Zod validation with `AgentLoadError` on failure.

### 2.9 Parallel Execution Status

Currently **sequential** by default — `CoreToolScheduler` processes tool calls one at a time.
The model CAN request multiple `delegate_to_agent` calls in one turn, but they execute serially.

**Event-driven scheduler** (v0.27.0, Feb 2026): refactored to decouple orchestration,
policy, and confirmation. Uses request queueing. This is the **foundation** for parallel
dispatch, but parallel is not yet the default.

**Parallel execution** ([#17749](https://github.com/google-gemini/gemini-cli/issues/17749),
resolved): LLM calls multiple `delegate_to_agent` in one turn → scheduler dispatches via
`Promise.all()`. Main concern: file system conflicts from concurrent writes. Mitigation:
read-only agents, separate working directories.

**No explicit depth limit** for nested agents (`generalist` → `delegate_to_agent` → sub-sub-agent),
but `maxTurns`/`maxTimeMinutes` provide natural bounds.

### 2.10 Checkpointing

Creates snapshots **before file-modifying tool calls**:
```json
{ "general": { "checkpointing": { "enabled": true } } }
```
Snapshot contains:
1. **Git snapshot** — commit in shadow repo at `~/.gemini/history/<project_hash>` (separate from user's repo)
2. **Conversation history** — full dialogue JSON
3. **Tool call details** — the pending tool call

Storage: `~/.gemini/tmp/<project_hash>/checkpoints/`
Naming: `2025-06-22T10-00-00_000Z-my-file.txt-write_file`
Restore via `/restore <checkpoint_file>` — reverts files AND conversation history.
**NOT per-subagent** — session-level only.

### 2.11 Retry / Backoff

`retryWithBackoff()`:
- Exponential backoff with jitter (up to 60-second cap)
- Respects `Retry-After` headers; uses `RetryInfo` from error responses when available
- Falls back to calculated backoff based on attempt count
- Propagates `AbortSignal` — cancelled requests abort immediately without completing retry delay

### 2.12 Key Source Files

| File | Role |
|------|------|
| `packages/core/src/agents/registry.ts` | `AgentRegistry` — central catalog |
| `packages/core/src/agents/agentLoader.ts` | Parses `.md` YAML frontmatter |
| `packages/core/src/agents/types.ts` | All type defs: `LocalAgentDefinition`, `RunConfig`, `AgentTerminateMode` |
| `packages/core/src/agents/local-executor.ts` | `LocalAgentExecutor` — streaming turn loop |
| `packages/core/src/agents/subagent-tool.ts` | `SubagentTool` extends `BaseDeclarativeTool` |
| `packages/core/src/agents/a2a-client-manager.ts` | A2A client, session state (contextId, taskId) |
| `packages/core/src/agents/a2aUtils.ts` | `extractMessageText`, `extractIdsFromResponse` |
| `packages/core/src/core/coreToolScheduler.ts` | Event-driven tool dispatch (v0.27) |

---

## Research 3 — Production Multi-Agent Patterns

*Source: LangGraph docs, HyperAgent paper, CrewAI architecture, Google ADK, arxiv 2510.01285
(blackboard), Anthropic engineering blog (research system), SWE-Agent, Devin 2.0.*

---

### 3.1 Orchestrator-Worker Hierarchy

**Recommended**: Centralized supervisor pattern — one orchestrator with specialized workers.
The orchestrator models the full task graph; workers execute bounded subtasks and return results.

**Anti-pattern: Bag-of-Agents** — running many generalist agents on a single complex task.
Each agent introduces independent error probability:
- 1.7% per-step error rate × 100-step task × 10 agents = 63% overall failure rate
- This is the **17× error trap**: 10 seemingly capable agents produce worse results than 1 focused agent
- **Mitigation**: specialization. A read-only Explore agent has far lower error rate than a general-purpose agent for discovery tasks.

### 3.2 Agent Taxonomy (HyperAgent Model)

| Role | Model | Responsibility | Cost Profile |
|------|-------|---------------|-------------|
| Planner/Orchestrator | Opus (heavy) | Task decomposition, synthesis, retry decisions | High per-turn, few turns |
| Navigator | Sonnet | File discovery, codebase mapping | Medium |
| Code Editor | Sonnet | Implementation, refactoring | Medium, many turns |
| Executor | Haiku (cheap) | Test running, shell commands, verification | Low, many turns |

### 3.3 Context Propagation Strategies

**Selective injection** — parent summarizes relevant context before passing to subagent;
does NOT dump full conversation history.

**Phase boundary summarization** — at natural task phase boundaries (explore → plan → implement),
compress the phase output into a structured brief for the next phase. Prevents context bloat.

**Structured note-taking** — subagents write findings to shared files; parent reads files
rather than receiving raw tool outputs. Keeps parent context lean.

**KV cache exploitation** — Claude Code achieves 92% prefix cache hit rate. Static system
prompt content is cached; only dynamic portions are newly priced per call.

### 3.4 Parallel vs Sequential Decision Framework

```
Use parallel when:
  - Tasks are truly independent (no file write conflicts)
  - Exploration/discovery tasks (read-only by nature)
  - Heterogeneous tasks (each needs different tools)

Use sequential when:
  - Tasks have data dependencies (B uses A's output)
  - Multiple agents write to overlapping files
  - Order matters for correctness (explore → plan → implement)

Use worktree isolation when:
  - Parallel tasks BOTH write files
  - Experimenting with alternative approaches simultaneously
  - Running independent feature branches in parallel
```

### 3.5 State Management Approaches

| Pattern | Description | Use Case |
|---------|-------------|----------|
| Isolated state | Each agent has private context; results passed via return values | Simple pipeline |
| Shared filesystem | Agents coordinate via files on disk | Claude Code default |
| Blackboard architecture | Structured shared store with read/write API | Complex multi-agent (13-57% improvement vs alternatives, arxiv 2510.01285) |
| Agent Teams inbox | Agents communicate directly via inbox JSON files | Claude Code Agent Teams |

**Blackboard architecture** (recommended for complex workflows): central knowledge store
that all agents can read from and write to. Agents post findings; the orchestrator reads
and synthesizes. Prevents the "context amnesia" problem by externalizing shared state.

### 3.6 Token Budget Allocation (BATS — Budget-Aware Test-time Scaling)

**Hierarchical budget allocation**:
- Orchestrator reserves N% of total budget for synthesis
- Allocates remaining tokens across workers based on task complexity estimate
- Simple tasks (read-only exploration) → Haiku + 5-turn cap
- Complex tasks (implementation) → Sonnet + 15-turn cap
- Critical tasks (architecture decisions) → Opus + 20-turn cap

**`maxTurns` as budget proxy**: Gemini CLI's primary mechanism. 1 turn ≈ 800 tokens (empirical).
`tokenBudget: 10000` → `maxSteps: 12` (10000 / 800).

**Cost data from production**:
- Each subagent invocation: 20k tokens overhead minimum
- Community: 160k tokens for 3k-equivalent work (53× overhead)
- Agent Teams 5 teammates: ~7× more tokens than single-agent
- Anthropic research system: Opus orchestrator + Sonnet workers → 90.2% better than single Opus

### 3.7 Cooperative Cancellation

**AbortController pattern** (both Claude Code and Gemini CLI use this):
```typescript
const controller = new AbortController();
const combined = AbortSignal.any([controller.signal, timeoutSignal]);
// Thread combined signal through entire call stack
// Critical: signal must interrupt retry backoff sleep immediately
```

### 3.8 Error Propagation and Recovery

**Failure taxonomy**:
1. Tool error → tool returns error result; agent decides retry
2. Context limit → subagent halts; parent receives error tool_result
3. Timeout → `AgentTerminateMode.TIMEOUT`; parent gets structured failure
4. Rate limit → exponential backoff with jitter at API layer
5. All agents fail → orchestrator must decide: retry, reduce scope, or report

**No automatic retry in base tool** — retry logic belongs in the parent orchestrator's
reasoning, not the tool implementation. The orchestrator model decides strategy.

**Grace period pattern** (Gemini CLI): `executeFinalWarningTurn()` — when `MAX_TURNS` hit,
give agent 60s to summarize before hard termination.

### 3.9 Prompt Cache Optimization

- Keep system prompt static and large (Anthropic achieves 92% hit rate)
- Use static tool allowlists — dynamic tool construction invalidates cache prefix
- Subagents reuse parent's tool description cache when given same/subset tool list
- Never dynamically add/remove tools per-session without cost impact awareness

### 3.10 MCP vs A2A Protocol

| Protocol | Relationship | Directionality | Use Case |
|---------|-------------|---------------|----------|
| MCP | Agent → Tool | One-way (tool has no agency) | File system, shell, search |
| A2A (Google/Linux Foundation, April 2025) | Agent ↔ Agent | Bidirectional (both have agency) | Cross-org agent calling |
| Agent Teams inbox | Agent ↔ Agent | Bidirectional (within session) | Claude Code peer agents |

**A2A protocol**: JSON-RPC 2.0 over HTTPS. Each agent exposes a `.well-known/agent.json`
card describing its capabilities. `contextId` + `taskId` maintain conversational continuity
across interactions. Utility functions: `extractIdsFromResponse()`, `extractMessageText()`.

### 3.11 Production Readiness Checklist (40+ items)

**Observability**:
- [ ] Per-agent span traces with agent_id, agent_type, tokens, cost, duration
- [ ] Subagent lifecycle hooks (start/stop)
- [ ] Token budget dashboard showing agent tree consumption
- [ ] Rate limit monitoring per API key

**Resilience**:
- [ ] Exponential backoff with jitter + `Retry-After` header
- [ ] `AbortSignal` threaded through full call stack
- [ ] Context compaction before context limit (not after)
- [ ] Stale worktree GC on session start

**Safety**:
- [ ] Tool allowlist enforcement (not just denylist)
- [ ] Recursion depth limit (prevent infinite agent spawning)
- [ ] `maxTurns` on every subagent (no unbounded execution)
- [ ] Read-only agent types for discovery tasks

**Cost control**:
- [ ] Per-session `maxSubagentCost` guard
- [ ] Per-invocation `tokenBudget` parameter
- [ ] Heterogeneous model routing (Haiku for cheap tasks, Opus for critical decisions)
- [ ] Focused mini-persona for lightweight agents (replaces 20k-token full prompt)

**UX**:
- [ ] Active subagent count in status bar
- [ ] Cost breakdown per agent type in `/cost` command
- [ ] Thought bubble streaming from active subagent
- [ ] Worktree list/clean CLI commands

---

## Research 4 — Design Decisions for Pistachio Tier 6

*Synthesized from Researches 1–3. These decisions directly shaped Sprints 30–34.*

---

### 4.1 Why `Promise.allSettled()` Not `Promise.all()`

Both Claude Code and Gemini CLI use batch semantics. A failing subagent should return an
error result, not reject the entire batch. `Promise.allSettled()` gives the parent model
structured error information for each task — the model can decide which failures matter.

### 4.2 Why Concurrency Cap = 3 (Not 10)

Claude Code caps at 10 but the "887k tokens/minute crisis" shows 10 is dangerous on limited
API quotas. Anthropic's own research system uses 3–5. Gemini CLI defaults are sequential
with parallel as opt-in. Pistachio's default of 3 is conservative and matches real-world
usage patterns.

### 4.3 Why `maxTurns` as the Budget Proxy

There is no reliable way to predict token usage before execution. `maxTurns` is the
proven approach in both Claude Code (`maxTurns` frontmatter) and Gemini CLI (`max_turns`
frontmatter). Heuristic: `1 turn ≈ 800 tokens` (empirically measured). Formula:
`maxSteps = ceil(tokenBudget / 800)`.

### 4.4 Why Tool Allowlists Over Denylist

Cache optimization: static allowlist → same tool set → same cache prefix → 92% hit rate.
Dynamic or denylist-based construction produces varying tool sets → cache misses.
Additionally, allowlists are safer by default (deny everything not explicitly permitted).

### 4.5 Why Focused Mini-Persona for Fast-Model Agents

The full prompt-builder output for Pistachio is ~2–3k tokens (smaller than Claude Code's
20k, but still significant). A Haiku-class agent running 8 turns × 6 parallel sessions
= significant overhead. A 200-token focused persona reduces per-invocation overhead by
~70% and is sufficient for bounded, read-only tasks.

### 4.6 Why Session-Start GC for Worktrees

Claude Code bug #26725 (stale worktrees never cleaned) is a known production issue. The
fix is proactive GC at session start: scan `.pistachio/worktrees/` vs `git worktree list`
and prune entries that exist on disk but not in git's registry. This is cheap (one shell
command) and prevents accumulation of stale branches and disk usage.

### 4.7 Why `AgentTerminateMode`-Style Status in AgentSpan

Binary `'ok'|'error'` is insufficient for production debugging. The Gemini CLI model
(6 states: GOAL, MAX_TURNS, TIMEOUT, ABORTED, ERROR, ERROR_NO_COMPLETE_TASK_CALL) shows
that each termination reason requires different recovery actions. Sprint 33's `AgentSpan`
uses these same 6 states.

### 4.8 Why No Agent Teams for Pistachio

Claude Code's Agent Teams costs ~7× more tokens than single-agent. Requires complex inbox
file protocol. The SubagentTool + ParallelSubagentTool pattern achieves 90% of the value
at a fraction of the cost. Agent Teams is for workflows requiring genuine peer-to-peer
agent communication — rare in a single-developer CLI tool.

---

## Guiding Principles

1. **Feasibility first** — every sprint is self-contained and independently releasable.
2. **Don't break what works** — token management, snapshots, HITL, loop detection stay untouched.
3. **Additive, not invasive** — new modules are extracted from existing code; `AgentCoreV2` is never deleted, only thinned.
4. **Tests ship with features** — every sprint includes tests; no sprint is done without green CI.

---

## Tier 1 — LLM Architecture Elevation (Sprints 21–24)

> **Why first**: These four sprints close every `🔴 High` gap from OPENCODE_PATTERNS_ANALYSIS.md.
> Together they transform `AgentCoreV2` from a monolith into a composable pipeline.
> All downstream sprints (resilience, git tools, observability) benefit from this foundation.

---

### Sprint 21: LLM Stream Module + Parallel Init
**Version**: v0.1.26 · **Effort**: Medium (2–3 days) · **Risk**: Low (additive)

#### Problem
LLM call logic (`streamText`, `generateText`, loop detection, step counting) is embedded in `AgentCoreV2.chat()` and `AgentCoreV2.streamChat()`. This makes it impossible to:
- Add pre-call transformations (provider transforms, plugin hooks)
- Test LLM call logic independently of the agent state machine
- Reuse the call layer for compact/summarization without code duplication

#### Solution
Extract into a pure `LLMStream` namespace module — stateless, accepts typed input, returns typed output.

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/core/llm-stream.ts` | New namespace module |
| MODIFY | `src/core/agent.ts` | Delegate `streamText`/`generateText` to `LLMStream.stream()` |
| CREATE | `src/core/__tests__/llm-stream.test.ts` | Unit tests for the module |

#### Key Implementation

```typescript
// src/core/llm-stream.ts
export namespace LLMStream {

  export interface StreamInput {
    model: LanguageModel;
    system: string;
    messages: ModelMessage[];
    tools: ToolSet;
    options?: {
      maxSteps?: number;
      temperature?: number;
      topP?: number;
      topK?: number;
    };
    onStepFinish?: (step: StepResult) => void;
    onError?: (error: Error) => void;
  }

  export interface StreamOutput {
    text: string;
    finishReason: string;
    response: { messages: ModelMessage[] };
  }

  // Phase 1: Parallel initialization of dependencies
  async function resolveOptions(input: StreamInput): Promise<ResolvedOptions> {
    const [modelInfo, configDefaults] = await Promise.all([
      resolveModelInfo(input.model),   // model caps, provider id
      resolveConfigDefaults(),          // config store lookup
    ]);
    return { modelInfo, configDefaults };
  }

  export async function stream(input: StreamInput): Promise<StreamOutput> {
    const resolved = await resolveOptions(input);

    return generateText({
      model: input.model,
      system: input.system,
      messages: input.messages,
      tools: input.tools,
      maxSteps: input.options?.maxSteps ?? DEFAULT_MAX_STEPS,
      temperature: input.options?.temperature,
      onStepFinish: input.onStepFinish,
    });
  }

  export async function* streamIterator(input: StreamInput): AsyncIterable<string> {
    const resolved = await resolveOptions(input);

    const result = streamText({
      model: input.model,
      system: input.system,
      messages: input.messages,
      tools: input.tools,
      maxSteps: input.options?.maxSteps ?? DEFAULT_MAX_STEPS,
      temperature: input.options?.temperature,
      onStepFinish: input.onStepFinish,
      onError: input.onError,
    });

    for await (const chunk of result.textStream) {
      yield chunk;
    }
  }
}
```

#### AgentCoreV2 after refactor
```typescript
// agent.ts — delegates to LLMStream, keeps message management + token logic
async chat(userInput: string): Promise<string> {
  this.appendUserMessage(userInput);
  const messages = this.tokenManager.pruneMessages(this._messages, MAX_TOKENS);

  const result = await LLMStream.stream({
    model: this.model,
    system: this.systemPrompt,
    messages,
    tools: this.tools,
    options: { maxSteps: this.maxSteps },
    onStepFinish: (step) => this.handleStep(step),
  });

  this.persistMessages(result.response.messages);
  return result.text;
}
```

#### Tests
- `LLMStream.stream()` delegates to `generateText` with correct params
- Parallel init fires both resolvers concurrently
- `streamIterator` yields chunks and completes
- Loop detection still works via `onStepFinish` hook

---

### Sprint 22: Provider Transform Layer + Model Middleware
**Version**: v0.1.27 · **Effort**: Medium-High (3–4 days) · **Risk**: Low (additive middleware)

#### Problem
Every provider has quirks: Anthropic supports cache_control for 90% cost savings on repeated system prompts; Gemini has reasoning_effort; OpenAI has `store: false`; Ollama doesn't support certain message parts. Currently these are all handled by raw pass-through — no normalization, no caching, no per-provider defaults.

#### Solution
Build a `ProviderTransform` strategy namespace + wrap the language model with AI SDK middleware.

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/providers/transform.ts` | ProviderTransform namespace |
| MODIFY | `src/core/llm-stream.ts` | Wrap model with middleware |
| MODIFY | `src/providers/ai-sdk/index.ts` | Expose provider ID on returned model |
| CREATE | `src/providers/__tests__/transform.test.ts` | Tests |

#### Key Implementation

```typescript
// src/providers/transform.ts
export namespace ProviderTransform {

  export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'ollama' | 'unknown';

  // Provider-specific option defaults injected into every stream call
  export function options(providerId: ProviderId): Partial<LLMOptions> {
    switch (providerId) {
      case 'openai':    return { /* no store by default */ };
      case 'anthropic': return { temperature: 1 };         // Claude default
      case 'gemini':    return { temperature: 0.8 };
      case 'ollama':    return { temperature: 0.7 };
      default:          return {};
    }
  }

  // Max output tokens per provider (used for context window planning)
  export function maxOutputTokens(providerId: ProviderId, modelId: string): number {
    if (providerId === 'anthropic') return 8192;
    if (providerId === 'gemini' && modelId.includes('2.0')) return 8192;
    return 4096;
  }

  // Message normalization: strip provider-unsupported parts, inject Anthropic caching
  export function messages(
    prompt: ModelMessage[],
    providerId: ProviderId,
    systemPrompt: string
  ): { system: SystemContent; messages: ModelMessage[] } {

    if (providerId === 'anthropic') {
      return injectAnthropicCaching(prompt, systemPrompt);
    }

    return {
      system: systemPrompt,
      messages: prompt,
    };
  }

  // Anthropic: 2-part system prompt → cache_control on last block = cache hit
  // This saves ~90% of token cost for the system prompt on repeated turns.
  function injectAnthropicCaching(messages: ModelMessage[], system: string) {
    const parts = splitSystemForCaching(system);
    // The AI SDK anthropic provider accepts cache_control via providerOptions
    return {
      system: [
        { type: 'text', text: parts[0] },
        { type: 'text', text: parts[1] ?? '', providerOptions: {
            anthropic: { cacheControl: { type: 'ephemeral' } }
        }},
      ],
      messages,
    };
  }

  function splitSystemForCaching(system: string): [string, string] {
    // Split at ## Project Memory boundary (or at 50% if no landmark)
    const idx = system.indexOf('\n## Project Memory');
    if (idx > -1) return [system.slice(0, idx), system.slice(idx)];
    const mid = Math.floor(system.length / 2);
    return [system.slice(0, mid), system.slice(mid)];
  }
}
```

```typescript
// In LLMStream.stream() — wrap model with middleware
const wrappedModel = wrapLanguageModel({
  model: input.model,
  middleware: [{
    async transformParams(args) {
      if (args.type === 'stream' || args.type === 'generate') {
        const transformed = ProviderTransform.messages(
          args.params.prompt ?? [],
          resolvedProviderId,
          input.system,
        );
        args.params.prompt = transformed.messages;
        args.params.system = transformed.system as any;
      }
      return args.params;
    },
  }],
});
```

#### Tests
- `ProviderTransform.options('anthropic')` returns correct defaults
- `ProviderTransform.messages()` injects cache_control for Anthropic
- `ProviderTransform.messages()` passes through unchanged for non-Anthropic
- Middleware correctly intercepts and transforms params
- `maxOutputTokens()` returns correct values per provider

---

### Sprint 23: LLM-Level Hook System
**Version**: v0.1.28 · **Effort**: Medium (2–3 days) · **Risk**: Low

#### Problem
Pistachio's `HookRunner` fires on tool lifecycle events only. There are no hooks at the LLM call level. This means external plugins cannot:
- Inject project-specific guidance into the system prompt per turn
- Override temperature/topP for specific task types
- Add custom auth headers for enterprise proxies or observability services

#### Solution
A lightweight `LLMHooks` class with three trigger points, wired into `LLMStream` as a chain-of-responsibility.

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/hooks/llm-hooks.ts` | LLMHooks class |
| MODIFY | `src/core/llm-stream.ts` | Wire hooks before stream invocation |
| MODIFY | `src/cli.ts` | Create `LLMHooks` instance, pass to `LLMStream` |
| MODIFY | `src/core/agent.ts` | Pass `llmHooks` through to LLMStream |
| CREATE | `src/hooks/__tests__/llm-hooks.test.ts` | Tests |

#### Key Implementation

```typescript
// src/hooks/llm-hooks.ts

export interface SystemTransformHook {
  transform(system: string, context: LLMHookContext): Promise<string>;
}

export interface ParamsTransformHook {
  transform(params: LLMParams, context: LLMHookContext): Promise<LLMParams>;
}

export interface HeadersTransformHook {
  transform(headers: Record<string, string>, context: LLMHookContext): Promise<Record<string, string>>;
}

export interface LLMHookContext {
  providerId: string;
  modelId: string;
  turnIndex: number;
}

export class LLMHooks {
  private systemHooks: SystemTransformHook[] = [];
  private paramsHooks: ParamsTransformHook[] = [];
  private headersHooks: HeadersTransformHook[] = [];

  registerSystemHook(hook: SystemTransformHook): this {
    this.systemHooks.push(hook);
    return this;
  }

  registerParamsHook(hook: ParamsTransformHook): this {
    this.paramsHooks.push(hook);
    return this;
  }

  registerHeadersHook(hook: HeadersTransformHook): this {
    this.headersHooks.push(hook);
    return this;
  }

  async runSystem(system: string, ctx: LLMHookContext): Promise<string> {
    let result = system;
    for (const hook of this.systemHooks) {
      result = await hook.transform(result, ctx);
    }
    return result;
  }

  async runParams(params: LLMParams, ctx: LLMHookContext): Promise<LLMParams> {
    let result = { ...params };
    for (const hook of this.paramsHooks) {
      result = await hook.transform(result, ctx);
    }
    return result;
  }

  async runHeaders(
    headers: Record<string, string>,
    ctx: LLMHookContext
  ): Promise<Record<string, string>> {
    let result = { ...headers };
    for (const hook of this.headersHooks) {
      result = await hook.transform(result, ctx);
    }
    return result;
  }
}
```

```typescript
// In LLMStream.stream() — before streamText call:
const ctx: LLMHookContext = { providerId, modelId, turnIndex };
const system = input.hooks ? await input.hooks.runSystem(input.system, ctx) : input.system;
const params = input.hooks ? await input.hooks.runParams(baseParams, ctx) : baseParams;
const headers = input.hooks ? await input.hooks.runHeaders({}, ctx) : {};
```

#### Extension Example (for future `.agent/plugins/`)
```typescript
// A plugin that appends "Today is YYYY-MM-DD" to the system prompt
hooks.registerSystemHook({
  async transform(system) {
    return system + `\n\nToday's date: ${new Date().toISOString().slice(0, 10)}`;
  },
});
```

#### Tests
- System hooks are chained in registration order
- Each hook receives the mutated output from the previous hook
- Empty hook chains return input unchanged
- Params and headers hooks work independently
- Error in one hook does not prevent subsequent hooks from running

---

### Sprint 24: Layered Config Pipeline
**Version**: v0.1.29 · **Effort**: Medium (2 days) · **Risk**: Low

#### Problem
Configuration is a flat `Conf` key-value store. Adding per-model or per-provider option overrides requires code changes. Users cannot save a "precise" variant (temperature=0.1) or "creative" variant (temperature=1.2) for a model.

#### Solution
A `ConfigPipeline` module that merges 4 layers: base (provider defaults) → provider → model → user variant. Uses simple object spread instead of adding `remeda` as a dependency (keeping the bundle lean).

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/core/config-pipeline.ts` | ConfigPipeline class |
| MODIFY | `src/core/config.ts` | Add per-model and variant config entries |
| MODIFY | `src/core/llm-stream.ts` | Replace ad-hoc options with ConfigPipeline.resolve() |
| CREATE | `src/core/__tests__/config-pipeline.test.ts` | Tests |

#### Key Implementation

```typescript
// src/core/config-pipeline.ts
export interface LLMOptions {
  temperature?: number;
  topP?: number;
  topK?: number;
  maxOutputTokens?: number;
  [key: string]: unknown;
}

export interface ConfigLayers {
  base?: LLMOptions;           // ProviderTransform.options(providerId)
  model?: LLMOptions;          // Per-model overrides from config store
  agent?: LLMOptions;          // Per-agent overrides (from .agent/config.json if present)
  variant?: LLMOptions;        // Named user variant (--variant flag)
}

export class ConfigPipeline {
  /**
   * Merge 4 config layers in ascending priority order.
   * Later layers override earlier layers — no deep merge, simple spread.
   */
  static resolve(layers: ConfigLayers): LLMOptions {
    return {
      ...(layers.base ?? {}),
      ...(layers.model ?? {}),
      ...(layers.agent ?? {}),
      ...(layers.variant ?? {}),
    };
  }

  /** Load per-model overrides from config store. */
  static getModelOverrides(modelId: string): LLMOptions {
    const cfg = config.get(`modelOverrides.${sanitizeKey(modelId)}`) as LLMOptions | undefined;
    return cfg ?? {};
  }

  /** Load named variant options. */
  static getVariant(variantName: string): LLMOptions {
    const variants: Record<string, LLMOptions> = {
      precise:   { temperature: 0.1, topP: 0.9 },
      balanced:  { temperature: 0.7 },
      creative:  { temperature: 1.2, topP: 0.95 },
    };
    return variants[variantName] ?? {};
  }
}
```

```typescript
// In LLMStream.stream():
const options = ConfigPipeline.resolve({
  base:    ProviderTransform.options(providerId),
  model:   ConfigPipeline.getModelOverrides(input.modelId),
  agent:   input.agentOptions ?? {},
  variant: input.variant ? ConfigPipeline.getVariant(input.variant) : {},
});
```

#### CLI Addition
```bash
pistachio config set-model-option claude-sonnet-4-6 temperature 0.2
pistachio chat --variant precise
```

#### Tests
- Layer merging: later layers override earlier layers
- Empty layers are treated as `{}`
- `getVariant('precise')` returns temperature=0.1
- `getModelOverrides()` reads from config store correctly
- `ConfigPipeline.resolve()` with all four layers merges correctly

---

## Tier 2 — Resilience & Self-Healing (Sprint 25)

### Sprint 25: Tool Self-Healing + Retry/Backoff + Proxy Compat
**Version**: v0.7.4 · **Effort**: Medium (2–3 days) · **Risk**: Low

#### Problem
Three related resilience gaps:
1. If the LLM outputs `ReadFile` (PascalCase), the tool lookup fails — no repair
2. No retry on transient API errors (rate limits, 529, network drops)
3. LiteLLM/Anthropic proxy fails when tool history exists but no active tools are registered

#### Solution
Add `experimental_repairToolCall` in `LLMStream`, an exponential backoff wrapper around the LLM call, and LiteLLM proxy detection.

#### Files
| Action | File | Notes |
|--------|------|-------|
| MODIFY | `src/core/llm-stream.ts` | Add repair + retry + proxy detection |
| MODIFY | `src/tools/ai-sdk-adapter.ts` | Register `invalid` no-op handler tool |
| CREATE | `src/core/__tests__/llm-stream-resilience.test.ts` | Tests |

#### Key Implementation

```typescript
// In LLMStream — tool call repair
experimental_repairToolCall: async ({ toolCall, error, tools }) => {
  // Strategy 1: case normalization
  const lower = toolCall.toolName.toLowerCase();
  if (lower !== toolCall.toolName && tools[lower]) {
    logger.warn(`Tool name case mismatch: "${toolCall.toolName}" → "${lower}"`);
    return { ...toolCall, toolName: lower };
  }
  // Strategy 2: graceful degradation to 'invalid' handler
  logger.warn(`Unknown tool "${toolCall.toolName}": routing to invalid handler`);
  return {
    ...toolCall,
    toolName: 'invalid',
    input: JSON.stringify({ tool: toolCall.toolName, error: error.message }),
  };
},
```

```typescript
// The 'invalid' no-op tool — registered in adaptTools()
const invalidTool = tool({
  description: 'Handles unrecognised tool calls',
  parameters: z.object({ tool: z.string(), error: z.string() }),
  execute: async ({ tool: toolName, error }) =>
    `Error: tool "${toolName}" is not available. Reason: ${error}. ` +
    `Available tools: ${Object.keys(tools).join(', ')}`,
});
```

```typescript
// Exponential backoff for transient failures
async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 3,
): Promise<T> {
  let lastError: Error;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      if (!isRetryable(error)) throw error;
      lastError = error;
      const delay = Math.min(1000 * 2 ** attempt, 10_000);
      logger.warn(`LLM call failed (attempt ${attempt + 1}/${maxRetries}), retrying in ${delay}ms`);
      await sleep(delay);
    }
  }
  throw lastError!;
}

function isRetryable(error: any): boolean {
  const retryableStatus = [429, 500, 502, 503, 529];
  return retryableStatus.includes(error?.status) || error?.code === 'ECONNRESET';
}
```

```typescript
// LiteLLM proxy detection
function isLiteLLMProxy(providerId: string): boolean {
  return (
    providerId === 'litellm' ||
    process.env.LITELLM_PROXY === '1' ||
    config.get('provider') === 'litellm'
  );
}

// Inject _noop tool if proxy detected + no active tools + prior tool history exists
if (isLiteLLMProxy(providerId) && Object.keys(resolvedTools).length === 0 && hasToolCalls(input.messages)) {
  resolvedTools['_noop'] = tool({
    description: 'No-op tool for proxy compatibility',
    parameters: z.object({}),
    execute: async () => 'ok',
  });
}
```

#### Tests
- Repair: `ReadFile` → `read_file` when case mismatch exists
- Repair: routes to `invalid` handler when tool genuinely doesn't exist
- `invalid` tool returns helpful error with available tool list
- Retry: retries on 429, 503, 529, ECONNRESET; gives up after 3 attempts
- Retry: does not retry on 400, 401 (non-retryable)
- Proxy detection: injects `_noop` when `LITELLM_PROXY=1` and tool history exists

---

## Tier 3 — Agent Capability Expansion (Sprints 26–27)

### Sprint 26: Native Git Tools
**Version**: v0.8.0 · **Effort**: Medium (2–3 days) · **Risk**: Low

#### Problem
All git operations currently require `run_shell_command` with HITL confirmation, even for read-only operations like `git status`. This is slow, verbose, and wastes a HITL dialog on safe reads. The agent also has to compose git commands from memory, with no structured output.

#### Solution
Six purpose-built git tools: 4 safe (status, diff, log, show) + 2 HITL (commit, stash). Each returns structured, formatted output. Uses `child_process.execFile('git', ...)` to avoid shell injection.

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/tools/git.ts` | All 6 git tools |
| MODIFY | `src/cli.ts` | Register git tools |
| MODIFY | `src/core/prompt-builder.ts` | Add git tools to Tool Selection Guide |
| CREATE | `src/tools/__tests__/git.test.ts` | Tests |

#### Key Implementation

```typescript
// src/tools/git.ts

export class GitStatusTool implements Tool {
  name = 'git_status';
  description = 'Show working tree status (staged, unstaged, untracked files). Use before git_commit.';
  isSafe = true;
  parameters = { type: 'object', properties: {}, required: [] };

  async execute(): Promise<string> {
    return runGit(['status', '--short', '--branch']);
  }
}

export class GitDiffTool implements Tool {
  name = 'git_diff';
  description = 'Show diff of unstaged changes (default) or staged changes (with staged=true). Can scope to a file path.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      staged: { type: 'boolean', description: 'Show staged (--cached) diff instead of unstaged.' },
      path:   { type: 'string',  description: 'Limit diff to this file path.' },
    },
    required: [],
  };

  async execute({ staged, path }: { staged?: boolean; path?: string }): Promise<string> {
    const args = ['diff'];
    if (staged) args.push('--cached');
    if (path) args.push('--', path);
    return runGit(args);
  }
}

export class GitLogTool implements Tool {
  name = 'git_log';
  description = 'Show recent git commit history. Default: last 10 commits, one-line format.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      limit: { type: 'number', description: 'Number of commits to show (default 10, max 50).' },
      path:  { type: 'string', description: 'Limit log to a specific file path.' },
    },
    required: [],
  };

  async execute({ limit = 10, path }: { limit?: number; path?: string }): Promise<string> {
    const n = Math.min(limit, 50);
    const args = ['log', `--oneline`, `-${n}`];
    if (path) args.push('--', path);
    return runGit(args);
  }
}

export class GitShowTool implements Tool {
  name = 'git_show';
  description = 'Show the diff and message for a specific commit hash.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      ref: { type: 'string', description: 'Commit hash or ref (e.g. HEAD, abc1234).' },
    },
    required: ['ref'],
  };

  async execute({ ref }: { ref: string }): Promise<string> {
    // Validate ref to prevent injection: only alphanumeric + HEAD/~^.
    if (!/^[a-zA-Z0-9~^./\-_]{1,80}$/.test(ref)) {
      return 'Error: invalid ref format.';
    }
    return runGit(['show', '--stat', ref]);
  }
}

export class GitCommitTool implements Tool {
  name = 'git_commit';
  description = 'Stage all changes and create a commit. Requires HITL approval. Always run git_status first.';
  isSafe = false;  // HITL: user must approve every commit
  parameters = {
    type: 'object',
    properties: {
      message: { type: 'string', description: 'Commit message.' },
      add_all: { type: 'boolean', description: 'Stage all changes (git add -A) before committing.' },
    },
    required: ['message'],
  };

  async execute({ message, add_all = true }: { message: string; add_all?: boolean }): Promise<string> {
    if (add_all) await runGit(['add', '-A']);
    return runGit(['commit', '-m', message]);
  }
}

export class GitStashTool implements Tool {
  name = 'git_stash';
  description = 'Stash or pop working tree changes. Use pop=true to restore stashed changes.';
  isSafe = false;  // HITL: destructive-ish operation
  parameters = {
    type: 'object',
    properties: {
      pop:     { type: 'boolean', description: 'If true, run git stash pop instead of push.' },
      message: { type: 'string',  description: 'Stash message (for push only).' },
    },
    required: [],
  };

  async execute({ pop = false, message }: { pop?: boolean; message?: string }): Promise<string> {
    if (pop) return runGit(['stash', 'pop']);
    const args = ['stash', 'push'];
    if (message) args.push('-m', message);
    return runGit(args);
  }
}

// Shared helper — uses execFile to avoid shell injection
async function runGit(args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd: process.cwd(), timeout: 10_000 }, (err, stdout, stderr) => {
      if (err) resolve(`git error: ${stderr || err.message}`);
      else resolve(stdout.trim() || '(no output)');
    });
  });
}
```

#### Prompt Guide Addition
```
| Read git status / history | `git_status`, `git_diff`, `git_log`, `git_show` |
| Commit staged changes      | `git_commit` — always run git_status first |
| Stash working tree changes | `git_stash` |
```

#### Rule addition
```
- Prefer `git_status` over `run_shell_command git status` — structured output, no HITL.
- Use `git_diff` with `staged=true` after staging files to verify what will be committed.
- Never run `git push` or `git rebase` — ask the user to do these manually.
```

#### Tests
- `git_status` returns short format branch info
- `git_diff` correctly passes `--cached` for staged mode
- `git_log` caps limit at 50
- `git_show` rejects invalid refs (injection protection)
- `git_commit` has `isSafe = false`
- `git_stash` pops when `pop=true`

---

### Sprint 27: Semantic Code Intelligence (Tree-sitter)
**Version**: v0.8.1 · **Effort**: High (4–5 days) · **Risk**: Medium (WASM + grammars)

#### Problem
`web-tree-sitter` is already in `package.json` (v0.26.5) and the `CodebaseIndexer` uses it — but the agent cannot call it as a tool. To navigate complex codebases the agent currently uses `search_files` (grep) + `read_file` — which burns context window reading entire files to find a single symbol definition.

#### Solution
Expose the existing indexer as a callable tool. Add `get_symbol_definition` and `find_references` tools backed by the Tree-sitter regex parser.

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/tools/code-intel.ts` | GetSymbolDefinitionTool, FindReferencesTool |
| MODIFY | `src/core/context-manager.ts` | Expose loaded indexer for tool injection |
| MODIFY | `src/cli.ts` | Pass indexer to code-intel tools |
| MODIFY | `src/core/prompt-builder.ts` | Add to Tool Selection Guide |
| CREATE | `src/tools/__tests__/code-intel.test.ts` | Tests |

#### Key Implementation

```typescript
// src/tools/code-intel.ts

export class GetSymbolDefinitionTool implements Tool {
  name = 'get_symbol_definition';
  description =
    'Find where a function, class, interface, type, or variable is defined. ' +
    'Returns the file path, line number, and the definition block (up to 30 lines). ' +
    'Use this instead of search_files + read_file when you need a specific symbol.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      symbol: { type: 'string', description: 'Symbol name to look up (exact or partial match).' },
      kind:   {
        type: 'string',
        enum: ['function', 'class', 'interface', 'type', 'variable', 'any'],
        description: 'Narrow by declaration kind. Defaults to "any".',
      },
    },
    required: ['symbol'],
  };

  constructor(private workspaceRoot: string, private indexer: CodebaseIndexer) {}

  async execute({ symbol, kind = 'any' }: { symbol: string; kind?: string }): Promise<string> {
    const map = await this.indexer.getRepoMap({ maxEntries: 5000 });
    const matches = map.entries.filter((e) => {
      if (kind !== 'any' && e.kind !== kind) return false;
      return e.name === symbol || e.name.includes(symbol);
    });

    if (matches.length === 0) return `No definition found for "${symbol}".`;

    const results: string[] = [];
    for (const match of matches.slice(0, 5)) {
      const filePath = path.relative(this.workspaceRoot, match.filePath);
      const content = await readFileWindow(match.filePath, match.line, match.line + 30);
      results.push(`\`${filePath}\` line ${match.line}:\n\`\`\`\n${content}\n\`\`\``);
    }
    return results.join('\n\n---\n\n');
  }
}

export class FindReferencesTool implements Tool {
  name = 'find_references';
  description =
    'Find all usages of a symbol across the codebase. ' +
    'Returns file paths and line numbers. Less precise than LSP but works without a language server.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      symbol:      { type: 'string',  description: 'Symbol name to search for.' },
      whole_word:  { type: 'boolean', description: 'Match whole word only (default: true).' },
    },
    required: ['symbol'],
  };

  constructor(private workspaceRoot: string) {}

  async execute({ symbol, whole_word = true }: { symbol: string; whole_word?: boolean }): Promise<string> {
    // Delegates to the existing SearchFilesTool logic with a formatted pattern
    const pattern = whole_word ? `\\b${escapeRegex(symbol)}\\b` : symbol;
    // (reuses src/tools/search.ts internals via shared grep function)
    const results = await grepWorkspace(this.workspaceRoot, pattern, { maxResults: 50 });
    if (results.length === 0) return `No references found for "${symbol}".`;
    return results.map((r) => `${r.file}:${r.line}:  ${r.content.trim()}`).join('\n');
  }
}
```

#### Prompt Guide Addition
```
| Find where a symbol is defined | `get_symbol_definition` — faster than search_files + read_file |
| Find all usages of a symbol    | `find_references` — regex-backed cross-codebase search |
```

#### Tests
- `get_symbol_definition('AgentCoreV2')` finds the class definition
- Kind filtering works (`kind='class'` excludes functions)
- Returns up to 5 matches, each with file path and code block
- `find_references` returns correct file:line format
- Whole word matching prevents partial matches

---

## Tier 4 — Observability (Sprint 28)

### Sprint 28: Structured Telemetry + Session Cost Tracking
**Version**: v0.1.30 · **Effort**: Medium (2–3 days) · **Risk**: Low

#### Problem
- Winston logs are unstructured (file-only), not queryable by session/turn/tool
- No cost visibility — users don't know how many tokens/dollars each turn costs
- AI SDK has `experimental_telemetry` but it's not wired

#### Solution
Part A: Add session + turn metadata to every log line.
Part B: Track per-turn token cost and display in the StatusBar + timing footer.

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/core/session.ts` | Session ID + turn counter singleton |
| MODIFY | `src/core/logger.ts` | Inject session/turn tags into every log entry |
| MODIFY | `src/core/llm-stream.ts` | Capture usage metadata from StreamOutput |
| MODIFY | `src/core/agent.ts` | Expose `getLastTurnCost()` |
| MODIFY | `src/ui/App.tsx` | Show cost in timing footer |
| MODIFY | `src/ui/StatusBar.tsx` | Show cumulative session cost |
| CREATE | `src/core/__tests__/session.test.ts` | Tests |

#### Key Implementation

```typescript
// src/core/session.ts
export const session = {
  id: generateSessionId(),    // "s-" + timestamp + random
  turnIndex: 0,
  totalInputTokens: 0,
  totalOutputTokens: 0,

  nextTurn(): number { return ++this.turnIndex; },

  recordUsage(input: number, output: number): void {
    this.totalInputTokens += input;
    this.totalOutputTokens += output;
  },

  /** Rough cost estimate in USD. Prices are approximate. */
  estimateCost(providerId: string, modelId: string): number {
    const prices = PRICE_TABLE[providerId]?.[modelId] ?? PRICE_TABLE.default;
    return (
      (this.totalInputTokens / 1_000_000) * prices.input +
      (this.totalOutputTokens / 1_000_000) * prices.output
    );
  },
};

// Price table (approximate, 2026 rates — update as needed)
const PRICE_TABLE: Record<string, Record<string, { input: number; output: number }>> = {
  anthropic: {
    'claude-sonnet-4-6': { input: 3.0, output: 15.0 },
    'claude-haiku-4-5':  { input: 0.8, output: 4.0  },
  },
  openai: {
    'gpt-4o':    { input: 5.0, output: 15.0 },
    'gpt-4o-mini': { input: 0.15, output: 0.6 },
  },
  gemini: {
    'gemini-2.0-flash': { input: 0.1, output: 0.4 },
  },
  default: { '': { input: 0, output: 0 } },
};
```

```typescript
// In LLMStream — capture usage from StreamOutput
const usage = result.usage;
session.recordUsage(usage?.promptTokens ?? 0, usage?.completionTokens ?? 0);
```

```typescript
// In App.tsx timing footer — show per-turn cost
const turnCost = agent.getLastTurnCost();
const costStr = turnCost > 0 ? ` · ~$${turnCost.toFixed(4)}` : '';
// Rendered as: "◷ 3.2s · ~$0.0021"
```

#### Tests
- `session.id` is unique across two session instances
- `session.nextTurn()` increments monotonically
- `session.recordUsage()` accumulates correctly
- `session.estimateCost('anthropic', 'claude-sonnet-4-6')` uses correct price
- Unknown provider/model falls back to `default` (returns 0)

---

## Tier 5 — UI/UX Polish (Sprint 29)

### Sprint 29: SubagentTool — Multi-Agent Delegation ✅ COMPLETED (v0.1.31)
**Version**: v0.1.31 · **Status**: DONE

> Sprint 29 was re-scoped from the original UI polish plan to implement the SubagentTool
> (`task_agent`) — the foundational multi-agent primitive that Tier 6 builds on.

#### What Was Built
- `src/tools/subagent.ts` — `SubagentTool` (`task_agent`) with lazy `() => ToolSet` getter
- Recursive prevention: `task_agent` filtered from subagent's toolset
- One-shot execution: fresh `AgentCoreV2` instance per invocation, `maxSteps: 10`
- Focused subagent persona injected via `ProjectContext.persona`
- Lazy getter pattern (`const aiToolsRef: ToolSet = {}` + `Object.assign` after `adaptTools()`) breaks the `SubagentTool → ToolSet → SubagentTool` circular dependency
- `src/tools/__tests__/subagent.test.ts` — 8 tests (Vitest ESM `vi.hoisted()` pattern)
- `src/core/prompt-builder.ts` — `task_agent` row added to Tool Selection Guide table

#### Design Pattern (from OpenCode CLI analysis)
```
parent AgentCoreV2
  └── SubagentTool.execute({ description, prompt })
        ├── getTools() → parentTools (lazy, resolved at call time)
        ├── filter task_agent key → subTools (prevents infinite recursion)
        ├── new AgentCoreV2(model, { persona: SUBAGENT_PERSONA }, [], subTools, { maxSteps: 10 })
        └── return subAgent.chat(prompt)   ← single string result
```

---

### Sprint 29b (deferred): In-Session Model Switching + /settings Menu
**Version**: v0.1.33 · **Effort**: High · **Risk**: Medium

> Originally Sprint 29. Deferred to make room for SubagentTool. Still valuable.

- `/settings` navigable Ink menu (provider, model, auto-confirm, theme)
- `/model <name>` slash command for mid-session model switching
- Status bar: turn counter + estimated cost display
- Compact improvements: show preserved summary + new history length

---

## Summary Table

| Sprint | Title | Version | Files | Key Gain | Risk | Status |
|--------|-------|---------|-------|----------|------|--------|
| 21 | LLM Stream Module | v0.1.26 | 3 | Testable LLM layer, parallel init | Low | ✅ Done |
| 22 | Provider Transforms + Middleware | v0.1.27 | 4 | Anthropic caching, provider defaults | Low | ✅ Done |
| 23 | LLM-Level Hooks | v0.1.28 | 5 | Plugin extensibility | Low | ✅ Done |
| 24 | Config Pipeline (4-layer) | v0.1.29 | 4 | Per-model overrides, variants | Low | ✅ Done |
| 25 | Self-Healing + Retry + Proxy | v0.7.4 | 3 | Resilience, tool repair | Low | ✅ Done |
| 26 | Native Git Tools | v0.8.0 | 4 | 6 git tools, no HITL on reads | Low | ✅ Done |
| 27 | Semantic Code Intelligence | v0.8.1 | 5 | Symbol definition, find_references | Medium | ✅ Done |
| 28 | Telemetry + Cost Tracking | v0.1.30 | 6 | Session cost, structured logs | Low | ✅ Done |
| 29 | SubagentTool (task_agent) | v0.1.31 | 3 | Multi-agent delegation primitive | Low | ✅ Done |
| 29b | Model Switching + /settings | v0.1.33 | 5 | In-session flexibility | Medium | ⏳ Deferred |
| 30 | Agent Manifest + Named Agents | v0.9.1 | 5 | File-based agent registry | Medium | 📋 Planned |
| 31 | Parallel Subagents | v0.9.2 | 4 | Concurrent agent execution | Medium | 📋 Planned |
| 32 | Worktree Isolation | v0.9.3 | 4 | File-safe parallel agents | High | 📋 Planned |
| 33 | Subagent Observability | v0.9.4 | 5 | Lifecycle hooks, OTEL spans | Medium | 📋 Planned |
| 34 | Heterogeneous Models + Budget | v0.9.5 | 4 | Per-agent model routing, cost cap | High | 📋 Planned |

**Current test count**: 480 tests · 35 suites (v0.1.31)
**Projected end state (Tier 6 complete)**: ~570 tests · 42 suites

---

## What Is NOT Planned (Tiers 1–5)

| Item | Reason |
|------|--------|
| OpenTelemetry (`@opentelemetry/*`) | Heavy dependency (6+ packages); Sprint 28 covers 90% of the value with simple session tracking. Sprint 33 adds OTEL for subagents only. |
| `remeda` / `effect` / `neverthrow` | `remeda`'s `pipe` + `mergeDeep` is replaceable with `{...spread}` for the 4-layer config |
| Full LSP integration | Tree-sitter WASM is already present and sufficient for 80% of navigation needs; full LSP is a separate project |
| GraphQL client | No use case in core agent functionality |
| Database persistence | In-memory session model is correct for a CLI tool; `.agent/sessions/*.json` handles persistence |
| MCP server lifecycle (auto-restart) | Low signal/noise ratio; MCP failures are already non-fatal |
| Multi-pane UI | Ink single-pane is correct for a terminal tool; complexity not justified |
| Agent Teams (peer communication) | Claude Code's experimental Agent Teams feature costs 7× tokens; value/cost ratio unfavorable for a CLI tool at this stage |
| A2A remote agent protocol | Google/Linux Foundation A2A (JSON-RPC 2.0) is for cross-organization agent calling; not needed at CLI scope |

---

---

# Tier 6 — Production-Grade Multi-Agent Architecture

> **Research basis**: Deep-dive analysis of Claude Code (Task tool, agent registry, worktree
> isolation, OTEL, lifecycle hooks), Gemini CLI (SubAgentScope, DelegateToAgentTool, policy
> engine, A2A protocol), and production multi-agent patterns (orchestrator-worker hierarchy,
> context amnesia, token budget allocation, heterogeneous model routing).
>
> **Key insight**: The SubagentTool built in Sprint 29 is a solid v1. Tier 6 elevates it from
> a one-shot stub into a production-grade orchestration system. The four pillars are:
> **Registry** (named, configurable agents) → **Parallelism** (concurrent execution) →
> **Isolation** (git worktrees for safe parallel writes) → **Observability** (lifecycle hooks,
> span tracing, cost attribution).

---

## Critical Production Learnings (from Research)

These findings from Claude Code and Gemini CLI directly shape the Tier 6 design decisions.

### 1. Context Amnesia Problem
A parent agent does **NOT** transmit its in-context knowledge to a subagent. Every subagent
starts with a blank context window and must re-discover project state from disk. The parent
**must** include all necessary context in the `prompt` field — the subagent cannot ask follow-up
questions. This is the #1 failure mode in production subagent usage.

**Implication**: `task_agent` prompts must be self-contained briefs, not continuation
references. The Agent Manifest system (Sprint 30) adds `context:` inheritance patterns to help.

### 2. Token Overhead Per Launch
Each `AgentCoreV2` instantiation carries the full system prompt cost (~2–3k tokens for
Pistachio, ~20k for Claude Code). Running 10 subagents simultaneously = 10× that overhead
**before any real work begins**.

**Implication**: Sprint 31's parallel tool cap defaults to **3 concurrent** (not 10).
Sprint 34 adds lightweight "fast" subagents that use a focused mini-persona instead of
the full prompt-builder output — cutting overhead by ~70%.

### 3. Batch Semantics (Not Streaming Parallel)
Claude Code's concurrent model is **batch-then-proceed**: all N subagents must complete before
the parent synthesizes results. There is no dynamic work-stealing or progressive result
integration. A single slow subagent blocks the batch.

**Implication**: Sprint 31 implements `Promise.allSettled()` (not `Promise.all()`) so a
failing subagent returns an error object rather than rejecting the whole batch.

### 4. The Bag-of-Agents Anti-Pattern
Running many generalist subagents on a single complex task is **worse** than a single focused
agent. Each subagent introduces independent error probability. A 1.7% per-step error rate
compounds to 63% failure on 100-step tasks across 10 subagents. **Specialization** is the
answer: an Explore-type agent (read-only, small prompt) has far lower error rate than a
general-purpose one for discovery tasks.

**Implication**: Sprint 30's manifest supports `role: "explore" | "implement" | "review"` to
enforce specialized behavior via system prompt injection, not just tool filtering.

### 5. Stale Worktree GC
Claude Code has a known bug (#26725): worktrees created during agent runs are not cleaned up
on ungraceful exit (crash, Ctrl+C). Git branches checked out in a worktree cannot be deleted
with `git branch -D` — must use `git worktree remove` + `git worktree prune`.

**Implication**: Sprint 32 adds `pistachio worktrees clean` CLI command AND a session-start
GC pass that prunes `.pistachio/worktrees/` of orphaned entries.

### 6. Prompt Cache Optimization
Claude Code achieves a ~92% prefix cache hit rate by keeping the system prompt static and
large. **Adding or removing a tool invalidates the entire cache prefix**, dramatically
increasing costs. Subagents should receive the same tool list as the parent (or a strict
subset), never a dynamically altered set.

**Implication**: Sprint 30's tool filtering uses allowlist-based static selection, not
dynamic runtime construction — the filtered set is stable for cache purposes.

---

## Sprint 30: Agent Manifest + Named Subagent Types
**Version**: v0.9.1 · **Effort**: Medium (2–3 days) · **Risk**: Low

### Problem
The current `task_agent` tool is a single generic agent. All subagents get the same model,
the same max 10 steps, and the same full toolset (minus `task_agent`). There is no way to
define a specialized "code reviewer" or "test runner" agent with different behavior.

### Solution
Implement a file-based **Agent Manifest** system: `.pistachio/agents/*.md` files define
named agent types with per-agent configuration via YAML frontmatter. `SubagentTool` is
updated to accept an optional `agent_name` parameter. An `AgentRegistry` class discovers
and loads manifests at session start.

### Agent Manifest Format (`.pistachio/agents/<name>.md`)
```yaml
---
name: code-reviewer
description: Reviews code changes for correctness, security, and style issues
role: review
model: fast          # "fast" | "smart" | "inherit" (default: inherit)
maxTurns: 8
tools: read_file, search_files, list_directory, get_symbol_definition, find_references
persona: |
  You are a senior code reviewer. Your job is to analyze code changes and report:
  1. Correctness issues (bugs, logic errors)
  2. Security vulnerabilities (injection, path traversal, insecure defaults)
  3. Style violations against the project's conventions
  Be concise. Use bullet points. Quote specific line numbers.
---

Additional system context can go here as markdown.
It is appended to the persona above.
```

### Built-in Manifest Types
| Role | Description | Tools | Model | MaxTurns |
|------|-------------|-------|-------|---------|
| `explore` | Read-only codebase search | read_file, search_files, list_directory, find_files | fast | 8 |
| `implement` | Write/edit files and run tests | All (minus task_agent) | inherit | 15 |
| `review` | Analyze code for issues | read_file, search_files, git_diff, git_log | fast | 8 |
| `test` | Run and interpret test output | run_shell_command, read_file, search_files | fast | 8 |

### `task_agent` Tool Update
The `task_agent` tool gains an optional `agent_name` parameter:
```
{ description: string, prompt: string, agent_name?: string }
```
When `agent_name` is provided, the registry is consulted for the manifest; the manifest's
`model`, `maxTurns`, `tools`, and `persona` override the defaults.

### AgentRegistry Class
```typescript
// src/core/agent-registry.ts
export interface AgentManifest {
  name: string;
  description: string;
  role?: 'explore' | 'implement' | 'review' | 'test';
  model?: 'fast' | 'smart' | 'inherit';
  maxTurns?: number;
  tools?: string[];          // allowlist — tool names from parent ToolSet
  disallowedTools?: string[]; // denylist — mutually exclusive with tools
  persona?: string;
}

export class AgentRegistry {
  constructor(private cwd: string) {}
  async load(): Promise<Map<string, AgentManifest>> { ... }
  // Scans .pistachio/agents/*.md + built-in defaults
}
```

### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/core/agent-registry.ts` | Manifest loader + built-in types |
| MODIFY | `src/tools/subagent.ts` | Accept `agent_name`; consult registry for config |
| MODIFY | `src/cli.ts` | Pass `AgentRegistry` to `SubagentTool` constructor |
| CREATE | `src/core/__tests__/agent-registry.test.ts` | Frontmatter parsing, tool filtering tests |
| ADD | `pistachio agents` CLI command | Lists discovered agents (`cli.ts`) |

### Test Coverage
- Frontmatter parsing: YAML fields correctly populate `AgentManifest`
- Tool allowlist filtering: only listed tools pass through
- Tool denylist filtering: excluded tools are removed
- Built-in `explore` manifest: correct tool set and `fast` model flag
- `agent_name` resolution: known name returns manifest; unknown name throws
- Missing `.pistachio/agents/` directory: registry returns built-ins only

---

## Sprint 31: Parallel Subagent Execution
**Version**: v0.9.2 · **Effort**: Medium (2 days) · **Risk**: Medium

### Problem
The current `task_agent` tool executes one subagent at a time. Coding workflows frequently
need **concurrent** exploration: "search for all usages of X" + "read the test suite" +
"check recent git history" should run simultaneously. Sequential execution is 3× slower.

### Solution
Add a new `task_agents_parallel` tool that accepts an array of `{ description, prompt,
agent_name? }` tasks and executes them concurrently, with a configurable concurrency cap
(default: 3). Uses `Promise.allSettled()` — a failing subagent returns an error result
instead of rejecting the entire batch.

### tool: `task_agents_parallel`
```
Parameters:
  tasks: Array<{ description: string, prompt: string, agent_name?: string }>
  max_concurrent?: number  (default: 3, max: 5)

Returns:
  Array<{ description: string, result: string, status: "ok" | "error", duration_ms: number }>
```

### Concurrency Limiting (Semaphore Pattern)
```typescript
// src/tools/parallel-subagent.ts
async function runWithConcurrency<T>(
  tasks: (() => Promise<T>)[],
  limit: number,
): Promise<PromiseSettledResult<T>[]> {
  const semaphore = new Semaphore(limit);
  return Promise.allSettled(tasks.map(t => semaphore.run(t)));
}
```

### Result Format
Each completed task returns a structured result in the parent context:
```
Task 1 [explore-auth] (1.2s): Found AuthService in src/auth/service.ts:45.
  Uses JWT with HS256; no refresh token logic found.

Task 2 [read-tests] (0.8s): 12 auth tests in src/auth/__tests__/service.test.ts.
  All passing. Covers login, logout, token validation.

Task 3 [git-history] (ERROR): git_log failed — not a git repository.
```

### Batch Semantics
All tasks in a single `task_agents_parallel` call are a synchronous batch. The parent
receives all results (including errors) only after **all** tasks in the batch complete.
A slow or failing subagent does not block others from running.

### Status Bar Integration
During parallel execution, the status bar shows: `⟳ 3 agents running` instead of the
spinner. Each completion decrements the counter. The final result renders as a collapsible
block in the chat history.

### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/tools/parallel-subagent.ts` | `ParallelSubagentTool` + `Semaphore` class |
| MODIFY | `src/cli.ts` | Register `ParallelSubagentTool`; pass lazy `aiToolsRef` |
| MODIFY | `src/core/prompt-builder.ts` | Add `task_agents_parallel` row to Tool Selection Guide |
| MODIFY | `src/ui/App.tsx` | Active subagent count in status line during batch execution |
| CREATE | `src/tools/__tests__/parallel-subagent.test.ts` | Tests |

### Test Coverage
- All tasks complete: returns array of `{ status: "ok", result }` items
- One task fails: failing task returns `{ status: "error" }`; others succeed
- `max_concurrent=1`: tasks run sequentially (same result, no concurrency)
- Concurrency cap: never exceeds `max_concurrent` simultaneous runs (semaphore test)
- `task_agents_parallel` is excluded from subagent toolsets (recursion prevention)
- Empty tasks array: returns empty array immediately

---

## Sprint 32: Git Worktree Isolation for Parallel Agents
**Version**: v0.9.3 · **Effort**: High (3 days) · **Risk**: High

### Problem
Multiple `task_agent` instances that write files will conflict if they edit the same file
concurrently. There is no isolation between a parent's working tree and a subagent's
file edits. The parent cannot run "implement feature A" and "implement feature B" in
parallel without file-level collisions.

### Solution
Add `isolation: "worktree"` as an optional parameter to `task_agent` and
`task_agents_parallel`. When set, each subagent gets its own git worktree, scoped to
`.pistachio/worktrees/<name>/`, on a fresh branch. The subagent's working directory
is the worktree root. On completion, the parent receives both the text result and the
worktree path (so it can inspect, diff, or merge changes).

Also implement a `pistachio worktrees` CLI command for worktree lifecycle management,
and a session-start GC pass to prune orphaned worktrees.

### Worktree Lifecycle
```
task_agent(isolation: "worktree", ...)
  1. WorktreeManager.create("pistachio-<uuid>")
       git worktree add .pistachio/worktrees/<name> -b wt/<name>
  2. SubagentTool runs with cwd = worktree path
  3. On success:
       result = { text, worktreePath, branch, hasChanges }
       if !hasChanges → git worktree remove (auto-cleanup)
       if hasChanges  → keep; return worktreePath in result
  4. On error:
       log worktreePath; mark as orphaned; GC will clean at next session start
```

### WorktreeManager Class
```typescript
// src/worktrees/worktree-manager.ts
export class WorktreeManager {
  constructor(private repoRoot: string) {}

  async create(name: string): Promise<{ path: string; branch: string }> { ... }
  async hasChanges(worktreePath: string): Promise<boolean> { ... }
  async remove(worktreePath: string): Promise<void> { ... }
  async pruneOrphaned(): Promise<string[]> { ... }
  // Returns list of removed worktrees for logging
  async list(): Promise<WorktreeInfo[]> { ... }
}
```

### `task_agent` Parameter Extension
```
isolation?: "worktree"    (default: undefined = shared filesystem)
```
When `isolation: "worktree"`:
- Subagent receives cwd = worktree path (not parent cwd)
- Subagent prompt is prefixed with: "You are working in an isolated copy of the repository at <path>. Make all changes relative to this directory."
- Result includes worktree path if changes were made

### `pistachio worktrees` CLI Command
```
pistachio worktrees list     → show active worktrees (path, branch, last-modified, status)
pistachio worktrees clean    → remove all orphaned worktrees
pistachio worktrees remove <name>  → remove specific worktree + prune branch
```

### Session-Start GC
At `ContextManager.loadContext()` time, `WorktreeManager.pruneOrphaned()` runs if
`.pistachio/worktrees/` exists. Orphaned = present in the filesystem but NOT in
`git worktree list` output. Logged at INFO level.

### Parallel Worktree Pattern
```typescript
// task_agents_parallel with isolation:
tasks: [
  { description: "implement feature A", prompt: "...", isolation: "worktree" },
  { description: "implement feature B", prompt: "...", isolation: "worktree" },
]
// Each subagent writes to its own branch. No file conflicts possible.
// Parent receives: [{ result, worktreePath: ".pistachio/worktrees/wt-abc123" }, ...]
// Parent can: diff, cherry-pick, or prompt user to merge
```

### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/worktrees/worktree-manager.ts` | WorktreeManager class + orphan detection |
| MODIFY | `src/tools/subagent.ts` | Accept `isolation?: "worktree"`; delegate to WorktreeManager |
| MODIFY | `src/tools/parallel-subagent.ts` | Pass `isolation` to each SubagentTool.execute() |
| MODIFY | `src/core/context-manager.ts` | Session-start GC: pruneOrphaned() call |
| MODIFY | `src/cli.ts` | `pistachio worktrees` command group |
| CREATE | `src/worktrees/__tests__/worktree-manager.test.ts` | Tests (mock git commands) |

### Test Coverage (all using mocked `run_shell_command`)
- `create()`: runs correct `git worktree add` invocation; returns correct path
- `hasChanges()`: returns `true` when `git status` shows modifications; `false` when clean
- `remove()`: calls `git worktree remove` then `git branch -D`
- `pruneOrphaned()`: removes entries present in filesystem but absent from `git worktree list`
- Session-start GC: `pruneOrphaned()` called once during context load when dir exists
- Isolation parameter end-to-end: SubagentTool passes worktree cwd correctly
- No git repo: `create()` throws `WorktreeNotSupportedError` gracefully

---

## Sprint 33: Subagent Lifecycle Hooks + Structured Telemetry
**Version**: v0.9.4 · **Effort**: Medium (2–3 days) · **Risk**: Low

### Problem
There is no observability into what subagents do. The parent sees a single opaque result
string. There is no way to:
- Know when a subagent started/finished
- See how many tokens it consumed
- Attribute cost to individual agent roles
- Fire shell hooks on subagent lifecycle events (e.g., inject context, notify on completion)

### Solution
Extend `HookRunner` with two new lifecycle events: `SubagentStart` and `SubagentStop`.
Add structured telemetry emission per subagent invocation: `agent_id`, `agent_type`,
`duration_ms`, `input_tokens`, `output_tokens`, `estimated_cost_usd`, `status`.

Optionally emit an OpenTelemetry span per subagent invocation via `PISTACHIO_OTEL_ENDPOINT`
(environment variable). This is lightweight: uses the `@opentelemetry/api` package only
(~50kb), with no SDK, no exporter dependencies. The span is emitted via raw OTLP HTTP
POST if the endpoint is configured.

### New Hook Events
```
SubagentStart   { agent_id, agent_type, agent_name?, description }
SubagentStop    { agent_id, agent_type, agent_name?, status: "ok"|"error",
                  duration_ms, input_tokens, output_tokens, cost_usd }
```

These fire inside `SubagentTool.execute()` and `ParallelSubagentTool.execute()`.
Existing shell hooks in `.pistachio/hooks.json` can subscribe:

```json
{
  "SubagentStart": "echo 'Agent $PISTACHIO_AGENT_ID started: $PISTACHIO_AGENT_NAME'",
  "SubagentStop":  "node ./scripts/cost-logger.js"
}
```

### Telemetry Record
`session.ts` is extended to track per-subagent usage:

```typescript
export interface AgentSpan {
  agent_id:      string;
  agent_type:    string;        // "task_agent" | "task_agents_parallel" | manifest name
  description:   string;
  start_ms:      number;
  end_ms:        number;
  duration_ms:   number;
  input_tokens:  number;
  output_tokens: number;
  cost_usd:      number;
  status:        'ok' | 'error';
  error?:        string;
}

// session.spans: AgentSpan[] — appended on SubagentStop
// session.getSubagentCost(): number — sum of all agent spans
```

### OTEL Span Export (Optional)
If `PISTACHIO_OTEL_ENDPOINT` is set, each `AgentSpan` is emitted as a minimal OTLP span:
```
POST ${PISTACHIO_OTEL_ENDPOINT}/v1/traces
Content-Type: application/json
{
  "resourceSpans": [{
    "resource": { "attributes": [{ "key": "service.name", "value": { "stringValue": "pistachio" } }] },
    "scopeSpans": [{
      "spans": [{ "traceId": ..., "spanId": ..., "name": "pistachio.subagent",
                  "startTimeUnixNano": ..., "endTimeUnixNano": ...,
                  "attributes": [ agent_id, agent_type, tokens, cost, status ] }]
    }]
  }]
}
```
No `@opentelemetry/*` SDK packages required — plain `fetch()` POST. Zero startup cost if
endpoint is not configured.

### Status Bar: Active Subagent Count
The Ink status bar shows `  ⟳ 2 agents` while subagents are running, and `  ✔ last: 0.03`
(cost of most recent agent batch) when idle.

### Files
| Action | File | Notes |
|--------|------|-------|
| MODIFY | `src/hooks/hook-runner.ts` | `SubagentStart` / `SubagentStop` events |
| MODIFY | `src/core/session.ts` | `AgentSpan` type; `spans[]` array; `getSubagentCost()` |
| MODIFY | `src/tools/subagent.ts` | Fire SubagentStart/Stop; record span |
| MODIFY | `src/tools/parallel-subagent.ts` | Fire SubagentStart/Stop per task |
| CREATE | `src/telemetry/otel-emitter.ts` | Optional OTLP span export |
| MODIFY | `src/ui/App.tsx` | Active subagent counter in status bar |
| CREATE | `src/core/__tests__/session-spans.test.ts` | AgentSpan accumulation tests |

### Test Coverage
- `SubagentStart` hook fires before `subAgent.chat()` call
- `SubagentStop` hook fires after completion with correct duration + tokens
- `session.spans` accumulates across multiple subagent calls
- `session.getSubagentCost()` sums correctly
- OTEL emitter: correct OTLP payload structure (mock fetch)
- OTEL disabled when `PISTACHIO_OTEL_ENDPOINT` not set (no fetch calls)
- Error case: `SubagentStop` fires with `status: "error"` when chat throws

---

## Sprint 34: Heterogeneous Model Routing + Token Budget Control
**Version**: v0.9.5 · **Effort**: High (3 days) · **Risk**: High

### Problem
Every subagent currently uses the same model as the parent. A code review or search task
that takes 5 turns does not need Opus — it should use Haiku. There is no way to cap the
total cost of an agent tree, leading to the "cost explosion" scenario documented in
production systems (887k tokens/minute with 10 parallel subagents).

### Solution
Implement **heterogeneous model routing** via the Agent Manifest's `model` field and two
new config keys (`fastModel`, `smartModel`). Add a `tokenBudget` parameter to `task_agent`
and `task_agents_parallel` that bounds subagent cost via dynamic `maxSteps` calculation.
Add a session-level `maxSubagentCost` config that causes the parent to refuse to spawn
additional subagents once the budget is exceeded.

### Config Keys
```
config set fastModel  claude-haiku-4-5-20251001
config set smartModel claude-opus-4-6
```

Agent manifest `model: "fast"` → resolves to `config.get('fastModel')`.
Agent manifest `model: "smart"` → resolves to `config.get('smartModel')`.
Agent manifest `model: "inherit"` (default) → same model as parent.

### Model Resolution in AgentRegistry
```typescript
// src/core/agent-registry.ts
resolveModel(manifest: AgentManifest, parentModel: LanguageModel): LanguageModel {
  if (!manifest.model || manifest.model === 'inherit') return parentModel;
  const modelId = manifest.model === 'fast'
    ? config.get('fastModel')
    : config.get('smartModel');
  if (!modelId) return parentModel;
  return createModel({ provider: parentModel.provider, model: modelId });
}
```

### Token Budget Parameter
```
task_agent(tokenBudget?: number)
task_agents_parallel(tokenBudget?: number)
```

`tokenBudget` is a rough token count ceiling. The tool converts it to a `maxSteps`
estimate using a heuristic: average tokens per step = 500 (input) + 300 (output). So
`tokenBudget: 10000` → `maxSteps: ceil(10000 / 800) = 13`. This is not exact, but provides
a meaningful circuit breaker for runaway subagents.

```typescript
function budgetToMaxSteps(budget: number): number {
  const AVG_TOKENS_PER_STEP = 800;
  return Math.max(1, Math.ceil(budget / AVG_TOKENS_PER_STEP));
}
```

### Session-Level Budget Guard
```
config set maxSubagentCost 0.50   (USD — default: unlimited)
```

Before spawning a new subagent, `SubagentTool.execute()` checks:
```typescript
if (maxBudget > 0 && session.getSubagentCost() >= maxBudget) {
  throw new Error(`Subagent budget exceeded: ${session.getSubagentCost().toFixed(4)} USD ≥ ${maxBudget} USD limit`);
}
```
The parent receives this as a tool error and can decide to proceed without spawning further
agents or report the budget limit to the user.

### Focused System Prompt Optimization
When a subagent uses `model: "fast"` (Haiku-class), the full 2–3k token system prompt is
replaced with a **minimal focused persona**:

```
You are a focused subagent. Use your tools to complete the task below.
Do not explain your reasoning. Return only the result.
Tools available: [comma-separated list]
```

This cuts the per-invocation token overhead by ~70% for Haiku-class subagents, making
explore/review/test subagents dramatically cheaper.

### Cost Attribution Display
The `/cost` slash command (or `pistachio cost` subcommand) shows a breakdown:

```
Session cost breakdown:
  Main session:    ~$0.12  (850 in / 340 out tokens)
  Subagents:       ~$0.04
    └ code-reviewer (×2):  ~$0.01
    └ explore (×5):        ~$0.02
    └ test-runner (×1):    ~$0.01
  Total:           ~$0.16
```

### Files
| Action | File | Notes |
|--------|------|-------|
| MODIFY | `src/core/agent-registry.ts` | `resolveModel()` with fast/smart/inherit |
| MODIFY | `src/tools/subagent.ts` | Accept `tokenBudget`; budget guard check |
| MODIFY | `src/tools/parallel-subagent.ts` | Pass `tokenBudget` per task |
| MODIFY | `src/core/config.ts` | Add `fastModel`, `smartModel`, `maxSubagentCost` keys |
| MODIFY | `src/core/session.ts` | Focused prompt selection for fast-model agents |
| MODIFY | `src/core/slash-commands.ts` | `/cost` command with per-agent breakdown |
| CREATE | `src/core/__tests__/model-routing.test.ts` | Model resolution tests |

### Test Coverage
- `model: "fast"` resolves to `config.fastModel` when set
- `model: "fast"` falls back to parent model when `fastModel` not configured
- `tokenBudget: 2400` → `maxSteps: 3` (via heuristic formula)
- Budget guard: throws when `session.getSubagentCost() >= maxSubagentCost`
- Budget guard: does NOT throw when `maxSubagentCost` is 0 (unlimited)
- Focused prompt: fast-model agents receive minimal persona (not full prompt-builder output)
- `/cost` slash command output includes per-agent-type breakdown

---

## Tier 6 — Architecture Overview

```
┌───────────────────────────────────────────────────────────────────┐
│                   Parent AgentCoreV2                               │
│  model: smart (Opus/Sonnet)                                         │
│  tools: 27 core tools                                               │
│  session: spans[], subagentCost, maxSubagentCost guard              │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │  task_agents_parallel([                                      │   │
│  │    { name:"explore", isolation:"worktree" },   ← Haiku      │   │
│  │    { name:"code-reviewer" },                   ← Haiku      │   │
│  │    { name:"implement", isolation:"worktree" }, ← Sonnet     │   │
│  │  ], max_concurrent: 3)                                       │   │
│  └──────┬──────────────────┬─────────────────────┬─────────────┘   │
└─────────│──────────────────│─────────────────────│─────────────────┘
          │                  │                     │
  HookRunner.fire(SubagentStart × 3)               │
          │                  │                     │
          ▼                  ▼                     ▼
 ┌──────────────┐  ┌──────────────┐  ┌──────────────────────────┐
 │  explore     │  │ code-reviewer│  │  implement               │
 │  subagent    │  │  subagent    │  │  subagent                │
 │              │  │              │  │                          │
 │  model:Haiku │  │  model:Haiku │  │  model:Sonnet            │
 │  maxTurns:8  │  │  maxTurns:8  │  │  maxTurns:15             │
 │  tools:      │  │  tools:      │  │  tools: all              │
 │  read-only   │  │  read+diff   │  │  (minus task_agent)      │
 │              │  │              │  │                          │
 │  .pistachio/ │  │  shared cwd  │  │  .pistachio/             │
 │  worktrees/  │  │              │  │  worktrees/              │
 │  wt-abc123/  │  │              │  │  wt-def456/              │
 └──────┬───────┘  └──────┬───────┘  └───────────┬──────────────┘
        │                 │                       │
  Promise.allSettled() ─────────────────────────────
        │
        ▼
 HookRunner.fire(SubagentStop × 3)
 session.spans.push(AgentSpan × 3)
 OTEL emit (if PISTACHIO_OTEL_ENDPOINT set)
        │
        ▼
 Results array → parent context
 [{ result, worktreePath? }, ...]
```

---

## What Is NOT in Tier 6

| Item | Reason |
|------|--------|
| Agent Teams (peer communication) | Claude Code's Agent Teams costs 7× tokens, requires complex inbox file protocol. Value/cost ratio unfavorable for a CLI tool. |
| A2A remote agent protocol | For cross-organization agent calling. Not relevant to a local CLI tool. |
| Subagent context inheritance | Parent-to-subagent context passing requires explicit briefing. Auto-inheritance leaks irrelevant history and hurts cache hit rate. |
| Built-in retry loop in SubagentTool | Retry logic belongs in the parent orchestrator's reasoning, not in the tool implementation. The parent model decides retry strategy. |
| Token streaming between parent/subagent | Subagents are fire-and-forget; streaming their output to the parent violates the context isolation contract. |
| Dynamic work-stealing queue | Batch semantics (all-or-nothing) are simpler and more predictable than streaming parallel completion. Claude Code uses batch semantics. |
| Full OpenTelemetry SDK | `@opentelemetry/api` alone is sufficient. The full SDK (10+ packages, ~2MB) is not justified for a CLI tool. |

---

*Tier 6 plan written: 2026-02-22 · Based on deep analysis of Claude Code Task tool (14 lifecycle issues, 8 architecture patterns), Gemini CLI SubAgentScope/DelegateToAgentTool/policy engine, and production multi-agent patterns synthesis (orchestrator-worker hierarchy, BATS token budgeting, blackboard memory, A2A vs MCP protocol stack).*
