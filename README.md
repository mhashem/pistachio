# Pistachio

Pistachio is a prototype AI Code Agent CLI built with TypeScript. It is designed to be an extensible, LLM-agnostic
developer assistant that
understands project context and leverages a modular "Skill" system.

## 🚀 Intent

The primary goal of Pistachio is to provide a production-grade, interactive CLI that can:

- **Understand Context:** Automatically discover and ingest project-specific documentation from `.agent/` and `.agents/`
  directories.
- **Execute Skills:** Perform complex workflows defined in `SKILLS.md` using a structured guidance system.
- **Interact with Workspace:** Safely read/write files and execute shell commands with user confirmation.
- **Remain Flexible:** Swap between different LLM providers (starting with Gemini 1.5 Pro) without changing the core
  orchestration logic.

## 🏗 Architecture

Pistachio follows a **Hexagonal Architecture (Ports and Adapters)** to ensure strict separation of concerns:

- **Core Engine (`src/core/`):**
    - `AgentCore`: Orchestrates the conversation history and the tool execution loop.
    - `ContextManager`: Scans the workspace for `.agent/` and `.agents/` to load `PROJECT.md` and `SKILLS.md`.
    - `PromptBuilder`: Dynamically assembles the system prompt based on the loaded context.
- **Providers (`src/providers/`):** Implementation of the `LLMProvider` interface (e.g., `GeminiProvider`).
- **Tools (`src/tools/`):** Standard workspace interaction tools (e.g., `file-system`, `shell`).
- **CLI (`src/cli.ts`):** Interactive REPL built with `commander` and `inquirer`.

## 📂 Project Structure

```text
src/
├── core/           # Business logic & orchestration
├── providers/      # LLM adapters (Gemini, Mock, etc.)
├── tools/          # Workspace interaction tools (FS, Shell)
├── commands/       # CLI command definitions
├── types/          # TypeScript interfaces and shared types
└── cli.ts          # Entry point
```

## 🛠 Installation

### Prerequisites

- [Node.js](https://nodejs.org/) (v20 or higher)
- [npm](https://www.npmjs.com/)
- A Google Gemini API Key

### 1. Clone and Install Dependencies

```bash
git clone <repository-url>
cd pistachio
npm install
```

### 2. Configure Environment

Create a `.env` file in the root directory:

```env
GEMINI_API_KEY=your_api_key_here
```

### 3. Build the Project

```bash
npm run build
```

## 🌍 Global Deployment

To install Pistachio as a system-wide command (`pistachio`), use `npm link`:

```bash
# From the project root
npm run build
npm link
```

Now you can run the agent from any directory using:

```bash
pistachio chat
```

## 📖 Usage

Start the interactive session:

```bash
pistachio chat
```

### Commands

- `chat`: Starts the interactive AI agent loop.
- `/help`: Displays available commands (within the chat).
- `/exit`: Ends the session.

## 🧠 Contextual Awareness

The agent automatically looks for a `.agent/` folder in your current working directory to enrich its knowledge:

- `PROJECT.md`: General description of the project.
- `SKILLS.md`: Definitions of specialized tasks the agent can perform.

---
*Built with ❤️ and TypeScript.*
