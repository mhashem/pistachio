# Pistachio Features

Pistachio is packed with features designed for professional software engineering workflows.

## 1. Multi-Provider LLM Support
Unified adapter for the industry's leading LLMs:
- **Gemini (Google)**: Full support for Gemini 1.5 Pro/Flash and 2.0 models via Vertex AI (OAuth2).
- **Claude (Anthropic)**: Native support for Claude 3.5 Sonnet and Opus.
- **OpenAI**: Support for GPT-4o and O1 models.
- **Ollama (Local)**: Connect to any locally running model (llama3.2, deepseek-coder, etc.) via Ollama's API.
- **Mock**: For testing and offline development.

## 2. Advanced Multi-Agent Orchestration
Pistachio 2.5 introduced a recursive multi-agent pipeline:
- **Recursive State Machine**: Moves between Planning, Implementation, Review, and Verification phases. If a reviewer finds a bug, the agent can loop back to implementation automatically.
- **Reflexion Loop**: Agents learn from failures. If a shell command or test fails, the error is injected into the next "Thought" for self-correction.
- **Specialized Roles**: Profiles for Architect (Planner), Coder (Implementer), Critic (Reviewer), and Inspector (Verifier).

## 3. High-Fidelity Terminal UI (Ink)
- **Streaming Responses**: Real-time token delivery with Markdown rendering.
- **Collapsible Tool Blocks**: See exactly which tools are running and their outputs without cluttering the screen.
- **Live Spinners & Status Indicators**: Visual feedback for every stage of the agent's process.
- **Rich Input**: History (100+ entries), multi-line support (Shift+Enter), and slash commands.

## 4. Deep Context Intelligence
- **Symbol Indexing**: Uses LSP (Language Server Protocol) and Tree-sitter to extract class/function/method signatures.
- **Repo Mapping**: Generates a graph-based structural map of the project to help the LLM navigate large codebases.
- **Mention System**: Use `@filename`, `@url`, or `@folder` in your prompts to explicitly inject context.

## 5. Safety & Guardrails
- **Human-in-the-Loop (HITL)**: Mandatory user approval for `write_file`, `edit_file`, and `run_shell_command`.
- **Path Sandboxing**: Prevents the agent from accessing files outside your project directory.
- **Destructive Pattern Detection**: Warns the user if the agent attempts to run potentially dangerous commands (e.g., `rm -rf /`).
- **OS-Level Sandboxing**: Support for `sandbox-exec` (macOS) and `bwrap` (Linux).

## 6. Developer Ecosystem
- **MCP (Model Context Protocol)**: Load custom tools from any MCP server.
- **LSP Integration**: Real-time diagnostics, hover info, and definition jumping.
- **Git Native**: Built-in tools for status, diff, commit, and isolated worktree creation.
- **Lifecycle Hooks**: Project-specific hooks that run on session start, tool execution, or message completion.
