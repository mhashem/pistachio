# OpenCode Architecture

OpenCode is designed as a modular, provider-agnostic AI coding agent. It follows a client/server architecture to allow the agent to be "driven" by different interfaces (CLI, Desktop, Mobile) while maintaining a centralized state and orchestration logic.

## 1. Monorepo Structure
The project uses **Bun workspaces**.
- `packages/opencode`: The core engine, containing the server, CLI, agent logic, and tool implementations.
- `packages/sdk`: The `@opencode-ai/sdk/v2` used by clients to communicate with the server.
- `packages/util`: Shared utility libraries.
- `packages/ui`: Shared UI components (mostly for web/desktop).
- `packages/desktop`: A Tauri-based desktop application.

## 2. Client/Server Model
The CLI acts as a thin client to a Hono-based server.
- **Local Mode**: When running `opencode run`, it bootstraps a local server instance in-process using `Server.App().fetch`.
- **Remote Mode**: The CLI can attach to a remote server using the `--attach` flag.
- **Communication**: All interaction happens via a REST API and a Server-Sent Events (SSE) stream for real-time updates.

## 3. Technology Stack
- **Runtime**: [Bun](https://bun.sh/)
- **API Framework**: [Hono](https://hono.dev/)
- **LLM Integration**: [Vercel AI SDK](https://sdk.vercel.ai/)
- **Database**: SQLite (via `bun:sqlite`) for session persistence.
- **Parsing**: [Tree-sitter](https://tree-sitter.github.io/tree-sitter/) for code and command analysis.

## 4. Key Components
- **Server**: (`packages/opencode/src/server/server.ts`) Handles routing, session management, and project indexing.
- **Session**: (`packages/opencode/src/session/`) Manages the state of a conversation, message history, and LLM orchestration.
- **Agent**: (`packages/opencode/src/agent/`) Defines agent personalities and their permission boundaries.
- **Tool**: (`packages/opencode/src/tool/`) Implementations of capabilities like `bash`, `read`, `edit`, and `webfetch`.
