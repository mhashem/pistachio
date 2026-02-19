# Code Agent Requirements

This document outlines the requirements and high-level design for a command-line based AI code agent. The agent is
intended to assist developers by
automating common development tasks, understanding the project context, and leveraging a predefined set of skills.

## 1. High-Level Goals

* **Developer Assistance:** The primary goal is to create an AI agent that can effectively assist developers with coding
  tasks within their local
  workspace.
* **Context-Awareness:** The agent must be able to understand the context of the project it's working on, including the
  project structure,
  dependencies, and available skills.
* **Extensibility:** The agent's capabilities should be easily extendable through a "skills" system.
* **LLM Agnosticism:** The agent should not be tied to a specific Large Language Model (LLM). It should be possible to
  swap out the underlying LLM
  with minimal effort.
* **Interactive Experience:** The agent must provide an interactive and intuitive command-line interface (CLI) for
  developers.

## 2. Core Features

### 2.1. Interactive CLI

The agent will be a CLI tool, similar to `gemini-cli`, `claude-code`, or `copilot-cli`. It should support:

* **Conversational Interface:** A chat-like interface where developers can interact with the agent.
* **Command Palette:** A set of commands to perform specific actions (e.g., `/help`, `/skills`, `/run`).
* **Tool Usage:** The agent will have access to a set of tools to interact with the developer's workspace (e.g.,
  `read_file`, `write_file`,
  `run_shell_command`).

### 2.2. LLM Agnostic Architecture

The agent's architecture must separate the core logic from the LLM interaction. This can be achieved through a "
provider" model.

* **Provider Interface:** Define a `LLMProvider` interface that all LLM providers must implement. This interface will
  define methods for generating
  text, using tools, etc.
* **Concrete Providers:** Implement concrete provider classes for different LLMs (e.g., `GeminiProvider`,
  `OpenAIProvider`, `ClaudeProvider`).
* **Configuration:** The agent will be configured to use a specific provider at runtime.

### 2.3. Skill and Context Management

The agent must be able to discover and use skills defined in the project.

* **Workspace Scanning:** On startup, the agent will scan the workspace for `.agent/` and `.agents/` directories.
* **Context Loading:** The agent will read the contents of these directories to enrich its context. This includes
  `PROJECT.md`, `SKILLS.md`, and other
  relevant documents.
* **Skill Execution:** The agent will use the loaded skills to understand how to perform specific tasks. When a user's
  request matches a skill's
  description, the agent will follow the instructions in the skill.

### 2.4. Workspace Interaction

The agent needs to interact with the developer's workspace. This will be done through a set of secure and well-defined
tools.

* **File System Tools:** `read_file`, `write_file`, `list_directory`.
* **Shell Command Tool:** `run_shell_command` to execute shell commands. This tool should have safeguards in place to
  prevent the execution of
  malicious commands.
* **Web Fetch Tool:** `web_fetch` to fetch content from URLs.

## 3. Technical Requirements

### 3.1. Language and Runtime

* **Language:** TypeScript
* **Runtime:** Node.js

### 3.2. Recommended Libraries

* **CLI Framework:** [Commander.js](https://github.com/tj/commander.js/) or [oclif](https://oclif.io/) for building the
  CLI structure.
* **Interactive Prompts:** [Inquirer.js](https://github.com/SBoudrias/Inquirer.js) for interactive prompts and
  questions.
* **Configuration:** [dotenv](https://github.com/motdotla/dotenv) for managing environment variables and configuration.
* **HTTP Client:** [axios](https://axios-http.com/) or the built-in `fetch` API for making requests to LLM providers.
* **Markdown Parsing:** [marked](https://github.com/markedjs/marked) or a similar library to parse `SKILLS.md` and other
  markdown files.

### 3.3. Project Structure (Example)

```
src/
├── agent.ts           # Core agent logic
├── cli.ts             # CLI entry point
├── commands/          # CLI commands
│   ├── chat.ts
│   └── skills.ts
├── providers/         # LLM providers
│   ├── base.ts
│   ├── gemini.ts
│   └── openai.ts
├── skills/            # Skill management
│   ├── loader.ts
│   └── executor.ts
├── tools/             # Workspace interaction tools
│   ├── file-system.ts
│   └── shell.ts
└── types/             # TypeScript types and interfaces
    ├── agent.ts
    ├── provider.ts
    └── skill.ts
```

## 4. Best Practices

### 4.1. Extensibility and Modularity

* **Plugin System:** Design the agent with a plugin system in mind. This will allow for the easy addition of new
  commands, tools, and LLM providers.
* **Separation of Concerns:** Keep the core agent logic, CLI, providers, and tools in separate modules.

### 4.2. Configuration

* **Centralized Configuration:** Use a centralized configuration file (e.g., `~/.config/code-agent/config.json`) to
  store settings like the current
  LLM provider, API keys, etc.
* **Environment Variables:** Support the use of environment variables for sensitive information like API keys.

### 4.3. Error Handling

* **Graceful Error Handling:** Implement graceful error handling to prevent the agent from crashing.
* **Verbose Logging:** Provide a verbose logging option (`--verbose`) to help with debugging.

### 4.4. Testing

* **Unit Tests:** Write unit tests for individual components, especially the tools and LLM providers.
* **Integration Tests:** Write integration tests to ensure that all the components work together as expected.
* **Mocking:** Use mocking libraries like [Jest](https://jestjs.io/) or [Vitest](https://vitest.dev/) to mock external
  services and file system
  interactions.

## 5. Workflow Example

This example demonstrates how the agent would use the `create-report` skill.

1. **User Prompt:** The user enters the prompt:
   `create a new report called "Error Log" from the data in /data/error_log.json`.

2. **Skill Discovery:** The agent's core logic, which has already loaded the `SKILLS.md` file, identifies that the
   user's prompt matches the
   `create-report` skill.

3. **Skill Execution:** The agent's "skill executor" starts following the instructions in the `create-report` skill.

4. **Information Gathering:** The skill executor sees that it needs more information (column definitions). It uses the
   `ask_user` tool to prompt the
   user for the column definitions.

5. **Tool Usage:** Once all the information is gathered, the skill executor uses the `write_file` tool to create the new
   report configuration file in
   `features/reports/config/`.

6. **File Modification:** The executor then uses the `read_file` and `write_file` tools to update the
   `features/reports/config/index.ts` and
   `data/navigation.json` files.

7. **Completion:** Finally, the agent informs the user that the report has been created and provides instructions on how
   to view it.
