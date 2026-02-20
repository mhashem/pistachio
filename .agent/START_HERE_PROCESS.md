# START HERE — Agent Onboarding & Process Guide

> **Read this file first.** Every time a new agent session begins on this project,
> start here before touching any code or opening any other file.

---

## 1. What Is This Project?

**Pistachio** is a production-grade AI Code Agent CLI built in TypeScript / Node.js.
It lets developers interact with LLMs (Gemini, OpenAI, Claude, Mock) from their terminal to
automate workspace tasks: code generation, file editing, shell commands, web fetching.

Think: a local, self-hosted, extensible version of `claude-code` or `gemini-cli`.

```
pistachio chat          → start interactive session
pistachio config set …  → configure provider / key
pistachio --help        → full command reference
```

**Current version:** `0.1.13`
**Version scheme:** `0.MINOR.PATCH` — patch bumps each sprint.
**Test suite:** `npm test` → 68 tests / 7 suites, all green.
**Build:** `node_modules/.bin/tsc && chmod +x dist/cli.js`

---

## 2. Memory Bank — File Map

All project knowledge lives under `.agent/`. Read in this order on any new session:

```
.agent/
├── START_HERE_PROCESS.md   ← YOU ARE HERE
├── PLAN.md                 ← Roadmap + sprint history + what is NEXT
├── FEATURES.md             ← What is currently implemented (accurate inventory)
├── CHANGE_LOG.md           ← Every change ever made, version by version
├── BUGS.md                 ← All bugs found, root cause, fix (BUG-001…BUG-011)
├── ARCHITECTURE.md         ← Hexagonal architecture, component breakdown
├── CODING_GUIDELINES.md    ← TypeScript standards, patterns, test rules
├── SKILLS.md               ← Agent workflows (implement-feature, add-tool, etc.)
├── AGENT_PERSONA.md        ← Pistachio's identity, interaction standards
├── PROJECT.md              ← High-level project overview
├── CODE_AGENT_REQUIREMENT.md ← Original requirements document
└── ERRORS.md               ← Pre-session incidents (E-1…E-4)
```

### Quick-reference: which file answers which question

| Question                                     | File                              |
|----------------------------------------------|-----------------------------------|
| What should I work on next?                  | `PLAN.md` → Sprint 6 table        |
| What is already built?                       | `FEATURES.md`                     |
| Why does X work the way it does?             | `CHANGE_LOG.md` (version entries) |
| What bugs exist / were fixed?                | `BUGS.md`                         |
| How is the code structured?                  | `ARCHITECTURE.md`                 |
| What coding conventions must I follow?       | `CODING_GUIDELINES.md`            |
| What skill should I follow for this task?    | `SKILLS.md`                       |
| How should Pistachio behave and communicate? | `AGENT_PERSONA.md`                |

---

## 3. Source Layout

```
src/
├── cli.ts                      ← Entry point: banner, input loop, commands
├── core/
│   ├── agent.ts                ← AgentCore: chat() + streamChat() + tool loop
│   ├── line-editor.ts          ← Pure buffer for raw-mode input (BUG-010/011 fix)
│   ├── token-manager.ts        ← Atomic group sliding-window pruning
│   ├── context-manager.ts      ← Workspace indexing, SKILLS.md parsing
│   ├── prompt-builder.ts       ← System prompt assembly
│   ├── config.ts               ← conf-backed persistent settings
│   └── logger.ts               ← File-only winston (no console output)
├── providers/
│   ├── gemini.ts               ← @google/generative-ai + custom endpoint
│   ├── openai.ts               ← openai SDK with tool_calls wire format
│   ├── claude.ts               ← @anthropic-ai/sdk with tool_result mapping
│   └── mock.ts                 ← For tests / development
├── tools/
│   ├── file-system.ts          ← read_file, write_file, list_directory (sandboxed)
│   ├── shell.ts                ← run_shell_command (HITL)
│   └── web.ts                  ← web_fetch (https/http, 50k truncation)
└── types/
    ├── provider.ts             ← LLMProvider, Message, ToolCall, ToolDefinition
    ├── tools.ts                ← Tool interface
    └── agent.ts                ← ProjectContext, Skill
```

---

## 4. Current State at a Glance

All phases 1–6 are **complete**. The project is production-ready.

| Phase            | Status | Key deliverables                                            |
|------------------|--------|-------------------------------------------------------------|
| 1 Foundation     | ✅      | LLM-agnostic providers, config, file-only logging, tests    |
| 2 UX/UI          | ✅      | Streaming, markdown, banner, GlobalSpinner, error display   |
| 3 Context        | ✅      | Token sliding window, workspace indexer, skill parser       |
| 4 Safety         | ✅      | HITL, path sandbox, tool iteration cap, tool_calls ordering |
| 5 Distribution   | ✅      | Onboarding wizard, /settings, web_fetch, ClaudeProvider     |
| 6 Power Features | ✅      | @file/@url, Shift+Enter, /export, /resume, LineEditor       |

**Sprint 6 is next.** See `PLAN.md` → Sprint 6 table.

---

## 5. The Development Process

### Every sprint follows this sequence

```
1. Read PLAN.md        → identify sprint items and priority
2. Read FEATURES.md    → understand what already exists (don't re-implement)
3. Read BUGS.md        → check for open bugs that may affect the work
4. Plan tasks          → use TaskCreate / TaskUpdate to track work
5. Write tests FIRST   → RED before GREEN (TDD for non-trivial logic)
6. Implement           → follow CODING_GUIDELINES.md and ARCHITECTURE.md
7. Build + test        → `node_modules/.bin/tsc && npm test` — ALL must be green
8. Bump patch version  → package.json + VERSION constant in cli.ts
9. Update docs         → CHANGE_LOG.md, FEATURES.md, PLAN.md, BUGS.md (if applicable)
10. Update SKILLS.md   → if a new recurring pattern was introduced
```

### Version bumping rule

- Patch (`0.2.X`) bumps **every sprint**
- Minor (`0.X.0`) bumps on a major architectural overhaul
- Always update **both** `package.json` and the `VERSION` constant in `src/cli.ts`

### Logging changes

Every change is logged to `CHANGE_LOG.md` with:

- Version + date header
- Before / after description
- Code snippets where the change is non-obvious

### Bug workflow

If a bug is found:

1. Document it in `BUGS.md` with: date, severity, symptoms, root cause, fix
2. Write a failing test that demonstrates the bug (RED)
3. Fix the code → test goes GREEN
4. Reference the bug number in `CHANGE_LOG.md`

---

## 6. Critical Rules — Do Not Break These

### Architecture

- **Hexagonal**: `core/` knows nothing about `cli.ts`. `cli.ts` orchestrates everything.
- **No `any`**: use `unknown` + type guards. The only exception is the `Tool` interface's `execute(args: any)` boundary.
- **No console in logger**: `logger` is file-only. All terminal output goes through `chalk` / `ora` /
  `process.stdout.write` in `cli.ts`.

### Safety

- **Path sandbox**: all FS tools call `validatePath()`. Never bypass it.
- **Blocked paths**: `.agent/logs/` and `.agent/sessions/` are in `BLOCKED_RELATIVE_PATHS`. The agent must never read
  its own logs (creates infinite loops — see BUG-008).
- **HITL**: `isSafe=false` tools must call `hitlConfirm()`. Never skip it.
- **Tool iterations**: `MAX_TOOL_ITERATIONS = 10`. Never raise it without discussion.

### CLI input (raw mode)

- **Never** re-introduce `readline.createInterface` for user input. The ANSI-code cursor bug (BUG-010, BUG-011) cannot
  be fixed in readline's cooked mode.
- Input uses `process.stdin.setRawMode(true)` + `LineEditor`. See `CHANGE_LOG.md → v0.1.2`.
- Inquirer (`/settings`, `/resume`, onboarding) is called **only** when raw mode is OFF (i.e., after `collectInput()`
  has returned). No `rl.pause()/resume()` needed.

### Tool registration pattern

```typescript
registerToolWithFeedback(new SomeTool());
// This wraps execute() with GlobalSpinner stop/resume automatically.
// Never call agent.registerTool() directly for tools shown in the UI.
```

### Spinner pattern

```typescript
// In registerToolWithFeedback (auto): globalSpinner.stop() → tool spinner → globalSpinner.start()
// In cli.ts streaming path: globalSpinner.start('Thinking...')
// GlobalSpinner is a singleton — only ONE ora instance writes to TTY at a time.
```

### Message ordering

Every `blockingResponse` that returns `toolCalls` must be followed immediately by:

```typescript
this.messages.push({ role: 'assistant', content: '', tool_calls: response.toolCalls });
// THEN push tool results
```

This satisfies OpenAI/Gemini/Claude's spec (BUG-006 root cause).

### Token pruning

`TokenManager.pruneMessages()` uses **atomic group pruning**: `assistant(tool_calls)` + all following `tool` messages =
one indivisible unit. Never separate them (recreates BUG-006).

---

## 7. Running the Project

```bash
# Install dependencies
npm install

# Build
node_modules/.bin/tsc && chmod +x dist/cli.js

# Run
node dist/cli.js chat
# or if globally linked:
pistachio chat

# Tests
npm test

# Lint / format
npm run lint
npm run format

# Debug log
tail -f .agent/logs/debug.log
```

---

## 8. Provider Setup

| Provider | Env var             | Config command                       |
|----------|---------------------|--------------------------------------|
| Gemini   | `GEMINI_API_KEY`    | `pistachio config set apiKey <key>`  |
| OpenAI   | `OPENAI_API_KEY`    | `pistachio config set apiKey <key>`  |
| Claude   | `ANTHROPIC_API_KEY` | `pistachio config set apiKey <key>`  |
| Mock     | —                   | `pistachio config set provider mock` |

Custom Gemini endpoint: set `GEMINI_HOST` + `ALLOW_INSECURE_TLS=true` if needed.
Config is persisted at `~/.config/pistachio/config.json` via `conf`.

---

## 9. In-Session Commands

| Command         | What it does                                       |
|-----------------|----------------------------------------------------|
| `/help`         | List all commands + keyboard tips                  |
| `/clear`        | Clear terminal, reprint banner                     |
| `/history`      | Last 10 turns with timestamps                      |
| `/settings`     | Interactive provider / model / auto-confirm toggle |
| `/export`       | Save `.agent/sessions/session-TIMESTAMP.{md,json}` |
| `/resume`       | Load a previously exported session                 |
| `exit` / `quit` | End session                                        |

**Keyboard shortcuts in input:**

| Key               | Action                                             |
|-------------------|----------------------------------------------------|
| `Enter`           | Submit                                             |
| `Shift+Enter`     | New line                                           |
| `⌦ Delete`        | Forward-delete at cursor                           |
| `← →`             | Cursor left / right                                |
| `↑ ↓`             | History (single-line) or row movement (multi-line) |
| `Alt+← / Alt+→`   | Word jump                                          |
| `Home` / `Ctrl+A` | Line start                                         |
| `End` / `Ctrl+E`  | Line end                                           |
| `Ctrl+U`          | Delete to line start                               |
| `Ctrl+K`          | Delete to line end                                 |
| `@path/to/file`   | Inline file content in message                     |
| `@https://...`    | Inline URL content in message                      |

---

## 10. Test Coverage Overview

```
src/core/__tests__/
  agent.test.ts           9 cases  — AgentCore chat, tools, streaming, truncation, loadHistory
  token-manager.test.ts   5 cases  — atomic pruning, orphan prevention
  line-editor.test.ts    31 cases  — buffer ops, BUG-010/011 regression tests

src/providers/__tests__/
  gemini.test.ts          2 cases  — TLS, error logging
  claude.test.ts          5 cases  — tool_use, streaming, system message

src/tools/__tests__/
  file-system.test.ts     9 cases  — path sandbox, blocked paths
  web.test.ts             7 cases  — https/http, redirects, truncation

Total: 68 tests / 7 suites — run with: npm test
```

---

## 11. Bugs Reference (Quick Summary)

All 11 bugs are fully documented in `BUGS.md`.

| ID      | Summary                                                                      | Fixed in |
|---------|------------------------------------------------------------------------------|----------|
| BUG-001 | 4 pre-session incidents (duplicate cmd, chmod, vitest dist, marked renderer) | pre-v1.4 |
| BUG-002 | `marked@11.3.0` in lock file blocked `npm install`                           | v1.4.0   |
| BUG-003 | Recursive `chatLoop` stack growth                                            | v0.2.4   |
| BUG-004 | Concurrent `ora` spinners garbled TTY                                        | v0.2.4   |
| BUG-005 | Winston JSON timestamps printed to terminal                                  | v0.2.5   |
| BUG-006 | OpenAI 400: tool messages without preceding tool_calls                       | v0.2.7   |
| BUG-007 | `ERR_USE_AFTER_CLOSE` from inquirer HITL                                     | v0.2.8   |
| BUG-008 | Infinite hang: LLM read debug log, log grew, LLM read again                  | v0.2.8   |
| BUG-009 | Vitest timeout on tiktoken with repetitive string                            | v0.1.1  |
| BUG-010 | Delete key removed wrong character (ANSI cursor tracking)                    | v0.1.2  |
| BUG-011 | Right arrow desynced cursor (same root cause as BUG-010)                     | v0.1.2  |

---

## 12. What Is Next (Sprint 6)

From `PLAN.md`:

| # | Item                                                   | Priority |
|---|--------------------------------------------------------|----------|
| 1 | Plugin system — load custom tools from `.agent/tools/` | Medium   |
| 2 | `@mention` auto-complete (Tab to list files/URLs)      | Medium   |
| 3 | Conversation branching / fork                          | Low      |

Before starting Sprint 6:

1. Run `npm test` — confirm 68 tests green
2. Run `node_modules/.bin/tsc` — confirm clean compile
3. Re-read `FEATURES.md` to avoid re-implementing anything
4. Bump version to `0.1.3` at the start of the sprint
