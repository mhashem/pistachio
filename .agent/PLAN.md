# Pistachio — Living Roadmap

Updated at the end of every sprint to reflect reality, not aspirations.

**Current version:** `0.2.14` · **Patch increments each sprint**

---

## Phase 1: Foundation ✅ DONE

- [x] LLM-agnostic `LLMProvider` — `GeminiProvider`, `OpenAIProvider`, `ClaudeProvider`, `MockProvider`
- [x] Persistent config (`conf`) — API keys, model, provider, TLS, proxy
- [x] File-only logging (`winston`) → `.agent/logs/debug.log` (5 MB / 5 files)
- [x] Global error boundary — `isAuthError` + `displayError`; auth vs general display
- [x] Unit tests (`vitest`) — 35 tests / 6 suites

## Phase 2: UX/UI ✅ DONE

- [x] Real-time streaming + blocking mode
- [x] Markdown + syntax highlighting in terminal
- [x] Gradient ASCII banner
- [x] `GlobalSpinner` singleton — no concurrent ora TTY conflicts
- [x] `❯ ` readline prompt with 100-entry history
- [x] Multi-line input (`\` continuation)
- [x] `✦ Pistachio` header + `Worked for Xs` timing
- [x] `/clear`, `/help`, `/history`, `/settings`, `/export` commands
- [x] Polished error boundaries
- [x] Dotenv quiet mode + session header

## Phase 3: Context & Skills ✅ DONE

- [x] `js-tiktoken` token counting; atomic group sliding-window pruning
- [x] Workspace file-tree indexing (`.gitignore` respected)
- [x] Dynamic system prompt injection
- [x] Skill parsing (`SKILLS.md` → `Skill[]`)
- [x] **Repo Map Indexer** — Tree-sitter/Regex structural indexing

## Phase 4: Safety & Security ✅ DONE

- [x] HITL via direct `rl.once('line')` — no two-readline stdin conflict
- [x] Path sandboxing + blocked internal paths (`.agent/logs/`, `.agent/sessions/`)
- [x] `MAX_TOOL_ITERATIONS = 10` anti-loop guard
- [x] `assistant(tool_calls)` message ordering fix (OpenAI/Gemini/Claude)

## Phase 5: Distribution & Polish ✅ DONE

- [x] First-run onboarding wizard
- [x] `/settings` in-chat command
- [x] `web_fetch` tool
- [x] `ClaudeProvider`

## Phase 6: Power Features ✅ DONE (Sprint 3)

- [x] `@file` mention expansion
- [x] Multi-line input
- [x] `/export` — session save to `.agent/sessions/`

---

## 📝 Sprint History

### Sprint 1 — Production CLI Overhaul

`readline` prompt, `GlobalSpinner`, iterative loop, error handling, SIGINT, logger file-only, dotenv quiet.

### Sprint 2 — Phase 5 Features

`/settings`, onboarding wizard, `web_fetch`, `ClaudeProvider`, 35 tests.

### Hotfix 1 — tool_calls ordering (v0.2.7)

`assistant(tool_calls)` message persistence; OpenAI/Gemini wire format; atomic TokenManager pruning.

### Hotfix 2 — infinite hang + readline crash (v0.2.8)

`.agent/logs/` blocked; `MAX_TOOL_ITERATIONS`; inquirer HITL replaced with direct readline.

### Sprint 3 — v0.1.0

Multi-line input (`\` continuation), `@file` expansion, `/export`, `.agent/sessions/` blocked.

### Sprint 4 — v0.1.1

Tool output truncation (`MAX_TOOL_OUTPUT`), `@url` mentions, session resume (`/resume` + JSON sidecar),
`AgentCore.loadHistory()`, full doc sync.

---

## 📝 Sprint 4 — Done ✅

| # | Item                                                   | Status |
|---|--------------------------------------------------------|--------|
| 1 | Tool output truncation (`MAX_TOOL_OUTPUT = 20k`)       | ✅      |
| 2 | `@url` mention — inline fetched web content            | ✅      |
| 3 | Session resume (`/resume`) + JSON sidecar in `/export` | ✅      |
| 4 | `AgentCore.loadHistory()` method                       | ✅      |
| 5 | FEATURES.md + PLAN.md fully synced                     | ✅      |

### Sprint 5 — v0.1.2

TDD raw-mode input: `LineEditor` (31 tests), `collectInput` via `setRawMode`, Shift+Enter, Delete (BUG-010) +
right-arrow (BUG-011) fixed, single-keypress HITL.

---

## 📝 Sprint 5 — Done ✅

| # | Item                                                 | Status |
|---|------------------------------------------------------|--------|
| 1 | `LineEditor` pure buffer class (31 unit tests, TDD)  | ✅      |
| 2 | Raw-mode `collectInput` — fixes Delete + right-arrow | ✅      |
| 3 | Shift+Enter multi-line input                         | ✅      |
| 4 | Single-keypress HITL confirmation                    | ✅      |
| 5 | Remove readline interface dependency                 | ✅      |

### Sprint 6 — v0.1.3

Slash-command menu: type `/` on empty line → inline command picker (claude-code / gemini-cli style). `slash-commands.ts`
extracted (19 tests). `↑↓` navigate, `Enter`/`Tab` select, `Esc` dismiss.

---

## 📝 Sprint 6 — Done ✅

| # | Item                                                                           | Status |
|---|--------------------------------------------------------------------------------|--------|
| 1 | `slash-commands.ts` — registry + `filterSlashCommands` + `shouldShowSlashMenu` | ✅      |
| 2 | 19 unit tests for slash-commands (TDD)                                         | ✅      |
| 3 | Menu state + rendering in `collectInput`                                       | ✅      |
| 4 | `↑↓` navigate · `Enter`/`Tab` select · `Esc`/`Ctrl+C` dismiss                  | ✅      |

### Sprint 7 — v0.1.4

7 new actuation tools: `search_files`, `find_files`, `patch_file`, `get_file_info`, `create_directory`, `move_file`,
`delete_file`. 31 new tests. 118 total green.

---

## 📝 Sprint 7 — Done ✅

| # | Item                                             | Status |
|---|--------------------------------------------------|--------|
| 1 | `search_files` — regex grep, .gitignore-aware    | ✅      |
| 2 | `find_files` — glob discovery                    | ✅      |
| 3 | `patch_file` — surgical exact find/replace       | ✅      |
| 4 | `get_file_info` — stat + line count              | ✅      |
| 5 | `create_directory` / `move_file` / `delete_file` | ✅      |
| 6 | TDD: 31 new tests                                | ✅      |

## 📝 Sprint 8 — Paused (Won't implement at current time)

| # | Item                                                                 | Priority | Status |
|---|----------------------------------------------------------------------|----------|--------|
| 1 | **Bun Migration** — Transition to Bun runtime & tooling              | High     | ⏸️ Paused |
| 2 | **Session Management** — Persistent history, resume, and forking     | High     | ⏸️ Paused |
| 3 | **Repo Map Indexer** — Tree-sitter structural indexing (Aider style) | High     | ✅ DONE |
| 4 | Plugin system — load custom tools from `.agent/tools/`               | Medium   | ⏸️ Paused |

## 📝 Sprint 9 — Control Flow: Hooks System ✅ DONE

| # | Item                                                                 | Priority | Status |
|---|----------------------------------------------------------------------|----------|--------|
| 1 | **Hook Runner** — Secure executor for shell commands at lifecycles   | High     | ✅      |
| 2 | **Lifecycle Events** — PreToolUse, PostToolUse, PreBash, PostBash    | High     | ✅      |
| 3 | **State Passing** — Pass tool execution context via stdin to hooks   | High     | ✅      |
| 4 | **Execution Blocking** — Respect hook exit codes to block execution  | High     | ✅      |

## 📝 Sprint 10 — Undo/Redo Snapshots ✅ DONE

| # | Item                                                                 | Priority | Status |
|---|----------------------------------------------------------------------|----------|--------|
| 1 | **SnapshotManager** — Capture file state before destructive tools    | High     | ✅      |
| 2 | **Undo** — `/undo` reverts last turn's file changes                  | High     | ✅      |
| 3 | **Redo** — `/redo` re-applies undone file changes                    | High     | ✅      |
| 4 | **Adapter integration** — Snapshot capture wired into `adaptTool()`  | High     | ✅      |

## 📝 Sprint 11 — UI Tools & Collapsible Thinking ✅ DONE

| # | Item                                                                                    | Priority | Status |
|---|-----------------------------------------------------------------------------------------|----------|--------|
| 1 | **`diff_files` tool** — unified diff between two files or file vs content string        | Medium   | ✅      |
| 2 | **`edit_file` tool** — multi-hunk atomic edits; fail-fast; snapshot-integrated         | High     | ✅      |
| 3 | **Collapsible Thinking** — `onReasoning` callback, live `ThoughtBlock`, T key toggle   | High     | ✅      |

## 📝 Sprint 12 — UI Revamp: Pro Code Agent Style ✅ DONE

| # | Item                                                                                          | Priority | Status |
|---|-----------------------------------------------------------------------------------------------|----------|--------|
| 1 | **`theme.ts`** — Centralized color tokens and icon set                                       | High     | ✅      |
| 2 | **Compact header** — Replace 8-line ASCII art banner with single-line branded header          | High     | ✅      |
| 3 | **Bordered input** — Rounded border around input area; remove standalone separator            | High     | ✅      |
| 4 | **Tool status redesign** — `✔  tool_name   path` 2-column format; spinner on same line       | High     | ✅      |
| 5 | **Agent prefix** — `✦ Pistachio` red → `◆ pistachio` cyan; fix markdown colors               | High     | ✅      |
| 6 | **Bordered HITL dialog** — Yellow rounded box with tool name + action on separate lines       | Medium   | ✅      |
| 7 | **Bordered error display** — Red rounded box replacing plain text error lines                 | Medium   | ✅      |
| 8 | **ThoughtBlock palette** — Swap magenta → cyan                                               | Medium   | ✅      |
| 9 | **Remove `gradient-string` + `figlet` deps** — No longer needed after Banner rewrite         | Low      | ✅      |

## 📝 Sprint 13 — Advanced Memory & Compaction ✅ DONE

| # | Item                                                                 | Priority | Status |
|---|----------------------------------------------------------------------|----------|--------|
| 1 | **Auto-Compaction** — LLM summarizes history when context ≥ 90%      | High     | ✅      |
| 2 | **Manual Compaction** — `/compact` command                           | High     | ✅      |
| 3 | **Context indicator** — Bar + % shown when usage ≥ 70%              | Medium   | ✅      |

## 📝 Sprint 14 — MCP (Model Context Protocol) Integration ✅ DONE

| # | Item                                                                 | Priority | Status |
|---|----------------------------------------------------------------------|----------|--------|
| 1 | **MCP Client** — `stdio` transport, JSON-RPC 2.0, full handshake    | High     | ✅      |
| 2 | **Dynamic Tool Registration** — MCP tools → Pistachio `Tool[]`      | High     | ✅      |
| 3 | **Config Management** — `.mcp.json` auto-loaded at startup          | High     | ✅      |

## 📝 Sprint 15 — UI Richness: Tool Blocks, DiffViewer, StatusBar, TaskTracker, HITL ✅ DONE

| # | Item                                                                                          | Priority | Status |
|---|-----------------------------------------------------------------------------------------------|----------|--------|
| 1 | **`toolHelpers.ts`** — Extract `getArgSummary` + `getToolLabel` to shared module             | High     | ✅      |
| 2 | **`<StatusDot>`** — Colored `●` indicator for tool blocks and agent messages                 | High     | ✅      |
| 3 | **`<DiffViewer>`** — Unified diff renderer: line numbers, red/green bg, green left border    | High     | ✅      |
| 4 | **`<ToolCallBlock>`** — `● tool(arg) └ output` block; shows DiffViewer for diffs            | High     | ✅      |
| 5 | **`<TaskTracker>`** — Live ■/✓/✘ checklist of current-turn tools; ctrl+t toggle             | Medium   | ✅      |
| 6 | **`<StatusBar>`** — Sticky bar: model · provider · X% ctx · keyboard hints                  | High     | ✅      |
| 7 | **HITL enhancement** — 3-option picker (Yes/Yes all/No), arrow nav, session auto-approve     | Medium   | ✅      |
| 8 | **Tool output capture** — `wrapWithToolStatus` passes result to `onEnd`; shown in blocks     | High     | ✅      |
| 9 | **`modelName` prop** — Pass resolved model name from `cli.ts` → `App` → `StatusBar`         | Medium   | ✅      |

## 📝 Sprint 16 — Extension Layer: Custom Commands & Plugins

| # | Item                                                                 | Priority | Status |
|---|----------------------------------------------------------------------|----------|--------|
| 1 | **Custom Slash Commands** — Parse `.agent/commands/*.md` files       | High     |        |
| 2 | **Autocomplete Integration** — Expose commands in `/` menu           | High     |        |
| 3 | **Plugin Bundling** — Shareable directories of skills/hooks/commands | Medium   |        |

---

## 📊 Competitive Analysis — CLI Code Agents (February 2026)

*Research conducted 2026-02-21. Sources: opencode.ai, code.claude.ai, github.com/google-gemini/gemini-cli,
tembo.io/blog/coding-cli-tools-comparison, cefboud.com (OpenCode internals), augmentcode.com (11 prompting techniques).*

### Agents Surveyed

| Agent | Author | Runtime | Model Agnostic | Key Differentiator |
|---|---|---|---|---|
| **Claude Code** | Anthropic | Bun/TS+React+Ink | ✗ (Claude only) | Thinnest wrapper; deepest Claude integration; plan mode; auto-memory |
| **OpenCode** | SST team | Go TUI + Bun HTTP | ✓ (75+ via models.dev) | LSP feedback loop; multi-session; client/server split |
| **Gemini CLI** | Google | Node/TS | Partial (Gemini family) | Hooks system; GEMINI.md; plan-before-execute mode |
| **Aider** | Paul Gauthier | Python | ✓ | Git-native; repo-map (tree-sitter); architect+editor model split |
| **Goose** | Block | Rust | ✓ | Apache 2.0; MCP-native; full workflow orchestration |
| **Codex** | OpenAI | TS | Partial (OpenAI) | Deterministic multi-step; repo understanding; integrated test runner |
| **Amp** | Sourcegraph | TS | ✓ | Composable sub-agents (Oracle, Librarian, Painter); no markup on API |
| **Continue** | Continue | TS | ✓ | Open-source IDE extension framework; 20k+ stars |
| **Crush** | Charmbracelet | Go | ✓ | TUI polish; free |

---

### How a Real CLI Code Agent Works — Unified Pattern

After analyzing all agents above, every production-grade CLI code agent shares the same core loop and
behavioral contract, regardless of implementation language or UI framework.

#### The Universal Agentic Loop

```
USER PROMPT
    │
    ▼
[1] GATHER CONTEXT
    │  read relevant files, search for patterns
    │  check git state (branch, status, log)
    │  understand existing conventions
    │
    ▼
[2] PLAN
    │  state the plan to the user BEFORE writing code
    │  break complex tasks into discrete steps
    │  confirm scope with user for destructive changes
    │
    ▼
[3] IMPLEMENT
    │  narrate each tool call in one sentence before making it
    │  prefer surgical edits over full rewrites
    │  read a file before writing to it
    │  never assume library availability — check package.json
    │
    ▼
[4] VERIFY
    │  run type checker (tsc, mypy)
    │  run test suite (npm test, pytest)
    │  read failure output and fix
    │  repeat until all checks pass
    │
    ▼
RESPOND — summarize what was done, what was verified, any caveats
```

Claude Code documentation states this explicitly:
> "When given a task, it works through three phases: **gather context**, **take action**, and
> **verify results**. These phases blend together."

OpenCode's internals (per deep-dive analysis):
> "After file edits, the system immediately queries LSP servers for diagnostics and returns results
> to the LLM. If a variable is undefined or a syntax error exists, the model sees it in the same
> loop and can correct course."

#### What the System Prompt Must Encode

From Augment Code's "11 Prompting Techniques" and analysis of Claude Code's extracted system prompts
(github.com/Piebald-AI/claude-code-system-prompts):

1. **Role framing** — "You are a coding agent, not a chatbot. You use tools to act."
2. **Explore mandate** — "NEVER guess file contents. Read the file first. Always."
3. **Read-before-write** — "Never write to a file without reading it. Never assume its current state."
4. **Tool selection guide** — When to use `search_files` vs `find_files` vs `read_file`, and when NOT to use `write_file`.
5. **Narration contract** — "Before each tool call, write ONE sentence explaining what you will do and why."
6. **Verification mandate** — "After ANY code change, run the type checker and test suite. Fix failures before stopping."
7. **Dependency check** — "Never assume a library is installed. Check package.json / requirements.txt."
8. **Convention mirroring** — "Before adding code, read existing files in the same area to understand the style."
9. **Task-type workflows** — Different instructions for: design, bug fix, refactor, new feature, explain.
10. **Git awareness** — Read git state at the start of every session. Use it to understand current context.
11. **Clarification protocol** — "If a request is ambiguous, ask ONE clarifying question before starting."

#### The `onStepFinish` Routing Bug

In `agent.ts`, intermediate text from multi-step tool-use turns is routed to `onThought`:
```typescript
onStepFinish: ({ text }) => {
  if (text && this.onThought) {
    this.onThought(text); // ← wrong: hides narration in collapsed ThoughtBlock
  }
}
```
The `fullStream` async iterator ALSO yields these text chunks as `text-delta` parts — so they already
appear in the live streaming area. Routing them to `onThought` creates a duplicate that is then
collapsed and hidden. The narration the user needs to see ("I'll read auth.ts to understand sessions")
ends up invisible.

**Fix**: Remove the `onThought` callback from `onStepFinish`. The full stream already handles intermediate
text visibility. `onThought` should only be used for true reasoning/thinking tokens (via `onReasoning`).

#### The 4-Line Prompt Problem

Pistachio's current behavioral instruction set:
```
1. Be concise and direct.        ← actively suppresses agentic narration
2. Use the provided tools.       ← no guidance on WHICH tool or WHEN
3. Verify assumptions by reading. ← vague, not enforced
4. Break complex tasks down.     ← no structure for HOW
```

This is why the agent jumps to text answers instead of exploring first. The model defaults to its
training behavior (answer from weights) because the prompt gives no instruction to do otherwise.

Claude Code's actual system prompt (extracted, per Piebald-AI repo) includes:
- "VERY IMPORTANT: When you have completed a task, you MUST run the lint and typecheck commands"
- "Use the TodoWrite tool to plan the task if required"
- "When making changes to files, first understand the file's code conventions"
- "NEVER assume that a given library is available, even if it is well known"
- Separate sub-agents with dedicated system prompts for exploration vs implementation

#### What OpenCode Does That Pistachio Doesn't

1. **LSP integration** — after every file edit, reads diagnostics from the language server and feeds them back into context automatically.
2. **Sub-agents** — a `plan` agent cannot call `edit` or `bash`; a `build` agent has full access. Specialized prompts per agent type.
3. **Git snapshots before bash** — before any destructive shell command, a git snapshot is taken. Rollback is automatic.
4. **Session-level auto-summarization at 90% context** — matches our Sprint 13 implementation.
5. **Provider-specific system prompts** — the Gemini prompt differs from the Claude prompt; each is tuned to that model's behavior.

#### What Gemini CLI Does That Pistachio Doesn't

1. **Plan mode** — `Shift+Tab` enters a mode where the agent only reads (no writes) and produces a plan for approval.
2. **GEMINI.md** — project-specific persistent context, same role as CLAUDE.md. Pistachio has `.agent/PROJECT.md` but it's not automatically written back by the agent.
3. **Extension lifecycle hooks** — 12 lifecycle events for customization (Pistachio has PreToolUse/PostToolUse/PreBash/PostBash/SessionStart — good parity).
4. **Sub-agent framework** — isolated agents for search, build, review.

#### What Aider Does Exceptionally Well

1. **Repo Map** — tree-sitter structural index of the entire codebase fed into every request. Pistachio has this (Sprint 3) but the PromptBuilder doesn't weight it strongly enough.
2. **Architect+Editor split** — a strong model (architect) plans the change; a weaker, cheaper model (editor) makes the mechanical edits. Reduces cost dramatically.
3. **Git-native workflow** — every change is automatically committed with a sensible message. Users can `git diff` and `git reset` naturally.
4. **Test-driven loop** — the agent is explicitly instructed to run the test suite and iterate until green.

---

## 📝 Sprint 17 — Agentic Brain Rewrite

**Problem statement:** The agent has world-class tooling and UI but a 4-line system prompt that
suppresses agentic behavior. Every real CLI code agent encodes detailed behavioral contracts in its
system prompt. This sprint rewrites the brain.

**Expected impact:** After this sprint, the agent should:
- Explore the workspace before answering any design question
- State a plan before writing any code
- Narrate each step visibly to the user
- Automatically run tests/linter after code changes
- Use `git` context to understand the current state of the project
- Ask for clarification when requests are ambiguous

| # | Item                                                                                        | Priority | Status |
|---|------------------------------------------------------------------------------------------- |----------|--------|
| 1 | **`PromptBuilder` rewrite** — Full agentic system prompt: loop, tool guide, verification   | Critical | ✅      |
| 2 | **Git context injection** — `git status`, `git branch`, `git log -5` into every session   | High     | ✅      |
| 3 | **Fix `onStepFinish` routing** — Remove `onThought` from step text; stop hiding narration | High     | ✅      |
| 4 | **`AGENT_PERSONA.md` cleanup** — Replace product description with behavioral contract     | Medium   | ✅      |
| 5 | **Tests** — Verify system prompt contains mandatory sections; git context test             | High     | ✅      |

### Sprint 17 — Implementation Spec

#### Item 1: `PromptBuilder` full rewrite (`src/core/prompt-builder.ts`)

The new system prompt has six sections, assembled in order:

**Section A — Identity & Role**
Establishes the agent is a coding agent (not a chatbot), defines its operating mode, and names the
workspace. Replaces the generic "You are an AI Code Agent."

**Section B — The Agentic Loop (mandatory behavior)**
Explicitly encodes the Explore → Plan → Implement → Verify loop. Uses imperative language
("You MUST", "NEVER", "ALWAYS") to override the model's default chat-assistant behavior.

**Section C — Tool Selection Guide**
Maps task types to the correct tool:
- Finding code: `search_files` first, then `read_file` once path is known
- Editing: `edit_file` for multi-hunk changes, `patch_file` for single replacements
- Creating new files: `write_file` ONLY for new files
- Shell: `run_shell_command` for tests, linters, builds, git commands
- Web: `web_fetch` for external docs or error lookups

**Section D — Verification Mandate**
After any code change: (1) run the type checker, (2) run the test suite, (3) read failure output,
(4) fix failures, (5) repeat. This section uses the same imperative language as Claude Code's extracted
prompt: "VERY IMPORTANT: you MUST run the lint and typecheck commands."

**Section E — Task-Type Workflows**
Per-task behavioral instructions:
- **Design/Architecture**: explore → propose → confirm → implement
- **Bug fix**: reproduce → find → read → minimal fix → verify
- **New feature**: check what exists → plan → implement → test
- **Refactor**: map all affected files → plan → apply atomically → verify
- **Explain**: read the actual code → explain from source, not from training weights

**Section F — Git Context** (dynamic, injected by ContextManager)
The current git state is formatted and injected:
```
### Git Context
Branch: main
Status: 2 modified files (src/auth.ts, src/user.ts)
Recent commits:
  abc1234 Fix: handle expired token refresh
  def5678 Add: OAuth provider integration
```

#### Item 2: Git context injection (`src/core/context-manager.ts`)

New method `loadGitContext(workspaceRoot)` runs three non-fatal shell commands:
- `git rev-parse --abbrev-ref HEAD` → current branch
- `git status --short` → changed files
- `git log --oneline -5` → recent history

Returns formatted string injected into `projectContext.gitContext`. Falls back gracefully if not a
git repo.

#### Item 3: Fix `onStepFinish` routing (`src/core/agent.ts`)

**Remove** the `onThought` callback from `onStepFinish`. The `fullStream` iterator already yields
intermediate text as `text-delta` parts, so removing the `onStepFinish` handler eliminates the
duplicate that gets hidden as a collapsed thought.

`onThought` is repurposed to fire only for genuine reasoning tokens (already handled via `onReasoning`).
The `onThought` callback itself can be removed from the public API if no longer needed.

#### Item 4: `AGENT_PERSONA.md` cleanup

Replace with a short behavioral contract that supplements the system prompt rather than duplicating
or contradicting it. Remove stale references to "Phase 5" and hexagonal architecture.

#### Files touched

| File | Change |
|------|--------|
| `src/core/prompt-builder.ts` | Complete rewrite — 6-section agentic system prompt |
| `src/core/context-manager.ts` | Add `loadGitContext()`; pass git context to projectContext |
| `src/types/agent.ts` | Add `gitContext?: string` to `ProjectContext` |
| `src/core/agent.ts` | Remove `onThought` from `onStepFinish`; remove `onThought` callback |
| `src/ui/App.tsx` | Remove `onThought` wire-up (no longer emitted) |
| `.agent/AGENT_PERSONA.md` | Rewrite as concise behavioral contract |
| `src/core/__tests__/prompt-builder.test.ts` | NEW — verify all mandatory prompt sections present |
| `src/core/__tests__/context-manager.test.ts` | NEW — verify git context injection |

---

## 📋 Backlog — UI Revamp & New Tools

Detailed specifications for six planned improvements. Each section covers motivation, current state, implementation design, files touched, and test strategy.

---

### Backlog Item 1 — Section Coloring & Theme System

**Motivation**

The UI currently mixes hardcoded `chalk` calls across `App.tsx`, `Banner.tsx`, `SessionHeader.tsx`, and helpers. There is no consistent visual language: user prompts get `chalk.green.bold('')` (the icon is an empty string), assistant responses get `chalk.red.bold('✦ Pistachio')`, tool calls use `chalk.dim(...)` — but all other structural elements (separators, loaded-file indicators, timing lines, error boxes) use whatever was convenient at the time. Adding a theme means one change affects all renders.

**Current state**

- `chalk.*` calls are scattered across `App.tsx` (>15 distinct call sites), `Banner.tsx`, `SessionHeader.tsx`
- No `theme.ts` abstraction exists
- Colors are not user-configurable

**Design**

Create `src/ui/theme.ts` exporting a `Theme` interface and a `defaultTheme` object:

```typescript
// src/ui/theme.ts
export interface Theme {
  userLabel:    chalk.Chalk;   // "You" / separator header
  userText:     chalk.Chalk;   // user message body
  separator:    chalk.Chalk;   // ─── divider line
  assistantLabel: chalk.Chalk; // "✦ Pistachio" header
  assistantText:  chalk.Chalk; // assistant response body
  toolSuccess:  chalk.Chalk;   // ✓ tool completed
  toolRunning:  chalk.Chalk;   // ⠋ tool in progress
  toolError:    chalk.Chalk;   // ✗ tool failed
  thinkingLabel: chalk.Chalk;  // "Thinking..." prefix
  thinkingText:  chalk.Chalk;  // reasoning body (dimmed)
  errorLabel:   chalk.Chalk;   // ✗ error header
  errorText:    chalk.Chalk;   // error message body
  dimText:      chalk.Chalk;   // timestamps, hints, dim info
  loaded:       chalk.Chalk;   // "↳ loaded:" file indicator
}

export const defaultTheme: Theme = {
  userLabel:       chalk.green.bold,
  userText:        chalk.white,
  separator:       chalk.dim,
  assistantLabel:  chalk.red.bold,
  assistantText:   chalk.white,
  toolSuccess:     chalk.green,
  toolRunning:     chalk.yellow,
  toolError:       chalk.red,
  thinkingLabel:   chalk.magenta.dim,
  thinkingText:    chalk.magenta.dim,
  errorLabel:      chalk.red.bold,
  errorText:       chalk.red,
  dimText:         chalk.dim,
  loaded:          chalk.cyan.dim,
};
```

App.tsx imports `defaultTheme` and replaces all inline chalk calls. The theme is passed as a prop or imported as a singleton. Future sprints can add theme selection via `/settings`.

**Files touched**

| File | Change |
|------|--------|
| `src/ui/theme.ts` | NEW — Theme interface + defaultTheme |
| `src/ui/App.tsx` | Replace ~15 inline chalk calls with `theme.*` |
| `src/ui/Banner.tsx` | Replace chalk calls |
| `src/ui/SessionHeader.tsx` | Replace chalk calls |
| `src/ui/helpers.ts` | `formatErrorMessage` chalk → theme |

**Tests**

- Unit: `theme.ts` exports valid chalk instances for all keys
- Visual regression: snapshot tests of Static item rendering with theme applied

**Priority:** Medium — cosmetic but foundational for theming future

---

### Backlog Item 2 — Extended Thinking / Reasoning Display ✅ DONE

**Motivation**

Claude 3.7+ and Gemini 2.0+ expose reasoning/thinking tokens that show the model's internal chain-of-thought. These are distinct from the final response. Currently, `AgentCoreV2.onThought` is called in `onStepFinish({ text })` — which fires for *intermediate step text* (text before a tool call within a multi-step turn), not for actual reasoning tokens. Extended thinking tokens are never surfaced.

**Current state**

- `agent.onThought?: (text: string) => void` exists in `AgentCoreV2`
- AI SDK v6 `streamText()` exposes `result.reasoningStream` (async iterable of reasoning text chunks) for providers that support it
- AI SDK v6 `generateText()` returns `result.reasoning` (full reasoning text) similarly
- App.tsx renders thought items as dimmed text in static items — but only for mid-step text, never reasoning

**Design**

**Agent changes (`src/core/agent.ts`):**

Add a second callback `onReasoning` and wire it to the AI SDK reasoning stream:

```typescript
export class AgentCoreV2 {
  public onThought?: (text: string) => void;
  public onReasoning?: (chunk: string) => void;  // NEW

  async *streamChat(userInput: string): AsyncIterable<string> {
    const result = streamText({ ... });

    // Concurrently consume reasoning stream
    (async () => {
      for await (const chunk of result.reasoningStream) {
        this.onReasoning?.(chunk);
      }
    })().catch(() => {});  // fire-and-forget, model may not support it

    for await (const chunk of result.textStream) {
      yield chunk;
    }
    // ...
  }
}
```

For `generateText()` (blocking mode): `result.reasoning` contains the full reasoning string. Fire `onReasoning(result.reasoning)` before returning `result.text`.

**App.tsx changes:**

Wire `agent.onReasoning` in a `useEffect`, accumulate reasoning chunks, display in a `<ThoughtBlock>` component:

```typescript
useEffect(() => {
  agent.onReasoning = (chunk: string) => {
    dispatch({ type: 'APPEND_REASONING', chunk });
  };
}, [agent]);
```

New action `APPEND_REASONING` + `reasoningText` in state — rendered live as a dim magenta streaming block above the main response.

**UI appearance:**

```
  ◆ Thinking  ▸ (3.2k tokens)                   ← collapsed header
                                                  ← or when expanded:
  ╭─ Thinking ──────────────────────────────────╮
  │ The user wants to refactor the auth module. │
  │ I should first read the existing code...    │
  ╰─────────────────────────────────────────────╯
```

**Files touched**

| File | Change |
|------|--------|
| `src/core/agent.ts` | Add `onReasoning` callback, wire `reasoningStream`/`result.reasoning` |
| `src/ui/App.tsx` | Wire `onReasoning`, new `APPEND_REASONING` action, render ThoughtBlock |
| `src/ui/ThoughtBlock.tsx` | NEW — collapsible reasoning display component |

**Tests**

- Unit: `onReasoning` is called when AI SDK yields reasoning chunks (mock model)
- Unit: reasoning does not appear in final `getMessages()` (not part of conversation history)

**Priority:** High — key differentiator vs standard chat UIs

---

### Backlog Item 3 — Collapsible Thinking Sections

**Motivation**

Extended reasoning from Claude 3.7 can be thousands of tokens long. Showing it all inline makes the terminal output unreadably verbose. The thinking section should be collapsed by default (showing only a summary header) and expand on user interaction. This requires thought items to live outside the immutable `<Static>` list.

**Current state**

- Thought items are added to `staticItems` via `setStaticItems` — `<Static>` in Ink renders items exactly once and never re-renders them, so collapsed/expanded toggle is impossible for items in `<Static>`
- There is no `isExpanded` state per thought

**Design**

**Separate thoughts from static items:**

Thoughts must be stored in a separate mutable state array, rendered in the *live* area (outside `<Static>`), so they can toggle:

```typescript
interface ThoughtItem {
  id: string;
  text: string;
  tokenCount?: number;
  isExpanded: boolean;
}

// In AppState:
thoughts: ThoughtItem[];
```

New actions: `ADD_THOUGHT`, `TOGGLE_THOUGHT`

**Rendering:**

```tsx
{/* Live thought blocks — sit above the spinner, below static items */}
{state.thoughts.map((t) => (
  <ThoughtBlock
    key={t.id}
    text={t.text}
    tokenCount={t.tokenCount}
    isExpanded={t.isExpanded}
    onToggle={() => dispatch({ type: 'TOGGLE_THOUGHT', id: t.id })}
  />
))}
```

**ThoughtBlock component:**

```tsx
// Collapsed:   ◆ Thinking  ▸  (1.2k tokens)  [press T to expand]
// Expanded:
//   ╭─ Thinking ─────────────────────╮
//   │ ... full reasoning text ...    │
//   ╰────────────────────────────────╯
```

Toggle key: `T` (or `Ctrl+T`) via `useInput` — only active when there are thoughts in the current turn.

**Persistence:** When a new turn starts, thoughts from the previous turn are pushed into `staticItems` in their final collapsed/expanded state (frozen), clearing `state.thoughts` for the new turn.

**Files touched**

| File | Change |
|------|--------|
| `src/ui/App.tsx` | New `thoughts` state, `ADD_THOUGHT`/`TOGGLE_THOUGHT` actions, `T` key handler, freeze-to-static on new turn |
| `src/ui/ThoughtBlock.tsx` | NEW — collapsed/expanded rendering with Box borders |

**Tests**

- Unit: `TOGGLE_THOUGHT` flips `isExpanded`
- Unit: thoughts freeze to staticItems on `START_RUN`
- Component: ThoughtBlock renders correct collapsed/expanded markup

**Priority:** Medium — depends on Backlog Item 2 (thinking display) being done first

---

### Backlog Item 4 — Always-Stream (Streaming in Blocking Mode)

**Motivation**

When `LLM_RESPONSE=blocking`, the app calls `agent.chat()` which uses `generateText()`. The user sees nothing until the full response arrives — no progress indicator, no partial text, just a spinner. For long responses (with tool use, multi-step reasoning), this means 10–30 seconds of silence. Streaming always shows progress.

The `blocking` mode was originally intended to ensure full markdown rendering (so the terminal doesn't show raw markdown fragments mid-stream). But that can be solved without sacrificing streaming: always stream chunks live, then re-render the full response as formatted markdown when the stream ends.

**Current state**

```typescript
// App.tsx
const isStreaming = process.env.LLM_RESPONSE !== 'blocking';

if (isStreaming) {
  const stream = agent.streamChat(expandedInput);
  for await (const chunk of stream) { ... }
} else {
  fullResponse = await agent.chat(expandedInput);
}

// Static item rendering:
const renderedContent = isStreaming ? fullResponse : renderMarkdown(fullResponse);
```

**Design**

Remove the `isStreaming` / `agent.chat()` branch entirely. Always use `agent.streamChat()`. Introduce a `RENDER_MODE` concept instead:

- `LLM_RESPONSE=blocking` → after stream completes, replace the live streamed chunks with a fully markdown-rendered static item
- `LLM_RESPONSE=streaming` (default) → keep raw streamed text as-is

```typescript
// New behavior — always stream:
const stream = agent.streamChat(expandedInput);
for await (const chunk of stream) {
  fullResponse += chunk;
  dispatch({ type: 'STREAM_CHUNK', chunk });
}

// On finish: render markdown if blocking mode was set
const renderMarkdown = process.env.LLM_RESPONSE === 'blocking';
const renderedContent = renderMarkdown ? renderMarkdown(fullResponse) : fullResponse;
setStaticItems((prev) => [...prev, { type: 'assistant', content: renderedContent }]);
```

This means:
- **Both modes** show live streaming chunks in the terminal
- **Blocking mode** replaces those chunks with a clean markdown-rendered version when done
- The live chunk display is cleared when `FINISH_RUN` dispatches (chunks are in transient state)

`agent.chat()` remains in `AgentCoreV2` for programmatic use and tests, but App.tsx no longer calls it.

**Files touched**

| File | Change |
|------|--------|
| `src/ui/App.tsx` | Remove `isStreaming` conditional, always call `streamChat()`, post-render markdown on finish if blocking mode |
| `src/core/agent.ts` | No change needed |

**Tests**

- E2E: In blocking mode, streaming chunks appear before final response (mock model with delayed chunks)
- E2E: Final static item in blocking mode contains rendered markdown
- E2E: Final static item in streaming mode contains raw text

**Priority:** High — simple change, high UX impact

---

### Backlog Item 5 — `diff_files` Tool

**Motivation**

The agent currently has no way to compare file versions. It must `read_file` both paths, mentally compute the diff, and describe changes in prose. A `diff_files` tool lets the agent:

- Show the user exactly what changed between two versions of a file
- Compare its proposed edit (as a string) against the current file before applying
- Verify that a `patch_file` was applied correctly

**Design**

```typescript
// src/tools/file-system.ts
export class DiffFilesTool implements Tool {
  name = 'diff_files';
  description =
    'Produce a unified diff between two files or between a file and provided content. ' +
    'Use before applying edits to preview changes, or to compare two file versions.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      path_a: { type: 'string', description: 'First file path (required).' },
      path_b: { type: 'string', description: 'Second file path. Mutually exclusive with content_b.' },
      content_b: { type: 'string', description: 'Content to diff against path_a. Mutually exclusive with path_b.' },
      context_lines: { type: 'number', description: 'Lines of context around each change (default: 3).' },
    },
    required: ['path_a'],
  };

  async execute({ path_a, path_b, content_b, context_lines = 3 }: {
    path_a: string; path_b?: string; content_b?: string; context_lines?: number;
  }): Promise<string> {
    const validatedA = validatePath(path_a);
    const textA = await fs.readFile(validatedA, 'utf-8');
    const textB = path_b
      ? await fs.readFile(validatePath(path_b), 'utf-8')
      : content_b ?? '';

    // Use 'diff' npm package or built-in structuredPatch
    const { createPatch } = await import('diff');
    const patch = createPatch(path_a, textA, textB, '', '', { context: context_lines });
    return patch || '(no differences)';
  }
}
```

**New dependency:** `diff` npm package (lightweight, zero deps, MIT). Already widely used in the Node ecosystem.

**HITL / Snapshot:** `isSafe = true` — read-only, no HITL, no snapshot needed.

**CLI registration** (`src/cli.ts`): add `new DiffFilesTool()` to `allTools[]`.

**Files touched**

| File | Change |
|------|--------|
| `src/tools/file-system.ts` | Add `DiffFilesTool` class |
| `src/cli.ts` | Register `DiffFilesTool` in `allTools` |
| `src/tools/__tests__/file-system.test.ts` | Add tests: diff two files, diff file vs content, identical files |

**Tests (~4)**

1. `diff_files` with two different files → unified diff output
2. `diff_files` with identical files → `(no differences)`
3. `diff_files` with `content_b` string → inline content comparison
4. `diff_files` with path outside workspace → throws access denied

**Priority:** Medium — useful quality-of-life for the agent's edit workflow

---

### Backlog Item 6 — `edit_file` Tool (Multi-Hunk Surgical Editing)

**Motivation**

The existing `patch_file` tool applies a single `old_content → new_content` replacement per call. When the agent needs to make multiple changes to the same file (e.g., rename a variable in 3 places, add an import and modify a function body), it must call `patch_file` N times — N HITL prompts, N snapshot captures, N round-trips. This is wasteful and disruptive.

`edit_file` accepts an array of edits applied in a single atomic operation.

**Design**

```typescript
// src/tools/file-system.ts
export class EditFileTool implements Tool {
  name = 'edit_file';
  description =
    'Apply multiple targeted string replacements to a file in one atomic operation. ' +
    'Each edit replaces an exact old_string with new_string. ' +
    'Edits are applied in order — later edits see the result of earlier ones. ' +
    'Fails with a clear error if any old_string is not found (no partial application).';
  isSafe = false;
  confirmMessage = (args: any) =>
    `Apply ${args.edits?.length ?? 0} edit(s) to ${args.path}?`;

  parameters = {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Path to the file to edit.' },
      edits: {
        type: 'array',
        description: 'Ordered list of find/replace operations.',
        items: {
          type: 'object',
          properties: {
            old_string: { type: 'string', description: 'Exact text to find (must be unique in file).' },
            new_string: { type: 'string', description: 'Text to replace it with.' },
          },
          required: ['old_string', 'new_string'],
        },
      },
    },
    required: ['path', 'edits'],
  };

  async execute({ path: filePath, edits }: {
    path: string;
    edits: Array<{ old_string: string; new_string: string }>;
  }): Promise<string> {
    const validatedPath = validatePath(filePath);
    let content = await fs.readFile(validatedPath, 'utf-8');

    for (let i = 0; i < edits.length; i++) {
      const { old_string, new_string } = edits[i];
      if (!content.includes(old_string)) {
        throw new Error(
          `Edit ${i + 1}/${edits.length}: old_string not found in ${filePath}.\n` +
          `Expected:\n${old_string.slice(0, 200)}`
        );
      }
      content = content.replace(old_string, new_string);
    }

    await fs.mkdir(path.dirname(validatedPath), { recursive: true });
    await fs.writeFile(validatedPath, content, 'utf-8');
    return `Applied ${edits.length} edit(s) to ${filePath}`;
  }
}
```

**Key design decisions:**

- **Fail-fast, no partial application**: if edit 3 of 5 fails, nothing is written. The file stays unchanged.
- **Sequential application**: edits see the cumulative result of prior edits — allows "rename X then use renamed X" in one call.
- **Unique match required**: if `old_string` appears more than once, use `replace()` (replaces first occurrence). The LLM is expected to provide enough context to make matches unique.
- **Snapshot integration**: `edit_file` is added to `SNAPSHOT_TOOLS` in `ai-sdk-adapter.ts` so undo/redo works.

**Files touched**

| File | Change |
|------|--------|
| `src/tools/file-system.ts` | Add `EditFileTool` class |
| `src/tools/ai-sdk-adapter.ts` | Add `'edit_file'` to `SNAPSHOT_TOOLS` set |
| `src/cli.ts` | Register `EditFileTool` in `allTools` |
| `src/tools/__tests__/file-system.test.ts` | Tests: single edit, multi-edit, fail-fast on missing old_string, no partial write |

**Tests (~6)**

1. Single edit applies correctly
2. Multiple edits applied in order (later edit sees result of earlier)
3. Fails fast if any `old_string` not found — file unchanged
4. Error message identifies which edit (1-indexed) failed
5. Path outside workspace → access denied
6. All edits applied atomically (file not written until all pass)

**Priority:** High — directly reduces HITL friction for multi-location edits; the most impactful new tool

---

## 📝 Sprint 18 — Loop Correctness & Efficiency ✅ DONE

| # | Item                                                                                         | Priority | Status |
|---|----------------------------------------------------------------------------------------------|----------|--------|
| 1 | **`todo_write` + `todo_read` tools** — TodoStore singleton, track multi-step plans in-session | High    | ✅      |
| 2 | **Shell timeout** — `timeout_ms` parameter (default 30 s), structured output parser           | High     | ✅      |
| 3 | **Structured output parser** — `src/tools/output-parser.ts`; ✔/✘ summaries for test/tsc/lint | High    | ✅      |
| 4 | **Remove `patch_file`** — `edit_file` is strictly superior; reduce tool confusion             | High     | ✅      |
| 5 | **Loop detection** — Track tool call signatures per turn; warn on repeat in `onStepFinish`   | High     | ✅      |
| 6 | **maxSteps callback** — `onMaxStepsReached` fires when step budget exhausted; UI warning      | Medium   | ✅      |
| 7 | **Configurable `maxSteps`** — `conf` schema + `AgentOptions.maxSteps`; default 10            | Medium   | ✅      |
| 8 | **Prompt-builder todo guide** — Add `todo_write`/`todo_read` to Tool Selection Guide          | Medium   | ✅      |

**Stats:** 292 tests passing (38 new: 17 output-parser + 21 todo)

---

## 📝 Sprint 19 — Precision Navigation & Persistent Memory ✅ DONE

| # | Item                                                                                         | Priority | Status |
|---|----------------------------------------------------------------------------------------------|----------|--------|
| 1 | **`read_file_window`** — line-range reading with line-number prefix; no token waste on large files | High | ✅ |
| 2 | **`memory_read` + `memory_write`** — persistent `.agent/memory.md` notes across sessions    | High     | ✅      |
| 3 | **Memory auto-loaded** — `context.memory` populated at startup; shown in `## Project Memory` prompt section | High | ✅ |
| 4 | **Fix `patch_file` in SNAPSHOT_TOOLS** — removed stale entry from ai-sdk-adapter.ts         | Low      | ✅      |
| 5 | **Prompt-builder updates** — `read_file_window` and memory tools in Tool Selection Guide; large-file rule | Medium | ✅ |

**Stats:** 306 tests passing (14 new: 6 read_file_window + 9 memory)

---

## 📝 Sprint 30 — Tool UI Revamp: Composable Tool Blocks ✅ DONE

| # | Item                                                                                                     | Priority | Status |
|---|----------------------------------------------------------------------------------------------------------|----------|--------|
| 1 | **Atomic primitives** — `TreeConnector`, `BadgeChip`, `KeyboardHint`, `CollapsibleRegion`, `AgentMessage` | High     | ✅      |
| 2 | **Theme extensions** — `info`/`diffBorder` colors; `treeConnector`/`open`/`inProgress`/`selector` icons   | High     | ✅      |
| 3 | **StatusDot `variant` prop** — success/error/warning/info with backward-compatible `color` prop           | Medium   | ✅      |
| 4 | **Data flow enrichment** — `ToolStatusEntry` extended with `command`/`addedLines`/`removedLines`/`interrupted`; `onEnd` gets `extra` param | High | ✅ |
| 5 | **`getToolCategory()` router** — classifies tools into bash/update/read/generic categories                | High     | ✅      |
| 6 | **`BashBlock`** — Specialized block for `run_shell_command` with tree-indented output                     | High     | ✅      |
| 7 | **`UpdateBlock`** — Specialized block for `edit_file`/`write_file` with inline diff summaries             | High     | ✅      |
| 8 | **`ReadBlock`** — Specialized block for `read_file`/`web_fetch` with summary lines                       | High     | ✅      |
| 9 | **`GenericToolBlock`** — Fallback block for all other tools                                               | Medium   | ✅      |
| 10 | **App.tsx integration** — `renderToolBlock()` router replaces monolithic rendering; `AgentMessage` for assistant messages | High | ✅ |
| 11 | **Existing component updates** — `TaskTracker` uses theme icons; `HitlConfirm` uses `KeyboardHint`      | Low      | ✅      |
| 12 | **Tests** — 5 new test files for new UI components                                                       | High     | ✅      |

## 📝 Sprints 31–40 — Competitive Feature Parity ✅ DONE

| Sprint | Feature | Status |
|--------|---------|--------|
| 31 | **Headless mode** — `-p "prompt"`, pipe stdin, `--output-format json`, auto-approve | ✅ |
| 32 | **Persistent Bash** — `ShellSession` class, cwd preserved between calls | ✅ |
| 33 | **Granular permissions** — `PermissionManager`, allow/deny/ask with glob patterns | ✅ |
| 34 | **Custom slash commands** — `.agent/commands/*.md`, frontmatter, `$ARGUMENTS`, slash menu | ✅ |
| 35 | **Plan mode** — `/plan` toggle, `[PLAN]` status bar indicator, read-only agent prefix | ✅ |
| 36 | **Advanced Grep + WebSearch** — `context_lines`, `output_mode`, `web_search` tool | ✅ |
| 37 | **Instruction hierarchy** — Multi-scope PISTACHIO.md, `@import` with 3-level depth | ✅ |
| 38 | **Session continue** — `-c` flag, resume latest `.agent/sessions/*.json` | ✅ |
| 39 | **Git worktree** — `-w [name]`, isolated worktree, auto-cleanup | ✅ |
| 40 | **Expanded hooks** — 12 events, async support, input modification via JSON stdout | ✅ |

**Stats:** 507 tests passing, 0 regressions

## 📝 Sprint 41 — Output-Aware Loop Detection ✅ DONE

| # | Item | Status |
|---|------|--------|
| 1 | **Output-aware `makeStepHandler()`** — track input AND output signatures; 3+ consecutive identical = loop; different outputs = progress | ✅ |
| 2 | **Raise `maxSteps`** — 10 → 25 default in `agent.ts` + `config.ts` | ✅ |
| 3 | **Fix `finishReason` detection** — also trigger on `tool-calls` + step count ≥ maxSteps | ✅ |
| 4 | **Competitive research** — analyzed OpenCode, Gemini CLI, Claude Code, Aider loop handling | ✅ |
| 5 | **Documentation** — CHANGE_LOG, FEATURES, PLAN, BUGS (BUG-018) | ✅ |

**Research sources:**
- [OpenCode Doom Loop Detection (PR #3445)](https://github.com/sst/opencode/pull/3445)
- [Gemini CLI Loop Detection Service (commit 17477a5)](https://github.com/google-gemini/gemini-cli/commit/17477a5)
- [Gemini CLI Improving Loop Detection (issue #11002)](https://github.com/google-gemini/gemini-cli/issues/11002)
- [Claude Code Loop Detection Request (issue #4277)](https://github.com/anthropics/claude-code/issues/4277)
- [Simon Willison: Designing Agentic Loops](https://simonwillison.net/2025/Sep/30/designing-agentic-loops/)

**Stats:** 507 tests passing, 0 regressions

## 📝 Sprint 42 — Competitive Feature Parity II ✅ DONE

| # | Item | Status |
|---|------|--------|
| 1 | **Inline diffs in HITL** — `HitlConfirm` shows colored unified diff preview for `edit_file`/`write_file` via `DiffViewer` | ✅ |
| 2 | **`/commit` slash command** — Instructs agent to `git_status` → `git_diff` → generate message → `git_commit` | ✅ |
| 3 | **Test-failure context injection** — Failed test output captured in `ToolStatusFns.lastTestFailure`, injected as context prefix into next user turn | ✅ |
| 4 | **`/branch` slash command** — Save/load conversation branch points: `/branch save <name>`, `/branch load <name>`, `/branch list` | ✅ |
| 5 | **Plan mode tool enforcement** — `planModeRef` blocks mutating tools at adapter level; read-only tools pass through | ✅ |
| 6 | **Tests** — 3 new plan mode enforcement tests in `ai-sdk-adapter.test.ts` | ✅ |
| 7 | **Documentation** — CHANGE_LOG, FEATURES, PLAN updated | ✅ |

**Stats:** 510 tests passing, 0 regressions

## 📝 Sprint 43 — Streaming UX Components ✅ DONE

| # | Item | Status |
|---|------|--------|
| 1 | **`<SessionTimer>`** — `* Brewed for Xm Ys` turn separator replacing `◷ Xs` timing | ✅ |
| 2 | **`<UserInputBadge>`** — Inverse-highlighted pill with green dot prefix for user input | ✅ |
| 3 | **`<CookingSpinner>`** — Color-cycling asterisk spinner with live metrics (elapsed, tokens, thinking) | ✅ |
| 4 | **`<StreamingChecklist>`** — Incremental `□/■/✓` task list parsed from streamed markdown | ✅ |
| 5 | **`<FileReadProgress>`** — `● Reading N file(s)…` with live file counter | ✅ |
| 6 | **Token plumbing** — `StreamMeta.inputTokens/outputTokens` → `agent.onTokens` → App state | ✅ |
| 7 | **InputPrompt dimmed** — Visible during execution with dim chevron and cursor | ✅ |
| 8 | **StatusBar updates** — `autoApprove` indicator, `esc to interrupt` hints | ✅ |
| 9 | **Theme expansion** — `spinnerCycle`, `brew/pending/done/arrowUp/arrowDown` icons | ✅ |
| 10 | **Tests** — 20 new tests across 5 test files | ✅ |
| 11 | **Documentation** — CHANGE_LOG, FEATURES, PLAN updated | ✅ |

**Stats:** 530 tests passing, 0 regressions

## 📝 Sprint 43b — Safety & Guardrails ✅ DONE

See CHANGE_LOG.md v0.2.2 for full details.

**Stats:** 566 tests passing, 0 regressions

## 📝 Sprint 44 — Agent Configuration System ✅ DONE

| # | Item | Status |
|---|------|--------|
| 1 | **`AgentProfile` type** — Data-driven agent config: persona, tool rules, maxSteps, canSpawnSubagents | ✅ |
| 2 | **4 built-in profiles** — `build` (default), `plan` (read-only), `explore` (search-only), `general` (broad, no recursion) | ✅ |
| 3 | **`AgentRegistry`** — Register/get/list profiles; load custom `.agent/agents/*.json` | ✅ |
| 4 | **`AgentCoreV2` integration** — Constructor accepts `AgentProfile`; persona + extension injected into system prompt | ✅ |
| 5 | **Profile-based adapter blocking** — `adaptTool()` checks `profileRef` before execution; replaces plan mode `isSafe` check | ✅ |
| 6 | **`/plan` profile swap** — Toggling `/plan` swaps between `BUILD_PROFILE` and `PLAN_PROFILE` | ✅ |
| 7 | **Tests** — 30 new tests (21 agent-profiles + 9 agent-registry) | ✅ |
| 8 | **Gap Analysis** — `.agent/GAP_ANALYSIS_OPENCODE.md` — systematic comparison with OpenCode | ✅ |
| 9 | **Sprint Plan** — `.agent/SPRINT_PLAN_S44_S52.md` — 9-sprint roadmap to v0.2.14 | ✅ |
| 10 | **Documentation** — CHANGE_LOG, FEATURES, PLAN updated | ✅ |

**Stats:** 1215 tests passing (1185 pre-existing + 30 new), 0 regressions

## 📝 Sprint 45 — SQLite Session Persistence ✅ DONE

| # | Item | Status |
|---|------|--------|
| 1 | **`SessionStore` class** — `better-sqlite3`, WAL mode, prepared statements, full CRUD | ✅ |
| 2 | **Session table** — `id`, `title`, `created_at`, `updated_at`, `parent_id` columns | ✅ |
| 3 | **Message persistence** — `appendMessage()` / `getMessages()` with `tool_calls` JSON serialization | ✅ |
| 4 | **Transaction batching** — All messages from one agent turn written atomically | ✅ |
| 5 | **`AgentCoreV2` integration** — `sessionStore` + `sessionId` in `AgentOptions`; auto-persist each turn | ✅ |
| 6 | **Auto-title** — Session title derived from first user message (60-char prefix); set once | ✅ |
| 7 | **`/sessions` command** — Formatted table of persisted sessions (ID, title, message count, updated) | ✅ |
| 8 | **SQLite-first resume** — `pistachio chat -c` tries SQLite before legacy JSON sidecar | ✅ |
| 9 | **`parent_id` column** — Reserved for sub-agent session linking (Sprint 46) | ✅ |
| 10 | **Tests** — 28 new tests in `session-store.test.ts` | ✅ |
| 11 | **Documentation** — CHANGE_LOG, FEATURES, PLAN updated | ✅ |

**Stats:** 1243 tests passing (1215 pre-existing + 28 new), 0 regressions

## 📝 Sprint 46 — Sub-Agent Framework ✅ DONE

| # | Item | Status |
|---|------|--------|
| 1 | **`SubagentTool` rewrite** — Profile-based agent types (`explore`, `general`) via `AgentProfile` integration | ✅ |
| 2 | **Tool filtering per profile** — `explore` gets read-only tools only; `general` gets all tools minus `task_agent` | ✅ |
| 3 | **Parallel execution** — Up to 3 concurrent sub-agents; semaphore-based concurrency cap | ✅ |
| 4 | **Child session persistence** — `parent_id` in SQLite links child sessions to parent; uses column reserved in Sprint 45 | ✅ |
| 5 | **Depth limit = 1** — `task_agent` removed from sub-agent tool sets; `parentDepth` guard enforced at runtime | ✅ |
| 6 | **Graceful error handling** — Sub-agent failures returned as descriptive strings; parent agent can recover | ✅ |
| 7 | **Tests** — 11 tests in subagent suite (rewritten from 8) | ✅ |
| 8 | **`cli.ts` wiring** — Version 0.2.6; `SubagentTool` receives `sessionStore` and `parentSessionId` | ✅ |
| 9 | **Documentation** — CHANGE_LOG, FEATURES, PLAN updated | ✅ |

**Stats:** 1248 tests passing (1243 pre-existing + 5 net new), 0 regressions

## 📝 Sprint 47 — Tree-sitter Bash Safety ✅ DONE

| # | Item | Status |
|---|------|--------|
| 1 | **`bash-parser.ts`** — Chain-aware bash command parser with regex splitter + optional tree-sitter integration | ✅ |
| 2 | **Chain splitting** — Handles `;`, `&&`, `||`, `|` operators with quote/escape awareness | ✅ |
| 3 | **Nested command extraction** — `$(...)`, backticks, subshells extracted for recursive analysis | ✅ |
| 4 | **`detectDestructivePatternsChainAware()`** — Two-pass analysis (full-string + per-segment) | ✅ |
| 5 | **`DestructiveMatch` extension** — `chainPosition`, `chainTotal`, `nested` fields added | ✅ |
| 6 | **`formatDestructiveWarning()` enhancement** — Chain position and nested indicators in HITL warnings | ✅ |
| 7 | **Adapter switch** — `ai-sdk-adapter.ts` uses `detectDestructivePatternsChainAware` for HITL + auto-checkpoint | ✅ |
| 8 | **Tests** — 36 bash-parser tests + 13 chain-aware-detection tests (49 new) | ✅ |
| 9 | **Documentation** — CHANGE_LOG, FEATURES, PLAN updated | ✅ |

**Stats:** 673 tests passing (624 pre-existing + 49 new), 0 regressions

## 📝 Sprint 48 — Enhanced Plan Mode v2 ✅ DONE

| # | Item | Status |
|---|------|--------|
| 1 | **`plan-session.ts`** — PlanSession type, phase tracking (1–5), plan ID/slug generation, file path building | ✅ |
| 2 | **`plan-prompts.ts`** — Phase-specific prompts, plan file stub generator, synthetic message builder, plan enter response formatter | ✅ |
| 3 | **`PlanEnterTool`** — Creates plan session, plan file in `.agent/plans/`, switches to PLAN_PROFILE | ✅ |
| 4 | **`PlanExitTool`** — Reads plan file, switches back to BUILD_PROFILE, returns plan summary | ✅ |
| 5 | **`PlanAdvanceTool`** — Advances phase 1→2→3→4→5 with phase-specific instructions | ✅ |
| 6 | **`PLAN_PROFILE` update** — Allows write_file, plan_enter, plan_exit, plan_advance | ✅ |
| 7 | **StatusBar plan phase** — `[PLAN: Phase X/5 — PhaseName]` display | ✅ |
| 8 | **App.tsx integration** — planSessionRef, /plans command, synthetic injection, plan session cleanup | ✅ |
| 9 | **`/plans` command** — Lists previous plan files | ✅ |
| 10 | **cli.ts wiring** — Plan tools, planSessionRef, version 0.2.10 | ✅ |
| 11 | **Tests** — 42 new tests (14 plan-session + 15 plan-prompts + 13 plan-tools) | ✅ |
| 12 | **Documentation** — CHANGE_LOG, FEATURES, PLAN updated | ✅ |

**Stats:** 717 tests passing (673 pre-existing + 42 new + 2 updated), 0 regressions

## Sprint 49 — Server Mode ✅ DONE

| # | Item | Status |
|---|------|--------|
| 1 | **`src/server/types.ts`** — TypeScript types for server payloads, session state, SSE events, HITL structures | ✅ |
| 2 | **`src/server/sse.ts`** — SSE streaming: event formatting, connection management, heartbeat, disconnect handling | ✅ |
| 3 | **`src/server/hitl.ts`** — HITL over API: approval queue, approve/deny endpoints, timeout handling | ✅ |
| 4 | **`src/server/routes.ts`** — Hono route definitions: session CRUD, message streaming, HITL endpoints | ✅ |
| 5 | **`src/server/index.ts`** — `PistachioServer` class: lifecycle management, Hono app init, route mounting, graceful shutdown | ✅ |
| 6 | **`pistachio serve` command** — New CLI command to start the server; version bumped to 0.2.11 | ✅ |
| 7 | **New deps** — `hono`, `@hono/node-server` | ✅ |
| 8 | **Tests** — 28 new tests (7 SSE + 7 HITL + 14 routes) | ✅ |
| 9 | **Documentation** — CHANGE_LOG, FEATURES, PLAN updated | ✅ |

## 📝 Sprint 50 — Client SDK + JSON API ✅ DONE

| # | Item | Status |
|---|------|--------|
| 1 | **`src/sdk/types.ts`** — TypeScript types for SDK configuration, session payloads, message shapes, SSE event types, error codes | ✅ |
| 2 | **`src/sdk/client.ts`** — `PistachioClient` class: SessionsAPI, SSE stream parsing, PistachioError, local mode via custom fetch | ✅ |
| 3 | **`src/sdk/index.ts`** — Barrel export: PistachioClient, SessionsAPI, PistachioError, all SDK types | ✅ |
| 4 | **Tests** — 28 new tests (18 client + 10 SSE parsing) | ✅ |
| 5 | **Documentation** — CHANGE_LOG, FEATURES, PLAN updated | ✅ |

**Stats:** 773 tests passing (745 pre-existing + 28 new), 0 regressions

## 📝 Sprint 51 — LSP Integration ✅ DONE

| # | Item | Status |
|---|------|--------|
| 1 | **`src/lsp/client.ts`** — LspClient with JSON-RPC 2.0 over stdio, initialize/shutdown lifecycle, request/response handling | ✅ |
| 2 | **`src/lsp/detector.ts`** — LspDetector: auto-detection for TypeScript, Go, Rust, Python language servers | ✅ |
| 3 | **`src/lsp/index.ts`** — Barrel export for LSP module | ✅ |
| 4 | **`src/tools/lsp-tools.ts`** — `lsp_diagnostics`, `lsp_hover`, `lsp_definition`, `lsp_references` tools | ✅ |
| 5 | **Tests** — 26 new tests (6 detector + 4 client + 16 lsp-tools) | ✅ |
| 6 | **Documentation** — CHANGE_LOG, FEATURES, PLAN updated | ✅ |

**Stats:** 799 tests passing (773 pre-existing + 26 new), 0 regressions

## 📝 Sprint 52 — Polish & Benchmarks ✅ DONE

| # | Item | Status |
|---|------|--------|
| 1 | **Doom loop → ask elevation** — `onMaxStepsReached` now injects synthetic context telling agent to stop and ask user for guidance | ✅ |
| 2 | **`injectSyntheticContext()`** — New method on `AgentCoreV2` for runtime message injection | ✅ |
| 3 | **`config-validator.ts`** — Validates provider, API key, maxSteps, proxy URL, sandbox paths at startup | ✅ |
| 4 | **CLI validation** — Errors/warnings displayed at chat command startup | ✅ |
| 5 | **Tests** — 12 new tests (11 config-validator + 1 agent injectSyntheticContext) | ✅ |

**Stats:** 811 tests passing (799 pre-existing + 12 new), 0 regressions

---

## 🏁 Roadmap Complete

All sprints S44–S52 are now complete. Version `0.2.14` reached.

See `.agent/SPRINT_PLAN_S44_S52.md` for the original roadmap.
