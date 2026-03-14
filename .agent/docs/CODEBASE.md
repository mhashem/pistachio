# Codebase Architecture

Pistachio is designed with modularity and type safety at its core. It follows a hexagonal-inspired architecture where the agent logic is decoupled from the UI and provider layers.

## Directory Structure

### `src/core/`
The brain of the operation.
- **`agent.ts`**: The primary `AgentCoreV2` class that manages the LLM conversation loop and tool execution.
- **`orchestration/`**: Contains the logic for multi-agent pipelines (`orchestrator.ts`) and agent role definitions (`profiles.ts`).
- **`context-manager.ts`**: Orchestrates workspace scanning, `.agent/` metadata loading, and skill injection.
- **`config.ts`**: Persistent configuration management using `conf`.
- **`indexer/`**: Structural signature extraction using Tree-sitter and repo map generation.
- **`session-store.ts`**: Persistence layer for chat history using SQLite.
- **`worktree.ts`**: Git worktree isolation logic.

### `src/providers/`
LLM provider adapters.
- **`ai-sdk/`**: Implementation of the Vercel AI SDK adapters for Gemini, Claude, OpenAI, and Ollama.
- **`transform.ts`**: Middleware for LLM calls (e.g., caching, prompt injection).

### `src/tools/`
Individual tool implementations.
- **`file-system.ts`**: `read_file`, `write_file`, `edit_file`, etc.
- **`shell.ts`**: Execution of system commands.
- **`git.ts`**: Native git integration.
- **`lsp-tools.ts`**: Tools that communicate with local Language Servers.
- **`ai-sdk-adapter.ts`**: The bridge that converts Pistachio `Tool` classes into AI SDK compatible `ToolSet` objects, handling HITL and UI updates.

### `src/ui/`
The Ink (React for CLI) component library.
- **`App.tsx`**: The root container and state manager.
- **`ToolCallBlock.tsx`**: Renders the status and output of agent actions.
- **`AgentMessage.tsx`**: Renders the LLM's streaming response.
- **`InputPrompt.tsx`**: A sophisticated terminal input component with history and shortcuts.

### `src/sandbox/`
Security enforcement.
- **`sandbox.ts`**: OS-level sandboxing logic for macOS/Linux.
- **`destructive-patterns.ts`**: Detection of dangerous shell commands.

### `src/lsp/` & `src/mcp/`
Protocol clients for Language Servers and Model Context Protocol.

## Key Design Patterns

### 1. The Tool Registry
Tools are defined as classes implementing the `Tool` interface. They are then adapted for the AI SDK. This allows tools to be used both in the main agent loop and within sub-agents or MCP loaders.

### 2. UI Callback Bridging
Since the agent loop runs outside the React render cycle, `cli.ts` provides a set of mutable callback objects (`hitlFns`, `spinnerFns`) to the agent. `App.tsx` "plugs into" these callbacks using `useEffect` to trigger UI state updates.

### 3. Progressive Context Pruning
The `TokenManager` uses a tiered approach to context:
1.  **System Prompt**: Fixed instructions.
2.  **Recent History**: Highest priority.
3.  **Repo Map**: Structural overview.
4.  **Pruning**: Old messages are removed or summarized when the context window (default 100k) is exceeded.
