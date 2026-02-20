# Pistachio — Living Roadmap

Updated at the end of every sprint to reflect reality, not aspirations.

**Current version:** `0.1.13` · **Patch increments each sprint**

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

## 📝 Sprint 8 — Next

| # | Item                                                                 | Priority | Status |
|---|----------------------------------------------------------------------|----------|--------|
| 1 | **Bun Migration** — Transition to Bun runtime & tooling              | High     |        |
| 2 | **Session Management** — Persistent history, resume, and forking     | High     |        |
| 3 | **Repo Map Indexer** — Tree-sitter structural indexing (Aider style) | High     | ✅ DONE |
| 4 | Plugin system — load custom tools from `.agent/tools/`               | Medium   |        |
