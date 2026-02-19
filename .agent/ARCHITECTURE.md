# Pistachio - Architecture Documentation

## Overview

Pistachio is built on **Hexagonal Architecture** principles, ensuring that the core logic is isolated from external LLM providers and CLI frameworks.

---

## 1. Component Breakdown

### **Core (`src/core/`)**
*   **`AgentCore`**: The central brain. Orchestrates the loop: User Input -> Context Enrichment -> LLM Call -> Tool Execution (with HITL) -> Response.
*   **`TokenManager`**: Uses `js-tiktoken` to count tokens and prune conversation history (sliding window) to prevent context overflow.
*   **`ContextManager`**: Scans `.agent/` for instructions and generates a project-wide file tree index while respecting `.gitignore`.
*   **`PromptBuilder`**: Constructs the final system prompt by combining persona, project metadata, file structure, and skills.

### **Providers (`src/providers/`)**
*   Adapters for different LLMs.
*   **`GeminiProvider`**: Uses `@google/generative-ai` SDK. Supports streaming and tool calling.
*   **`OpenAIProvider`**: Implements the standard OpenAI chat completion interface.

### **Tools (`src/tools/`)**
*   **`FileSystem`**: Tools for `read_file`, `write_file`, and `list_directory`. Includes **Path Sandboxing** logic.
*   **`Shell`**: `run_shell_command` for executing workspace tasks.

---

## 2. Safety & Security Layer

### **2.1 Path Sandboxing**
All file system tools use a `validatePath` helper that ensures every request stays within `process.cwd()`. It prevents directory traversal attacks (`../../`).

### **2.2 Human-in-the-Loop (HITL)**
The `Tool` interface includes an `isSafe` flag.
*   **Safe Tools** (Read-only): Executed automatically.
*   **Unsafe Tools** (Write/Shell): Trigger a `confirm` prompt in the CLI. The agent waits for user approval before execution.

---

## 3. UI/UX Philosophy

Pistachio uses a modern, high-signal terminal interface:
*   **Gradients**: `gradient-string` for the "Pistachio" banner.
*   **Icons**: `figures` for consistent status indicators (✅, ⚠️, ℹ️).
*   **Streaming**: Real-time token delivery to the terminal.
*   **Markdown**: Full terminal rendering for rich LLM responses.

---

## 4. Flow of a Request

1.  **Input**: User types a request.
2.  **Prune**: `TokenManager` ensures the history fits in the window.
3.  **Context**: `ContextManager` refreshes the file tree and loads skills.
4.  **Call**: LLM receives context, history, and tool definitions.
5.  **Tools**: If LLM calls a tool:
    *   If `!isSafe`, ask User for permission.
    *   Execute tool and return result to LLM.
6.  **Stream**: Return the final answer to the user via terminal Markdown.
