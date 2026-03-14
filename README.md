# Pistachio

Pistachio is an AI Code Agent CLI built with TypeScript. It is an extensible, LLM-agnostic developer assistant that understands project context, executes tools safely, and supports multiple LLM providers out of the box.

**Current version:** 0.2.17

## Documentation

For a deep dive into Pistachio's features and architecture, check out the following guides:

- **[Overview](.agent/docs/OVERVIEW.md)**: Introduction and high-level purpose.
- **[Features](.agent/docs/FEATURES.md)**: Detailed list of capabilities.
- **[Codebase Architecture](.agent/docs/CODEBASE.md)**: Deep dive into the directory structure and design.
- **[Usage Guide](.agent/docs/USAGE.md)**: How to install, configure, and run Pistachio.
- **[Advanced Guide](.agent/docs/ADVANCED.md)**: MCP, LSP, Hooks, Sandboxing, and Multi-agent orchestration.
- **[Tool Reference](.agent/docs/TOOLS.md)**: Complete list of all 30+ built-in tools.

## Features

- **Multi-provider** — Gemini, OpenAI, Claude (Anthropic), and Ollama with a single CLI
- **30+ built-in tools** — file system, git, search, code intelligence, web fetch, shell, LSP, sub-agents, and more
- **Context-aware** — automatically ingests `.agent/` project docs to enrich the system prompt
- **Interactive Ink UI** — rich terminal interface with streaming output, tool status indicators, and HITL confirmation
- **Headless mode** — pipe prompts in or use `--print` for CI/scripting
- **Server mode** — REST + SSE API (`pistachio serve`)
- **Enterprise-ready** — OAuth2 auth, Bearer token auth, custom proxy endpoints, blocking (non-streaming) mode, TLS certificate support
- **Multi-agent orchestration** — hybrid Reflexion + ReAct pipeline with complexity triage, plan/review gates, and self-improving retries
- **Session cost tracking** — real-time token usage and cost estimates with optional budget limits
- **Extensible** — hooks system, MCP tool servers, custom slash commands, agent profiles

## Quick Start

### Prerequisites

- [Node.js](https://nodejs.org/) v20+
- npm

### Install

```bash
git clone <repository-url>
cd pistachio
npm install
npm run build
```

### First Run

On first launch, Pistachio shows an interactive onboarding wizard that lets you pick a provider and enter your API key:

```bash
pistachio chat
```

You can also configure everything upfront:

```bash
pistachio config set provider gemini
export GEMINI_API_KEY=your_key
pistachio chat
```

### Global Installation

```bash
npm run build && npm link
```

Now `pistachio` is available system-wide.

---

## Usage Guide

### Provider Overview

Pistachio supports four LLM providers via the [Vercel AI SDK](https://ai-sdk.dev/):

| Provider | Config value | Default model | API key required | SDK package |
|----------|-------------|---------------|------------------|-------------|
| Gemini | `gemini` | `gemini-2.5-flash` | Yes (OAuth2) | `@ai-sdk/google` |
| OpenAI | `openai` | `gpt-4o` | Yes | `@ai-sdk/openai` |
| Claude | `claude` | `claude-opus-4-6` | Yes | `@ai-sdk/anthropic` |
| Ollama | `ollama` | `llama3.2` | No (local) | `ollama-ai-provider` |

Switch providers at any time:

```bash
pistachio config set provider <gemini|openai|claude|ollama>
```

Or override for a single session:

```bash
pistachio chat --provider openai
```

### Model Selection (All Providers)

Every provider supports model selection through the same config key:

```bash
# Persistent (saved to config)
pistachio config set model <model-name>

# View current model
pistachio config get model
```

Provider-specific environment variables override the config value (see each provider section below).

### Per-Model Parameter Overrides

Fine-tune LLM parameters for specific models:

```bash
pistachio config set modelOverrides '{"gpt_4o": {"temperature": 0.5, "maxOutputTokens": 4096}, "gemini_2_5_flash": {"topK": 40}}'
```

Model IDs are sanitized (dashes become underscores). Available parameters: `temperature`, `topP`, `topK`, `maxOutputTokens`.

---

## Ollama (Local Models)

[Ollama](https://ollama.com/) lets you run open-source LLMs locally. Pistachio connects to your local Ollama server — no API key, no cloud, fully private.

### Prerequisites

1. Install Ollama: https://ollama.com/download
2. Pull a model:

```bash
ollama pull llama3.2          # Default model
ollama pull codellama:13b     # Code-focused model
ollama pull deepseek-coder-v2 # Another coding model
ollama pull qwen2.5-coder:7b  # Lightweight coding model
ollama pull mistral            # General purpose
```

3. Ollama must be running (`ollama serve` or the Ollama desktop app).

### Basic Setup

```bash
pistachio config set provider ollama
pistachio chat
```

That's it. No API key needed. Pistachio connects to `http://localhost:11434` by default.

### Selecting an Ollama Model

You can use **any model you've pulled** with `ollama pull`. Set it via config or environment variable:

```bash
# Via config (persistent)
pistachio config set model codellama:13b

# Via environment variable (per-session, overrides config)
export OLLAMA_MODEL=deepseek-coder-v2
pistachio chat

# Or inline
OLLAMA_MODEL=qwen2.5-coder:7b pistachio chat
```

To see what models you have available locally:

```bash
ollama list
```

Use any name from that list as the model value.

### Common Ollama Models for Coding

| Model | Size | Best for |
|-------|------|----------|
| `llama3.2` | 3B | Quick tasks, lightweight (default) |
| `llama3.1:8b` | 8B | Balanced general-purpose |
| `llama3.1:70b` | 70B | Highest quality (requires ~40GB RAM) |
| `codellama:13b` | 13B | Code generation and understanding |
| `deepseek-coder-v2` | 16B | Strong code generation |
| `qwen2.5-coder:7b` | 7B | Lightweight code assistant |
| `mistral` | 7B | General purpose |

### Custom Ollama Host

If Ollama runs on a different machine or port:

```bash
# Via config (persistent)
pistachio config set ollamaHost http://192.168.1.100:11434

# Via environment variable (per-session)
export OLLAMA_HOST=http://my-gpu-server:11434
pistachio chat
```

### Example: Full Ollama Workflow

```bash
# 1. Pull a coding model
ollama pull deepseek-coder-v2

# 2. Configure Pistachio
pistachio config set provider ollama
pistachio config set model deepseek-coder-v2

# 3. Start coding
pistachio chat

# Or as a one-liner for a different model:
OLLAMA_MODEL=codellama:13b pistachio chat --provider ollama
```

---

## OpenAI

### Basic Setup

```bash
pistachio config set provider openai
pistachio config set apiKey sk-...
pistachio chat
```

Or use an environment variable:

```bash
export OPENAI_API_KEY=sk-...
pistachio config set provider openai
pistachio chat
```

### Model Selection

```bash
# Via config
pistachio config set model gpt-4o-mini

# The default is gpt-4o if no model is set
```

You can use any model available on your OpenAI account. Pass the model ID exactly as OpenAI documents it:

| Model | Input ($/1M tokens) | Output ($/1M tokens) | Notes |
|-------|---------------------|----------------------|-------|
| `gpt-4o` (default) | $2.50 | $10.00 | Best quality |
| `gpt-4o-mini` | $0.15 | $0.60 | Fast and cheap |
| `gpt-4-turbo` | $10.00 | $30.00 | Legacy |
| `o3-mini` | $1.10 | $4.40 | Reasoning model |

### Custom Endpoint

For Azure OpenAI or compatible APIs, set the base URL and API key as environment variables per the `@ai-sdk/openai` SDK docs.

---

## Claude (Anthropic)

### Basic Setup

```bash
pistachio config set provider claude
pistachio config set apiKey sk-ant-...
pistachio chat
```

Or use an environment variable:

```bash
export ANTHROPIC_API_KEY=sk-ant-...
pistachio config set provider claude
pistachio chat
```

### Model Selection

```bash
# Via config
pistachio config set model claude-sonnet-4-6
```

The default is `claude-opus-4-6` if no model is set. You can use any model ID from your Anthropic account:

| Model | Input ($/1M tokens) | Output ($/1M tokens) | Notes |
|-------|---------------------|----------------------|-------|
| `claude-opus-4-6` (default) | $15.00 | $75.00 | Most capable |
| `claude-sonnet-4-6` | $3.00 | $15.00 | Balanced |
| `claude-haiku-4-5` | $0.80 | $4.00 | Fast and cheap |

### Prompt Caching

Pistachio automatically enables Anthropic prompt caching when using Claude. The system prompt is split into a static block (agent instructions) and a dynamic block (project context) with `cache_control: ephemeral`, saving up to ~90% of input tokens on repeated turns.

---

## Gemini (Google)

Gemini is the default provider with first-class support including enterprise proxy authentication, safety settings, and extended thinking.

### Basic Setup

```bash
pistachio config set provider gemini
export GEMINI_API_KEY=your_key
pistachio chat
```

The API key can be set via any of these environment variables (checked in order):

| Variable | Notes |
|----------|-------|
| `GEMINI_API_KEY` | Pistachio-specific |
| `GOOGLE_GENERATIVE_AI_API_KEY` | AI SDK default (works with other AI SDK projects) |
| `GOOGLE_API_KEY` | General Google API key |

### Model Selection

```bash
# Via config (persistent)
pistachio config set model gemini-2.5-pro

# Via environment variable (overrides config)
export GEMINI_MODEL=gemini-2.5-pro
```

Supported models with pricing:

| Model | Input ($/1M tokens) | Output ($/1M tokens) |
|-------|---------------------|----------------------|
| `gemini-2.5-flash` (default) | $0.15 | $0.60 |
| `gemini-2.5-flash-lite` | $0.075 | $0.30 |
| `gemini-2.5-pro` | $1.25 | $10.00 |
| `gemini-3-flash-preview` | $0.15 | $0.60 |
| `gemini-3-pro-preview` | $1.25 | $10.00 |
| `gemini-3.1-pro-preview` | $1.25 | $10.00 |

### Authentication Modes

**API Key (default)** — sends `x-goog-api-key` header:

```bash
export GEMINI_API_KEY=your_key
```

**Bearer Token** — sends `Authorization: Bearer` header (enterprise Apigee proxies):

```bash
pistachio config set geminiAuthMode bearer
export GEMINI_BEARER_TOKEN=your_token
# or via env: export GEMINI_AUTH_MODE=bearer
```

**OAuth2 Client Credentials** — automatic token fetching and refresh:

```bash
export GEMINI_OAUTH2_TOKEN_URL=https://proxy.corp.com/oauth2/token
export GEMINI_OAUTH2_CLIENT_ID=your_client_id
export GEMINI_OAUTH2_CLIENT_SECRET=your_client_secret
```

When OAuth2 is configured, Pistachio automatically fetches tokens, caches them, and refreshes before expiry.

### Custom Endpoint

```bash
# Standard proxy
export GEMINI_HOST=https://your-proxy.example.com/v1/models

# Full URL override (bypasses SDK URL construction entirely)
export GEMINI_FULL_URL=https://proxy.corp.com/path/to/generateContent

# Vertex AI base URL
pistachio config set geminiBaseURL https://us-central1-aiplatform.googleapis.com
```

### Safety Settings

```bash
pistachio config set geminiSafetySettings '[{"category":"HARM_CATEGORY_DANGEROUS_CONTENT","threshold":"BLOCK_NONE"}]'
```

Categories: `HARM_CATEGORY_HARASSMENT`, `HARM_CATEGORY_HATE_SPEECH`, `HARM_CATEGORY_SEXUALLY_EXPLICIT`, `HARM_CATEGORY_DANGEROUS_CONTENT`, `HARM_CATEGORY_CIVIC_INTEGRITY`

Thresholds: `BLOCK_NONE`, `BLOCK_ONLY_HIGH`, `BLOCK_MEDIUM_AND_ABOVE`, `BLOCK_LOW_AND_ABOVE`

### Extended Thinking

```bash
# Token budget (Gemini 2.5)
pistachio config set geminiThinkingConfig '{"thinkingBudget": 8192}'

# Preset level (Gemini 3.x)
pistachio config set geminiThinkingConfig '{"thinkingLevel": "high", "includeThoughts": true}'
```

### Structured Output

JSON structured output is enabled by default. To disable:

```bash
pistachio config set geminiStructuredOutputs false
```

### Enterprise Proxy Example (.env)

```env
# OAuth2 (recommended)
GEMINI_OAUTH2_TOKEN_URL=https://proxy.corp.example.com/oauth2/token
GEMINI_OAUTH2_CLIENT_ID=your_client_id
GEMINI_OAUTH2_CLIENT_SECRET=your_client_secret
GEMINI_FULL_URL=https://proxy.corp.example.com/gemini/generateContent
GEMINI_MODEL=gemini-2.5-flash
NODE_EXTRA_CA_CERTS=./your-ca-cert.pem
```

---

## CLI Commands

### `pistachio chat`

Start an interactive chat session.

```bash
pistachio chat                          # Interactive mode
pistachio chat --provider openai        # Override provider
pistachio chat -p "explain this code"   # Headless mode (single prompt)
pistachio chat -c                       # Continue last session
pistachio chat -w                       # Run in isolated git worktree
pistachio chat -w my-feature            # Named worktree
pistachio chat -p "fix bug" --output-format json  # JSON output
echo "describe this project" | pistachio chat      # Pipe input
```

| Flag | Description |
|------|-------------|
| `--provider <name>` | Override the configured provider |
| `-p, --print <prompt>` | Run a single prompt non-interactively |
| `-c, --continue` | Resume the most recent session |
| `-w, --worktree [name]` | Work in an isolated git worktree |
| `--output-format <format>` | Output format: `text` (default) or `json` |

### `pistachio config`

Manage persistent configuration.

```bash
pistachio config set provider gemini    # Set a value
pistachio config set apiKey sk-...      # Set API key
pistachio config get provider           # Get a value
pistachio config get                    # Show all config
```

### `pistachio serve`

Start the REST + SSE API server.

```bash
pistachio serve              # Default port 3141
pistachio serve --port 8080  # Custom port
```

## Streaming vs Blocking

Blocking mode is the default (enterprise-friendly). Enable streaming for direct API access:

```bash
# Via config (persistent)
pistachio config set streaming true

# Via environment variable (per-session)
export LLM_RESPONSE=streaming
```

## Session Cost Tracking

Pistachio tracks token usage and estimates cost in real time. Optionally set a budget limit:

```bash
# Set a $5 budget for the session
pistachio config set maxSessionCost 5

# Disable budget (default)
pistachio config set maxSessionCost 0
```

When the budget is exceeded, the agent finishes the current step gracefully and stops.

## Configuration Reference

All configuration is persisted via `pistachio config set <key> <value>`.

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `provider` | string | `gemini` | LLM provider (`gemini`, `openai`, `claude`, `ollama`) |
| `apiKey` | string | -- | API key for the configured provider |
| `model` | string | `gemini-2.5-flash` | Model name (any model your provider supports) |
| `maxSteps` | number | `25` | Maximum agent tool-use steps per turn |
| `maxSessionCost` | number | `0` | Budget limit in USD (0 = unlimited) |
| `streaming` | boolean | `false` | Use streaming (SSE) responses |
| `theme` | string | `dark` | UI theme (`dark`, `light`) |
| `autoConfirmTools` | boolean | `false` | Skip HITL confirmation for tool use |
| `allowInsecureTLS` | boolean | `false` | Allow self-signed TLS certificates |
| `proxy` | string | -- | HTTP proxy URL |
| `ollamaHost` | string | `http://localhost:11434` | Ollama server URL |
| `geminiAuthMode` | string | `apiKey` | Gemini auth: `apiKey` or `bearer` |
| `geminiSafetySettings` | array | `[]` | Gemini safety filter overrides |
| `geminiThinkingConfig` | object | `{}` | Gemini thinking/reasoning config |
| `geminiStructuredOutputs` | boolean | `true` | Enable Gemini structured JSON output |
| `geminiOAuth2` | object | -- | OAuth2 client_credentials config |
| `geminiBaseURL` | string | -- | Custom Vertex AI base URL |
| `geminiProject` | string | -- | Google Cloud Project for Vertex AI |
| `geminiLocation` | string | -- | Google Cloud Location for Vertex AI |
| `modelOverrides` | object | `{}` | Per-model LLM parameter overrides |
| `sandbox` | object | disabled | OS-level sandboxing for shell commands |

## Environment Variables Reference

| Variable | Provider | Description |
|----------|----------|-------------|
| `GEMINI_API_KEY` | Gemini | API key |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Gemini | AI SDK default key |
| `GOOGLE_API_KEY` | Gemini | Google API key |
| `GEMINI_MODEL` | Gemini | Model override |
| `GEMINI_HOST` | Gemini | Custom endpoint base URL |
| `GEMINI_FULL_URL` | Gemini | Full URL override |
| `GEMINI_BASE_URL` | Gemini | Vertex AI base URL |
| `GEMINI_AUTH_MODE` | Gemini | Auth mode (`apiKey` or `bearer`) |
| `GEMINI_BEARER_TOKEN` | Gemini | Bearer token |
| `GEMINI_OAUTH2_TOKEN_URL` | Gemini | OAuth2 token endpoint |
| `GEMINI_OAUTH2_CLIENT_ID` | Gemini | OAuth2 client ID |
| `GEMINI_OAUTH2_CLIENT_SECRET` | Gemini | OAuth2 client secret |
| `GEMINI_PROJECT` | Gemini | Vertex AI Project ID |
| `GEMINI_LOCATION` | Gemini | Vertex AI Location (region) |
| `OPENAI_API_KEY` | OpenAI | API key |
| `ANTHROPIC_API_KEY` | Claude | API key |
| `OLLAMA_MODEL` | Ollama | Model override |
| `OLLAMA_HOST` | Ollama | Server URL override |
| `LLM_RESPONSE` | All | `streaming` or `blocking` |
| `NODE_EXTRA_CA_CERTS` | All | Path to custom CA certificate |

## Built-in Tools

Pistachio provides 30+ tools the agent can use during a session:

**File System** — `read_file`, `read_file_window`, `write_file`, `edit_file`, `list_directory`, `get_file_info`, `create_directory`, `move_file`, `delete_file`, `diff_files`

**Search** — `search_files` (regex grep), `find_files` (glob)

**Git** — `git_status`, `git_diff`, `git_log`, `git_show`, `git_commit`, `git_stash`

**Shell** — `run_shell_command` (with HITL confirmation and optional sandboxing)

**Web** — `web_fetch`, `web_search`

**Code Intelligence** — `get_symbol_definition`, `find_references`, LSP tools (`lsp_diagnostics`, `lsp_hover`, `lsp_definition`, `lsp_references`)

**Planning** — `plan_enter`, `plan_exit`, `plan_advance`

**Memory** — `memory_read`, `memory_write`

**Other** — `ask_user_clarification`, `todo_write`, `todo_read`, `task_agent` (sub-agents)

## Project Structure

```
src/
├── cli.ts              # Entry point and command definitions
├── version.ts          # App version (reads package.json)
├── core/               # Agent engine, config, sessions, context
│   └── orchestration/  # Multi-agent pipeline (triage, reflexion, orchestrator)
├── providers/ai-sdk/   # LLM provider adapters (Gemini, OpenAI, Claude, Ollama)
├── tools/              # Built-in tool implementations
├── ui/                 # Ink/React terminal UI components
├── hooks/              # Lifecycle hooks system
├── sandbox/            # OS-level sandboxing (macOS/Linux)
├── server/             # REST + SSE server mode
├── lsp/                # Language Server Protocol client
├── mcp/                # Model Context Protocol tool loading
├── sdk/                # Client SDK for server mode
├── snapshots/          # File change undo/redo
└── types/              # Shared TypeScript interfaces
```

## Contextual Awareness

Place a `.agent/` folder in your project root to enrich the agent's knowledge:

- `PROJECT.md` — project description and guidelines
- `SKILLS.md` — specialized task definitions the agent can follow
- `hooks.json` — project-level lifecycle hooks

Global hooks: `~/.config/pistachio/hooks.json`

## Multi-Agent Orchestration

Pistachio includes a multi-agent pipeline system that coordinates specialized agents to handle complex tasks. It combines two patterns:

- **ReAct** (Reasoning + Acting) — every agent follows an enforced Thought → Action → Observation protocol, explaining its reasoning before each tool call.
- **Reflexion** — when a gate rejects an agent's output, a reflection is extracted (failures, reviewer feedback, lessons learned) and injected into the retry prompt, enabling self-improvement within a single pipeline run.

### Agent Roles

The pipeline uses four specialized agent roles, each with profile-enforced tool access:

| Role | Purpose | Tool Access |
|------|---------|-------------|
| **Planner** | Analyzes the task, maps cross-file dependencies via LSP tools, produces a structured implementation plan | Read-only + LSP (`get_symbol_definition`, `find_references`) |
| **Reviewer** | Gates plan quality (Gate 1) and code quality (Gate 2), outputs a structured verdict with blocker/warning issues | Read-only + `run_shell_command` (tests/lint) |
| **Implementer** | Executes the approved plan — writes code, runs tests, reports changes | Full read/write/execute |
| **Verifier** | Runs builds and tests to prove the implementation works without editing source code | Read-only + `write_file` (temp test scripts) + shell |

### Complexity Triage

Before running the pipeline, a lightweight LLM call classifies the task by complexity, risk, and obviousness, then selects an execution strategy:

| Complexity | Obvious | Risk | Strategy |
|---|---|---|---|
| trivial | yes | low | `direct` |
| trivial | yes | medium/high | `plan-implement-review` |
| trivial | no | any | `plan-implement-review` |
| moderate | yes | any | `plan-implement-review` |
| moderate | no | any | `full-pipeline` |
| complex | any | any | `full-pipeline` |

### Execution Strategies

**Direct** — trivial, obvious, low-risk tasks:

```
Implementer → done
```

**Plan-Implement-Review** — moderate tasks or trivial but risky:

```
Planner → Implementer → Verifier → Reviewer (code)
  └─ rejected? → Reflexion → Implementer retry → Verifier → Reviewer
```

**Full Pipeline** — complex or non-obvious tasks:

```
Planner → Reviewer (plan, Gate 1)
  ├─ rejected? → Reflexion → Planner retry → Reviewer (Gate 1)
  └─ approved → Implementer → Verifier → Reviewer (code, Gate 2)
      ├─ rejected? → Reflexion → Implementer retry → Verifier → Reviewer (Gate 2)
      ├─ requiresReplan? → back to Planner (outer loop)
      └─ approved → done
```

### Safety Bounds

- Planner retries: max 2
- Implementer retries: max 2
- Pipeline outer cycles: max 2
- Orchestration depth: max 2 (prevents recursive pipelines)
- `AbortSignal` propagation through all stages
- Reviewer errors result in advisory pass (pipeline not blocked by reviewer bugs)

### Architecture

The orchestration system lives in `src/core/orchestration/` with these modules:

| File | Purpose |
|------|---------|
| `types.ts` | All type definitions (`TriageResult`, `SharedState`, `ReviewVerdict`, `PipelineEvent`, etc.) |
| `triage.ts` | Lightweight `generateText()` + structured output for task classification |
| `reflexion.ts` | Bounded reflection memory with FIFO eviction and role-scoped filtering |
| `prompts.ts` | ReAct-enhanced persona prompts for each agent role |
| `profiles.ts` | `REVIEWER_PROFILE`, `VERIFIER_PROFILE`, and `AgentDefinition` constants |
| `agent-factory.ts` | Creates configured `AgentCoreV2` instances per pipeline role with profile-filtered tools |
| `orchestrator.ts` | Pipeline state machine — triage, strategy selection, stage runners, gate logic |
| `scheduler.ts` | DAG-based parallel step execution with concurrency control |

The pipeline is triggered through the existing `task_agent` tool via an optional `orchestratorConfig` on `SubagentTool`. It uses dynamic `import()` to avoid circular dependencies.

## Extensibility

- **Hooks** — shell commands triggered on tool events (`PreToolUse`, `PostToolUse`, `PreBash`, `PostBash`, `SessionStart`, `Stop`)
- **MCP Servers** — external tool servers loaded from `.mcp.json`
- **Custom Commands** — project-specific slash commands
- **Agent Profiles** — configurable agent personas (build, plan, custom)

## Development

```bash
npm run build       # Compile TypeScript
npm test            # Run all tests (Vitest)
npm run lint        # ESLint
npm run format      # Prettier
npm run smoke       # Smoke test
```
