# Pistachio — Feature Inventory

Single source of truth for **what is currently implemented and shipped**.
Updated at the end of every sprint.

*Version: 0.1.5 · Last Updated: 2026-02-19 (AI SDK Migration)*

---

## Phase 1: Foundation ✅

| Feature                    | Detail                                                                                                                                              |
|----------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------|
| **Vercel AI SDK** (`ai@^6`) | Unified provider layer via `@ai-sdk/openai`, `@ai-sdk/anthropic`, `@ai-sdk/google`; wire-format handled internally |
| `createModel()` factory    | Single function creates any provider's `LanguageModel`; no hand-rolled adapters                                                                      |
| `AgentCoreV2`              | Uses `generateText()` / `streamText()` with `stopWhen: stepCountIs(10)` for automatic tool loop                                                     |
| AI SDK tool adapter        | `adaptTools()` converts Pistachio `Tool[]` → AI SDK `ToolSet` with HITL, spinner, and truncation preserved                                          |
| Persistent config          | `conf` store at `~/.config/pistachio/config.json`; keys: `apiKey`, `model`, `provider`, `theme`, `autoConfirmTools`, `allowInsecureTLS`, `proxy` |
| File-only logging          | `winston` → `.agent/logs/debug.log`; 5 MB / 5 files rotation; **zero** console output                                                               |
| Error display              | `isAuthError` + `displayError`; auth errors → actionable fix hint; others → 160-char truncation + log pointer                                       |
| Unit tests                 | 131 tests across 9 suites (`AgentCoreV2`, `TokenManager`, `AI SDK providers`, `AI SDK adapter`, `FileSystem`, `Search`, `Web`, `LineEditor`, `SlashCommands`) |

---

## Phase 2: UX/UI ✅

| Feature                   | Detail                                                                                                  |
|---------------------------|---------------------------------------------------------------------------------------------------------|
| Streaming                 | Token-by-token via `streamChat` async generator; `✦ Pistachio` header on first chunk                    |
| Blocking mode             | `LLM_RESPONSE=blocking` env var; full `marked()` render after collection                                |
| Markdown rendering        | `marked` + `marked-terminal`; code blocks, bold, lists, blockquotes                                     |
| Gradient banner           | Slant ASCII + green/red gradient (`figlet`, `gradient-string`)                                          |
| `GlobalSpinner` singleton | Single `ora` instance; tool wrappers stop/resume it to prevent TTY garbling                             |
| Raw-mode input            | `LineEditor` + `setRawMode(true)`; Delete, arrows, Home/End, Alt+word-jump all correct; 100-entry ↑/↓ history |
| Multi-line input          | End line with `\` → continues on `...` prompt; lines joined with `\n` before send                       |
| Session header            | Workspace, provider, `.env` var count                                                                   |
| Response footer           | `Worked for Xs` timing after every turn                                                                 |
| SIGINT                    | Idle: 1× Ctrl+C exits; Running: 1× hint, 2× cancels                                                     |
| HITL confirmation         | Direct `rl.once('line')` question — **no inquirer** in hot path; eliminates two-readline stdin conflict |
| Dotenv                    | `{ quiet: true }` suppresses dotenv output; var count shown in session header                           |

---

## Phase 3: Context & Skills ✅

| Feature               | Detail                                                                                                            |
|-----------------------|-------------------------------------------------------------------------------------------------------------------|
| Token management      | `js-tiktoken`; 100k sliding-window; **atomic group pruning** keeps `assistant(tool_calls)+tool` pairs indivisible |
| Workspace indexing    | Recursive file tree on startup; `.gitignore` respected via `ignore` library                                       |
| Dynamic system prompt | Project name, description, file tree, skills injected via `PromptBuilder`                                         |
| Skill parsing         | `ContextManager` parses `SKILLS.md` → `Skill[]` (name, description, instructions)                                 |

---

## Phase 4: Safety & Security ✅

| Feature                | Detail                                                                                             |
|------------------------|----------------------------------------------------------------------------------------------------|
| HITL                   | `isSafe=false` tools → `rl.once('line')` y/N question; `globalSpinner.stop()` before prompt        |
| Path sandboxing        | `validatePath()` enforces `process.cwd()` boundary; rejects `../../` traversal                     |
| Blocked internal paths | `.agent/logs/` and `.agent/sessions/` blocked from all FS tools to prevent read-loops              |
| Tool iteration cap     | `stopWhen: stepCountIs(10)` in AI SDK `generateText`/`streamText`; breaks infinite loops           |
| Tool call ordering     | Handled internally by AI SDK — no manual message ordering needed                                   |

**Available tools:**

| Tool                | Safe | Notes                                                  |
|---------------------|------|--------------------------------------------------------|
| `read_file`         | ✅    | sandboxed, `.agent/logs/` + `.agent/sessions/` blocked |
| `write_file`        | HITL | sandboxed; confirm shows path + content length         |
| `list_directory`    | ✅    | sandboxed, blocked paths excluded                      |
| `run_shell_command` | HITL | confirm shows exact command                            |
| `web_fetch`         | ✅    | https/http; 5 redirects; 50k truncation; 15s timeout   |
| `search_files`      | ✅    | regex grep; `file:line:content`; .gitignore-aware; max 100 results |
| `find_files`        | ✅    | glob discovery (`**/*.ts`); .gitignore-aware; max 500 results |
| `patch_file`        | HITL | exact find/replace; fails if not found or ambiguous |
| `get_file_info`     | ✅    | stat + line count; use before reading large files |
| `create_directory`  | HITL | mkdir -p within workspace |
| `move_file`         | HITL | rename/move; creates destination parents |
| `delete_file`       | HITL | files only; refuses directories |

---

## Phase 5: Distribution & Polish ✅

| Feature              | Detail                                                                                                     |
|----------------------|------------------------------------------------------------------------------------------------------------|
| First-run onboarding | `needsOnboarding()` detects missing key; wizard → provider select + key entry → saved to `conf`; runs once |
| `/settings` command  | In-session menu (provider, model, auto-confirm); `rl.pause/resume` around inquirer                         |
| `/export` command    | Saves session to `.agent/sessions/session-TIMESTAMP.md` + `.json` sidecar; markdown with metadata table    |
| `/history` command   | Last 10 turns with HH:MM timestamps and 120-char previews                                                  |
| `/clear` command     | Clears terminal and reprints banner                                                                        |
| `/help` command      | Lists all commands + tips for `\` continuation and `@file`                                                 |

---

## Phase 6: Power Features ✅ (Sprints 3–4)

| Feature                   | Detail                                                                                                           |
|---------------------------|------------------------------------------------------------------------------------------------------------------|
| `@file` mention           | `@src/foo.ts` inlines file as fenced code block; sandboxed + 50k truncation; `↳ loaded:` indicator               |
| `@url` mention            | `@https://...` fetches URL and inlines content; same 50k truncation; `↳ fetched:` indicator                      |
| Multi-line input          | **Shift+Enter** inserts newline in buffer; Enter submits; `LineEditor` manages multi-row state                   |
| `/export`                 | Saves `.agent/sessions/session-TIMESTAMP.md` + `.json` sidecar; sidecar contains full `Message[]` for resume     |
| `/resume`                 | Lists `.agent/sessions/*.json`; restores `agent.messages` + `conversationHistory`; uses `rl.pause/resume`        |
| Tool output truncation    | `MAX_TOOL_OUTPUT = 20,000` chars; applied in AI SDK tool adapter `truncateToolOutput()` wrapper                  |
| `AgentCoreV2.loadHistory()` | Converts legacy `Message[]` → `ModelMessage[]` and restores conversation; used by `/resume`                    |

---

## Hotfixes Applied

| Bug     | Symptom                                             | Fix                                                                                    |
|---------|-----------------------------------------------------|----------------------------------------------------------------------------------------|
| BUG-008 | Infinite hang on `read_file(.agent/logs/debug.log)` | Blocked `.agent/logs/` + `MAX_TOOL_ITERATIONS=10`                                      |
| BUG-007 | `ERR_USE_AFTER_CLOSE` readline crash after HITL     | Replaced inquirer HITL with direct `rl.once('line')`                                   |
| BUG-006 | OpenAI 400: `tool` must follow `tool_calls`         | Persist `assistant(tool_calls)` msg before tool execution; atomic TokenManager pruning |
| BUG-005 | Winston JSON timestamps in terminal                 | Removed console transport; logger is file-only                                         |
| BUG-004 | Concurrent `ora` spinners garble TTY                | `GlobalSpinner` singleton                                                              |
| BUG-003 | Recursive `chatLoop` stack growth                   | Converted to `while(true)` iterative loop                                              |
| BUG-002 | `marked@11.3.0` in lock file blocks `npm install`   | Removed stale lock entry                                                               |
| BUG-001 | Pre-session incidents (see `ERRORS.md`)             | See `ERRORS.md`                                                                        |
