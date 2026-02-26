# Pistachio

Pistachio is an AI Code Agent CLI built with TypeScript. It is an extensible, LLM-agnostic developer assistant that understands project context, executes tools safely, and supports multiple LLM providers out of the box.

**Current version:** 0.2.15

## Features

- **Multi-provider** — Gemini, OpenAI, Claude (Anthropic), and Ollama with a single CLI
- **30+ built-in tools** — file system, git, search, code intelligence, web fetch, shell, LSP, sub-agents, and more
- **Context-aware** — automatically ingests `.agent/` project docs to enrich the system prompt
- **Interactive Ink UI** — rich terminal interface with streaming output, tool status indicators, and HITL confirmation
- **Headless mode** — pipe prompts in or use `--print` for CI/scripting
- **Server mode** — REST + SSE API (`pistachio serve`)
- **Enterprise-ready** — Bearer token auth, custom proxy endpoints, blocking (non-streaming) mode, TLS certificate support
- **Multi-agent orchestration** — hybrid Reflexion + ReAct pipeline with complexity triage, plan/review gates, and self-improving retries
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

### Set your provider and API key

```bash
# Gemini (default provider)
pistachio config set provider gemini
pistachio config set apiKey <your-gemini-api-key>

# Or use an environment variable
export GEMINI_API_KEY=your_key
```

### Run

```bash
pistachio chat
```

## Global Installation

```bash
npm run build && npm link
```

Now `pistachio` is available system-wide.

## Providers

Pistachio supports four LLM providers via the [Vercel AI SDK](https://ai-sdk.dev/):

| Provider | Config value | Default model | SDK package |
|----------|-------------|---------------|-------------|
| Gemini | `gemini` | `gemini-2.5-flash` | `@ai-sdk/google` |
| OpenAI | `openai` | — | `@ai-sdk/openai` |
| Claude | `claude` | — | `@ai-sdk/anthropic` |
| Ollama | `ollama` | `llama3.2` | `ollama-ai-provider` |

Switch providers:

```bash
pistachio config set provider openai
pistachio config set apiKey <your-openai-key>
```

Or override per-session:

```bash
pistachio chat --provider openai
```

### Environment Variables

Each provider checks specific environment variables for the API key:

| Provider | Environment variables |
|----------|----------------------|
| Gemini | `GEMINI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `GOOGLE_API_KEY` |
| OpenAI | `OPENAI_API_KEY` |
| Claude | `ANTHROPIC_API_KEY` |
| Ollama | *(no key required)* |

You can also set the key via config: `pistachio config set apiKey <key>`

## Gemini Configuration

Gemini is the default provider with first-class support including enterprise proxy authentication, safety settings, and extended thinking.

### Basic Setup

```bash
pistachio config set provider gemini
export GEMINI_API_KEY=your_key
pistachio chat
```

### Model Selection

```bash
# Via config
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

### Custom Endpoint

For Google Cloud Vertex AI or enterprise Apigee proxies:

```bash
export GEMINI_HOST=https://your-proxy.example.com/v1/models
```

### Authentication Modes

Pistachio supports two authentication modes for Gemini:

**API Key (default)** — sends `x-goog-api-key` header (standard Gemini API):

```bash
export GEMINI_API_KEY=your_key
# or
pistachio config set geminiAuthMode apiKey
```

**Bearer Token** — sends `Authorization: Bearer` header (required by enterprise Apigee proxies):

```bash
pistachio config set geminiAuthMode bearer
export GEMINI_BEARER_TOKEN=your_token
```

You can also set the auth mode via environment variable:

```bash
export GEMINI_AUTH_MODE=bearer
export GEMINI_BEARER_TOKEN=your_token
```

When using bearer mode, Pistachio omits the `x-goog-api-key` header to prevent dual-header conflicts with proxies.

**OAuth2 Client Credentials** — automatic token fetching and refresh (enterprise Apigee proxies):

```bash
export GEMINI_OAUTH2_TOKEN_URL=https://proxy.corp.com/oauth2/token
export GEMINI_OAUTH2_CLIENT_ID=your_client_id
export GEMINI_OAUTH2_CLIENT_SECRET=your_client_secret
```

When OAuth2 is configured, Pistachio automatically fetches tokens, caches them, and refreshes before expiry. No API key is needed.

### Full URL Override

Enterprise proxies may use a single endpoint URL that doesn't follow the standard Gemini API path structure. Use `GEMINI_FULL_URL` to bypass SDK URL construction entirely:

```bash
export GEMINI_FULL_URL=https://proxy.corp.com/path/to/generateContent
```

This replaces the SDK-constructed URL on every request while keeping all message format conversion and response parsing.

### Safety Settings

Configure Gemini's content safety filters:

```bash
pistachio config set geminiSafetySettings '[{"category":"HARM_CATEGORY_DANGEROUS_CONTENT","threshold":"BLOCK_NONE"},{"category":"HARM_CATEGORY_HARASSMENT","threshold":"BLOCK_ONLY_HIGH"}]'
```

Available categories: `HARM_CATEGORY_HARASSMENT`, `HARM_CATEGORY_HATE_SPEECH`, `HARM_CATEGORY_SEXUALLY_EXPLICIT`, `HARM_CATEGORY_DANGEROUS_CONTENT`, `HARM_CATEGORY_CIVIC_INTEGRITY`

Available thresholds: `BLOCK_NONE`, `BLOCK_ONLY_HIGH`, `BLOCK_MEDIUM_AND_ABOVE`, `BLOCK_LOW_AND_ABOVE`

### Extended Thinking

For models that support reasoning (Gemini 2.5+, 3.x):

```bash
# Token budget for thinking (Gemini 2.5 models)
pistachio config set geminiThinkingConfig '{"thinkingBudget": 8192}'

# Preset level (Gemini 3.x models)
pistachio config set geminiThinkingConfig '{"thinkingLevel": "high", "includeThoughts": true}'
```

### Structured Output

JSON structured output is enabled by default for Gemini. To disable:

```bash
pistachio config set geminiStructuredOutputs false
```

### Streaming vs Blocking

Blocking mode is the default (enterprise-friendly). Enable streaming for direct API access:

```bash
# Via config (persistent)
pistachio config set streaming false

# Via environment variable (per-session)
export LLM_RESPONSE=blocking
```

### Enterprise Proxy Example (.env)

**With OAuth2 (recommended for enterprise):**

```env
GEMINI_OAUTH2_TOKEN_URL=https://proxy.corp.example.com/oauth2/token
GEMINI_OAUTH2_CLIENT_ID=your_client_id
GEMINI_OAUTH2_CLIENT_SECRET=your_client_secret
GEMINI_FULL_URL=https://proxy.corp.example.com/gemini/generateContent
GEMINI_MODEL=gemini-2.5-flash
NODE_EXTRA_CA_CERTS=./your-ca-cert.pem
```

**With static bearer token:**

```env
GEMINI_AUTH_MODE=bearer
GEMINI_BEARER_TOKEN=your_bearer_token
GEMINI_HOST=https://proxy.corp.example.com/v1/models
GEMINI_MODEL=gemini-2.5-flash
NODE_EXTRA_CA_CERTS=./your-ca-cert.pem
```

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

## Configuration Reference

All configuration is persisted via `pistachio config set <key> <value>`.

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `provider` | string | `gemini` | LLM provider (`gemini`, `openai`, `claude`, `ollama`) |
| `apiKey` | string | — | API key for the configured provider |
| `model` | string | `gemini-2.5-flash` | Model name |
| `maxSteps` | number | `25` | Maximum agent tool-use steps per turn |
| `streaming` | boolean | `false` | Use streaming (SSE) responses |
| `theme` | string | `dark` | UI theme (`dark`, `light`) |
| `autoConfirmTools` | boolean | `false` | Skip HITL confirmation for tool use |
| `allowInsecureTLS` | boolean | `false` | Allow self-signed TLS certificates |
| `proxy` | string | — | HTTP proxy URL |
| `ollamaHost` | string | `http://localhost:11434/api` | Ollama server URL |
| `geminiAuthMode` | string | `apiKey` | Gemini auth: `apiKey` or `bearer` |
| `geminiSafetySettings` | array | `[]` | Gemini safety filter overrides |
| `geminiThinkingConfig` | object | `{}` | Gemini thinking/reasoning config |
| `geminiStructuredOutputs` | boolean | `true` | Enable Gemini structured JSON output |
| `geminiOAuth2` | object | — | OAuth2 client_credentials config (`tokenUrl`, `clientId`, `clientSecret`) |
| `geminiFullUrl` | string | — | Complete URL override for Gemini (bypasses SDK URL construction) |
| `modelOverrides` | object | `{}` | Per-model LLM parameter overrides |
| `sandbox` | object | disabled | OS-level sandboxing for shell commands |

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
├── core/               # Agent engine, config, sessions, context
│   └── orchestration/  # Multi-agent pipeline (triage, reflexion, orchestrator)
├── providers/ai-sdk/   # LLM provider adapters (Gemini, OpenAI, etc.)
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
