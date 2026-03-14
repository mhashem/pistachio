# Pistachio Overview

Pistachio is an autonomous, production-grade AI Code Agent CLI built with TypeScript and Node.js. It leverages the Vercel AI SDK to provide a unified, multi-provider interface (Gemini, OpenAI, Claude, Ollama) for local and cloud-based LLMs.

## Core Mission
To provide developers with a powerful, transparent, and safe agent that can understand, navigate, and modify complex codebases while maintaining a high-fidelity terminal UI.

## Key Philosophies
- **Autonomous but Accountable**: Uses a ReAct (Reasoning + Acting) loop with mandatory "Human-in-the-Loop" (HITL) confirmations for any side-effect tools (file writes, shell commands).
- **Context-Aware**: Automatically builds a structural "Repo Map" of the codebase using Tree-sitter and symbol indexing to give the LLM deep awareness without overwhelming it with token usage.
- **Transparent Reasoning**: Every action the agent takes is preceded by a "Thought" process, which is streamed to the user.
- **Developer-Centric UX**: A rich terminal UI powered by Ink (React for CLI), featuring streaming responses, collapsible tool blocks, and real-time status indicators.
- **Extensible**: Supports custom tools via MCP (Model Context Protocol), custom agent profiles, and lifecycle hooks.
