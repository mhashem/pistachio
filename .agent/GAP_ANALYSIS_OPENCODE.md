# Gap Analysis: Pistachio vs OpenCode

> A systematic comparison based on the deep-dive documentation in `.agent/deep-dive/`.
> Purpose: identify architectural and feature gaps to inform the next series of sprints.
>
> *Date: 2026-02-23 · Pistachio v0.2.2 (Sprint 43b) · OpenCode latest*

---

## Table of Contents

1. [Methodology](#methodology)
2. [Feature-by-Feature Comparison](#feature-by-feature-comparison)
3. [Critical Gaps](#critical-gaps-high-impact)
4. [Important Gaps](#important-gaps-medium-impact)
5. [Minor Gaps](#minor-gaps-nice-to-have)
6. [Areas Where Pistachio Leads](#areas-where-pistachio-leads)
7. [Recommendations](#recommendations)

---

## Methodology

This analysis compares Pistachio (v0.2.2) against the OpenCode architecture documented in:

- `ARCHITECTURE.md` — client/server model, monorepo, tech stack
- `AGENT_LIFECYCLE.md` — session processor, tool execution, state persistence
- `AGENT_ORCHESTRATION.md` — multi-agent hierarchy, TaskTool, plan/build workflow
- `PERMISSIONS_AND_AGENTS.md` — PermissionNext, agent types, doom loop
- `PLAN_PROMPT.md` — 5-phase planning, synthetic injection, subagent exploration
- `TOOLS.md` — tool framework, bash safety, context object
- `UI_CLI.md` — streaming UI, specialized views, JSON mode
- `SAFETY_AND_GUARDRAILS.md` (V1/V2/V3) — defense in depth, tree-sitter, sandboxing

---

## Feature-by-Feature Comparison

### 1. Architecture

| Aspect | Pistachio | OpenCode | Gap? |
|--------|-----------|----------|------|
| Runtime | Node.js + TypeScript | Bun + TypeScript | Minor |
| Architecture | Monolithic (CLI + core in-process) | Client/Server (REST + SSE) | **Critical** |
| LLM SDK | Vercel AI SDK `ai@^6` | Vercel AI SDK | Parity |
| Database | None (in-memory + JSON export) | SQLite (`bun:sqlite`) | **Critical** |
| Monorepo | Single package | Bun workspaces (core, sdk, ui, desktop, util) | **Important** |
| Desktop app | None | Tauri | Nice-to-have |
| Client SDK | None | `@opencode-ai/sdk/v2` | Important |

### 2. Agent System

| Aspect | Pistachio | OpenCode | Gap? |
|--------|-----------|----------|------|
| Agent types | Single personality | 4 types: `build`, `plan`, `explore`, `general` | **Critical** |
| Sub-agents | None | Hierarchical via `TaskTool` (up to 3 parallel) | **Critical** |
| Agent as config | N/A | System prompt + permissions + model per agent | **Critical** |
| Agent transitions | N/A | `plan_enter`/`plan_exit` tools with synthetic messages | **Critical** |
| Session per agent | Single session | Each sub-agent gets own session with `parentID` | **Critical** |

### 3. Plan Mode

| Aspect | Pistachio | OpenCode | Gap? |
|--------|-----------|----------|------|
| Plan mode exists | Yes (`/plan`, adapter-level tool enforcement) | Yes | Parity |
| Multi-phase workflow | No (single-phase read-only) | 5-phase (explore → design → synthesize → write → exit) | **Important** |
| Sub-agent exploration | No | Parallel `explore` agents map the codebase | **Critical** |
| Synthetic message injection | No | Plan constraints re-injected every turn as synthetic parts | **Important** |
| Plan file output | No structured file | `.opencode/plans/xxx.md` | Important |
| Agent transition | Returns to normal mode | `plan_exit` creates synthetic user message + switches agent | Important |

### 4. Session & State

| Aspect | Pistachio | OpenCode | Gap? |
|--------|-----------|----------|------|
| Session persistence | JSON export/import (`/export`, `/resume`) | SQLite with message parts | **Critical** |
| Message decomposition | `ModelMessage[]` as-is | Parts: text, tool, reasoning, synthetic | Important |
| Session compaction | Auto-compact at 90% context | `SessionCompaction` with summarization | Parity |
| Context window | 100k sliding window, atomic group pruning | Similar (LLM-specific) | Parity |
| Session continue | `pistachio chat -c` (loads last JSON) | Built into SQLite session model | Functional parity |

### 5. Permissions & Safety

| Aspect | Pistachio | OpenCode | Gap? |
|--------|-----------|----------|------|
| Permission actions | `allow`, `deny`, `ask` | `allow`, `deny`, `ask` | Parity |
| Glob-based rules | Yes (`PermissionManager`) | Yes (`PermissionNext`) | Parity |
| Agent-specific permissions | No (single ruleset) | Per-agent rulesets | **Important** |
| Doom loop → ask elevation | No (loop detection stops agent) | Auto-elevates to `ask` on repetition | Important |
| Tree-sitter bash parsing | No (19 regex patterns) | `tree-sitter-bash` syntactic analysis | **Important** |
| Chained command validation | No | Validates every part of `cmd1 && cmd2` chains | Important |
| OS-level sandboxing | Yes (Seatbelt + bubblewrap, opt-in) | Discussed but not natively implemented | **Pistachio leads** |
| Destructive detection | Yes (19 patterns + severity levels) | Tree-sitter + regex | Parity |
| Git checkpoints | Yes (`git stash create`, `/restore`) | Filesystem snapshots | Parity |
| Content overwrite threshold | Yes (>50% lines warning) | Mandatory diffs for all writes | Parity |
| External directory protection | `validatePath()` to `cwd` | Hard restriction + `external_directory` permission | Parity |
| Prompt hardening | Yes (Section B.5) | Yes (destruction policy) | Parity |

### 6. Tools

| Aspect | Pistachio | OpenCode | Gap? |
|--------|-----------|----------|------|
| File tools | 10 tools (read, write, list, patch, info, create, move, delete, diff, edit) | read, list, edit, write | **Pistachio leads** |
| Search tools | `search_files` (regex), `find_files` (glob), `web_search` | `grep`, `glob`, `codesearch`, `websearch` | Parity |
| Shell | `run_shell_command` (persistent bash) | `bash` (streaming output) | Parity |
| Web | `web_fetch`, `web_search` | `webfetch`, external search providers | Parity |
| Task/sub-agent tool | None | `task` tool for spawning sub-sessions | **Critical** |
| Todo tools | `todo_write`, `todo_read` | `todo` tool | Parity |
| Memory tools | `memory_read`, `memory_write` | Not mentioned | **Pistachio leads** |
| Tool context object | HITL via adapter wrapping | Rich `ctx` with `ask()`, `metadata()`, `abort` | Important |
| Tool streaming output | Partial (bash output) | Full real-time streaming for all tools | Important |

### 7. UI/CLI

| Aspect | Pistachio | OpenCode | Gap? |
|--------|-----------|----------|------|
| Rendering framework | Ink (React for CLI) | Custom ANSI + readline | **Pistachio leads** |
| Component system | Composable blocks, atomic primitives | Dedicated render functions | **Pistachio leads** |
| Streaming display | CookingSpinner, StreamingChecklist | SSE event-driven rendering | Parity |
| Tool-specific views | BashBlock, UpdateBlock, ReadBlock | bash(), edit(), task(), todo() | Parity |
| Thinking display | ThoughtBlock, T key toggle | Dimmed/italic thinking blocks | Parity |
| JSON output mode | `--output-format json` | `--format json` | Parity |
| Headless mode | `-p "prompt"`, stdin pipe | `opencode run "..."` | Parity |
| Inline diffs in HITL | Yes (DiffViewer in HitlConfirm) | Mandatory diffs for file writes | Parity |
| Status bar | Yes (model, provider, context%, autoApprove) | Not documented | **Pistachio leads** |
| Task tracker | Yes (Ctrl+T toggle) | Status icons for subagents | Parity |
| Desktop UI | None | Tauri app | Nice-to-have |

### 8. Developer Experience

| Aspect | Pistachio | OpenCode | Gap? |
|--------|-----------|----------|------|
| Hooks system | 12 lifecycle events, blocking, input modification | Not documented (plugins referenced) | **Pistachio leads** |
| Custom slash commands | `.agent/commands/*.md` | Not documented | **Pistachio leads** |
| Instruction hierarchy | PISTACHIO.md (project/parent/home, @import) | Not documented | **Pistachio leads** |
| Conversation branching | `/branch` (save/load branch points) | Not documented | **Pistachio leads** |
| Undo/Redo | SnapshotManager, `/undo`, `/redo` | Filesystem snapshots (less structured) | **Pistachio leads** |
| Git worktree | `pistachio chat -w [name]` | Not documented | **Pistachio leads** |
| Codebase indexing | Tree-sitter WASM repo map | Tree-sitter (server-side indexing) | Parity |
| Test failure injection | Auto-capture + inject into next turn | Not documented | **Pistachio leads** |

---

## Critical Gaps (High Impact)

These are architectural capabilities that fundamentally change what the agent can do.

### Gap 1: Multi-Agent / Sub-Agent System
**What OpenCode has:** A hierarchical agent system where a primary agent (e.g., `build`) can spawn sub-agents (`explore`, `general`, `plan`) via a `task` tool. Each sub-agent gets its own session, message history, and tool loop. Up to 3 sub-agents run in parallel. When a sub-agent finishes, its output becomes the tool result for the parent.

**Why it matters:** Sub-agents enable divide-and-conquer for complex tasks. The primary agent can send an `explore` agent to map a codebase section while simultaneously sending another to research a different area — without polluting its own context window. This is the single most impactful architectural upgrade.

**What Pistachio has:** A single `AgentCoreV2` instance. All work happens in one context window. No delegation capability.

**Impact:** Without sub-agents, Pistachio cannot efficiently handle large codebases or complex multi-step tasks that require parallel exploration. The context window gets consumed by tool outputs that a sub-agent would have summarized.

### Gap 2: Agent Configuration System
**What OpenCode has:** Agents are not code — they are configuration. Each agent type is defined by: (1) a system prompt, (2) a permission ruleset, (3) a preferred model. The session holds a reference to the active agent config, and switching agents is just swapping the config.

**Why it matters:** This enables the plan→build transition, read-only exploration agents, and future agent specializations (e.g., a `test` agent, a `review` agent) without writing new code.

**What Pistachio has:** A single agent personality defined in `PromptBuilder`. Plan mode is enforced at the adapter level by blocking tools, not by swapping to a plan-specific agent config.

### Gap 3: Session Persistence (SQLite)
**What OpenCode has:** Every user and assistant message is persisted to SQLite with message parts (text, tool, reasoning). Sessions are first-class database entities with IDs, timestamps, parent references (for sub-agents), and agent associations.

**Why it matters:** SQLite persistence enables: (1) reliable session resume without JSON file management, (2) sub-agent sessions linked to parents, (3) session search/browse, (4) crash recovery, (5) analytics.

**What Pistachio has:** In-memory `ModelMessage[]` with JSON export (`/export`) and import (`/resume`). No structured storage.

### Gap 4: Client/Server Separation
**What OpenCode has:** A clean split — the server owns all business logic (session management, LLM calls, tool execution), and the CLI is a thin event consumer rendering SSE streams. Multiple frontends (CLI, desktop, mobile) can drive the same server.

**Why it matters:** This separation enables: (1) remote agents, (2) desktop/web UIs, (3) programmatic access via SDK, (4) better testing (server logic testable without UI).

**What Pistachio has:** Monolithic architecture where `cli.ts` orchestrates everything in-process. The callback bridge pattern (`SpinnerFns`, `HitlFns`, `ToolStatusFns`) is a coupling mechanism between core and UI.

---

## Important Gaps (Medium Impact)

### Gap 5: Enhanced Plan Mode
OpenCode's 5-phase planning workflow (explore → design → synthesize → write → exit) with parallel sub-agent exploration and synthetic message injection is significantly more sophisticated than Pistachio's current adapter-level tool blocking. The `plan_enter`/`plan_exit` tools that manage agent transitions with synthetic messages are a clean pattern.

### Gap 6: Tree-sitter Bash Parsing
OpenCode uses `tree-sitter-bash` for syntactic command analysis rather than regex patterns. This catches dangerous commands embedded in pipes, subshells, and command substitutions that regex misses. Pistachio already has Tree-sitter WASM for the codebase indexer — extending to bash parsing is feasible.

### Gap 7: Agent-Specific Permissions
OpenCode's `PermissionNext` associates rulesets with agent types. The `explore` agent is denied write tools. The `plan` agent can only write to `.opencode/plans/`. This is more robust than Pistachio's single global ruleset.

### Gap 8: Rich Tool Context
OpenCode gives every tool a `ctx` object with `ask()` (trigger permission check), `metadata()` (update real-time UI metadata), and `abort` (AbortSignal for cancellation). Pistachio wraps this at the adapter layer, which is less flexible.

### Gap 9: Doom Loop → Ask Elevation
OpenCode's doom loop detection auto-elevates repeated identical tool calls to `ask` permission, requiring user intervention. Pistachio's loop detection stops the agent entirely. The elevation approach is more graceful — the user can redirect rather than restart.

---

## Minor Gaps (Nice-to-Have)

| Gap | Description | Priority |
|-----|-------------|----------|
| Desktop app | Tauri-based desktop shell wrapping the server | Low |
| Client SDK | `@opencode-ai/sdk/v2` for programmatic access | Low (depends on server split) |
| Bun runtime | Faster startup, native SQLite | Low (Node works fine) |
| External search providers | Exa integration for wider context | Low |
| Plugin system at LLM layer | Provider transforms, middleware wrapping | Low |

---

## Areas Where Pistachio Leads

Pistachio has several capabilities not documented in OpenCode:

| Capability | Detail |
|------------|--------|
| **OS-level sandboxing** | Production Seatbelt + bubblewrap with profile generation |
| **Ink component system** | Declarative React-based CLI with composable blocks, atomic primitives |
| **Hooks system** | 12 lifecycle events with blocking, input modification, JSON payloads |
| **Custom slash commands** | `.agent/commands/*.md` with frontmatter and argument substitution |
| **Instruction hierarchy** | PISTACHIO.md from project/parent/home directories with `@import` |
| **Conversation branching** | `/branch` save/load branch points |
| **Undo/Redo snapshots** | SnapshotManager with 50 in-memory snapshots, per-turn grouping |
| **Git worktree** | `pistachio chat -w [name]` for isolated feature work |
| **Test failure injection** | Auto-capture test output + inject into next LLM turn |
| **Memory tools** | `memory_read`/`memory_write` for persistent agent memory |
| **Status bar** | Sticky bar with model, provider, context%, autoApprove indicator |
| **CookingSpinner** | Color-cycling spinner with live metrics (elapsed, tokens, thinking) |
| **Content overwrite threshold** | HITL warning when >50% lines removed |
| **Git checkpoints + /restore** | Auto `git stash create` before destructive commands |
| **Destructive pattern detection** | 19 patterns with severity levels and custom pattern support |
| **530+ test suite** | Comprehensive coverage across 12+ suites |

---

## Recommendations

Priority order for sprint planning:

1. **Agent Configuration System** — Foundation for everything else. Define agent types as data (prompt + permissions + model). Low risk, high leverage.

2. **Sub-Agent Framework** — The single biggest capability gap. Implement `TaskTool` for spawning child `AgentCoreV2` instances with their own tool loops.

3. **Enhanced Plan Mode v2** — Build on top of sub-agents. 5-phase workflow with explore agents, synthetic injection, plan_enter/plan_exit transitions.

4. **SQLite Session Persistence** — Replace JSON export/import with structured storage. Enables sub-agent parent linking, session search, crash recovery.

5. **Tree-sitter Bash Safety** — Upgrade from regex patterns to syntactic parsing. Pistachio already has Tree-sitter WASM infrastructure.

6. **Server Mode** — Extract core into a server module with REST + SSE API. The CLI becomes a thin client. Enables desktop UI and SDK later.

See `SPRINT_PLAN_S44_S52.md` for the detailed sprint breakdown.
