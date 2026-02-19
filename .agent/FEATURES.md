# Pistachio - Feature Documentation

This document tracks the implemented features and capabilities of the Pistachio AI Code Agent, organized by development phases.

## Phase 1: Foundation Hardening & Architecture (DONE)
*Goal: Solidify the core engine and ensure robust LLM interactions.*

- [x] **LLM Agnostic Provider Interface**: Architecture supports multiple providers (`GeminiProvider`, `OpenAIProvider`, `MockProvider`).
- [x] **Official SDK Integration**: `GeminiProvider` refactored to use `@google/generative-ai` for enhanced stability and streaming.
- [x] **Secure Configuration Management**: Implementation of a persistent configuration system for API keys and model preferences.
- [x] **Structured Logging**: Debug logs are written to `.agent/logs/debug.log` with rotation support.
- [x] **Custom Gemini Support**: Ability to connect to custom Gemini endpoints with TLS control and proxy support.

## Phase 2: High-Fidelity UX/UI (IN PROGRESS)
*Goal: Make the CLI feel alive, responsive, and visually polished.*

- [x] **Real-time Streaming**: Token-by-token text streaming in the CLI for immediate feedback.
- [x] **Markdown Terminal Rendering**: Rich text formatting (bold, code blocks, lists) rendered directly in the terminal using `marked`.
- [x] **Pistachio Gradient Banner**: A professional, branded startup experience using `gradient-string` and `figlet` (Green & Red gradient).
- [x] **Interactive Tool Feedback**: Real-time status updates using `ora` spinners and `figures` for tool execution states.
- [x] **Polished UI Icons**: Used `figures` library for cleaner User/Agent labels (e.g., `❯ You:`, `▶ Agent:`).
- [x] **Visual Separators**: Dynamic terminal-width horizontal lines between conversation turns for better readability.

## Phase 3: Advanced Context & Skills (DONE)
*Goal: Make the agent "smart" about the project and extensible.*

- [x] **Token Management & Pruning**: 
    - Integrated `js-tiktoken` for accurate token estimation.
    - Implemented a "Sliding Window" strategy that prunes history to 100k tokens while preserving the system prompt.
- [x] **Automated Project Indexing**:
    - **File Tree Generation**: Automatically scans the workspace to build a visual tree structure.
    - **Gitignore Respect**: Uses the `ignore` library to exclude `node_modules`, `.git`, and user-defined patterns from the context.
- [x] **Dynamic System Prompt**: `PromptBuilder` now injects the current directory structure and project metadata into the LLM's context.
- [x] **Robust Skill Extraction**: Enhanced Markdown parser to extract specialized instructions and descriptions from `SKILLS.md`.

## Phase 4: Safety & Security (DONE)
*Goal: Ensure the agent is safe to use in any environment.*

- [x] **Human-in-the-Loop (HITL)**: 
    - Mandatory user confirmation for "side-effect" tools (`write_file`, `run_shell_command`).
    - Custom, context-aware confirmation messages explaining what the agent intends to do.
    - Automatic execution for read-only "safe" tools.
- [x] **Path Sandboxing**:
    - Strict validation of all file-system operations.
    - Prevents the agent from reading or writing files outside the project's workspace root.

---
*Last Updated: Thursday, February 19, 2026*
