# Pistachio - Professional AI Code Agent CLI

## 1. Project Overview

**Pistachio** is a production-grade AI Code Agent built with **TypeScript** and **Node.js**. It's designed to be a lightweight, extensible, and LLM-agnostic CLI tool for developers to automate workspace tasks like code generation, refactoring, and project indexing.

### **Key Features**
*   **LLM-Agnostic**: Supports Gemini (Google Generative AI SDK), OpenAI, and Mock providers.
*   **Pistachio UI/UX**: High-signal CLI with gradients, icons, and real-time streaming.
*   **Context-Aware**: Indexes the workspace (respecting `.gitignore`) and loads domain-specific skills from `.agent/SKILLS.md`.
*   **Safety-First**: Implements path sandboxing (prevents access outside the workspace) and Human-in-the-Loop (HITL) for side-effect tools.
*   **Token-Efficient**: Uses a sliding window with `js-tiktoken` to manage 100k token context windows.

---

## 2. Tech Stack

*   **Runtime**: Node.js 20+
*   **Language**: TypeScript 5.x (Strict)
*   **Intelligence**: @google/generative-ai (Gemini), OpenAI SDK.
*   **CLI UX**: Commander, Inquirer, Chalk, Gradient-string, Figures, Ora.
*   **Markdown**: Marked, Marked-terminal.
*   **Tokenization**: Js-tiktoken.
*   **Testing**: Vitest.

---

## 3. Directory Structure

*   `src/cli.ts`: Main entry point and CLI interface.
*   `src/core/`: Central agent logic, context, tokens, and prompt building.
*   `src/providers/`: LLM-specific adapters.
*   `src/tools/`: Workspace interaction tools (FS, Shell).
*   `src/types/`: Interfaces and shared types.
*   `.agent/`: Project metadata, skills, and persona guidance.

---

## 4. Current Goal

We are currently in the **Distribution & Polish** phase, focusing on:
1.  Adding utility commands like `/clear`, `/help`, and `/history`.
2.  Refining the developer documentation and agent instructions.
3.  Ensuring 100% build and test reliability.
