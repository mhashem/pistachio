# Pistachio - Feature Documentation

This document is the single source of truth for **what is currently implemented** in Pistachio. Updated at the end of every sprint.

*Last Updated: 2026-02-19 (Sprint 2)*

---

## Phase 1: Foundation Hardening & Architecture ✅

- **LLM-Agnostic Provider Interface** — `LLMProvider` contract implemented by `GeminiProvider`, `OpenAIProvider`, `MockProvider`
- **Official SDK Integration** — `GeminiProvider` uses `@google/generative-ai`; custom endpoints supported via `blockingCustomResponse` with TLS/proxy control
- **Persistent Configuration** — `conf`-backed store at `~/.config/pistachio/config.json`; keys: `apiKey`, `model`, `provider`, `theme`, `autoConfirmTools`, `allowInsecureTLS`, `proxy`
- **File-Only Logging** — `winston` writes JSON to `.agent/logs/debug.log` (5 MB / 5 files rotation); zero console output from logger
- **Error Handling** — `isAuthError` + `displayError` helpers; auth errors get actionable hints; all errors fully logged to file
- **Unit Tests** — `AgentCore` (5 cases), `GeminiProvider` (2 cases) via `vitest`

---

## Phase 2: High-Fidelity UX/UI ✅ (minus `/settings`)

- **Streaming** — token-by-token via `streamChat` async generator; `✦ Pistachio` header on first chunk
- **Blocking mode** — `LLM_RESPONSE=blocking` env var; full markdown render after collection
- **Markdown rendering** — `marked` + `marked-terminal`; code blocks, bold, lists, blockquotes in terminal
- **Banner** — Slant ASCII font with green/red gradient via `figlet` + `gradient-string`
- **`GlobalSpinner` singleton** — single `ora` instance shared across the session; tool wrappers stop/resume it to prevent TTY conflicts
- **Readline prompt** — `❯ ` prompt with 100-entry arrow-key history; full-width `─` separator per turn
- **Session header** — workspace path, provider, env vars loaded, `/help` hint
- **Response footer** — `Worked for Xs` timing after every turn
- **SIGINT safety** — idle: 1× Ctrl+C exits; running: 1× hint, 2× cancel
- **Utility commands**: `/clear`, `/help`, `/history` (last 10 turns with timestamps)
- **Dotenv quiet** — suppressed noisy dotenv output; shown cleanly in session header as `Env: .env (N vars loaded)`

---

## Phase 3: Advanced Context & Skills ✅

- **Token Management** — `js-tiktoken` counting; sliding window prunes history to 100k tokens while preserving system prompt
- **Workspace Indexing** — recursive file tree built on startup; `.gitignore` respected via `ignore` library
- **Dynamic System Prompt** — project name, description, file tree, and skills injected via `PromptBuilder`
- **Skill Parsing** — `ContextManager` parses `SKILLS.md` sections into `Skill[]` with name, description, instructions

---

## Phase 4: Safety & Security ✅

- **HITL** — all `isSafe=false` tools require user confirmation via `inquirer`; readline paused during prompt
- **Path Sandboxing** — `validatePath()` in `file-system.ts` enforces `process.cwd()` boundary; rejects `../../` traversal
- **Available Tools**:
  - `read_file` — safe, sandboxed
  - `write_file` — HITL, sandboxed, shows path + content length in confirm message
  - `list_directory` — safe, sandboxed
  - `run_shell_command` — HITL, shows exact command in confirm message

---

## Phase 5: Distribution & Polish ✅ (Sprint 2 complete)

- **First-run onboarding** — `needsOnboarding()` detects missing API key; `runOnboarding()` wizard guides provider selection and key entry; saved to `conf` store; runs only once
- **`/settings` command** — interactive in-session menu for provider, model, auto-confirm; `rl.pause/resume` around inquirer
- **`web_fetch` tool** (`src/tools/web.ts`) — Node.js built-in http/https, redirect following (max 5), 50k char truncation, 15s timeout, `isSafe=true`
- **`ClaudeProvider`** (`src/providers/claude.ts`) — Anthropic SDK, `blockingResponse` + `streamResponse`, tool_use mapping, system message extraction; default model `claude-opus-4-6`
- **Test coverage** — 19 tests across 4 suites; new suites for `WebFetchTool` (7) and `ClaudeProvider` (5)

*Last Updated: 2026-02-19 (Sprint 2)*
