# Pistachio - Architecture Documentation

## Overview

Pistachio is built on **Hexagonal Architecture** principles, ensuring that the core logic is isolated from external
LLM providers and CLI frameworks.

---

## 1. Component Breakdown

### **Core (`src/core/`)**

* **`AgentCoreV2`** (`agent.ts`): AI SDK-powered agent core. Uses `generateText()` / `streamText()` with
  `stopWhen: stepCountIs(10)` for automatic tool-call loops. Messages stored as `ModelMessage[]` internally;
  converted to/from legacy `Message[]` for TokenManager pruning and session export/resume.
* **`TokenManager`**: Uses `js-tiktoken` to count tokens and prune conversation history (sliding window) to prevent
  context overflow. Atomic group pruning keeps `assistant(tool_calls)+tool` pairs indivisible.
* **`ContextManager`**: Scans `.agent/` for instructions and generates a project-wide file tree index while respecting
  `.gitignore`.
* **`PromptBuilder`**: Constructs the final system prompt by combining persona, project metadata, file structure, repo
  map, and skills.
* **`CodebaseIndexer`** (`src/core/indexer/`): Generates a structural "Repo Map" of the codebase. Extracts class,
  function, and method signatures to give the LLM structural awareness without reading full files. Uses a Tree-sitter
  WASM engine with a robust Regex fallback. Performs graph-based ranking to prioritize important files.

### **Providers (`src/providers/ai-sdk/`)**

* Unified provider layer using **Vercel AI SDK** (`ai@^6`).
* **`createModel()`** factory in `index.ts` — creates any provider's `LanguageModel` from a single config object.
* **`@ai-sdk/google`**: Gemini support; accepts `baseURL` + `customFetch` for custom endpoints.
* **`@ai-sdk/openai`**: OpenAI support (GPT-4o default).
* **`@ai-sdk/anthropic`**: Claude support (claude-opus-4-6 default).
* **`MockLanguageModelV3`** from `ai/test` — official mock for testing.
* Wire-format conversion (tool calls, system messages, function responses) handled by AI SDK internally.

### **UI (`src/ui/`)** — Ink (React for CLI)

* **`App.tsx`**: Root component with `useReducer` state machine. Phases: `onboarding`, `idle`, `running`,
  `hitl`, `error`. Renders `<Static>` items (banner, header, messages, tool statuses, timing) + live spinner,
  streaming response, error display, HITL, and input prompt.
* **`Banner.tsx`**: Figlet + gradient-string banner (renders once in `<Static>`).
* **`SessionHeader.tsx`**: Workspace, provider, env var count display.
* **`InputPrompt.tsx`**: Full input component using `LineEditor` buffer + Ink `useInput`. Supports multi-line
  (Shift+Enter), 100-entry history, slash-command menu, Ctrl shortcuts, Alt+word-jump.
* **`HitlConfirm.tsx`**: Single-keypress y/N confirmation for unsafe tools. Resolves promise via `HitlFns` bridge.
* **`Onboarding.tsx`**: First-run wizard (provider select + masked API key input). Replaces inquirer.
* **`helpers.ts`**: Pure functions extracted from cli.ts — `expandMentions`, `isAuthError`, `logError`,
  `formatErrorMessage`. Shared types: `HistoryEntry`, `ToolStatusEntry`, `ToolStatusFns`, `HitlFns`.
* **`hooks/useSpinner.ts`**: Bridges mutable `SpinnerFns` callbacks → React dispatch for spinner state.
* **Callback bridge pattern**: `cli.ts` creates mutable callback objects (`SpinnerFns`, `ToolStatusFns`, `HitlFns`)
  with no-op defaults. `App.tsx` overrides them via `useEffect` to dispatch React actions. This avoids stale
  closures since `adaptTools()` captures functions at init time.

### **Tools (`src/tools/`)**

* **`FileSystem`**: Tools for `read_file`, `write_file`, `list_directory`, `patch_file`, `get_file_info`,
  `create_directory`, `move_file`, `delete_file`. Includes **Path Sandboxing** logic.
* **`Search`**: `search_files` (regex grep) and `find_files` (glob discovery).
* **`Shell`**: `run_shell_command` for executing workspace tasks.
* **`Web`**: `web_fetch` for fetching external content.
* **`ai-sdk-adapter.ts`**: Converts Pistachio `Tool[]` → AI SDK `ToolSet` with HITL, spinner bridge,
  and truncation preserved inside `tool.execute()` wrappers.

---

## 2. Safety & Security Layer

### **2.1 Path Sandboxing**

All file system tools use a `validatePath` helper that ensures every request stays within `process.cwd()`. It prevents
directory traversal attacks (`../../`).

### **2.2 Human-in-the-Loop (HITL)**

The `Tool` interface includes an `isSafe` flag.

* **Safe Tools** (Read-only): Executed automatically.
* **Unsafe Tools** (Write/Shell): Trigger a `confirm` prompt in the CLI. The agent waits for user approval before
  execution.

---

## 3. UI/UX Philosophy

Pistachio uses **Ink** (React for CLI) for all terminal rendering:

* **Declarative**: All UI is React components rendered by Ink's Yoga flexbox engine — no manual ANSI cursor control.
* **`<Static>` for history**: Completed messages, tool statuses, and timing go into Ink's `<Static>` list — they never
  re-render.
* **State machine**: Single `useReducer` in `App.tsx` manages all phase transitions.
* **Callback bridges**: `cli.ts` ↔ `App.tsx` communicate via mutable callback objects (`SpinnerFns`, `ToolStatusFns`,
  `HitlFns`).
* **Gradients**: `gradient-string` for the "Pistachio" banner.
* **Icons**: `figures` for consistent status indicators.
* **Streaming**: Real-time token delivery via React state updates.
* **Markdown**: `marked` + `marked-terminal` for rich LLM responses.

---

## 4. Flow of a Request

```mermaid
sequenceDiagram
    participant U as User (CLI)
    participant CM as ContextManager
    participant CI as CodebaseIndexer
    participant TM as TokenManager
    participant AS as AI SDK (LLM)

    U->>CM: loadContext()
    CM->>CM: Walk Directory (respect .gitignore)
    CM->>CI: index(files)
    CI->>CI: Parse Signatures (Regex/Tree-sitter)
    CI->>CI: Rank by Import Graph
    CI-->>CM: repoMap (Signatures)
    CM->>TM: pruneMessages(history + repoMap)
    TM-->>U: Final Prompt (Context + Map)
    U->>AS: generateText() / streamText()
```

1. **Input**: User types in `<InputPrompt />`. `@file` / `@url` mentions expanded by `expandMentions()`.
2. **Context**: `ContextManager` re-scans the workspace for changes, updates the file tree, and generates a structural "
   Repo Map" via `CodebaseIndexer`.
    * **Parsing**: Signatures are extracted while omitting logic bodies.
    * **Ranking**: Files are prioritized based on dependency frequency (inbound imports).
3. **Prune**: `TokenManager` ensures the history and repo map fit in the 100k token window using atomic group pruning.
4. **Call**: AI SDK's `generateText()` or `streamText()` sends the pruned history + system prompt (including the repo
   map) + tool definitions to the provider.
5. **Tool loop**: AI SDK's `stopWhen: stepCountIs(10)` handles the tool-call loop automatically:
    * If `!isSafe`, the `HitlFns` bridge triggers `<HitlConfirm />` for user permission.
    * `ToolStatusFns` bridge reports tool start/end → rendered as tick/cross in `<Static>`.
    * Tool output truncated to 20k chars.
6. **Stream**: Response chunks update React state → rendered live; completed response goes to `<Static>`.

---

## 5. Current Project State (v0.1.8)

The project has transitioned from a manual Node.js CLI to a **declarative React-based architecture (Ink)** with
structural codebase awareness.

* **Core Intelligence**: Powered by Vercel AI SDK with automatic tool loops.
* **Context Fidelity**: The structural Repo Map provides the agent with deep navigation capabilities without high token
  costs.
* **UI Reliability**: Input and cursor glitches are resolved via the `LineEditor` and `useState` synchronization.
* **Module System**: Fully ESM-compliant to support the latest industry-standard libraries.
