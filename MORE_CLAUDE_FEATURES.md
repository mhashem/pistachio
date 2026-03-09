
  ---
Terminal Layout

The overall screen structure is:

```
┌─────────────────────────────────────────┐
│ Claude Code Session Header              │
│ (Version, Model, Recent sessions)       │
├─────────────────────────────────────────┤
│                                         │
│ Conversation history (scrolls upward)   │
│ User prompts ↔ Assistant responses      │
│ Tool calls + results inline             │
│                                         │
├─────────────────────────────────────────┤
│ > ▌  (input prompt with cursor)         │
│   (grayed-out suggestion if available)  │
├─────────────────────────────────────────┤
│ [Model] 📁 dir | ▓▓▓░░ 45% | $0.12    │ ← Status line
└─────────────────────────────────────────┘
```
  ---
1. Input Prompt

- Displays a > cursor where you type
- Grayed-out suggestions appear based on git history / conversation context
- Special prefixes:
    - / — slash commands (/help, /clear, /theme, etc.)
    - ! — direct bash execution (!ls -la)
    - @ — file path autocomplete
- Multiline input: \ + Enter, Option+Enter (macOS), Shift+Enter (iTerm2/WezTerm/Ghostty/Kitty), or Ctrl+J
- Up/Down arrows navigate command history
- Ctrl+R opens reverse history search with highlighted matching terms

  ---
2. Streaming Text

- Text streams character-by-character in real-time as Claude generates it
- Tool invocations appear inline as they're decided
- Tool results populate below each tool call
- You can interrupt at any time with Ctrl+C

  ---
3. Tool Call Displays

Each tool invocation is displayed with its name, parameters, and results:

Read tool — file contents shown with syntax highlighting (native builds) and line numbers

Edit tool — unified diff format:
- - lines in red for deletions
- + lines in green for additions
- Context lines (unchanged) surrounding the change
- Line numbers for reference

Write tool — shows file path and content being written

Bash tool — shows the command, then streams stdout/stderr output with exit code

Grep/Glob — shows matching file paths or content lines

Before any file edit, Claude snapshots the file so Esc+Esc can rewind changes.

  ---
4. Status Line (Footer Bar)

A customizable bar at the very bottom showing:

- Model name (e.g., Claude Opus 4.6)
- Context window usage — visual bar: ▓ filled, ░ empty
    - Green <70%, Yellow 70-89%, Red 90%+
- Cost in USD (e.g., $0.42)
- Session duration (minutes:seconds)
- Git branch + status
- PR status indicator (if on a branch with an open PR):
    - Green = approved, Yellow = pending, Red = changes requested, Gray = draft, Purple = merged
    - Clickable link (Cmd+click / Ctrl+click)
- Permission mode indicator

Configured via /statusline. Supports single or multi-line. Updates after each assistant message, debounced at 300ms. Temporarily hides during autocomplete, help menus, and permission
prompts.

Uses ANSI escape codes (\033[32m green, \033[33m yellow, \033[31m red, \033[36m cyan, \033[0m reset) and OSC 8 for clickable hyperlinks in supported terminals.

  ---
5. Permission Prompts

Appear as dialog boxes before executing side-effecting operations (edits, bash commands). Navigation via Left/Right arrow keys to cycle tabs.

Modes (toggle with Shift+Tab):
- Default — asks before each edit and command
- Auto-accept edits — auto-approves edits, still prompts for commands
- Plan mode — read-only analysis, creates a plan for approval
- Don't ask — auto-denies unless pre-approved
- Bypass permissions — skips all checks (isolated environments only)

Read-only operations (Read, Grep, Glob) never prompt.

  ---
6. Task List / TODOs

- Toggle visibility with Ctrl+T (shows up to 10 tasks)
- Each task has a status indicator: pending, in_progress, completed
- Active tasks show a spinner with activeForm text (e.g., "Running tests...")
- Tasks persist across context compactions
- /tasks command lists all tasks

  ---
7. Diffs Display (Edit Tool)

- old code that was removed          (red)
+ new code that was added            (green)
  unchanged context line             (default)

- Terminal: Unified diff format with color
- VS Code extension: Side-by-side inline diffs in the editor
- Desktop app: Interactive visual diff review with inline comments

  ---
8. Errors and Warnings

- Tool execution errors with descriptive messages
- Command output with exit codes
- Stack traces for crashes
- Token/context warnings in the status line
- Desktop notifications when Claude finishes and waits for input (native in Kitty/Ghostty, configurable for iTerm2)
- Debug logging: claude --debug [category] (e.g., --debug "api,mcp")

  ---
9. Verbose vs Compact Mode

Toggle with Ctrl+O:
```
┌───────────────────────┬───────────────────────────────────────┐
│   Compact (default)   │                Verbose                │
├───────────────────────┼───────────────────────────────────────┤
│ Concise responses     │ Full turn-by-turn output              │
├───────────────────────┼───────────────────────────────────────┤
│ Essential output only │ Detailed tool usage info              │
├───────────────────────┼───────────────────────────────────────┤
│ Clean terminal        │ Execution details, context management │
└───────────────────────┴───────────────────────────────────────┘
```
  ---
10. Rich Content

Images: Paste from clipboard with Ctrl+V (macOS iTerm2: Cmd+V). File paths to images also supported. Vision processing for analysis.

Code blocks: Syntax highlighting in native builds. Copy individual blocks with /copy (interactive picker).

PDFs: Readable via Read tool with page ranges.

Structured output: --json-schema flag for JSON Schema–constrained output.

  ---
11. Theming and Colors

- Full ANSI, 256-color, and true-color support
- /theme command to change Claude Code's syntax highlighting theme
- Terminal theme (background, font, etc.) is controlled by your terminal app separately

  ---
12. Conversation Flow

- User messages and assistant messages are visually distinct
- Tool calls and results appear inline within assistant turns
- /clear clears conversation history
- Esc+Esc rewinds to a previous conversation point or summarizes from a selected message
- /context shows a colored grid visualizing token distribution across: system instructions, CLAUDE.md, conversation history, skills, MCP tools, and current input

  ---
13. Background Tasks

- Send a bash command to background with Ctrl+B (press twice for tmux)
- Background task ID returned immediately
- Output buffered, retrievable with TaskOutput
- /tasks shows all running/completed background tasks
- Automatic cleanup on session end
- Disable with CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1

  ---
14. Keyboard Shortcuts

Press ? to see all shortcuts for your specific platform and terminal.
```
┌──────────────────┬─────────────────────────┐
│     Shortcut     │         Action          │
├──────────────────┼─────────────────────────┤
│ Ctrl+C           │ Cancel input/generation │
├──────────────────┼─────────────────────────┤
│ Ctrl+O           │ Toggle verbose output   │
├──────────────────┼─────────────────────────┤
│ Ctrl+L           │ Clear screen            │
├──────────────────┼─────────────────────────┤
│ Ctrl+T           │ Toggle task list        │
├──────────────────┼─────────────────────────┤
│ Ctrl+R           │ Reverse history search  │
├──────────────────┼─────────────────────────┤
│ Shift+Tab        │ Cycle permission modes  │
├──────────────────┼─────────────────────────┤
│ Option+P / Alt+P │ Switch model            │
├──────────────────┼─────────────────────────┤
│ Esc+Esc          │ Rewind conversation     │
├──────────────────┼─────────────────────────┤
│ Ctrl+V           │ Paste image             │
├──────────────────┼─────────────────────────┤
│ Ctrl+B           │ Background current task │
└──────────────────┴─────────────────────────┘
```
Vim mode (/vim): Adds NORMAL/INSERT mode with cursor indicators shown in status line.

  ---
15. Non-Interactive / Print Mode

claude -p "query" runs non-interactively, returns output, and exits. Output format options via --output-format:

- text — human-readable (default)
- json — structured JSON response
- stream-json — streaming JSON events (add --include-partial-messages for partials)

  ---
16. Session Persistence

- Every session is persisted as a JSONL transcript file (path in status line JSON)
- Resume with /resume or --continue
- Session ID visible in status line and headers

  ---
17. Welcome Screen

On startup:
- Session information
- Recent conversations list
- Latest updates/announcements
- Hint to use /help or /resume

  ---
18. Output Styles

/output-style switches between:
- Default — efficient coding responses
- Explanatory — includes educational insights
- Learning — collaborative with TODO markers

This controls the structure and tone of responses, not the visual rendering.