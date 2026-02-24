# Pistachio CLI UI Requirements Guide

> A complete specification for the terminal user interface of **Pistachio** -- an LLM-agnostic CLI Code Agent built with TypeScript, React/Ink, AI SDK, and terminal libraries.

---

## Table of Contents

1. [Global Layout & Theme](#1-global-layout--theme)
2. [Message Stream / Conversation Flow](#2-message-stream--conversation-flow)
3. [Tool Call Blocks](#3-tool-call-blocks)
4. [Diff Viewer](#4-diff-viewer)
5. [Confirmation Dialogs](#5-confirmation-dialogs)
6. [Task Tracker Panel](#6-task-tracker-panel)
7. [Status Bar (Bottom)](#7-status-bar-bottom)
8. [Input Prompt](#8-input-prompt)
9. [Collapsible Regions](#9-collapsible-regions)
10. [Keyboard Shortcuts](#10-keyboard-shortcuts)
11. [Typography & Color System](#11-typography--color-system)
12. [Component Inventory](#12-component-inventory)

---

## 1. Global Layout & Theme

### 1.1 Terminal Chrome

| Property | Value |
| --- | --- |
| Background | Dark/black (`#0d1117` or terminal default) |
| Default text | Light gray / off-white (`#c9d1d9`) |
| Font | System monospace (terminal default) |
| Min width | 80 columns (graceful reflow beyond) |
| Scrolling | Full virtual scroll of conversation history |

### 1.2 Layout Zones (top-to-bottom)

```
+----------------------------------------------------------+
|  Scrollable Conversation Stream                          |
|  (tool calls, agent messages, diffs, task tracker)       |
|                                                          |
+----------------------------------------------------------+
|  Sticky Bottom Bar (status / hotkeys)                    |
+----------------------------------------------------------+
|  Input Prompt (> cursor)                                 |
+----------------------------------------------------------+
```

- **Conversation Stream**: Vertically scrollable area occupying the majority of the viewport. Contains all agent messages, tool call blocks, diffs, file previews, and inline task trackers.
- **Status Bar**: A fixed single-line or two-line bar at the very bottom showing contextual actions and keyboard shortcuts.
- **Input Prompt**: Fixed at the bottom, always visible. Shows `>` chevron with a blinking block cursor.

---

## 2. Message Stream / Conversation Flow

### 2.1 Agent Text Messages

Plain-text paragraphs emitted by the LLM. Rendered as standard terminal text.

- **Prefix**: Green dot (`●`) at the start of each message block.
- **Text**: Light gray, monospace, wrapping to terminal width.
- **Bold text**: Used for emphasis (e.g., `**222 tests, all green.**`, `**Task 4: Update docs**`).
- Messages flow top-to-bottom in chronological order.

**Examples observed:**
```
● Confirmed flaky -- passes fine when run alone. Now build TypeScript to verify clean compile:
● Resuming Sprint 14. I had just finished writing the MCP code and was about to verify the build. Let me do that now.
● Clean compile. Now run the full test suite one final time:
● 222 tests, all green. Sprint 14 done.
● Task 4: Update docs
● Read 1 file (ctrl+o to expand)
● Now update PLAN.md -- mark Sprints 13 and 14 done:
```

### 2.2 Status Dot Color Semantics

| Dot Color | Meaning |
| --- | --- |
| Green (`●`) | Successful / completed action or normal agent message |
| Red (`●`) | Error, interrupted, or failed action |
| Yellow (`●`) | Paused / awaiting user resume |

---

## 3. Tool Call Blocks

The primary interactive element in the conversation. Each tool invocation renders as a structured block.

### 3.1 Block Header

```
● Bash(npm run build 2>&1 | tail -20)
```

- **Status dot**: Color-coded (green = success, red = error/interrupted).
- **Tool name**: Bold text (e.g., `Bash`, `Update`, `Read`).
- **Arguments**: Shown in parentheses after the tool name, monospace.
- The entire header line is a single row.

### 3.2 Tool Types Observed

| Tool Name | Display Format | Description |
| --- | --- | --- |
| `Bash` | `Bash(command)` | Shell command execution |
| `Update` | `Update(filepath)` | File edit/write operation |
| `Read` | `Read N file(s)` | File read operation |
| `Edit file` | Bottom bar context | File currently being edited |

### 3.3 Block Body (Indented Output)

Tool output is displayed indented below the header using tree-branch characters:

```
● Bash(npm run build 2>&1 | tail -20)
  └ > pistachio@0.5.1 build
      > tsc && chmod +x dist/cli.js
  └ (timeout 1m)
```

**Rendering rules:**
- First-level indent uses `└` (box-drawing corner) character.
- Subsequent lines within the same sub-block use standard indentation (spaces).
- Tree connector: `└` U+2514 followed by a space.
- **Timeout indicator**: `(timeout Nm)` shown in gray at the bottom of a tool block.

### 3.4 Test Runner Output (Vitest/Jest)

Special rendering for test output inside Bash blocks:

```
● Bash(npx vitest run src/__tests__/e2e.test.ts 2>&1 | tail -20)
  └ RUN  v4.0.18 /home/ai/sandbox/pistachio

      ✓ src/__tests__/e2e.test.ts (3 tests | 1 skipped) 6851ms
  ... +7 lines (ctrl+o to expand)
```

- **RUN badge**: Green background (`#22c55e`) with dark text, inline badge.
- **Version string**: `v4.0.18` in normal text following the badge.
- **Path**: Dimmed/gray text for the working directory.
- **Test file results**:
    - `✓` Green checkmark for passing files.
    - File path in white/gray.
    - `(N tests)` count.
    - `| N skipped` in yellow if any skipped.
    - Duration in green (e.g., `6851ms`, `100ms`, `116ms`).
    - Slow tests (>5000ms) may use yellow/red duration color.

### 3.5 Bash Interrupted State

When a bash command is interrupted (e.g., by the user or timeout):

```
● Bash(node_modules/.bin/tsc 2>&1)
  └ Interrupted · What should Claude do instead?
```

- Red status dot on the header.
- `Interrupted` text in the output body.
- Separator `·` between "Interrupted" and the follow-up question.

### 3.6 Resume Buttons

When a tool is interrupted or paused, a `resume` badge appears:

```
 resume
```

- **Appearance**: Inline badge/chip with dark background and light border.
- **Background**: Dark gray or slightly highlighted (`#1e293b` style).
- **Text**: `resume` in white/light monospace.
- **Dot**: Small yellow/green dot to the left of the badge.
- **Behavior**: Clickable/selectable to resume the interrupted action.
- Multiple resume buttons can appear in the stream for different interrupted actions.

### 3.7 Update (File Edit) Blocks

```
● Update(.agent/PLAN.md)
  └ Added 1 line, removed 1 line
```

- Green dot for successful update.
- Tool name `Update` in bold.
- File path in parentheses.
- Summary line: "Added N line(s), removed N line(s)".
- Followed by an inline diff view (see Section 4).

---

## 4. Diff Viewer

Inline unified diff display for file modifications.

### 4.1 Layout

```
  2
  3  Updated at the end of every sprint to reflect reality, not aspirations.
  4
  5 -**Current version:** `0.1.17` · **Patch increments each sprint**
  5 +**Current version:** `0.1.18` · **Patch increments each sprint**
  6
  7  ---
  8
```

### 4.2 Rendering Rules

| Element | Style |
| --- | --- |
| Line numbers | Right-aligned, gray/dim text, left column |
| Context lines | Normal text, no background highlight |
| Removed lines (`-`) | **Full-width red background** (`#3d1117` or similar dark red), white/light text, `-` prefix |
| Added lines (`+`) | **Full-width green background** (`#1a3a1a` or similar dark green), white/light text, `+` prefix |
| Left border | Green vertical bar on the left side of the entire diff block |

### 4.3 Key Characteristics

- **Full-width highlighting**: Red/green backgrounds span the entire terminal width, not just the text.
- **Line numbers preserved**: Original file line numbers shown for both old and new content.
- **Same line number for changes**: Both the removed and added line show the same target line number (e.g., both show `5`).
- **Context lines**: 2-3 lines of surrounding unchanged content for context.
- **Green left border**: A solid green vertical line on the left edge of the diff block acts as a visual boundary.

---

## 5. Confirmation Dialogs

Interactive permission prompts before applying file edits.

### 5.1 Edit Confirmation

```
Do you want to make this edit to BUGS.md?
› 1. Yes
  2. Yes, allow all edits during this session (shift+tab)
  3. No

Esc to cancel · Tab to amend
```

### 5.2 Rendering Rules

| Element | Style |
| --- | --- |
| Question text | Bold/highlighted, includes filename in bold (e.g., `**BUGS.md**`) |
| Selected option | `›` arrow prefix, slightly highlighted or bold |
| Unselected options | Standard indent, numbered list |
| Help text | Dimmed/gray, bottom of the dialog |
| Keyboard hints | In parentheses within option text or in help line |

### 5.3 Options Structure

1. **Yes** -- Apply this single edit.
2. **Yes, allow all edits during this session (shift+tab)** -- Auto-approve all future edits.
3. **No** -- Reject the edit.

### 5.4 Navigation

- **Arrow keys / number keys**: Select option.
- **Enter**: Confirm selected option.
- **Esc**: Cancel the dialog.
- **Tab**: Amend the proposed edit before applying.
- **Shift+Tab**: Quick-select "allow all edits" mode.

### 5.5 File Preview Above Dialog

Before the confirmation dialog, the file content being edited is shown with:
- Line numbers in gray.
- Syntax highlighting (markdown bold in red/orange for `**text**`, etc.).
- Green left border on the preview block.

---

## 6. Task Tracker Panel

An inline task list displayed within the conversation stream showing sprint/project progress.

### 6.1 Layout

```
4 tasks (3 done, 1 in progress, 0 open)
■ Update docs: BUGS.md, FEATURES.md, PLAN.md, CHANGE_LOG.md
✓ Fix Delete key calling deleteForward instead of backspace
✓ Sprint 13: Advanced Memory & Compaction
✓ Sprint 14: MCP Client Integration
```

### 6.2 Rendering Rules

| Element | Style |
| --- | --- |
| Summary line | Dimmed/gray text: `N tasks (N done, N in progress, N open)` |
| In-progress task | Red/orange square icon (`■`), **bold white text**, no strikethrough |
| Completed task | Green checkmark (`✓`), **strikethrough text**, dimmed/gray color |
| Open task | (Not shown in screenshots but presumably a hollow circle or similar) |

### 6.3 Behavior

- The task tracker can appear **inline** within the conversation stream at any point.
- It can appear **multiple times** as the agent progresses, each time reflecting updated state.
- Tasks update in real-time as the agent completes actions.
- **ctrl+t** to toggle task panel visibility (mentioned in status bar).

---

## 7. Status Bar (Bottom)

A persistent bar at the bottom of the terminal providing contextual information and keyboard shortcuts.

### 7.1 Contextual File Edit Mode

```
Edit file
.agent/BUGS.md

5
```

- **Line 1**: Action label in bold (e.g., `Edit file`).
- **Line 2**: File path being edited in dimmed text.
- **Line 3**: Current line number or cursor position.

### 7.2 Keyboard Shortcut Hints

```
►► accept edits on (shift+tab to cycle) · ctrl+t to hide tasks
```

- **Double arrow prefix**: `►►` in a highlight color (green/teal).
- **Action descriptions**: Concise text describing available keyboard actions.
- **Separator**: Middle dot `·` between different shortcut groups.
- **Key combinations**: Shown in parentheses or bold.

---

## 8. Input Prompt

The primary user input area at the bottom of the interface.

### 8.1 Layout

```
> █
```

- **Chevron**: `>` character as the prompt indicator.
- **Cursor**: Blinking block cursor (`█`) for text input.
- **Position**: Always at the bottom of the visible viewport, below the status bar.

### 8.2 Behavior

- Standard text input with terminal line editing.
- Supports multi-line input (context-dependent).
- The prompt is always visible and accessible.

---

## 9. Collapsible Regions

Several areas of the UI support collapsing/expanding content.

### 9.1 Collapsed State

```
... +7 lines (ctrl+o to expand)
... +17 lines (ctrl+o to expand)
```

### 9.2 Rendering Rules

| Element | Style |
| --- | --- |
| Ellipsis prefix | `...` or `…` in dimmed text |
| Line count | `+N lines` in normal text |
| Hotkey hint | `(ctrl+o to expand)` in dimmed/gray text |

### 9.3 Applicable Regions

- **Bash output**: Long command output is truncated and collapsible.
- **File reads**: `Read N file (ctrl+o to expand)` -- file content is collapsed by default.
- **Test output**: Long test result lists are collapsed with line count.

---

## 10. Keyboard Shortcuts

### 10.1 Global Shortcuts

| Shortcut | Action |
| --- | --- |
| `ctrl+o` | Expand/collapse a collapsible region |
| `ctrl+t` | Toggle task tracker panel visibility |
| `shift+tab` | Cycle through edit acceptance modes / allow all edits |
| `Esc` | Cancel current dialog or action |
| `Tab` | Amend a proposed edit |
| `Enter` | Confirm selected option / submit input |

### 10.2 Confirmation Dialog Shortcuts

| Shortcut | Action |
| --- | --- |
| `1` / `2` / `3` | Quick-select numbered option |
| `↑` / `↓` | Navigate options |
| `Esc` | Cancel |
| `Tab` | Amend proposed edit |
| `shift+tab` | Allow all edits for session |

---

## 11. Typography & Color System

### 11.1 Base Colors

| Token | Hex (approx) | Usage |
| --- | --- | --- |
| `bg-primary` | `#0d1117` | Terminal background |
| `text-primary` | `#c9d1d9` | Default text |
| `text-dim` | `#6e7681` | Dimmed/secondary text, help hints |
| `text-bold` | `#ffffff` | Bold / emphasized text |

### 11.2 Semantic Colors

| Token | Hex (approx) | Usage |
| --- | --- | --- |
| `success` | `#22c55e` | Green dots, checkmarks, pass indicators, added lines bg |
| `error` | `#f85149` | Red dots, error indicators, removed lines bg |
| `warning` | `#e3b341` | Yellow dots, resume badges, "skipped" text, slow timings |
| `info` | `#58a6ff` | Links, informational highlights (if any) |

### 11.3 Diff Colors

| Token | Hex (approx) | Usage |
| --- | --- | --- |
| `diff-removed-bg` | `#3d1117` | Full-width red background for removed lines |
| `diff-removed-text` | `#ffa198` | Text color on removed lines |
| `diff-added-bg` | `#1a3a1a` | Full-width green background for added lines |
| `diff-added-text` | `#7ee787` | Text color on added lines |
| `diff-border` | `#22c55e` | Green left border on diff blocks |

### 11.4 Badge/Chip Colors

| Token | Hex (approx) | Usage |
| --- | --- | --- |
| `badge-run-bg` | `#22c55e` | Vitest "RUN" badge background |
| `badge-run-text` | `#000000` | Vitest "RUN" badge text |
| `badge-resume-bg` | `#1e293b` | Resume button background |
| `badge-resume-border` | `#374151` | Resume button border |
| `badge-resume-text` | `#e5e7eb` | Resume button text |

### 11.5 Text Styles

| Style | Usage |
| --- | --- |
| **Bold** | Tool names, filenames in prompts, task labels, emphasis |
| ~~Strikethrough~~ | Completed tasks in the task tracker |
| `Monospace` | All text (terminal environment) |
| Dim/gray | Secondary info, timestamps, help text, file paths |

---

## 12. Component Inventory

Summary of all discrete UI components needed to build the Pistachio CLI interface using React/Ink.

### 12.1 Core Components

| # | Component | Description |
| --- | --- | --- |
| 1 | `<App>` | Root layout with scroll region + sticky bottom bar |
| 2 | `<ConversationStream>` | Scrollable list of message/tool blocks |
| 3 | `<AgentMessage>` | Plain-text agent message with status dot |
| 4 | `<ToolCallBlock>` | Generic wrapper for tool invocations (header + body) |
| 5 | `<BashBlock>` | Bash tool execution with output, timeout, tree connectors |
| 6 | `<UpdateBlock>` | File update tool with summary + inline diff |
| 7 | `<ReadBlock>` | File read tool (collapsible) |
| 8 | `<DiffViewer>` | Unified diff display with line numbers, red/green highlights |
| 9 | `<ConfirmationDialog>` | Numbered option selector with keyboard navigation |
| 10 | `<TaskTracker>` | Inline task list with status icons and strikethrough |
| 11 | `<StatusBar>` | Bottom bar with contextual info and shortcut hints |
| 12 | `<InputPrompt>` | User text input with `>` chevron and block cursor |
| 13 | `<CollapsibleRegion>` | Expandable content area with line count and hotkey hint |
| 14 | `<ResumeButton>` | Inline badge to resume interrupted actions |
| 15 | `<StatusDot>` | Colored dot indicator (green/red/yellow) |
| 16 | `<Badge>` | Inline chip (e.g., "RUN", "resume") with background color |
| 17 | `<TreeConnector>` | Box-drawing `└` prefix for indented tool output |
| 18 | `<TestResultLine>` | Test file result with checkmark, count, and timing |
| 19 | `<FilePreview>` | Numbered lines of file content with syntax highlighting |
| 20 | `<KeyboardHint>` | Dimmed text showing available shortcuts |

### 12.2 Component Relationships

```
<App>
  ├── <ConversationStream>
  │   ├── <AgentMessage>
  │   │   └── <StatusDot>
  │   ├── <ToolCallBlock>
  │   │   ├── <StatusDot>
  │   │   ├── <BashBlock>
  │   │   │   ├── <Badge> (RUN)
  │   │   │   ├── <TreeConnector>
  │   │   │   ├── <TestResultLine>
  │   │   │   └── <CollapsibleRegion>
  │   │   ├── <UpdateBlock>
  │   │   │   ├── <TreeConnector>
  │   │   │   └── <DiffViewer>
  │   │   └── <ReadBlock>
  │   │       └── <CollapsibleRegion>
  │   ├── <ResumeButton>
  │   ├── <TaskTracker>
  │   ├── <ConfirmationDialog>
  │   │   └── <FilePreview>
  │   └── <KeyboardHint>
  ├── <StatusBar>
  └── <InputPrompt>
```

---

## Appendix A: Interaction State Machine

```
                    ┌──────────────┐
                    │   IDLE       │ (awaiting user input)
                    └──────┬───────┘
                           │ user submits prompt
                           v
                    ┌──────────────┐
                    │  STREAMING   │ (agent generating response)
                    └──────┬───────┘
                           │ tool call encountered
                           v
                    ┌──────────────┐
              ┌────>│ TOOL_RUNNING │ (executing bash/read/update)
              │     └──────┬───────┘
              │            │
              │   ┌────────┼────────┐
              │   v        v        v
          ┌───────┐  ┌─────────┐  ┌──────────┐
          │PAUSED │  │COMPLETED│  │INTERRUPTED│
          │(resume│  │(success)│  │(error/    │
          │button)│  │         │  │ timeout)  │
          └───┬───┘  └────┬────┘  └─────┬─────┘
              │           │             │
              └───────────┼─────────────┘
                          v
                    ┌──────────────┐
                    │NEEDS_CONFIRM │ (edit confirmation dialog)
                    └──────┬───────┘
                           │ user accepts/rejects
                           v
                    ┌──────────────┐
                    │  STREAMING   │ (continues or returns to IDLE)
                    └──────────────┘
```

---

## Appendix B: Reference Screenshots

| Screenshot | Key Features Shown |
| --- | --- |
| Screenshot 1 | Full conversation stream, Bash tool blocks, test output, resume buttons, task tracker, status bar, collapsible regions |
| Screenshot 2 | Diff viewer (red/green full-width), Update tool block, interrupted state, input prompt with cursor, status bar with keyboard hints |
| Screenshot 3 | Confirmation dialog with numbered options, file preview with line numbers, green left border, keyboard shortcut help text |

---

## Appendix C: Technology Stack Reference

| Layer | Technology |
| --- | --- |
| Runtime | Node.js (TypeScript) |
| Terminal UI | React + Ink (react-reconciler for terminal) |
| AI Backend | AI SDK (Vercel) -- LLM agnostic |
| Styling | Ink's `<Box>`, `<Text>` with color/bold/dim props |
| Input handling | Ink `useInput` hook + `useStdin` |
| Diff rendering | Custom component or `diff` library for unified diffs |
| File operations | Node.js `fs` module |
| Shell execution | `child_process.spawn` / `execa` |
| Keyboard | Ink key event handling |
