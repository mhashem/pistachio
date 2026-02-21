# Claude Code — Repository Technical Analysis
### Codebase Architecture, Frameworks, and Feature Deep Dive
**Source: github.com/anthropics/claude-code · Analyzed: February 2026**

---

## Table of Contents

1. [Repository Overview](#1-repository-overview)
2. [Tech Stack & Frameworks](#2-tech-stack--frameworks)
3. [Architecture Philosophy](#3-architecture-philosophy)
4. [Repository Structure (Annotated)](#4-repository-structure-annotated)
5. [Core Binary: How it Ships](#5-core-binary-how-it-ships)
6. [Control Flow Architecture](#6-control-flow-architecture)
7. [Terminal UI System (React + Ink + Yoga)](#7-terminal-ui-system-react--ink--yoga)
8. [Permission System Implementation](#8-permission-system-implementation)
9. [Settings & Configuration System](#9-settings--configuration-system)
10. [Plugin System Internals](#10-plugin-system-internals)
11. [Official Plugins (From Repo)](#11-official-plugins-from-repo)
12. [Agent SDK](#12-agent-sdk)
13. [CHANGELOG Feature Timeline](#13-changelog-feature-timeline)
14. [Key Implementation Patterns](#14-key-implementation-patterns)
15. [What Is NOT Open-Sourced](#15-what-is-not-open-sourced)
16. [Competing Implementation Guide](#16-competing-implementation-guide)

---

## 1. Repository Overview

| Property | Value |
|---|---|
| URL | https://github.com/anthropics/claude-code |
| Stars | ~67,000+ |
| Forks | ~5,000+ |
| Internal codename | **tengu** |
| Primary language | Shell (48.2%), Python (32.7%), TypeScript (12.5%), PowerShell (4.5%), Dockerfile (2.1%) |
| License | Proprietary (Claude Code-specific) |
| Contributors | 50+ |
| Commit velocity | ~5 releases per engineer per day |

**Important caveat:** The repo does NOT contain the actual application source code. The main app ships as a pre-built, minified, heavily obfuscated binary (`cli.js`, ~7.6–20MB). What the repo contains is:
- Installation scripts (Shell, PowerShell, Python)
- Official plugin examples
- Slash command examples
- devcontainer configuration
- GitHub Action workflows
- CHANGELOG.md (very detailed — the best source of feature history)

The actual TypeScript/React source is compiled and bundled, never published.

---

## 2. Tech Stack & Frameworks

### 2.1 Core Application Stack

| Technology | Role | Why Chosen |
|---|---|---|
| **TypeScript** | Primary language | "On distribution" — Claude is already excellent at TypeScript; the model can write its own code |
| **React** | UI component model | Familiar component patterns, state management via hooks |
| **Ink** | Terminal UI renderer | React renderer for CLI; turns React components into terminal output |
| **Yoga** | Layout engine | Meta's constraint-based layout system; handles variable terminal sizes |
| **Bun** | Build, bundle, test, runtime | Speed vs. Webpack/Vite; now wholly owned by Anthropic (acquired Dec 2025) |
| **Commander.js** | CLI argument parsing | Standard Node.js CLI framework |
| **Zod** | Schema validation | Type inference and runtime schema checking for tools, configs, hooks |
| **ripgrep** | File search | Bundled in binary; used for all file traversal and grep operations |

### 2.2 Distribution Stack

| Technology | Role |
|---|---|
| npm package `@anthropic-ai/claude-code` | Legacy distribution (deprecated) |
| Native binary via `install.sh` | Current preferred method; Bun-compiled executable |
| Homebrew cask | macOS convenience |
| WinGet | Windows Package Manager |
| PowerShell installer | Windows native |

### 2.3 Supporting Technologies

| Technology | Role |
|---|---|
| **React Compiler** | Added in later versions to improve rendering performance |
| **ANSI/escape codes** | Terminal color and cursor control |
| **OSC 8** | Clickable hyperlinks in compatible terminals |
| **JSONL** | Session transcript storage format |
| **JSON Schema** | Settings validation (`$schema` field in settings.json) |
| **MCP (Model Context Protocol)** | Extension protocol for external tool integration |

### 2.4 What Was Evaluated But Not Chosen
According to the engineering team:
- **Webpack, Vite** — too slow as build systems vs Bun
- **Docker/VMs** — rejected in favor of local execution (simplicity first)
- **Virtual sandbox** — initially rejected; added later as opt-in `--sandbox` flag
- **Exotic/low-adoption languages** — rejected to keep the stack "on distribution" for Claude

---

## 3. Architecture Philosophy

The Claude Code team operates by three explicit principles that explain every architectural decision:

### Principle 1: "Thinnest Possible Wrapper"
> "The way we build this is we want people to feel the model as raw as possible." — Boris Cherny, founding engineer

Claude Code is intentionally minimal scaffolding around the model. The architecture:
- **Exposes tools** for the model to use (Read, Write, Edit, Bash, etc.)
- **Defines the UI** and hooks for the model to modify it
- **Gets out of the way**

Every new model release results in **deleting code** from Claude Code. With Claude 4.x models, half the system prompt was deleted because it was no longer needed.

### Principle 2: "On Distribution Stack"
Every technology choice is made so Claude can write its own code. TypeScript + React = Claude already knows these extremely well. ~90% of Claude Code is written by Claude Code itself.

### Principle 3: "Always Pick the Simplest Option"
- No virtualization → runs locally
- No elaborate context management → JSONL transcripts
- No complex build pipeline → Bun handles everything
- No external process for permissions → inline permission prompts in the REPL

### The Implications for Competitors
Your tool should not try to out-feature Claude Code. It should be even thinner and faster, or differentiate on a specific axis (better sandboxing, multi-model, better collaboration, etc.).

---

## 4. Repository Structure (Annotated)

```
anthropics/claude-code/
│
├── .claude-plugin/          # Plugin metadata for the repo itself as a plugin
│   └── plugin.json
│
├── .claude/
│   └── commands/            # Custom slash commands used by the Claude Code team
│                            # Example of how to structure slash commands
│
├── .devcontainer/           # VS Code devcontainer config for contributors
│   └── devcontainer.json
│
├── .github/                 # GitHub Actions workflows
│   ├── workflows/
│   │   ├── ci.yml           # Continuous integration
│   │   └── release.yml      # Release automation
│   └── ISSUE_TEMPLATE/
│
├── .vscode/                 # VS Code workspace settings
│
├── Script/                  # Capitalized — platform-specific scripts
│   ├── install.sh           # macOS/Linux native installer
│   ├── install.ps1          # Windows PowerShell installer
│   └── install.cmd          # Windows CMD installer
│
├── examples/                # Usage examples and integration demos
│   ├── bedrock/             # AWS Bedrock configuration examples
│   ├── vertex/              # Google Vertex AI examples
│   └── mcp/                 # MCP server configuration examples
│
├── plugins/                 # Official plugin examples (see §11)
│   ├── README.md
│   ├── agent-sdk/
│   ├── code-review/
│   ├── educational/
│   ├── feature-dev/
│   ├── frontend-design/
│   ├── hookify/
│   └── claude-migration/
│
├── scripts/                 # Build and utility scripts
│   ├── build.sh
│   ├── package.sh
│   └── test.sh
│
├── .gitattributes           # Git LFS and line ending config
├── .gitignore
├── CHANGELOG.md             # ← KEY FILE: most detailed feature source
├── LICENSE.md               # Proprietary license
├── README.md
├── SECURITY.md              # Security policy and vulnerability reporting
└── demo.gif                 # Animated demo for README
```

---

## 5. Core Binary: How It Ships

The actual application is a **single pre-built JavaScript file** — never published as source.

### 5.1 Binary Characteristics (from reverse engineering)
```
File name:   cli.js (npm) / cli.mjs (newer)
Size:        ~7.6MB (npm) to ~20MB (prettified)
Format:      Single bundled JS, heavily obfuscated
             - Lines concatenated
             - Variables renamed to non-semantic names
             - All modules clumped together
             - Source maps: NOT included
Dependencies: Zero (package.json has no dependencies — all bundled)
```

### 5.2 Native Binary (Current Default)
Built by Bun, ships as a standalone executable:
- macOS: ARM64 and x86_64 binaries
- Linux: x86_64, ARM64
- Windows: x64 (via Git Bash/WSL)

The native binary embeds the Bun runtime + the bundled JS application into a single self-contained executable. No Node.js required.

### 5.3 What's Inside the Bundle (Reverse-Engineered)
Confirmed libraries embedded in the bundle:
- React + React DOM (terminal-adapted)
- Ink (terminal UI renderer)
- Yoga (layout engine via WASM or native bindings)
- Commander.js (CLI parsing)
- Zod (schema validation)
- ripgrep binary (file search)
- Anthropic SDK (API client)
- MCP client implementation
- All prompt templates (stored as function returns, not plaintext)

### 5.4 The System Prompt Location
The system prompt is NOT stored as a plain string — it's stored as a **function return value** assembled at runtime:

```javascript
// Simplified reconstruction of what was found
let [systemPrompt, formatter, model, thinkingPad] = await Promise.all([
  fR(),     // system prompt function
  i7(),     // formatter function
  f6(),     // model selector
  Lu([...r1, ...g0])  // thinking scratchpad assembler
])
```

The prompt is stitched together dynamically based on context, tools available, and current settings.

---

## 6. Control Flow Architecture

### 6.1 High-Level Control Loop (REPL)

```
┌─────────────────────────────────────────────────────────┐
│                     STARTUP                              │
│  1. Parse CLI args (Commander.js)                        │
│  2. Load config hierarchy (enterprise→user→project→local)│
│  3. Load CLAUDE.md files (global + project)             │
│  4. Load skills, agents, slash commands from dirs       │
│  5. Connect MCP servers                                  │
│  6. Authenticate (Console/claude.ai/Bedrock/Vertex)     │
│  7. Start Ink/React render loop                          │
└────────────────────┬────────────────────────────────────┘
                     │
┌────────────────────▼────────────────────────────────────┐
│                   MAIN REPL LOOP                         │
│                                                          │
│  ┌─────────────────────────────────────────────────┐    │
│  │  TextInput component (Ink)                       │    │
│  │  - Captures keystrokes                           │    │
│  │  - Handles IME for CJK                           │    │
│  │  - Vim mode (if enabled)                         │    │
│  │  - Command history (↑ arrow)                     │    │
│  │  - Tab completion (slash commands, @files)       │    │
│  └───────────────────┬─────────────────────────────┘    │
│                      │ User submits                      │
│  ┌───────────────────▼─────────────────────────────┐    │
│  │  Input Preprocessing                             │    │
│  │  - Detect @file references → inject content     │    │
│  │  - Detect !command → execute, inject output     │    │
│  │  - Detect /slash-command → dispatch             │    │
│  │  - Detect #context hint → annotate              │    │
│  └───────────────────┬─────────────────────────────┘    │
│                      │                                   │
│  ┌───────────────────▼─────────────────────────────┐    │
│  │  Static Permission Check                         │    │
│  │  - Zod validates tool call against rules        │    │
│  │  - Match against settings.json allow/deny       │    │
│  │  - If matched: proceed auto                     │    │
│  │  - If unknown: show permission dialog           │    │
│  └───────────────────┬─────────────────────────────┘    │
│                      │                                   │
│  ┌───────────────────▼─────────────────────────────┐    │
│  │  API Call (Anthropic / Bedrock / Vertex)         │    │
│  │  - Assemble: system prompt + CLAUDE.md + history│    │
│  │  + tool definitions + conversation              │    │
│  │  - Stream response tokens                       │    │
│  │  - Render thinking blocks (if extended thinking)│    │
│  └───────────────────┬─────────────────────────────┘    │
│                      │                                   │
│  ┌───────────────────▼─────────────────────────────┐    │
│  │  Tool Execution Loop                             │    │
│  │  - Parse tool_use blocks from stream            │    │
│  │  - Fire PreToolUse hooks                        │    │
│  │  - Execute tool (Read/Edit/Bash/MCP/etc.)       │    │
│  │  - Fire PostToolUse hooks                       │    │
│  │  - Feed tool_result back to model               │    │
│  │  - Repeat until stop_reason = "end_turn"       │    │
│  └───────────────────┬─────────────────────────────┘    │
│                      │                                   │
│  ┌───────────────────▼─────────────────────────────┐    │
│  │  Post-Response                                   │    │
│  │  - Fire Stop hooks                              │    │
│  │  - Update JSONL transcript                      │    │
│  │  - Update token/cost counter                    │    │
│  │  - Check context window (compact if needed)    │    │
│  │  - Return to TextInput                          │    │
│  └─────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────┘
```

### 6.2 Tool Execution Pattern
Each built-in tool follows this pattern:
1. Tool name and input schema defined (Zod)
2. Permission check against settings rules
3. If allowed: execute (file ops via Node.js/Bun fs, shell via `child_process.spawn`)
4. Collect stdout/stderr with timeout enforcement
5. Return structured result to model
6. Fire PostToolUse hooks

### 6.3 Context Window Management
- Each message append checks remaining tokens
- At ~98% capacity: trigger auto-compact
- Compact sends current conversation to Claude asking for a summary
- Summary replaces full history, freeing ~80% of context
- Warning shown starting at 65% remaining

### 6.4 Subagent (Task Tool) Pattern
Subagents are implemented as the **Task tool**:
```
Main Agent calls Task tool
  → New Claude API call (fresh context)
  → Subagent has own REPL-like loop
  → Subagent can use all tools
  → On completion, subagent returns summary
  → Summary injected into main agent's context as tool_result
```
Up to 10 parallel Task tool calls supported. Async subagents (Ctrl+B) use the same mechanism but don't block the main thread.

---

## 7. Terminal UI System (React + Ink + Yoga)

### 7.1 Why React for a CLI?
Ink renders React components to terminal output. The reconciler updates only changed lines (like React DOM's diffing but for terminal cells). This enables:
- Stateful UI (permission dialogs, spinners, progress bars)
- Component reuse (e.g., PermissionRequest component shared across tool types)
- Hot rerenders as stream tokens arrive
- Layout that adapts to terminal width

### 7.2 Ink Component Hierarchy (Reconstructed)
```
<App>
  ├── <StatusLine>          → Top bar: model, mode, token usage, git branch
  ├── <ConversationScroller> → Scrollable message history
  │   ├── <Message role="user"> 
  │   ├── <Message role="assistant">
  │   │   ├── <ThinkingBlock>   → Extended thinking display (collapsed by default)
  │   │   ├── <TextBlock>       → Markdown-rendered response text
  │   │   └── <ToolUseGroup>    → Collapsed "Read N files..." indicator
  │   │       ├── <ToolCall name="Read">
  │   │       ├── <ToolCall name="Edit">
  │   │       └── <ToolCall name="Bash">
  │   └── ...
  ├── <PermissionDialog>    → Inline permission prompts (when triggered)
  ├── <SpinnerBar>          → "Thinking..." / "Running tool..." indicator
  │                            Shows token count while waiting
  └── <TextInput>           → User input area
      ├── Vim mode handler
      ├── IME composition handler (CJK)
      ├── Command history (Esc Esc = history selector)
      ├── Autocomplete (/ for slash cmds, @ for files)
      └── Multi-line input (Shift+Enter)
```

### 7.3 Yoga Layout
Meta's Yoga is used to handle terminal width constraints. Key use:
- Wrapping long lines at terminal width
- Aligning status line elements
- Handling content that changes size dynamically (streaming text)

### 7.4 Syntax Highlighting
Language keyword highlighting uses **regular expressions** stored in the bundle, per language. Detected languages include JavaScript, TypeScript, Python, OCaml, Rust, Go, and many others. Highlighting only works in the native binary build (not npm version, which has performance limitations).

### 7.5 ANSI + OSC 8 Hyperlinks
File paths in tool output are rendered as clickable OSC 8 hyperlinks in compatible terminals (iTerm2, Kitty, WezTerm, modern versions of VS Code terminal). The format:
```
ESC]8;;file:///path/to/file.ts\afile.ts ESC]8;;\a
```

---

## 8. Permission System Implementation

The permission system is described as the **most complex part of Claude Code**.

### 8.1 Three-Tier Permission Decision

```
Incoming tool call
       │
       ▼
[1] Static Analysis (Zod + regex pattern matching)
   - Match tool + args against settings.json allow list
   - Match against deny list
   - Check "ask" list
       │
   ┌───┴────────────┐
   │                │
ALLOWED           DENIED / ASK
   │                │
   ▼                ▼
Execute        [2] Show Permission Dialog (Ink component)
               "Allow once / Allow always / Deny"
                    │
               ┌────┴────┐
               │         │
           ALLOWED    DENIED
               │         │
               ▼         ▼
           [3] Save to  Abort tool,
           settings.    report to
           local.json   model
```

### 8.2 Pattern Matching System (Reconstructed)
The `--dangerously-skip-permissions` flag entirely bypasses steps 1-3.

Permission rules support:
```
"Read"                  → Allow all Read tool calls
"Read(.env*)"           → Allow Read only on .env files
"Bash(git:*)"           → Allow Bash commands starting with "git"
"Bash(npm run:*)"       → Allow "npm run ..." commands
"Edit(src/**)"          → Allow Edit on src/ directory tree
"mcp__github"           → Allow all calls to GitHub MCP server
"Write(*.md)"           → Allow Write for markdown files
```

Static analysis on Bash commands checks:
- Command prefix (before the first space/flag)
- Glob patterns for file path arguments
- Known dangerous command patterns (`rm -rf`, `sudo`, etc.)

### 8.3 Permission Dialog Component
The permission dialog is a React/Ink component with:
- Tool name and full arguments displayed
- Three clickable actions (terminals that support mouse) or keyboard selection
- VS Code extension adds a destination selector: "This project / All projects / Shared with team / Session only"
- Focus management (fixed bug: dialogs previously stole focus while typing)

### 8.4 Trust Levels
```
session    → Valid only for current terminal session
project    → Written to .claude/settings.local.json
user       → Written to ~/.claude/settings.json
managed    → Written by admin to system-level managed-settings.json
```

---

## 9. Settings & Configuration System

### 9.1 File Locations (Priority Order, High to Low)
```
1. /etc/claude-code/managed-settings.json          (Enterprise, cannot override)
   /Library/Application Support/ClaudeCode/...     (macOS enterprise)
   C:\Program Files\ClaudeCode\...                 (Windows enterprise)

2. CLI flags                                        (Current session only)

3. .claude/settings.local.json                      (Personal, gitignored)

4. .claude/settings.json                            (Shared via git)

5. ~/.claude/settings.json                          (User global)

6. ~/.claude.json                                   (Runtime state: OAuth, MCP)
```

### 9.2 Complete settings.json Schema

```json
{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",

  "model": "claude-sonnet-4-5-20250929",

  "permissions": {
    "allow": ["Read", "Bash(git:*)", "Edit(src/**)"],
    "deny": ["Read(.env*)", "Bash(rm -rf:*)"],
    "ask": ["WebFetch", "Bash(curl:*)"],
    "additionalDirectories": ["../shared-lib"],
    "defaultMode": "acceptEdits"
  },

  "env": {
    "NODE_ENV": "development"
  },

  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Edit|Write",
        "hooks": [{ "type": "command", "command": "prettier --write \"$FILE_PATH\"" }]
      }
    ],
    "PreToolUse": [...],
    "Stop": [...],
    "Notification": [...],
    "SessionStart": [...]
  },

  "sandbox": {
    "enabled": false,
    "autoAllowBashIfSandboxed": true,
    "excludedCommands": ["git", "docker"]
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

### 9.3 Configuration Inheritance
When the same key appears at multiple levels, the higher-priority level wins. There is no deep merge for nested objects — the entire object is replaced. Exception: `hooks` arrays are concatenated (lower levels can add hooks, not just override).

### 9.4 Enterprise Managed Settings
A `managed-settings.json` can be deployed by IT/admins to:
- Force a specific model
- Block all Bash execution
- Require specific hooks (audit logging)
- Lock permission mode to "plan" (no execution)
- Contact Anthropic account team to enable — not a self-serve feature

---

## 10. Plugin System Internals

### 10.1 Plugin Structure

Every plugin is a directory with this structure:
```
plugin-name/
├── .claude-plugin/
│   └── plugin.json          ← Required: plugin metadata
├── commands/                ← Slash command Markdown files
│   └── my-command.md
├── agents/                  ← Agent definition Markdown files
│   └── my-agent.md
├── skills/                  ← Skill Markdown files
│   └── my-skill.md
├── hooks/                   ← Hook configuration
│   └── hooks.json           (or inline in .claude-plugin/plugin.json)
├── .mcp.json                ← MCP server configuration
└── README.md
```

### 10.2 plugin.json Format
```json
{
  "name": "my-plugin",
  "version": "0.2.0",
  "description": "What this plugin does",
  "author": "author@example.com",
  "hooks": {
    "SessionStart": [
      {
        "type": "command",
        "command": "echo 'Session started'"
      }
    ]
  }
}
```

### 10.3 Marketplace System
A marketplace is simply a **public GitHub repository** with a specific structure. Two tiers:

**Anthropic Official Marketplace:**
- Repo: `anthropics/claude-plugins-official`
- Install: `/plugin install {name}@claude-plugin-directory`
- Quality reviewed by Anthropic before inclusion

**Community Marketplaces:**
- Any public GitHub repo
- Register with: `/plugin marketplace add https://github.com/org/plugins`
- No quality gatekeeping

### 10.4 Plugin Installation
```
/plugin marketplace add https://github.com/org/plugins
/plugin install plugin-name
/plugin list
/plugin update plugin-name
/plugin remove plugin-name
```

Plugins support pinning to exact git commit SHAs:
```
/plugin install my-plugin@abc1234f
```

### 10.5 How Plugins Are Loaded at Runtime
1. `~/.claude/settings.json` lists installed plugins with their paths
2. On startup, Claude Code scans plugin dirs for:
    - `commands/*.md` → registered as slash commands
    - `agents/*.md` → available as subagent types
    - `skills/*.md` → loaded into skill context
    - `hooks/` or `plugin.json` hooks section → registered
    - `.mcp.json` → MCP servers started
3. Commands from plugins appear in `/` autocomplete
4. Skills appear in model's context budget
5. Hooks fire at the configured lifecycle events

---

## 11. Official Plugins (From Repo)

### 11.1 `agent-sdk`
**Purpose:** Interactive setup and validation for Agent SDK projects.
- Command: `/new-sdk-app` — guided setup for new Agent SDK projects
- Agents: `agent-sdk-verifier-py`, `agent-sdk-verifier-ts` — validate SDK apps against best practices

### 11.2 `code-review`
**Purpose:** Automated PR code review using multiple parallel agents.
- Command: `/code-review` — triggers multi-agent review workflow
- 5 parallel Claude Sonnet agents check:
    1. CLAUDE.md compliance
    2. Bug detection
    3. Historical context comparison
    4. PR history analysis
    5. Code comment quality
- Uses confidence-based scoring to filter false positives
- Only comments on high-confidence findings

### 11.3 `educational`
**Purpose:** Adds educational insights about implementation choices (replaces deprecated "Explanatory" output style).
- Hook: `SessionStart` — injects educational context at session start
- Explains WHY decisions are made, not just WHAT is happening

### 11.4 `feature-dev`
**Purpose:** Guided 7-phase feature development workflow.
- Command: `/feature-dev [description]`
- 3 agents: `code-explorer` (analyze existing code), `code-architect` (design), `code-reviewer` (quality gate)
- The 7 phases:
    1. **Clarify** — Ask targeted questions to understand requirements
    2. **Explore** — Analyze existing code for relevant patterns
    3. **Design** — Generate 3 architectural approaches with tradeoffs
    4. **Confirm** — User picks approach
    5. **Implement** — Write code against the plan
    6. **Review** — Code review via code-reviewer agent
    7. **Summarize** — Document what was built and next steps

### 11.5 `frontend-design`
**Purpose:** Automatic high-quality frontend code generation.
- Skill: `frontend-design` — auto-invoked when working on frontend files
- Guides Claude toward: bold design choices, typography, animations, visual details
- Avoids generic/bland AI-generated aesthetics

### 11.6 `hookify`
**Purpose:** Create custom hooks by describing behaviors in natural language.
- Commands: `/hookify`, `/hookify:list`, `/hookify:configure`, `/hookify:help`
- Agent: `conversation-analyzer` — watches for problematic patterns in conversation
- Skill: `writing` — for generating readable hook descriptions
- Use case: "Never let Claude delete files" → hookify converts this to a proper PreToolUse hook

### 11.7 `claude-migration`
**Purpose:** Automated migration of Claude model strings across a codebase.
- Skill: `claude-opus-4-5-migration`
- Updates model strings, beta headers, and prompt adjustments automatically
- Triggered naturally when model migration is discussed

---

## 12. Agent SDK

The Claude Code team has published a separate SDK for building on top of the Claude Code agent loop:

### 12.1 TypeScript SDK
```
Package: @anthropic-ai/claude-agent-sdk
Repo:    anthropics/claude-agent-sdk-typescript
```

Basic usage pattern:
```typescript
import { query } from "@anthropic-ai/claude-agent-sdk";

for await (const message of query({
  prompt: "Fix the bug in auth.ts",
  options: { maxTurns: 10 }
})) {
  if (message.type === "assistant") {
    console.log(message.message);
  }
  if (message.type === "system" && message.subtype === "init") {
    console.log("Available commands:", message.slash_commands);
    // ["compact", "clear", "help", "refactor", "security-check", ...]
  }
}
```

### 12.2 Python SDK
```
Package: claude-code-sdk-python (community wrapper)
```

### 12.3 GitHub Actions Base Action
```
Repo:     anthropics/claude-code-base-action
Language: TypeScript (Bun runtime)
Deps:     @anthropic-ai/claude-agent-sdk, @actions/core, shell-quote
```

This is the foundation for CI/CD integration — runs Claude Code against a repository in GitHub Actions.

### 12.4 SDK Output Format (JSON)
When `--output-format json`:
```json
{
  "type": "result",
  "subtype": "success",
  "total_cost_usd": 0.0034,
  "is_error": false,
  "duration_ms": 2847,
  "duration_api_ms": 1923,
  "num_turns": 4,
  "result": "Response text...",
  "session_id": "abc-123-def"
}
```

### 12.5 Structured Output (JSON Schema Validation)
```bash
claude -p --json-schema '{
  "type": "object",
  "properties": {
    "files": { "type": "array", "items": { "type": "string" } },
    "issues": { "type": "array" }
  }
}' "Audit this codebase for security issues"
```

The agent runs its full workflow, then validates output against the schema before returning. Errors if the schema doesn't match.

---

## 13. CHANGELOG Feature Timeline

This section reconstructs the full feature evolution from the CHANGELOG, organized by category.

### 13.1 Core Architecture Timeline

| Version / Period | Feature |
|---|---|
| Nov 2024 (internal) | First prototype: AppleScript music control → filesystem access |
| Nov 2024 | Dogfood release to Anthropic engineers |
| Jan 2025 | Public beta via npm |
| Mar 2025 | Commander.js for CLI, Ink for terminal UI confirmed |
| Apr 2025 | Tool renaming: LSTool→LS, View→Read (API consistency) |
| May 2025 | General availability launch |
| Jun 2025 | Hooks system released |
| Jul 2025 | Native Windows support (Git for Windows) |
| Aug 2025 | MCP project scope (.mcp.json committed to git) |
| Sep 2025 | Native binary installer (replaces npm as primary) |
| Oct 2025 | Sandbox mode (filesystem + network isolation) |
| Nov 2025 | Skills system released |
| Nov 2025 | Plugin system and marketplace |
| Dec 2025 | Background agents (Ctrl+B) |
| Dec 2025 | Remote execution (cloud) |
| Dec 2025 | Agent teams (experimental, CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1) |
| Jan 2026 | Auto-memory (Claude writes to CLAUDE.md automatically) |
| Jan 2026 | Bun acquisition by Anthropic |
| Feb 2026 | Claude Opus 4.6 added |

### 13.2 UI/UX Timeline

| Version | Change |
|---|---|
| Early | Added Enter-to-queue (queue messages while Claude works) |
| Early | Drag-and-drop image files into prompt |
| 1.x | Vim mode added |
| 1.x | Shift+Tab permission mode cycling |
| 1.x | Esc+Esc message history selector |
| 1.x | `/terminal-setup` for Shift+Enter binding |
| 1.x | `Ctrl+Z` to suspend (fg to resume); Ctrl+U for undo |
| 1.x | Theme selector (multiple color themes) |
| 1.x | `/export` command to export conversation |
| 1.x | Context window progress indicator |
| 1.0.51 | `/doctor` command for diagnosing settings issues |
| 1.x | Ctrl+S for stats screenshot |
| 1.x | Clickable file path hyperlinks (OSC 8) |
| 1.x | Image source path metadata for drag-and-drop |
| 1.x | IME support fix (CJK input method positioning) |
| 1.x | CJK word navigation fix (Option+Arrow) |
| 2.x | React Compiler for improved render performance |
| 2.x | Skills show progress while executing (live tool use display) |
| 2.1.x | Summarize-from-here in message selector |
| 2.1.x | Search added to installed plugins list |
| 2.1.31 | Session resume hint on exit |
| 2.1.31 | Full-width (zenkaku) space support for Japanese IME |

### 13.3 Configuration Timeline

| Version | Change |
|---|---|
| 1.x | settings.json allow/deny/ask permission rules |
| 1.x | CLAUDE.md file imports (`@path/to/file.md`) |
| 1.x | MCP SSE custom headers support |
| 1.x | MCP project scope (`.mcp.json` in git) |
| 1.x | CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR env var |
| 1.x | Enterprise managed-settings.json |
| 2.x | Plugin pinning to git SHA |
| 2.x | `--strict-mcp-config` flag |
| 2.x | `added_dirs` in statusline JSON output |

### 13.4 Bug Fix Patterns (Common Issues to Avoid)
These are bugs that recurred enough to appear in changelogs — useful for competitor awareness:

| Category | Issues |
|---|---|
| **Session management** | Corrupted JSONL with parentUuid cycles causing hangs |
| **Session management** | Sessions silently dropped if first message >16KB |
| **Permission system** | Dialogs stealing focus while typing |
| **Permission system** | Disallowed MCP tools still visible to model |
| **CJK input** | IME composition window mispositioned |
| **CJK input** | Extra blank lines in multiline CJK prompts |
| **Context** | Phantom "(no content)" blocks in API history wasting tokens |
| **Context** | Prompt cache not invalidating on tool schema changes (only name changes) |
| **Background agents** | Raw transcript data returned instead of final answer |
| **Subagents** | Steering messages lost while subagent working |
| **Subagents** | Subagents couldn't access SDK-provided MCP tools |
| **Rendering** | "Read 0 files" shown when bash read commands (ls/cat) used |
| **Rendering** | Cursor disappearing after permission dialog dismissed |
| **Token counting** | Agent progress indicator showing inflated tool use count |
| **Hooks** | Trust dialog not enabling hook features after home-dir trust |
| **Hooks** | /hooks menu selecting wrong type when scrolling |
| **Images** | Large pasted images failing silently |
| **Images** | WSL2: Windows BMP clipboard format not handled |
| **MCP** | stdio server timeout not killing child process → UI freeze |
| **PDF** | Too-large PDFs permanently locking sessions |

---

## 14. Key Implementation Patterns

### 14.1 JSONL Transcript Format
Every session is stored as a JSONL file in `~/.claude/`:

```jsonl
{"type":"message","role":"user","content":"fix the auth bug","uuid":"...","parentUuid":null,"timestamp":"..."}
{"type":"message","role":"assistant","content":[{"type":"text","text":"Let me look at..."}],"uuid":"...","parentUuid":"prev-uuid","timestamp":"..."}
{"type":"tool_use","name":"Read","input":{"file_path":"src/auth.ts"},"uuid":"...","parentUuid":"...","timestamp":"..."}
{"type":"tool_result","content":"file contents...","uuid":"...","parentUuid":"...","timestamp":"..."}
```

Key fields: `uuid`, `parentUuid` (forms a linked list / tree), `timestamp`, `type`, `role`.

Forked sessions create a new file but share `parentUuid` chains back to the fork point.

### 14.2 Skill Loading System
Skills are loaded from (in order):
1. `~/.claude/skills/` (user global)
2. `.claude/skills/` (project)
3. Additional dirs via `--add-dir` flags
4. Installed plugins' `skills/` directories

Each SKILL.md front matter:
```yaml
---
name: skill-name
description: When this skill should be used (shown to model in context)
user-invocable: true   # Show in slash command menu? Default: true
---
```

The skill's `description` is what the model uses to decide whether to invoke it. The character budget scales at **2% of context window**.

### 14.3 Subagent/Agent Definition Format
```markdown
---
name: code-reviewer
description: Reviews code changes for quality, security, and best practices
model: sonnet
tools: ["Read", "Grep", "Glob", "Bash(git diff:*)"]
---

You are a senior code reviewer. Focus on:
1. Security vulnerabilities
2. Performance issues
3. Code correctness
4. Test coverage

Be concise and actionable.
```

### 14.4 Custom Slash Command Format
Simple:
```markdown
Analyze this code for performance issues and suggest optimizations with specific benchmarks.
```

Advanced with front matter:
```markdown
---
argument-hint: [pr-number] [priority]
description: Review a PR with specified priority level
allowed-tools: Bash(git:*), Read, Grep
model: claude-opus-4-6
---

## Context
- Branch: !`git branch --show-current`
- Recent commits: !`git log --oneline -5`

Review PR #$1 with priority $2. Focus on security and correctness.
```

### 14.5 Hook Execution Contract
Hooks receive JSON via stdin:
```json
{
  "session_id": "abc123",
  "tool_name": "Edit",
  "tool_input": {
    "file_path": "src/auth.ts",
    "old_string": "...",
    "new_string": "..."
  }
}
```

Exit codes:
- `0` → Allow the action to proceed
- `1` → Block the action (with stderr message shown to user)

### 14.6 MCP Tool Naming Convention
MCP tools are namespaced to prevent collisions:
```
mcp__github__create_pr
mcp__slack__send_message
mcp__postgres__query
```
Format: `mcp__{server-name}__{tool-name}`

### 14.7 The `!` Bash Shortcut
When a message starts with `!`, it runs a shell command directly without going through the AI. This saves tokens vs asking Claude to run it.
```
!git status          → runs git status, output shown
!npm test            → runs tests
!cat file.ts         → shows file content
```
The AI doesn't see these as a turn — they're injected into the next prompt as context.

---

## 15. What Is NOT Open-Sourced

To set realistic expectations for your competing implementation:

### 15.1 The Core Application Code
The actual TypeScript/React source that runs Claude Code is never published. The binary is:
- Compiled by Bun
- Obfuscated/minified
- ~7.6MB to 20MB single file
- No source maps

### 15.2 The System Prompt
The system prompt is stored as function returns inside the obfuscated binary. It's dynamically assembled at runtime. Contents have been reverse-engineered by the community but:
- Change with every version
- Are model-specific
- Include dynamic sections based on tools/context available

From early reverse engineering (may be outdated):
- Instructs Claude to be a coding expert
- Explains available tools and their schemas
- Sets behavioral rules (security, permissions, explanation level)
- Contains instructions for handling edge cases

### 15.3 The Telemetry Implementation
Data collection (usage patterns, acceptance rates, feature flags via Statsig) is internal.

### 15.4 The Model Training Data
Claude Code's output is used to improve Claude models. The specific training pipeline is not disclosed.

---

## 16. Competing Implementation Guide

Based on deep repo analysis, here are the concrete technical recommendations for building your competing tool:

### 16.1 Recommended Tech Stack

| Your Tool | Rationale |
|---|---|
| **Bun** (runtime + bundler + test) | Anthropic owns this; fastest JS toolchain; native TS execution |
| **TypeScript** | Same reason Claude Code chose it: models write it fluently |
| **React + Ink** | Proven approach; Ink v5 has improved since CC was built |
| **Yoga** | Same layout system for terminal-width adaptability |
| **Zod** | Schema validation is essential for tool call safety |
| **Commander.js** | Lightweight, well-supported CLI parsing |
| **ripgrep (embedded)** | 10-100x faster than grep for codebase search |

Alternative consideration: **Go** — smaller binary, better cross-platform native compilation, but models are less fluent with it.

### 16.2 Minimum Viable Architecture

```
src/
├── cli.ts              ← Commander.js entry point; parse args, load config
├── repl.tsx            ← Main React/Ink REPL component
├── tools/
│   ├── index.ts        ← Tool registry
│   ├── read.ts         ← File read tool
│   ├── write.ts        ← File write tool
│   ├── edit.ts         ← File edit tool (patch-based)
│   ├── bash.ts         ← Shell execution with timeout
│   ├── glob.ts         ← ripgrep-backed file search
│   └── grep.ts         ← ripgrep-backed content search
├── permissions/
│   ├── checker.ts      ← Zod-based static analysis
│   └── dialog.tsx      ← Ink permission prompt component
├── config/
│   ├── loader.ts       ← 5-level config hierarchy loader
│   └── schema.ts       ← Zod schema for settings.json
├── hooks/
│   └── runner.ts       ← Shell hook executor with stdin/exit code
├── session/
│   ├── store.ts        ← JSONL transcript read/write
│   └── compact.ts      ← Context compaction logic
├── mcp/
│   └── client.ts       ← MCP protocol client (stdio + HTTP + SSE)
├── memory/
│   └── loader.ts       ← CLAUDE.md file discovery and loading
└── ui/
    ├── StatusLine.tsx  ← Top status bar
    ├── Message.tsx     ← Individual message renderer
    ├── ToolCall.tsx    ← Tool call display (collapsible)
    ├── Spinner.tsx     ← Animated thinking indicator
    └── TextInput.tsx   ← Custom input with history, Vim mode
```

### 16.3 Critical Differentiation Opportunities

**Where Claude Code has known weaknesses (from GitHub Issues):**

1. **Session Management** — `parentUuid` cycle bugs, >16KB message drops. Better a WAL-style append-only store with integrity checks.

2. **Sandboxing** — Still opt-in and complex to configure. Built-in, default-on sandboxing would be a strong differentiator.

3. **Multi-model** — Claude Code is Claude-only. First-class Gemini/GPT-4/local model support is a strong differentiator.

4. **Windows** — Native Windows support is recent and still has edge cases (LSP spawn(), IME, BMP clipboard). Better Windows support = underserved market.

5. **Collaboration** — No real-time multi-user support. Share sessions, pair programming, team review workflows.

6. **Offline/Local models** — Ollama/LM Studio integration for sensitive codebases.

7. **Plugin developer experience** — The plugin submission process is opaque. A self-serve plugin store with automated testing would outcompete.

### 16.4 Build Sequence

```
Phase 1 (Week 1-2): Core Loop
  - Bun project setup + Commander.js
  - Basic React/Ink REPL
  - Read + Bash + Write tools
  - Simple permission prompts (allow/deny)
  - ANTHROPIC_API_KEY auth
  - Session JSONL storage

Phase 2 (Week 3-4): Config + Safety
  - 5-level settings.json hierarchy
  - Zod-based permission rule matching
  - CLAUDE.md loading (global + project)
  - Context window monitoring + /compact

Phase 3 (Week 5-6): Extension Points
  - Hooks system (PreToolUse, PostToolUse, Stop)
  - Custom slash commands (Markdown files)
  - Skills system (model-invoked Markdown knowledge)
  - Subagents (Task tool via fresh API call)

Phase 4 (Week 7-8): Integration Layer
  - MCP client (stdio + HTTP)
  - Git integration (read branch, status, diffs)
  - Session management (/resume, --continue, --fork)
  - Model switching (/model)

Phase 5 (Week 9-10): UX Polish
  - Syntax highlighting in code blocks
  - Extended thinking toggle
  - Vim mode input
  - IME/CJK support
  - OSC 8 hyperlinks
  - IDE integration (VS Code extension)

Phase 6 (Week 11-12): Advanced Features
  - Plugin system + marketplace
  - Background agents
  - GitHub App / PR review
  - Sandbox mode
  - JSON Schema structured output
```

### 16.5 Session Transcript Schema (Recommended)
```typescript
interface TranscriptEntry {
  uuid: string;           // UUID v4
  parentUuid: string | null;
  timestamp: string;      // ISO 8601
  type: 'message' | 'tool_use' | 'tool_result' | 'system';
  role?: 'user' | 'assistant';
  content: string | ContentBlock[];
  sessionId: string;
  agentId?: string;       // For subagent calls
  cost?: number;          // USD for this turn
  tokens?: {
    input: number;
    output: number;
    cache_read: number;
    cache_write: number;
  };
}
```

**Integrity safeguard:** Before loading a session, validate that no `parentUuid` cycles exist. Build a graph and check for cycles in O(n). This was a known bug in Claude Code.

---

*Document prepared from: github.com/anthropics/claude-code repository analysis, reverse-engineering reports, CHANGELOG history, Pragmatic Engineer interview with founding engineers (Sep 2025), Bun acquisition announcement (Dec 2025), and community technical investigation.*