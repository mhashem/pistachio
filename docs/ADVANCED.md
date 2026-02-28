# Advanced Pistachio Features

## 1. Multi-Agent Orchestration (Sprint 44+)

Pistachio doesn't just call a single LLM. For complex tasks, it uses a **Recursive Pipeline**:
- **Triage Agent**: Determines if the user's request is a feature, bug fix, or general inquiry.
- **Architect (Planner)**: Generates a high-level step-by-step implementation plan.
- **Coder (Implementer)**: Executes the plan, modifying files and adding tests.
- **Critic (Reviewer)**: Validates the changes against security and style guidelines.
- **Inspector (Verifier)**: Runs the tests and interprets logs.

The pipeline is **Self-Correcting**:
If the Reviewer or Verifier finds an issue, they generate a "Reflection" that is fed back into the Implementer's context for a second attempt.

## 2. Model Context Protocol (MCP)

Pistachio can be extended with any **MCP Server**:
1.  Add a `.mcp.json` file to your project root.
2.  Define the MCP servers (e.g., Slack, GitHub, Postgres).
3.  Pistachio will automatically discover and register these as new tools at startup.

```json
{
  "mcpServers": {
    "my-postgres": {
      "command": "npx",
      "args": ["-y", "@mcp/server-postgres", "--connection-string", "postgres://..."]
    }
  }
}
```

## 3. Language Server Protocol (LSP)

Pistachio automatically detects the primary language of your project (e.g., TypeScript, Go, Python, Rust) and attempts to connect to a local LSP server.
- **`lsp_diagnostics`**: Agent can see real-time compile errors.
- **`lsp_hover`**: Agent can read JSDoc and type definitions.
- **`lsp_definition`**: Agent can jump to the source of any symbol.

## 4. Lifecycle Hooks

You can define custom behavior for different session events in `.agent/hooks.json`.
- **`SessionStart`**: Run a setup script or initialize a database.
- **`PreToolExecute`**: Validate a tool's arguments before it runs.
- **`PostMessageComplete`**: Send a notification or log a metric.

## 5. Security & Sandboxing

Pistachio uses a tiered security model:
1.  **Read-Only Path Validation**: All tools are restricted to the project root.
2.  **Destructive Pattern Matching**: Regex-based detection for `rm`, `chmod`, etc.
3.  **Human-in-the-Loop**: All file writes and shell commands require explicit user approval (unless `autoConfirmTools` is set).
4.  **Process Isolation**: On macOS, `sandbox-exec` is used to limit the shell process's network and filesystem access. On Linux, `bwrap` (Bubblewrap) is used.
