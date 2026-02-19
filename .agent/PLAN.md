# Pistachio - Professional Grade Evolution Plan

This document outlines the roadmap to elevate `pistachio` from a prototype to a production-grade AI Code Agent CLI, comparable to `gemini-cli` or
`claude-code`.

## 🎯 Objective

Create a robust, beautiful, and safe CLI tool that developers trust for daily tasks. Focus on "Interaction Design", "Reliability", and "
Extensibility".

---

## Phase 1: Foundation Hardening & Architecture (DONE)

*Goal: Solidify the core engine and ensure robust LLM interactions.*

- [x] [This is a must Keep] **Keep the project LLM agnostic by designing the `LLMProvider` interface**. This allows for future providers (e.g.,
  OpenAI, Claude) to be added with minimal changes to the core logic.
    - [x] Added `GeminiProvider`.
    - [x] Added `OpenAIProvider`.
- [x] **Migrate to Official SDK**: Replace raw `fetch` in `GeminiProvider` with `@google/generative-ai` SDK for better streaming and typing support.
- [x] **Configuration Management**: Implement a persistent configuration system (using `conf` or `dot-json`) to manage:
    - API Keys (secure storage)
    - Model selection (e.g., `gemini-1.5-pro` vs `flash`)
    - User preferences (theme, auto-confirm tools).
- [x] **Structured Logging**: Add a logging service (using `winston` or `pino`) that writes debug logs to `.agent/logs/debug.log` (rotating). This is
  crucial for debugging agent hallucinations.
- [x] **Error Handling Strategy**: Implement a global error boundary. API failures should degrade gracefully with retry logic (exponential backoff).
- [x] **Testing**: Add unit tests for `GeminiProvider` and `AgentCore` using `vitest`. Mock LLM responses to test agent behavior without real API
  calls, keep coverage high.

## Phase 2: High-Fidelity UX/UI (IN PROGRESS)

*Goal: Make the CLI feel alive, responsive, and visually polished.*

- [x] **Streaming Output**: Refactor the core loop to support real-time text streaming. Users should see text appear token-by-token.
- [x] **Markdown Rendering**: Integrate `marked` and `marked-terminal` to render rich text (bold, code blocks, lists) in the terminal.
- [x] **Interactive Tool States**:
    - Instead of a generic "Thinking..." spinner, show exactly what the agent is doing: `Running shell command: npm test...`.
    - Use "Status Lines" that update in place.
- [x] **Syntax Highlighting**: Use `shiki` or `cli-highlight` to colorize code blocks in the output (via `marked-terminal`).
- [x] **Production-Grade Banner**: Implement a "Pistachio" ASCII/Gradient banner on startup.
    - Colors: Gradient green and red (like a pistachio).
    - Consistency: Similar to `gemini-cli`'s professional entry.
- [ ] **Polished Interaction**: 
    - Better separators between user/agent.
    - Use of `figures` for icons (✅, ❌, ℹ️).
    - Clearer error boundaries with helpful suggestions.
- [x] **Utility Commands (In-Chat)**:
    - [x] `/clear`: Clear the terminal screen.
    - [x] `/help`: Show available in-chat commands.
    - [ ] `/history`: Show recent conversation summary.
    - [ ] `/settings`: Quick toggle for model/provider.
- [ ] **Multi-line Input**: Replace standard `inquirer` input with a solution supporting multi-line entry (e.g., `inquirer-code-prompt` or a custom
  keybinding like `Alt+Enter`). (Deferred to Phase 5)

## Phase 3: Advanced Context & Skills (DONE)

*Goal: Make the agent "smart" about the project and extensible.*

- [x] **Token Management**: Implement a `TokenCounter` to ensure we don't overflow the context window.
    - [x] "Sliding Window" for conversation history.
    - [x] "Context Pruning" for large files.
- [x] **Smart Context Loading**:
    - [x] Instead of just `PROJECT.md`, index the file structure (tree view) into the system prompt.
    - [x] Add `.gitignore` respect (ignore `node_modules`).
- [x] **Robust Skill Parsing**: Replace regex parsing with a proper Markdown AST parser (using `unified`/`remark`) to reliably extract Skill
  definitions and Schema.

## Phase 4: Safety & Security (DONE)

*Goal: Ensure the agent is safe to use in any environment.*

- [x] **Human-in-the-Loop (HITL)**:
    - [x] Intercept "Side Effect" tools (`write_file`, `run_shell_command`).
    - [x] Present a confirmation prompt to the user: `⚠️ Agent wants to run "rm -rf /". Allow? [y/N]`.
    - [x] Allow "Always Allow" for safe read-only tools.
- [x] **Path Sandboxing**: strict validation in `FileSystem` tools to prevent traversing outside the workspace root (`../../etc/passwd`).

## Phase 5: Distribution & Polish

*Goal: Prepare for public release.*

- [ ] **Update Notifier**: Check for new versions on startup.
- [ ] **Help & Onboarding**: First-run experience (guided setup).
- [ ] **Unit Tests**: Add tests for `AgentCore` and `Tools`.

---

## 📝 Immediate Next Steps (Sprint 1)

1. **Robust Skill Parsing**: Refine skill extraction from Markdown.
2. **Phase 4: Safety & Security**: Implement Human-in-the-Loop (HITL) for file-system and shell operations.
3. **Phase 2 Polish**: Add utility commands like `/clear` and `/help`.
