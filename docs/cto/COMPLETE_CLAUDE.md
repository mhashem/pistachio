# Claude Code — Complete Feature Specification for Competitor Implementation

> **Purpose:** This document is a comprehensive, implementation-ready breakdown of every feature, behavior, UI element,
> and UX pattern in Claude Code (Anthropic's CLI agentic coding tool). It is structured for direct handoff to a Code Agent
> tasked with building a competing product.

---

## Table of Contents

1. [Architecture Overview](#1-architecture-overview)
2. [Installation & Distribution](#2-installation--distribution)
3. [Authentication System](#3-authentication-system)
4. [Interaction Modes](#4-interaction-modes)
5. [Core Built-in Tools](#5-core-built-in-tools)
6. [Permission & Security System](#6-permission--security-system)
7. [Configuration System](#7-configuration-system)
8. [Slash Commands (Interactive)](#8-slash-commands-interactive)
9. [CLI Flags Reference](#9-cli-flags-reference)
10. [Keyboard Shortcuts & Input Modes](#10-keyboard-shortcuts--input-modes)
11. [Inline Message Syntax](#11-inline-message-syntax)
12. [Model Selection & Switching](#12-model-selection--switching)
13. [Extended Thinking Mode](#13-extended-thinking-mode)
14. [Session & Context Management](#14-session--context-management)
15. [Memory System (CLAUDE.md)](#15-memory-system-claudemd)
16. [Hooks System](#16-hooks-system)
17. [Skills System](#17-skills-system)
18. [Custom Slash Commands](#18-custom-slash-commands)
19. [Subagents & Task Delegation](#19-subagents--task-delegation)
20. [MCP (Model Context Protocol)](#20-mcp-model-context-protocol)
21. [Plugin System & Marketplace](#21-plugin-system--marketplace)
22. [Git Integration](#22-git-integration)
23. [IDE Integration](#23-ide-integration)
24. [GitHub App Integration](#24-github-app-integration)
25. [Background Agents](#25-background-agents)
26. [Remote / Cloud Execution](#26-remote--cloud-execution)
27. [Checkpointing / Rewind](#27-checkpointing--rewind)
28. [Multimodal Input (Images)](#28-multimodal-input-images)
29. [Output Formats & Streaming](#29-output-formats--streaming)
30. [Non-Interactive / Headless Mode](#30-non-interactive--headless-mode)
31. [Cost Tracking & Usage](#31-cost-tracking--usage)
32. [Enterprise & Team Features](#32-enterprise--team-features)
33. [Terminal UI & Rendering](#33-terminal-ui--rendering)
34. [Status Line System](#34-status-line-system)
35. [Environment Variables Reference](#35-environment-variables-reference)
36. [Update System](#36-update-system)
37. [Diagnostics & Debugging](#37-diagnostics--debugging)

---

## 1. Architecture Overview

Claude Code operates in three distinct layers. Your competing tool must replicate this layered mental model:

```
┌─────────────────────────────────────────────────────────┐
│                    EXTENSION LAYER                       │
│  MCP Servers  |  Hooks  |  Skills  |  Plugins            │
│  External integrations, deterministic automation,        │
│  domain expertise, packaged extensions                   │
├─────────────────────────────────────────────────────────┤
│                   DELEGATION LAYER                       │
│         Subagents (up to 10 parallel instances)          │
│  Explore | Plan | General-purpose | Custom personas      │
│  Isolated context windows; returns summaries only        │
├─────────────────────────────────────────────────────────┤
│                     CORE LAYER                           │
│           Main Conversation Context (REPL)               │
│  Tools: Read, Edit, Bash, Glob, Grep, WebFetch, etc.    │
│  Primary interaction; shared context window              │
└─────────────────────────────────────────────────────────┘
```

**Key design principles:**

- The **Core Layer** has a shared context window (~200K tokens, ~1M with premium). When full, the agent compacts older
  conversation into a summary.
- The **Delegation Layer** (subagents) spawns isolated workers. Only summaries return to the main context, preventing
  token bloat.
- The **Extension Layer** adds deterministic behavior (hooks), external APIs (MCP), and reusable knowledge (skills).

---

## 2. Installation & Distribution

### 2.1 Distribution Methods

Claude Code ships as a **native binary** (primary method) and as an **npm package** (secondary/legacy).

#### Native Binary Install

```bash
# macOS / Linux
curl -fsSL https://claude.ai/install.sh | bash

# Homebrew (macOS)
brew install --cask claude-code

# Windows PowerShell
irm https://claude.ai/install.ps1 | iex

# Windows CMD
curl -fsSL https://claude.ai/install.cmd -o install.cmd && install.cmd && del install.cmd
```

#### Version-Pinned Install

```bash
# Install specific version
curl -fsSL https://claude.ai/install.sh | bash -s 1.0.58

# Install latest explicitly
curl -fsSL https://claude.ai/install.sh | bash -s latest
```

#### npm (Legacy)

```bash
npm install -g @anthropic-ai/claude-code
# Note: NEVER use sudo with this command
```

### 2.2 Platform Support

| Platform      | Method           | Notes                                                             |
|---------------|------------------|-------------------------------------------------------------------|
| macOS 10.15+  | Native, Homebrew | Full support                                                      |
| Ubuntu 20.04+ | Native           | Full support                                                      |
| Debian 10+    | Native           | Full support                                                      |
| Windows 10+   | WSL / Git Bash   | WSL 1 and WSL 2 both work                                         |
| Alpine Linux  | Native           | Requires: `libgcc libstdc++ ripgrep`, set `USE_BUILTIN_RIPGREP=0` |

### 2.3 System Requirements

- Minimum 4 GB RAM
- Active internet connection
- Shell: Bash, Zsh, or Fish (preferred). PowerShell on Windows.

### 2.4 Uninstall

```bash
# macOS/Linux/WSL
rm -f ~/.local/bin/claude
rm -rf ~/.claude-code

# Windows PowerShell
Remove-Item -Path "$env:LOCALAPPDATA\Programs\claude-code" -Recurse -Force

# Full config wipe
rm -rf ~/.claude ~/.claude.json .claude .mcp.json
```

### 2.5 Migration

When migrating from npm to native binary:

```bash
claude install
```

This detects the existing npm installation and migrates settings.

---

## 3. Authentication System

### 3.1 Auth Paths

Claude Code supports three authentication methods:

**1. Claude Console (API billing)**

- Connect to Anthropic API via console.anthropic.com
- Usage-based billing per token
- A dedicated "Claude Code" workspace is auto-created in the console
- No traditional API keys for this workspace; usage tracked separately

**2. Claude.ai Subscription (Pro / Max)**

- Authenticate with claude.ai credentials
- Single monthly subscription covers both web interface and CLI
- Max plan includes more tokens per session window

**3. Enterprise Cloud Providers**

```bash
# AWS Bedrock
export CLAUDE_CODE_USE_BEDROCK=1
export AWS_REGION=us-east-1
export AWS_PROFILE=your-profile

# Google Vertex AI
export CLAUDE_CODE_USE_VERTEX=1
export CLOUD_ML_REGION=us-east5
export ANTHROPIC_VERTEX_PROJECT_ID=your-project

# Microsoft Azure Foundry
export CLAUDE_CODE_USE_FOUNDRY=1
export ANTHROPIC_FOUNDRY_RESOURCE=your-resource-name
# Optional: API key auth (otherwise uses Entra ID)
export ANTHROPIC_FOUNDRY_API_KEY=your-key
```

### 3.2 Corporate Proxy Support

```bash
export HTTPS_PROXY='https://proxy.example.com:8080'

# LLM gateway bypass
export CLAUDE_CODE_USE_BEDROCK=1
export ANTHROPIC_BEDROCK_BASE_URL='https://your-gateway.com/bedrock'
export CLAUDE_CODE_SKIP_BEDROCK_AUTH=1
```

### 3.3 mTLS Support

```bash
export CLAUDE_CODE_CLIENT_CERT=/path/to/cert
export CLAUDE_CODE_CLIENT_KEY=/path/to/key
export CLAUDE_CODE_CLIENT_KEY_PASSPHRASE=pass
```

---

## 4. Interaction Modes

### 4.1 Interactive REPL (Default Mode)

```bash
cd your-project
claude
```

- Launches a persistent conversational session
- Maintains full conversation history across turns
- Auto-compacts context when it grows too large
- Shows animated spinner while model is generating
- Supports multi-line input

```bash
# Start with initial prompt (skips blank opening)
claude "explain the authentication flow in this project"
```

### 4.2 Non-Interactive / Print Mode (`-p`)

```bash
# Single query, exits after response
claude -p "list all TODO comments in this project"

# Piped input
cat error.log | claude -p "identify the root cause"

# Chain output to file
claude -p "generate a README" > README.md
```

### 4.3 Session Continuation

```bash
claude -c                        # Continue most recent conversation
claude -c -p "add error handling" # Continue + immediate prompt
claude -r "abc123" "finish tests" # Resume specific session by ID
```

### 4.4 Session Forking

```bash
# Create a new branch from a previous session
claude -r "base-session" --fork-session "try a different approach"
```

### 4.5 Named Sessions

```bash
# Custom session ID (must be valid UUID)
claude --session-id "550e8400-e29b-41d4-a716-446655440000"
```

---

## 5. Core Built-in Tools

These are the native tools the agent uses to interact with the file system and environment. Each requires explicit
permission on first use (or pre-authorization).

| Tool           | What It Does                                 | Permission Level |
|----------------|----------------------------------------------|------------------|
| `Read`         | Read any file's contents                     | Auto-approved    |
| `Glob`         | Find files matching patterns (`src/**/*.ts`) | Auto-approved    |
| `Grep`         | Search file contents with regex              | Auto-approved    |
| `WebSearch`    | Search the web                               | Auto-approved    |
| `Edit`         | Modify lines in an existing file             | Prompt first     |
| `Write`        | Create a new file                            | Prompt first     |
| `Bash`         | Execute shell commands                       | Prompt first     |
| `WebFetch`     | Fetch contents of a URL                      | Prompt first     |
| `NotebookEdit` | Modify Jupyter notebooks                     | Prompt first     |
| `TodoRead`     | Read the agent's internal task list          | Auto-approved    |
| `TodoWrite`    | Write/update the agent's internal task list  | Auto-approved    |

**Tool use pattern:** The agent decides autonomously which tool to use. The user sees tool calls in the terminal stream
as they happen. Each tool call shows the tool name, arguments, and result inline.

---

## 6. Permission & Security System

### 6.1 Permission Modes

| Mode          | Behavior                                       | How to Activate                  |
|---------------|------------------------------------------------|----------------------------------|
| `default`     | Prompt user on first use of each tool type     | Default                          |
| `acceptEdits` | Auto-approve file edits; still prompt for Bash | `Shift+Tab` cycle or config      |
| `plan`        | Show plan only; no execution                   | `Shift+Tab` cycle or `/plan`     |
| `auto`        | Auto-approve everything (use with caution)     | `--dangerously-skip-permissions` |

Current mode is always displayed in the **upper-right corner** of the terminal UI.

### 6.2 Granular Permission Rules (settings.json)

```json
{
  "permissions": {
    "allow": [
      "Read",
      "Glob",
      "Grep",
      "Bash(npm run:*)",
      "Bash(git:*)",
      "Edit(src/**)",
      "Write(src/**)",
      "mcp__github"
    ],
    "deny": [
      "Read(.env*)",
      "Read(secrets/**)",
      "Bash(rm -rf:*)",
      "Bash(sudo:*)",
      "Edit(package-lock.json)"
    ],
    "ask": [
      "WebFetch",
      "Bash(curl:*)",
      "Bash(docker:*)"
    ]
  }
}
```

**Pattern syntax:** `ToolName(command-prefix:*)` for bash subcommand whitelisting. `ToolName(path/pattern)` for
file-path scoping.

### 6.3 Additional Directories

By default, Claude Code can only access the current working directory. Add more:

```json
{
  "permissions": {
    "additionalDirectories": [
      "../shared-lib",
      "../docs"
    ]
  }
}
```

Or via CLI: `claude --add-dir ../apps ../lib`

### 6.4 Permission Prompt Behavior

- On first use of a tool, a dialog appears: **Allow once / Allow always / Deny**
- "Allow always" persists to `settings.local.json`
- In non-interactive mode, a custom MCP tool can handle prompts: `--permission-prompt-tool mcp_auth_tool`

### 6.5 Enterprise Lock-down

Administrators can deploy `managed-settings.json` at the system level to enforce org-wide policies. These settings have*
*the highest priority** and cannot be overridden by users.

---

## 7. Configuration System

### 7.1 Configuration Hierarchy (highest to lowest priority)

| Level          | File Location                                    | Scope                                      | Overridable? |
|----------------|--------------------------------------------------|--------------------------------------------|--------------|
| Enterprise     | `/etc/claude-code/managed-settings.json` (Linux) | All users on machine                       | No           |
| CLI Flags      | Command-line arguments                           | Current session                            | Yes          |
| Local project  | `.claude/settings.local.json`                    | Personal, current project (gitignore this) | Yes          |
| Shared project | `.claude/settings.json`                          | Team, committed to git                     | Yes          |
| User global    | `~/.claude/settings.json`                        | All your projects                          | Yes          |
| State          | `~/.claude.json`                                 | Runtime state, OAuth tokens                | N/A          |

### 7.2 Full settings.json Schema

```json
{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",
  "model": "claude-sonnet-4-5-20250929",
  "permissions": {
    /* see §6.2 */
  },
  "env": {
    "NODE_ENV": "development",
    "DEBUG": "app:*"
  },
  "hooks": {
    /* see §16 */
  },
  "sandbox": {
    "enabled": false,
    "autoAllowBashIfSandboxed": true,
    "excludedCommands": [
      "git",
      "docker"
    ]
  },
  "statusLine": {
    "type": "command",
    "command": "~/.claude/statusline.sh"
  },
  "includeCoAuthoredBy": true,
  "cleanupPeriodDays": 30,
  "outputStyle": "Explanatory"
}
```

### 7.3 Project Initialization

```bash
/init
```

Running `/init` inside the REPL analyzes the project and generates a `CLAUDE.md` file with:

- Project overview and structure
- Build/test/lint commands
- Coding conventions
- Architecture notes

---

## 8. Slash Commands (Interactive)

Slash commands are typed during an interactive REPL session. Type `/` to see all available commands with autocomplete.
Type `/` + letters to filter.

### 8.1 Core Built-in Slash Commands

| Command                   | Description                                                                           |
|---------------------------|---------------------------------------------------------------------------------------|
| `/help`                   | Show available commands                                                               |
| `/clear`                  | Clear conversation history and context window                                         |
| `/compact [instructions]` | Compress conversation into a summary (optionally with custom compaction instructions) |
| `/summarize-from-here`    | Partially compact from a selected message onward                                      |
| `/model [name]`           | Switch AI model for the session                                                       |
| `/plan`                   | Enter plan-only mode (no execution)                                                   |
| `/config`                 | Open interactive configuration menu                                                   |
| `/vim`                    | Toggle Vim keybinding mode                                                            |
| `/terminal-setup`         | Install Shift+Enter key binding for supported terminals                               |
| `/init`                   | Analyze project and generate CLAUDE.md                                                |
| `/status`                 | Show current session info: model, account, applied settings, cost so far              |
| `/usage`                  | Show token usage and cost breakdown for current session                               |
| `/resume`                 | List and select a previous session to resume                                          |
| `/hooks`                  | Interactive menu to configure hooks                                                   |
| `/mcp`                    | Manage MCP server connections                                                         |
| `/install-github-app`     | Set up Claude Code PR review bot on GitHub                                            |
| `/doctor`                 | Diagnose installation health                                                          |
| `/bug`                    | Report a bug directly to Anthropic                                                    |
| `/exit`                   | Exit Claude Code                                                                      |

### 8.2 MCP-Provided Commands

MCP servers can expose prompts as slash commands. Format: `/mcp__<server>__<prompt-name>`. Discovered dynamically at
session start from connected servers.

---

## 9. CLI Flags Reference

These flags are passed when launching `claude` from the terminal.

| Flag                             | Description                                       | Example                                                               |
|----------------------------------|---------------------------------------------------|-----------------------------------------------------------------------|
| `--add-dir`                      | Add extra directories Claude can access           | `claude --add-dir ../lib ../apps`                                     |
| `--agent`                        | Use a named agent persona                         | `claude --agent my-custom-agent`                                      |
| `--agents`                       | Define subagents inline as JSON                   | `claude --agents '{"reviewer":{"description":"...","prompt":"..."}}'` |
| `--allowedTools`                 | Pre-approve specific tools                        | `--allowedTools "Bash(git:*)" "Read"`                                 |
| `--append-system-prompt`         | Append to default system prompt                   | `--append-system-prompt "Always use TypeScript"`                      |
| `--betas`                        | Enable beta API features                          | `--betas interleaved-thinking`                                        |
| `--continue` / `-c`              | Load most recent session                          | `claude -c`                                                           |
| `--dangerously-skip-permissions` | Skip all permission prompts                       | `claude --dangerously-skip-permissions`                               |
| `--debug`                        | Enable debug logging with category filter         | `claude --debug "api,mcp"`                                            |
| `--disallowedTools`              | Block specific tools                              | `--disallowedTools "Edit" "Bash(rm:*)"`                               |
| `--fallback-model`               | Auto-fallback model when overloaded (print mode)  | `--fallback-model sonnet`                                             |
| `--fork-session`                 | Fork from resumed session                         | `--resume abc123 --fork-session`                                      |
| `--ide`                          | Auto-connect to available IDE                     | `claude --ide`                                                        |
| `--include-partial-messages`     | Include streaming partial events                  | with `--output-format=stream-json`                                    |
| `--input-format`                 | Input format for print mode                       | `--input-format stream-json`                                          |
| `--json-schema`                  | Validate output against a JSON Schema             | `--json-schema '{"type":"object",...}'`                               |
| `--max-turns`                    | Limit agentic turn count                          | `--max-turns 3`                                                       |
| `--mcp-config`                   | Load MCP servers from JSON file                   | `--mcp-config ./mcp.json`                                             |
| `--model`                        | Set session model                                 | `--model opus` or `--model claude-sonnet-4-5-20250929`                |
| `--output-format`                | Set output format (`text`, `json`, `stream-json`) | `--output-format json`                                                |
| `--permission-mode`              | Start in specific permission mode                 | `--permission-mode plan`                                              |
| `--permission-prompt-tool`       | MCP tool to handle permission prompts             | `--permission-prompt-tool mcp_auth_tool`                              |
| `--plugin-dir`                   | Load plugins from a directory                     | `--plugin-dir ./my-plugins`                                           |
| `--print` / `-p`                 | Print mode (no interactive REPL)                  | `claude -p "query"`                                                   |
| `--resume` / `-r`                | Resume session by ID                              | `-r "abc123"`                                                         |
| `--session-id`                   | Specify session UUID                              | `--session-id "550e8400-..."`                                         |
| `--setting-sources`              | Select which config levels to load                | `--setting-sources user,project`                                      |
| `--settings`                     | Load extra settings from file/JSON string         | `--settings ./settings.json`                                          |
| `--strict-mcp-config`            | Ignore all MCP configs except `--mcp-config`      | `--strict-mcp-config --mcp-config ./mcp.json`                         |
| `--system-prompt`                | Replace entire system prompt                      | `--system-prompt "You are a Python expert"`                           |
| `--system-prompt-file`           | Replace system prompt from file                   | `--system-prompt-file ./prompt.txt`                                   |
| `--tools`                        | Specify exact tool list                           | `--tools "Bash,Edit,Read"` or `--tools ""` for none                   |
| `--verbose`                      | Full turn-by-turn logging                         | `claude --verbose`                                                    |
| `--version` / `-v`               | Print version number                              | `claude -v`                                                           |

**System Prompt Flags Summary:**

- `--system-prompt` → replaces entire default prompt (interactive + print)
- `--system-prompt-file` → replaces with file contents (print only)
- `--append-system-prompt` → appends to default (interactive + print) — **recommended for most cases**
- `--system-prompt` and `--system-prompt-file` are **mutually exclusive**

---

## 10. Keyboard Shortcuts & Input Modes

### 10.1 Essential Shortcuts

| Shortcut                 | Action                                                                 |
|--------------------------|------------------------------------------------------------------------|
| `Enter`                  | Submit message                                                         |
| `Shift+Enter`            | New line (requires `/terminal-setup` on some terminals)                |
| `Escape`                 | Stop current generation                                                |
| `Escape Escape` (double) | Open message history selector (navigate previous turns)                |
| `Ctrl+C`                 | Exit Claude Code entirely                                              |
| `Ctrl+B`                 | Send running task to background (background agents)                    |
| `Ctrl+S`                 | Copy usage stats screenshot to clipboard                               |
| `Up Arrow`               | Navigate previous messages in history                                  |
| `Tab`                    | Toggle extended thinking on/off                                        |
| `Shift+Tab`              | Cycle through permission modes: Normal → Auto-accept edits → Plan mode |
| `Ctrl+G`                 | Open current input in external editor ($EDITOR)                        |
| `?`                      | Show available shortcuts for current terminal                          |

### 10.2 Text Navigation

| Shortcut             | Action                        |
|----------------------|-------------------------------|
| `Alt+B` / `Option+B` | Move cursor one word backward |
| `Alt+F` / `Option+F` | Move cursor one word forward  |
| `Alt+Backspace`      | Delete previous word          |
| `Ctrl+A`             | Jump to start of line         |
| `Ctrl+E`             | Jump to end of line           |

> Note: Option/Alt shortcuts require terminal to be configured with "Option as Meta key" (iTerm2: Settings → Profiles →
> Keys → "Esc+")

### 10.3 Vim Mode

Enable with `/vim` slash command, or persist with `/config`. Supports:

- Standard Vim normal/insert modes
- Arrow keys in normal mode at buffer edges → navigate command history
- Text objects (`d`, `c`, `y` with `w`, `b`, `e`, etc.)
- History search via `/` in normal mode

### 10.4 CJK Language Support

Full IME (Input Method Editor) support for Chinese, Japanese, and Korean. Composition window positions at cursor.
`Option+Arrow` respects CJK word boundaries.

---

## 11. Inline Message Syntax

Special prefixes within a message body to reference context:

| Prefix               | Behavior                                                            | Example                                  |
|----------------------|---------------------------------------------------------------------|------------------------------------------|
| `@filepath`          | Attach a specific file to context                                   | `@src/auth/login.ts review this`         |
| `#free-text`         | Add free-form context note (hints for the model)                    | `#This project uses PEP8-compliant code` |
| `!shell-command`     | Execute shell command and inject output into prompt                 | `!git status`                            |
| `! ` (start of line) | Run shell command directly (bypass conversation mode, fewer tokens) | `!npm test`                              |

**File drag-and-drop:** Drag a file onto the terminal to reference it. Hold `Shift` while dragging to embed it as
context (not open in editor). Source path metadata is included automatically.

**Clipboard image paste:** Use `Ctrl+V` (not `Cmd+V`) to paste images from clipboard.

---

## 12. Model Selection & Switching

### 12.1 Available Models (as of early 2026)

| Alias        | Model                          | Best For                           | Est. Input/1M | Est. Output/1M |
|--------------|--------------------------------|------------------------------------|---------------|----------------|
| `haiku`      | Claude Haiku 4.5               | Simple tasks, subagent exploration | $1.00         | $5.00          |
| `sonnet`     | Claude Sonnet 4.5 (default)    | Daily coding, balanced performance | $3.00         | $15.00         |
| `opus`       | Claude Opus 4.5                | Complex reasoning, architecture    | $5.00         | $25.00         |
| `sonnet[1m]` | Sonnet with 1M context window  | Large codebases, long sessions     | $6.00         | $22.50         |
| `opusplan`   | Opus for plan + Sonnet execute | Complex refactoring (hybrid)       | Hybrid        | Hybrid         |

### 12.2 Switching Models

**During a session:**

```
/model opus
/model sonnet
/model haiku
```

**At launch:**

```bash
claude --model opus
claude --model claude-sonnet-4-5-20250929
```

**Via environment:**

```bash
export ANTHROPIC_MODEL=opus
```

**For subagents specifically:**

```bash
export CLAUDE_CODE_SUBAGENT_MODEL=haiku
```

### 12.3 Model Auto-Scaling

- Max plan: defaults to Opus until 50% usage threshold, then auto-switches to Sonnet for cost efficiency
- Fallback on overload: `--fallback-model sonnet` (print mode only)

---

## 13. Extended Thinking Mode

Extended thinking allows the model to reason internally before responding, improving quality on hard problems.

### 13.1 Activation

- **Toggle during session:** Press `Tab` to turn on/off
- **Via `/config`:** Set thinking level persistently
- **Via environment:** `MAX_THINKING_TOKENS=10000`
- **Via beta flag:** `--betas interleaved-thinking`

### 13.2 Behavior

- When enabled, the model shows a "thinking..." indicator before responding
- Budget scales with the configured token limit
- More thinking tokens = higher quality + higher cost + slower response
- Thinking is shown inline in the terminal stream

### 13.3 When to Use

- Architectural decisions with many tradeoffs
- Complex debugging with unclear root cause
- Security analysis requiring careful reasoning
- Understanding unfamiliar codebases

---

## 14. Session & Context Management

### 14.1 Session Storage

- Sessions are stored as JSONL transcripts in `~/.claude/` directory
- Each session has a unique UUID
- Agent sessions use `agent-{agentId}.jsonl` filename format
- Sessions persist across terminal restarts

### 14.2 Context Window Management

When context grows large, Claude Code:

1. Automatically summarizes older conversation (compaction) to free space
2. Preserves key decisions and code snippets in the summary
3. Continues working with fresh context from the summary onward

Manual control:

```
/compact                        # Compact now with default instructions
/compact focus on the auth work # Compact with custom retention instructions
/summarize-from-here            # Partial compaction from selected message
/clear                          # Wipe all context (start fresh)
```

### 14.3 Context Window Display

- Progress bar showing context usage is displayed in the status line
- Warning shown as context approaches limit

---

## 15. Memory System (CLAUDE.md)

### 15.1 CLAUDE.md Files

Claude Code uses Markdown files to inject persistent context into every session. It reads these automatically on
startup.

| Location                      | Scope                   |
|-------------------------------|-------------------------|
| `~/.claude/CLAUDE.md`         | Global (all projects)   |
| `{project}/.claude/CLAUDE.md` | Project-specific        |
| `{project}/CLAUDE.md`         | Project-specific (root) |

### 15.2 What to Put in CLAUDE.md

```markdown
# Project: MyApp

## Build & Run Commands

- `npm run dev` — start dev server
- `npm test` — run test suite
- `npm run lint` — lint codebase

## Architecture

- Frontend: React + TypeScript in `src/`
- Backend: Express in `api/`
- DB: PostgreSQL via Prisma ORM

## Coding Standards

- Always use TypeScript strict mode
- Prefer functional components
- All API routes must have JSDoc comments

## Important Context

- Auth uses JWT; tokens expire in 24h
- Never commit to main directly; always use PRs
```

### 15.3 Auto-Memory

Claude Code can automatically record and recall memories as it works. When Claude learns something important about the
codebase, it can write to CLAUDE.md automatically.

### 15.4 Quick Memory Entry

Previously there was a `#` shortcut; now users are asked to tell Claude directly to update CLAUDE.md.

---

## 16. Hooks System

Hooks are shell commands that execute deterministically at specific points in the Claude Code lifecycle. Unlike prompts,
hooks always run regardless of model behavior.

### 16.1 Hook Events (14 types)

| Event          | When It Fires                    |
|----------------|----------------------------------|
| `PreToolUse`   | Before any tool executes         |
| `PostToolUse`  | After any tool completes         |
| `Notification` | When Claude sends a notification |
| `Stop`         | When Claude finishes responding  |
| `PreBash`      | Before bash command runs         |
| `PostBash`     | After bash command runs          |
| `PreEdit`      | Before file edit                 |
| `PostEdit`     | After file edit                  |
| `PreWrite`     | Before file write                |
| `PostWrite`    | After file write                 |
| `PreRead`      | Before file read                 |
| `PostRead`     | After file read                  |
| `PreWebFetch`  | Before URL fetch                 |
| `PostWebFetch` | After URL fetch                  |

### 16.2 Hook Configuration (settings.json)

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Edit|Write",
        "hooks": [
          {
            "type": "command",
            "command": "npx prettier --write \"$FILE_PATH\""
          },
          {
            "type": "command",
            "command": "mypy $FILE_PATH"
          }
        ]
      }
    ],
    "PreBash": [
      {
        "matcher": "rm -rf",
        "hooks": [
          {
            "type": "command",
            "command": "echo 'Blocked dangerous command' && exit 1"
          }
        ]
      }
    ]
  }
}
```

### 16.3 Matcher Syntax

- Exact string: `"Edit"` — matches only Edit tool
- Regex: `"Edit|Write"` — matches Edit or Write
- Wildcard: `"Notebook.*"` — matches all Notebook tools
- Glob-like: `"Write(*.py)"` — matches Write on Python files

### 16.4 Hook Execution Context

- Hooks receive JSON via `stdin` with session info and tool call details
- Exit code controls flow: `exit 1` blocks the action, `exit 0` allows it
- Timeout: **10 minutes** per hook (configurable)
- Output from hooks shown in terminal

### 16.5 Interactive Hook Configuration

```
/hooks
```

Opens a menu-driven interface for adding/editing/removing hooks without manual JSON editing.

### 16.6 Hook Use Cases

- Auto-format code after every edit (`prettier`, `black`, `gofmt`)
- Run type-checker after Python edits (`mypy`)
- Block access to sensitive files (`.env`, `secrets/`)
- Log all bash commands to an audit file
- Send Slack notifications when Claude finishes a task
- Validate code quality before committing

---

## 17. Skills System

Skills are Markdown-based guides stored in `.claude/skills/` that teach Claude how to handle specific tasks. Unlike
slash commands (user-invoked), **skills are model-invoked** — Claude automatically detects context and applies relevant
skills.

### 17.1 Skill Directory

```
.claude/
  skills/
    add-numbers.md      ← project skill
    security-review.md  ← project skill
~/.claude/
  skills/
    my-workflow.md      ← personal skill (all projects)
```

### 17.2 Skill File Format

```markdown
---
name: add-numbers
description: Add numbers from natural language input
---

# Add Numbers Skill

When the user asks you to add, sum, or total numbers:

1. Extract all numeric values from the prompt
2. Calculate the sum
3. Return the result with a brief explanation

Example: "add 15, 27, and 8" → "The sum is 50 (15 + 27 + 8)"
```

**Front matter fields:**

- `name`: Unique identifier
- `description`: Used by Claude to decide when to invoke the skill

### 17.3 Multi-file Skills

Skills can reference scripts and templates:

```
.claude/skills/
  deploy/
    SKILL.md         ← skill definition
    deploy.sh        ← referenced script
    config.template  ← referenced template
```

### 17.4 Character Budget

Skill descriptions are loaded into context. The budget scales at **2% of context window** — larger models can load more
skills before truncation.

### 17.5 Official Skills (from Anthropic)

Anthropic publishes official skills for common tasks:

- `pdf` — create and manipulate PDFs
- `docx` — create and edit Word documents
- `pptx` — create PowerPoint presentations
- `xlsx` — create Excel spreadsheets

Skills from `--add-dir` additional directories are auto-loaded.

---

## 18. Custom Slash Commands

Users can create their own `/command-name` shortcuts by creating Markdown files in command directories.

### 18.1 Command Directories

```
.claude/commands/         ← project-scoped (shared with team via git)
~/.claude/commands/       ← personal (all projects)
```

### 18.2 Simple Command

```bash
# .claude/commands/optimize.md
Analyze this code for performance issues and suggest optimizations with specific line numbers and benchmarks.
```

Usage: `/optimize` — passes current file context

### 18.3 Command with Arguments

```bash
# .claude/commands/fix-issue.md
Fix GitHub issue #$ARGUMENTS following our coding standards. 
Check the issue description, implement the fix, and add tests.
```

Usage: `/fix-issue 123`

### 18.4 Advanced Command with Front Matter

```markdown
---
argument-hint: [pr-number] [priority]
description: Review pull request with priority level
allowed-tools: Bash(git:*), Read, Grep
model: claude-opus-4-6
---

## Context

- Current branch: !`git branch --show-current`
- Recent commits: !`git log --oneline -5`

Review PR #$1 with priority level $2.
Focus on: security, performance, breaking changes.
```

### 18.5 Front Matter Fields

| Field           | Description                              |
|-----------------|------------------------------------------|
| `description`   | Shows in `/` autocomplete list           |
| `argument-hint` | Displays arg format hint in autocomplete |
| `allowed-tools` | Restrict tools this command can use      |
| `model`         | Override model for this command          |

### 18.6 Slash vs. Skills

| Aspect      | Custom Slash Commands     | Skills                                     |
|-------------|---------------------------|--------------------------------------------|
| Who invokes | **User** types `/command` | **Model** decides automatically            |
| Complexity  | Single Markdown file      | Can span multiple files + scripts          |
| Discovery   | Explicit `/` list         | Based on description + context             |
| Use case    | Quick, repeatable actions | Domain expertise that applies contextually |

---

## 19. Subagents & Task Delegation

Subagents are isolated Claude instances with their own context windows, spawned to do focused work without polluting the
main conversation.

### 19.1 Built-in Subagent Types

| Type              | Purpose                                              |
|-------------------|------------------------------------------------------|
| `explore`         | Codebase exploration; reads widely, returns findings |
| `plan`            | Creates structured implementation plans              |
| `general-purpose` | General task execution with full tool access         |
| `custom`          | User/developer-defined with custom prompts           |

### 19.2 Inline Subagent Definition (CLI)

```bash
claude --agents '{
  "code-reviewer": {
    "description": "Expert code reviewer. Use after code changes.",
    "prompt": "You are a senior code reviewer. Focus on quality, security, best practices.",
    "tools": ["Read", "Grep", "Glob", "Bash"],
    "model": "sonnet"
  },
  "debugger": {
    "description": "Debugging specialist for errors and test failures.",
    "prompt": "You are an expert debugger. Analyze errors, identify root causes."
  }
}'
```

**Subagent JSON Fields:**
| Field | Required | Description |
|-------|----------|-------------|
| `description` | Yes | Natural language description of when to invoke |
| `prompt` | Yes | System prompt for the subagent's persona |
| `tools` | No | Array of allowed tools; inherits all if omitted |
| `model` | No | `sonnet`, `opus`, or `haiku`; uses default if omitted |

### 19.3 File-based Subagent Definition

```
.claude/agents/
  code-reviewer.md   ← subagent definition file
  debugger.md
```

### 19.4 Async / Parallel Subagents

- Up to **10 subagents can run in parallel**
- Triggered via natural language: "spawn an async subagent to monitor CI/CD logs"
- Subagents complete independently and notify the main agent on finish
- Use `Ctrl+B` to move current work to background and continue other tasks

### 19.5 Context Isolation

- Each subagent gets a **clean context window** (no conversation history from main thread)
- Subagent reads the codebase fresh each time
- **Only summaries/results return** to the main conversation — not full subagent transcript
- Use `haiku` model for exploration subagents (cheap + fast), `sonnet` for implementation

### 19.6 Agent Teams (Experimental)

Multi-agent collaboration where multiple agents coordinate:

```bash
CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1 claude
```

Agents communicate results to each other; token-intensive feature.

### 19.7 --agent Flag (Named Agent Personas)

Start a session with a specific agent persona defined in settings:

```bash
claude --agent my-custom-agent
```

When using `--resume`, the previous session's `--agent` value is reused by default.

---

## 20. MCP (Model Context Protocol)

MCP is the integration protocol that lets Claude Code connect to external tools, APIs, databases, and services. It
standardizes AI-to-tool connections to prevent vendor lock-in.

### 20.1 MCP Architecture

Without MCP: Claude can only read files and run bash commands.
With MCP: Claude can query databases, create tickets, review PRs, check errors, and interact with any API — all from
natural language.

### 20.2 Transport Types

| Transport | Protocol                | Use Case                       |
|-----------|-------------------------|--------------------------------|
| `stdio`   | Subprocess stdin/stdout | Local tools, CLI programs      |
| `sse`     | HTTP Server-Sent Events | Remote servers, cloud services |
| `http`    | Standard HTTP           | REST-like MCP servers          |

### 20.3 CLI Management

```bash
# Add MCP server (stdio)
claude mcp add github -- npx -y @modelcontextprotocol/server-github

# Add MCP server (SSE)
claude mcp add --transport sse myserver https://example.com/mcp

# Add MCP server (HTTP)
claude mcp add --transport http github https://mcp.github.com

# Add with environment variables
claude mcp add --transport stdio airtable \
  --env AIRTABLE_API_KEY=YOUR_KEY \
  -- npx -y airtable-mcp-server

# List configured servers
claude mcp list

# Remove a server
claude mcp remove github

# Interactive add wizard
claude mcp add   # (no args)

# Debug MCP connections
claude --mcp-debug
```

### 20.4 MCP Config File

```json
{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": [
        "-y",
        "@modelcontextprotocol/server-github"
      ],
      "env": {
        "GITHUB_TOKEN": "..."
      }
    },
    "postgres": {
      "command": "npx",
      "args": [
        "@modelcontextprotocol/server-postgres"
      ],
      "env": {
        "DATABASE_URL": "postgresql://..."
      }
    }
  }
}
```

Load via: `claude --mcp-config ./mcp.json`

### 20.5 MCP Slash Commands

MCP servers can expose prompts as slash commands. After connecting GitHub MCP:

```
/mcp__github__search
/mcp__github__pr
```

### 20.6 Token Limits

```bash
MAX_MCP_OUTPUT_TOKENS=50000  # Default: 25000
MCP_TIMEOUT=5000             # Server startup timeout (ms)
MCP_TOOL_TIMEOUT=30000       # Tool execution timeout (ms)
```

### 20.7 Popular MCP Integrations (300+ exist)

- GitHub, GitLab — PR review, issue management
- Slack — send/read messages
- Jira, Linear — ticket management
- PostgreSQL, MySQL, SQLite — database queries
- Sentry — error monitoring
- Figma — design access
- Google Drive, Notion — document access
- Browser/Playwright — web automation

---

## 21. Plugin System & Marketplace

Plugins are the packaging unit for distributing combinations of skills, custom commands, agents, hooks, and MCP servers
as a single shareable unit.

### 21.1 Plugin Structure

```
my-plugin/
  PLUGIN.md           ← plugin manifest
  skills/
    my-skill.md
  commands/
    my-command.md
  agents/
    my-agent.md
  hooks.json
  mcp.json
```

### 21.2 Marketplace Model

- A **marketplace** = a public GitHub repository containing one or more plugins
- Anthropic operates an official marketplace
- Anyone can create a community marketplace
- Plugins are discovered, installed, and updated via slash commands

### 21.3 Plugin Commands

```
/plugin marketplace add https://github.com/org/plugins
/plugin install claude-code-essentials
/plugin list
/plugin update my-plugin
/plugin remove my-plugin
```

### 21.4 Load Plugin for Session

```bash
claude --plugin-dir ./my-plugins
```

### 21.5 Popular Plugin Collections (community)

- `claude-code-essentials` — core productivity tools
- `full-stack-development` — React, Node, DB tools
- `security-hardening` — security scanning tools
- `data-ml-pipeline` — data science workflow tools
- `infrastructure-devops` — CI/CD and infra tools

---

## 22. Git Integration

Claude Code has deep native git awareness and workflow automation.

### 22.1 Automatic Git Context

- Reads current branch name automatically
- Understands git status, staged/unstaged files
- Reads recent commit history for context

### 22.2 Git Workflows Claude Can Handle

- Create branches for new features
- Stage specific files or hunks
- Write commit messages (with `co-authored-by: Claude` annotation when `includeCoAuthoredBy: true`)
- Resolve merge conflicts
- Read PR diffs
- Create pull requests (via MCP or GitHub App)
- Review code diffs before committing

### 22.3 Git Worktrees Support

Supports working across multiple git worktrees simultaneously, enabling parallel feature work in isolated working
directories.

### 22.4 Co-author Attribution

```json
{
  "includeCoAuthoredBy": true
}
```

When enabled, Claude adds `Co-authored-by: Claude <noreply@anthropic.com>` to commits it helps create.

---

## 23. IDE Integration

### 23.1 Supported IDEs

- **VS Code** (official extension)
- **Cursor** (works with VS Code extension)
- **Windsurf** (compatible)
- **JetBrains IDEs** (via plugin)

### 23.2 Connection Method

```bash
# Auto-connect to a single available IDE
claude --ide

# IDE extension provides:
# - Visual chat interface alongside terminal
# - Live preview
# - File context sharing between IDE and CLI
# - Clickable file path hyperlinks
```

### 23.3 VS Code-Specific Features

- Clickable destination selector for permission requests (choose: this project / all projects / shared with team /
  session only)
- Hyperlinks for file paths in tool output (OSC 8 escape sequences)
- Integration in terminal panels

### 23.4 Running Multiple Instances

You can open multiple Claude Code instances in parallel IDE panes, each working on a different part of the codebase.
They should not overlap on the same files to avoid conflicts.

---

## 24. GitHub App Integration

### 24.1 Setup

```
/install-github-app
```

Walks through GitHub OAuth and installs the Claude Code bot on your repositories.

### 24.2 Capabilities After Install

- **Automatic PR Review:** Claude reviews every PR opened against configured branches
- **@claude tag:** Mention `@claude` in any issue or PR comment to trigger assistance
- **Review quality:** Finds logic errors, security issues, and edge cases — not just style nits

### 24.3 Customization

A `claude-code-review.yml` is created in the repo for customizing review behavior:

```yaml
direct_prompt: |
  Please review this pull request and look for bugs and security issues.
  Only report on bugs and potential vulnerabilities you find. Be concise.
```

---

## 25. Background Agents

Background agents allow long-running tasks to execute independently while you continue other work.

### 25.1 How to Use

```bash
# While Claude is working on a task, press:
Ctrl+B   # → sends current task to background, terminal becomes available
```

Or trigger from prompt:

```bash
"Spawn async subagent to monitor CI/CD pipeline logs"
```

### 25.2 Behavior

- Executes independently in a separate process
- **Continues even if you close your terminal**
- Reports results back via notification when complete
- Can be monitored and managed while running
- Multiple background agents can run simultaneously

### 25.3 Use Cases

- Monitor CI/CD pipelines while working on a new feature
- Run long test suites in the background
- Watch build logs while doing something else
- Large-scale refactors that take many minutes

---

## 26. Remote / Cloud Execution

Claude Code Remote lets you execute work on cloud infrastructure rather than your local machine.

### 26.1 Core Concept

Cloud execution + "teleportation" of results back to your local context. Background remote agents run while you're
offline.

### 26.2 Activation

```bash
claude --remote   # (feature availability may vary by plan)
```

### 26.3 Features

- Runs on Anthropic's cloud compute
- Results "teleport" to your local context when ready
- Enables overnight/long-running tasks without keeping laptop awake
- Background agents continue after terminal closes

---

## 27. Checkpointing / Rewind

Claude Code automatically tracks every file edit, allowing you to rewind to any previous state.

### 27.1 Open Rewind Menu

```
Esc Esc   → opens rewind menu showing all file-change checkpoints
```

### 27.2 Behavior

- Every file the agent modifies is tracked as a checkpoint
- Each checkpoint shows: what changed, when, and which tool call caused it
- Select a checkpoint to restore all files to that state
- Does not affect conversation history — only file system state

### 27.3 Use Cases

- Agent took a wrong turn and changed too many files
- Want to try a different implementation approach
- Accidental overwrites
- Compare before/after states

---

## 28. Multimodal Input (Images)

### 28.1 Input Methods

- **Drag and drop** onto terminal: attaches image to current prompt (hold `Shift` to embed as context, not open in
  editor)
- **Paste from clipboard:** Use `Ctrl+V` (not `Cmd+V`) to paste images
- **File reference:** `@path/to/image.png` in message

### 28.2 Source Path Metadata

When images are dragged in, Claude is automatically given the source file path as metadata to understand where the image
came from.

### 28.3 Screenshot Stats

`Ctrl+S` copies a screenshot of current usage stats to clipboard (higher resolution than screen capture).

---

## 29. Output Formats & Streaming

### 29.1 Output Format Options

| Format        | Description                          | Use Case             |
|---------------|--------------------------------------|----------------------|
| `text`        | Plain text (default for interactive) | Human reading        |
| `json`        | Full structured JSON response        | Scripting, parsing   |
| `stream-json` | JSONL stream, one event per line     | Real-time processing |

### 29.2 JSON Output Schema

```json
{
  "type": "result",
  "subtype": "success",
  "total_cost_usd": 0.0034,
  "is_error": false,
  "duration_ms": 2847,
  "duration_api_ms": 1923,
  "num_turns": 4,
  "result": "Response text here...",
  "session_id": "abc-123-def"
}
```

### 29.3 Streaming Processing

```bash
claude -p "build the application" \
  --output-format stream-json \
  --include-partial-messages \
| while read line; do
  echo "$line" | jq -r '.result // empty'
done
```

### 29.4 Structured Output (JSON Schema Validation)

```bash
claude -p --json-schema '{"type":"object","properties":{"files":{"type":"array"}}}' "query"
```

Output is validated against the schema after the agent completes. Errors if output doesn't match.

---

## 30. Non-Interactive / Headless Mode

For CI/CD, automation scripts, and programmatic use:

```bash
# Basic headless execution
claude -p "Review code for security issues" \
  --output-format json \
  --allowedTools Read,Grep,Glob \
  --max-turns 3 > security_report.json

# Security scan pipeline
cat src/auth.ts | claude -p "find vulnerabilities" --output-format json

# Automated test generation
claude -p "generate tests for $(cat src/utils.ts)" \
  --allowedTools Read,Write,Bash \
  --max-turns 10
```

**Key flags for headless mode:**

- `--max-turns N` — prevents infinite loops in automation
- `--output-format json` — machine-parseable output
- `--allowedTools` — pre-authorize only needed tools
- `--dangerously-skip-permissions` — skip all prompts (trusted CI only)
- `--fallback-model sonnet` — handle overload gracefully

---

## 31. Cost Tracking & Usage

### 31.1 Real-time Cost Display

- Token usage and estimated cost shown in status line during session
- `/usage` command shows detailed breakdown

### 31.2 Cost in JSON Output

All `--output-format json` responses include `total_cost_usd`, `duration_ms`, `duration_api_ms`, `num_turns`.

### 31.3 Budget Control

```bash
--max-budget-usd 2.00   # Hard stop when session cost reaches $2.00
```

### 31.4 Usage Tracking Tools

The community has built several dashboards for analyzing Claude Code usage:

- Parse JSONL session transcripts from `~/.claude/`
- Track cost by project, model, time period
- Show burn rate calculation, token efficiency metrics

### 31.5 Prompt Caching

Prompt caching reduces costs on repeated long-context queries (same codebase, same context):

```bash
DISABLE_PROMPT_CACHING=1         # Disable globally
DISABLE_PROMPT_CACHING_SONNET=1  # Disable for Sonnet only
```

---

## 32. Enterprise & Team Features

### 32.1 Managed Settings

Administrators deploy `managed-settings.json` to enforce org-wide policies:

- Block specific tools
- Force specific models
- Require audit logging hooks
- Enforce permission modes
- Path: `/etc/claude-code/managed-settings.json` (Linux), or macOS/Windows equivalents

### 32.2 Team Configuration Sharing

Commit `.claude/settings.json` and `.mcp.json` to git for team-wide consistency:

```bash
git add .claude/settings.json .mcp.json
git commit -m "Add Claude Code team configuration"
```

### 32.3 Shared Custom Commands

Put `.claude/commands/` in version control so the whole team has the same slash commands.

### 32.4 Telemetry Control

```bash
DISABLE_TELEMETRY=1
DISABLE_ERROR_REPORTING=1
DISABLE_BUG_COMMAND=1
```

### 32.5 SSO / Enterprise Auth

Enterprise plans support SSO integration with the cloud provider auth (AWS IAM, Google Workspace, Azure Entra ID).

---

## 33. Terminal UI & Rendering

### 33.1 General UI Elements

- **Animated spinner** shown during generation
- **Permission prompts** rendered inline as a dialog with clickable options
- **Tool calls streamed live** — user sees each tool being invoked in real time
- **Syntax highlighting** in code blocks (native build only)
- **Current permission mode** displayed in upper-right corner
- **Context usage bar** (progress indicator) shown in status area
- **Clickable file paths** as hyperlinks (OSC 8 escape sequences, supported in iTerm2 and similar)
- **Clickable source path metadata** for dragged images

### 33.2 Plan Mode UI

In plan mode, the agent displays a structured plan (numbered steps, affected files) and asks for confirmation before
proceeding. A simplified yes/no dialog appears if exiting plan mode with empty/missing plan.

### 33.3 Message Selector (Esc Esc)

- Shows a scrollable list of all previous messages in the session
- Navigate with arrow keys
- Select to jump context back to that turn
- Includes "Summarize from here" option for partial compaction

### 33.4 Terminal Setup

```
/terminal-setup
```

Installs Shift+Enter key binding for line breaks in:

- iTerm2
- WezTerm
- Ghostty
- Kitty
- VS Code terminal
- Alacritty
- Zed / Warp (via escape sequence install)

---

## 34. Status Line System

The status line is a customizable info bar shown at the top or bottom of the Claude Code terminal UI.

### 34.1 Default Status Line Shows

- Current model name
- Current permission mode
- Token usage (input/output)
- Context window utilization (progress bar)
- Git branch
- Active MCP servers
- Session cost estimate

### 34.2 Custom Status Line

```json
{
  "statusLine": {
    "type": "command",
    "command": "~/.claude/statusline.sh"
  }
}
```

The command's stdout replaces the default status line content.

### 34.3 Community Status Line Tools

The ecosystem has multiple status line plugins:

- Rust-based high-performance options with git integration
- Vim-style powerline aesthetics
- Burn rate display (tokens/minute)
- Multi-line extended displays
- Theme support (dark/light)

---

## 35. Environment Variables Reference

### 35.1 Authentication

```bash
ANTHROPIC_API_KEY=sk-ant-...             # Direct API auth
ANTHROPIC_AUTH_TOKEN=token               # Custom authorization header
ANTHROPIC_CUSTOM_HEADERS="X-Key: val"   # Additional request headers
```

### 35.2 Model Configuration

```bash
ANTHROPIC_MODEL=claude-opus-4-5
ANTHROPIC_DEFAULT_OPUS_MODEL=claude-opus-4-5-20251101
ANTHROPIC_DEFAULT_SONNET_MODEL=claude-sonnet-4-5-20250929
ANTHROPIC_DEFAULT_HAIKU_MODEL=claude-haiku-4-5-20251001
CLAUDE_CODE_SUBAGENT_MODEL=haiku
MAX_THINKING_TOKENS=10000
CLAUDE_CODE_MAX_OUTPUT_TOKENS=4000
CLAUDE_CODE_EFFORT_LEVEL=high           # Thinking effort level
```

### 35.3 Cloud Providers

```bash
CLAUDE_CODE_USE_BEDROCK=1
CLAUDE_CODE_USE_VERTEX=1
CLAUDE_CODE_USE_FOUNDRY=1
ANTHROPIC_BEDROCK_BASE_URL=https://...
CLAUDE_CODE_SKIP_BEDROCK_AUTH=1
CLAUDE_CODE_SKIP_VERTEX_AUTH=1
AWS_BEARER_TOKEN_BEDROCK=token
VERTEX_REGION_CLAUDE_3_7_SONNET=us-west1
ANTHROPIC_FOUNDRY_RESOURCE=...
ANTHROPIC_FOUNDRY_API_KEY=...
```

### 35.4 Behavior Control

```bash
DISABLE_AUTOUPDATER=1
DISABLE_TELEMETRY=1
DISABLE_ERROR_REPORTING=1
DISABLE_BUG_COMMAND=1
DISABLE_COST_WARNINGS=1
DISABLE_PROMPT_CACHING=1
DISABLE_PROMPT_CACHING_SONNET=1
DISABLE_PROMPT_CACHING_OPUS=1
DISABLE_NON_ESSENTIAL_MODEL_CALLS=1
```

### 35.5 Tool Configuration

```bash
BASH_DEFAULT_TIMEOUT_MS=30000          # Default: 30 seconds
BASH_MAX_TIMEOUT_MS=600000             # Maximum: 10 minutes
BASH_MAX_OUTPUT_LENGTH=50000
CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR=1
MCP_TIMEOUT=5000
MCP_TOOL_TIMEOUT=30000
MAX_MCP_OUTPUT_TOKENS=25000
SLASH_COMMAND_TOOL_CHAR_BUDGET=15000
```

### 35.6 Network

```bash
HTTP_PROXY=http://proxy:8080
HTTPS_PROXY=https://proxy:8080
NO_PROXY=localhost,example.com
CLAUDE_CODE_CLIENT_CERT=/path/to/cert
CLAUDE_CODE_CLIENT_KEY=/path/to/key
CLAUDE_CODE_CLIENT_KEY_PASSPHRASE=pass
```

### 35.7 UI & Terminal

```bash
CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1
CLAUDE_CODE_IDE_SKIP_AUTO_INSTALL=1
CLAUDE_CODE_SHELL=/bin/zsh
USE_BUILTIN_RIPGREP=1
CLAUDE_CONFIG_DIR=~/.myconfig
```

### 35.8 Debugging

```bash
ANTHROPIC_LOG=debug
```

---

## 36. Update System

### 36.1 Auto-Updates

- Claude Code checks for updates at startup
- Updates download in the background
- Applied on next launch (no interruption to current session)

### 36.2 Disable Auto-Updates

```bash
export DISABLE_AUTOUPDATER=1
# or in settings.json:
{ "env": { "DISABLE_AUTOUPDATER": "1" } }
```

### 36.3 Manual Update

```bash
claude update
```

### 36.4 Windows Package Manager

```bash
winget upgrade anthropic.claude-code
```

Auto-detected and correct update instructions shown.

---

## 37. Diagnostics & Debugging

### 37.1 Health Check

```bash
claude doctor
```

Reports: installation type, version, system config, detected issues.

### 37.2 Debug Mode

```bash
claude --debug                    # All debug output
claude --debug "api,mcp"          # Filter to specific categories
claude --debug "!statsig,!file"   # Exclude categories
```

### 37.3 Verbose Mode

```bash
claude --verbose   # Full turn-by-turn output (interactive and print mode)
```

### 37.4 Bug Reporting

```
/bug
```

Files a bug report directly from within Claude Code. Can be disabled with `DISABLE_BUG_COMMAND=1`.

### 37.5 Session Transcripts

All sessions stored as JSONL in `~/.claude/`. Can be parsed programmatically for debugging or analytics.

### 37.6 MCP Debug

```bash
claude --mcp-debug   # Show MCP server connection events
```

---

## Implementation Priority Tiers

Use this to guide your development roadmap:

### Tier 1 — MVP (Must Have)

- REPL interactive mode
- Print/headless mode with `--print`
- Core tools: Read, Write, Edit, Bash, Glob, Grep
- Permission prompts (allow once / always / deny)
- Model switching
- Session persistence and `--continue`
- `CLAUDE.md` context loading
- Slash commands: `/clear`, `/compact`, `/model`, `/help`, `/status`
- Keyboard shortcuts: Escape, Up Arrow, Shift+Tab permission cycling
- `--output-format json` for scripting

### Tier 2 — Feature Complete

- Hooks system (PostToolUse, PreToolUse, etc.)
- Custom slash commands (`.claude/commands/`)
- Subagents (parallel execution, context isolation)
- MCP protocol integration
- Git awareness (branch, status, diff reading)
- Extended thinking toggle
- Checkpointing / rewind
- Settings hierarchy (user → project → local → CLI flags)
- IDE integration (VS Code)
- `--max-turns`, `--allowedTools`, `--disallowedTools` flags
- Inline syntax: `@file`, `!command`, `#context`

### Tier 3 — Advanced / Ecosystem

- Skills system (auto-invoked domain expertise)
- Plugin system and marketplace
- Background agents (Ctrl+B)
- GitHub App PR review bot
- Remote/cloud execution
- Enterprise managed settings
- Custom status line
- Stream-JSON output with partial message streaming
- `--json-schema` validated structured outputs
- Agent teams (multi-agent collaboration)
- Multimodal input (images via drag-and-drop)

---

*Document compiled from: official Claude Code documentation (code.claude.com/docs), GitHub repository (
anthropics/claude-code), and comprehensive community guides — February 2026.*