# Pistachio - Professional Grade Evolution Plan

This document is the **living roadmap** for `pistachio`. It is updated at the end of every sprint to reflect reality, not aspirations.

## 🎯 Objective

Create a robust, beautiful, and safe CLI tool that developers trust for daily tasks. Focus on "Interaction Design", "Reliability", and "Extensibility".

---

## Phase 1: Foundation Hardening & Architecture ✅ DONE

*Goal: Solidify the core engine and ensure robust LLM interactions.*

- [x] LLM-agnostic `LLMProvider` interface — `GeminiProvider`, `OpenAIProvider`, `MockProvider`
- [x] Official `@google/generative-ai` SDK integration for GeminiProvider
- [x] Persistent configuration (`conf`) — API keys, model, provider, theme, TLS, proxy
- [x] File-only structured logging (`winston`) → `.agent/logs/debug.log` (5 MB rotation, 5 files)
- [x] Global error boundary with graceful degradation
- [x] Unit tests for `AgentCore` and `GeminiProvider` (`vitest`)

---

## Phase 2: High-Fidelity UX/UI ✅ DONE

*Goal: Make the CLI feel alive, responsive, and visually polished.*

- [x] Real-time token-by-token streaming output
- [x] Markdown + syntax highlighting in terminal (`marked`, `marked-terminal`, `cli-highlight`)
- [x] Gradient ASCII banner (`figlet`, `gradient-string`)
- [x] `GlobalSpinner` singleton — prevents concurrent `ora` TTY conflicts during tool execution
- [x] `❯ ` readline prompt with 100-entry arrow-key history (persistent per session)
- [x] Full-width `─` separator before every prompt
- [x] `✦ Pistachio` agent response header + `Worked for Xs` timing
- [x] `/clear`, `/help`, `/history` utility commands
- [x] Polished error boundaries — auth errors get actionable fix; others truncated + log pointer
- [x] Dotenv noise suppressed; env info shown in session header
- [ ] `/settings` — in-chat interactive config toggle *(Sprint 2)*
- [ ] Multi-line input (`Alt+Enter`) — *deferred to Phase 6*

---

## Phase 3: Advanced Context & Skills ✅ DONE

*Goal: Make the agent "smart" about the project and extensible.*

- [x] `js-tiktoken` token counting with 100k sliding-window pruning
- [x] Automated workspace file-tree indexing respecting `.gitignore`
- [x] Dynamic system prompt injection (project name, description, file tree, skills)
- [x] Robust Markdown skill parser (`SKILLS.md` → `Skill[]`)

---

## Phase 4: Safety & Security ✅ DONE

*Goal: Ensure the agent is safe to use in any environment.*

- [x] Human-in-the-Loop (HITL) for all side-effect tools with custom confirm messages
- [x] Path sandboxing — all FS operations validated against workspace root
- [x] SIGINT safety — idle: 1× exits; running: 2× cancels (no accidental termination)

---

## Phase 5: Distribution & Polish 🚧 IN PROGRESS

*Goal: Prepare for production use and public release.*

- [ ] **`/settings` command** — in-chat interactive toggle for provider/model/preferences *(Sprint 2)*
- [ ] **First-run onboarding** — guided setup wizard when no API key is configured *(Sprint 2)*
- [ ] **`web_fetch` tool** — allow the agent to fetch content from URLs *(Sprint 2)*
- [ ] **`ClaudeProvider`** — Anthropic Claude as a first-class provider option *(Sprint 2)*
- [ ] **Update Notifier** — check for newer versions on startup *(Sprint 3 — requires npm publish)*
- [ ] **More unit tests** — `WebFetchTool`, `ClaudeProvider`, onboarding guard *(Sprint 2)*

---

## Phase 6: Power Features (Planned)

*Goal: Close the gap with `claude-code` / `gemini-cli` on power-user features.*

- [ ] Multi-line input (`Alt+Enter` to newline, `Enter` to submit)
- [ ] Conversation export (`/export` → saves chat to `.agent/sessions/`)
- [ ] Tool output truncation with expandable detail (`ctrl+o` hint)
- [ ] `@file` mention syntax — include file content inline in a message
- [ ] Session resume — reload last conversation from disk
- [ ] Plugin system — load custom tools from `.agent/tools/`

---

## 📝 Sprint 2 — Done ✅

| # | Item | Status |
|---|---|---|
| 1 | `/settings` in-chat command | ✅ |
| 2 | First-run onboarding wizard | ✅ |
| 3 | `web_fetch` tool | ✅ |
| 4 | `ClaudeProvider` | ✅ |
| 5 | Unit tests (19 total / 4 suites) | ✅ |
| 6 | Sync docs + CHANGE_LOG | ✅ |

## 📝 Sprint 3 — Done ✅

| # | Item | Status |
|---|---|---|
| 1 | Multi-line input (`\` continuation) | ✅ |
| 2 | `@file` mention expansion | ✅ |
| 3 | `/export` command | ✅ |
| 4 | Block `.agent/sessions/` from FS tools | ✅ |
| 5 | Version scheme → `0.2.x`, patch-increment per sprint | ✅ |

## 📝 Sprint 4 — Next

| # | Item | Priority |
|---|---|---|
| 1 | Session resume (`/resume` — load exported session) | High |
| 2 | Update Notifier (requires npm publish first) | Low |
| 3 | `@url` mention — inline web content like `@file` | Medium |
| 4 | Tool output truncation with expandable detail | Medium |
| 5 | Plugin system — load custom tools from `.agent/tools/` | Low |
