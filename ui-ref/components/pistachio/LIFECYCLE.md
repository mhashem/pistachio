# Pistachio CLI -- Agent Lifecycle Skill

> Open-specification skill document for AI code agents.
> Describes the full agent work-cycle and how to render each phase using the Pistachio component library.

---

## Skill Metadata

```yaml
name: pistachio-cli-lifecycle
version: 0.1.18
description: Renders a complete code-agent work-cycle in the terminal
tech_stack:
  runtime: TypeScript / Node.js
  ui_framework: React Ink (terminal) | React + Tailwind (web preview)
  ai_sdk: Vercel AI SDK 6+
  cli_libs: Ink, Commander, Chalk
license: MIT
```

---

## 1. Agent Lifecycle Phases

A Pistachio agent session moves through a deterministic sequence of phases.
Each phase maps 1:1 to a set of UI components.

```
IDLE -> PROMPT -> THINKING -> PLANNING -> READ_FILES -> TOOL_CALLS -> HITL_CONFIRM -> UPDATE -> SUMMARY -> COMPLETE
                                                            |                           ^
                                                            +---- (loop N tools) -------+
```

### Phase Definitions

| # | Phase | Description | User Interaction | Components Used |
|---|-------|-------------|------------------|-----------------|
| 1 | `idle` | Waiting for user input | User types in InputPrompt | `InputPrompt`, `StatusDot(info, pulse)` |
| 2 | `prompt` | User has submitted a task | None (display only) | `InputPrompt(value)` |
| 3 | `thinking` | Agent analyzes the request | None | `AgentMessage(info)`, indented reasoning text |
| 4 | `planning` | Agent breaks work into tasks | None | `AgentMessage`, `TaskTracker(open/in-progress)` |
| 5 | `read-files` | Agent reads project context | None | `ReadBlock`, `ToolCallBlock(Read)`, `TreeConnector` |
| 6 | `tool-call` | Agent executes tools (bash, edit) | None | `BashBlock`, `UpdateBlock`, `TestResultLine`, `DiffViewer`, `CollapsibleRegion` |
| 7 | `hitl-confirm` | Agent pauses for human approval | User selects option | `ConfirmationDialog`, `FilePreview`, `StatusBar(shortcuts)` |
| 8 | `update` | Agent writes approved changes | None | `UpdateBlock`, `DiffViewer` |
| 9 | `summary` | Agent recaps completed work | None | `AgentMessage(bold)`, numbered list |
| 10 | `complete` | All tasks finished | User can start new task | `TaskTracker(all done)`, `InputPrompt(placeholder)` |

---

## 2. Phase Rendering Patterns

### 2.1 IDLE Phase

```tsx
<InputPrompt placeholder="Type a task for the agent..." />
```

The cursor blinks. StatusDot(info, pulse) indicates readiness.

### 2.2 PROMPT Phase

```tsx
<div className="flex items-center gap-2 font-mono text-sm">
  <span className="text-terminal-info">{">"}</span>
  <span className="text-terminal-bold">Fix the auth middleware bug and update the docs.</span>
</div>
```

User input is displayed with a `>` chevron in info-blue.

### 2.3 THINKING Phase

```tsx
<AgentMessage variant="info">
  Analyzing the request... I need to:
</AgentMessage>
<div className="ml-5 font-mono text-sm text-terminal-dim">
  <p>1. Find the auth middleware file</p>
  <p>2. Fix the issue and verify with a build</p>
  <p>3. Run tests</p>
  <p>4. Update documentation</p>
</div>
```

Agent reasoning is shown as numbered steps in dim text under an info-colored message.

### 2.4 PLANNING Phase

```tsx
<AgentMessage>Planning 4 tasks for this sprint:</AgentMessage>
<TaskTracker tasks={[
  { label: "Read project files", status: "in-progress" },
  { label: "Fix bug and run tests", status: "open" },
  { label: "Update BUGS.md", status: "open" },
  { label: "Update PLAN.md", status: "open" },
]} />
```

TaskTracker renders with status icons:
- `in-progress` = red square, bold white text
- `open` = hollow circle, normal text
- `done` = green check, strikethrough dim text

### 2.5 READ_FILES Phase

```tsx
<ReadBlock fileCount={3} />
<ToolCallBlock toolName="Read" args="src/middleware/auth.ts" variant="success">
  <TreeConnector>
    <span className="text-terminal-dim">142 lines</span>
  </TreeConnector>
</ToolCallBlock>
```

ReadBlock shows a collapsible summary. Individual file reads use ToolCallBlock with TreeConnector for output.

### 2.6 TOOL_CALL Phase (Bash)

```tsx
<BashBlock
  command="npm run build 2>&1 | tail -20"
  variant="success"
  outputLines={[
    { text: "> my-api@2.1.0 build", color: "default" },
    { text: "> tsc && chmod +x dist/server.js", color: "default" },
  ]}
  timeout="1m"
/>
```

For test results, nest TestResultLine components:

```tsx
<TestResultLine filePath="src/__tests__/auth.test.ts" testCount={24} duration="340ms" />
```

Duration color coding: green (<5s), yellow (5-10s), red (>10s).

### 2.7 TOOL_CALL Phase (Edit/Update)

```tsx
<UpdateBlock
  filePath="src/middleware/auth.ts"
  addedLines={1}
  removedLines={1}
  diffLines={[
    { type: "context", lineNumber: 86, content: "const result = await validateToken({" },
    { type: "removed", lineNumber: 87, content: "  args: req.headers.authorization," },
    { type: "added",   lineNumber: 87, content: "  input: req.headers.authorization," },
    { type: "context", lineNumber: 88, content: "  secret: process.env.JWT_SECRET," },
  ]}
/>
```

UpdateBlock composes ToolCallBlock + TreeConnector summary + DiffViewer.

### 2.8 HITL_CONFIRM Phase

```tsx
<FilePreview lines={[
  { lineNumber: 45, content: "## BUG-023", highlight: "warning" },
  { lineNumber: 46, content: "" },
  { lineNumber: 47, content: "**Status:** Fixed", highlight: "bold" },
]} />

<ConfirmationDialog
  question="Do you want to make this edit to"
  fileName="BUGS.md"
  options={[
    { label: "Yes" },
    { label: "Yes, allow all edits during this session", shortcut: "shift+tab" },
    { label: "No" },
  ]}
/>
```

The agent pauses here. The StatusBar shows keyboard shortcuts.
User selects with arrow keys or number keys. Esc cancels.

### 2.9 SUMMARY Phase

```tsx
<AgentMessage>
  <span className="font-bold text-terminal-bold">Sprint complete.</span> Here is what I did:
</AgentMessage>
<div className="ml-5 font-mono text-sm text-terminal-text">
  <p>1. Found and fixed BUG-023 in src/middleware/auth.ts:87</p>
  <p>2. Clean build verified</p>
  <p>3. All 95 tests pass</p>
  <p>4. Updated BUGS.md and PLAN.md</p>
</div>
```

### 2.10 COMPLETE Phase

```tsx
<TaskTracker tasks={[
  { label: "Read project files", status: "done" },
  { label: "Fix bug and run tests", status: "done" },
  { label: "Update BUGS.md", status: "done" },
  { label: "Update PLAN.md", status: "done" },
]} />
<InputPrompt placeholder="Agent ready for next task..." />
```

All tasks show green checks with strikethrough. The input prompt reactivates.

---

## 3. State Machine

```
                    ┌──────────────────┐
                    │                  │
  ┌─────┐   submit │    ┌──────────┐  │  tools     ┌───────────┐
  │ IDLE ├──────────┼──▶ │ THINKING ├──┼──────────▶ │ TOOL_CALL │
  └──▲───┘          │    └────┬─────┘  │            └─────┬─────┘
     │              │         │        │                  │
     │   new task   │    ┌────▼─────┐  │   confirm   ┌────▼──────┐
     │              │    │ PLANNING ├──┼───────────▶ │   HITL    │
     │              │    └──────────┘  │            └────┬──────┘
     │              │                  │                 │ approve
     │              │   ┌──────────┐   │   ┌─────────┐  │
     └──────────────┼───┤ COMPLETE │◀──┼───┤ SUMMARY │◀─┘
                    │   └──────────┘   │   └─────────┘
                    └──────────────────┘
```

Transitions:
- `IDLE` -> `THINKING`: user submits prompt
- `THINKING` -> `PLANNING`: agent decides on task breakdown
- `PLANNING` -> `TOOL_CALL`: agent starts executing tools
- `TOOL_CALL` -> `HITL`: tool requires user confirmation
- `TOOL_CALL` -> `TOOL_CALL`: chaining multiple tools
- `HITL` -> `TOOL_CALL`: user approves, agent continues
- `HITL` -> `IDLE`: user rejects (Esc/No)
- `TOOL_CALL` -> `SUMMARY`: all tools done
- `SUMMARY` -> `COMPLETE`: recap rendered
- `COMPLETE` -> `IDLE`: ready for new task

---

## 4. Component Composition Rules

### Layout Structure (3 zones)

```
┌─────────────────────────────────────────┐
│ ConversationStream (scrollable, flex-1) │
│   AgentMessage                          │
│   ToolCallBlock -> TreeConnector        │
│   BashBlock                             │
│   UpdateBlock -> DiffViewer             │
│   TaskTracker                           │
│   ConfirmationDialog                    │
├─────────────────────────────────────────┤
│ StatusBar (fixed)                       │
├─────────────────────────────────────────┤
│ InputPrompt (fixed)                     │
└─────────────────────────────────────────┘
```

### Composition Hierarchy

```
ConversationStream
  ├── AgentMessage (standalone text)
  ├── ToolCallBlock
  │   ├── StatusDot
  │   └── TreeConnector (children)
  │       ├── BashBlock
  │       │   ├── BadgeChip (RUN)
  │       │   ├── output lines
  │       │   ├── CollapsibleRegion
  │       │   └── timeout indicator
  │       └── UpdateBlock
  │           ├── TreeConnector (summary)
  │           └── DiffViewer
  ├── ReadBlock
  │   ├── AgentMessage
  │   └── CollapsibleRegion
  ├── TestResultLine (inside BashBlock)
  ├── FilePreview (before ConfirmationDialog)
  ├── ConfirmationDialog
  │   └── KeyboardHint
  └── TaskTracker
StatusBar
InputPrompt
```

### Nesting Rules

1. `ToolCallBlock` is always a direct child of `ConversationStream`
2. `TreeConnector` is always a child of `ToolCallBlock` or `UpdateBlock`
3. `DiffViewer` only appears inside `UpdateBlock` or standalone
4. `TestResultLine` only appears inside `BashBlock` output area
5. `ConfirmationDialog` is preceded by `FilePreview` for context
6. `TaskTracker` appears after `planning` phase and again at `complete`
7. `StatusBar` and `InputPrompt` are always outside `ConversationStream`

---

## 5. Color Token Semantics

When rendering phases, use these semantic mappings:

| Phase State | StatusDot Variant | Text Color |
|-------------|-------------------|------------|
| Agent talking | `success` (green) | `terminal-text` |
| Agent thinking | `info` (blue) | `terminal-info` |
| Tool success | `success` (green) | `terminal-bold` |
| Tool error / fail | `error` (red) | `terminal-error` |
| Tool interrupted | `error` (red) | `terminal-text` |
| Waiting for user | `warning` (yellow) | `terminal-warning` |
| Secondary info | -- | `terminal-dim` |
| Code references | -- | `terminal-warning` on `bg-secondary` |

---

## 6. Keyboard Shortcuts

These shortcuts should be displayed contextually in StatusBar and KeyboardHint:

| Shortcut | Context | Action |
|----------|---------|--------|
| `Esc` | Any | Cancel / interrupt current tool |
| `Tab` | ConfirmationDialog | Amend response |
| `shift+tab` | ConfirmationDialog | Accept all edits for session |
| `ctrl+o` | CollapsibleRegion | Expand collapsed output |
| `ctrl+t` | TaskTracker visible | Toggle task list visibility |
| `1` / `2` / `3` | ConfirmationDialog | Select option by number |
| `Enter` | InputPrompt | Submit prompt |

---

## 7. Interruption & Resume Flow

When a tool is interrupted (user presses Esc during execution):

```tsx
<ToolCallBlock toolName="Bash" args="node_modules/.bin/tsc 2>&1" variant="error">
  <TreeConnector>
    <span>Interrupted · What should the agent do instead?</span>
  </TreeConnector>
</ToolCallBlock>
<ResumeButton />
```

The ResumeButton renders as a yellow-dotted badge. Clicking it re-runs the interrupted tool.
Multiple interruptions show multiple ResumeButtons in sequence.

---

## 8. Ink (Terminal) Implementation Guide

When porting from the web preview components to React Ink for actual CLI use:

### Element Mapping

| Web (JSX/Tailwind) | Ink |
|---------------------|-----|
| `<div>` | `<Box>` |
| `<span>` | `<Text>` |
| `<div className="flex flex-col">` | `<Box flexDirection="column">` |
| `<div className="flex items-center gap-2">` | `<Box gap={1}>` |
| `className="text-terminal-success"` | `<Text color="green">` |
| `className="text-terminal-error"` | `<Text color="red">` |
| `className="text-terminal-warning"` | `<Text color="yellow">` |
| `className="text-terminal-info"` | `<Text color="blue">` |
| `className="text-terminal-dim"` | `<Text dimColor>` |
| `className="font-bold"` | `<Text bold>` |
| `className="line-through"` | `<Text strikethrough>` |
| `bg-diff-removed-bg` | `<Box backgroundColor="red">` |
| `bg-diff-added-bg` | `<Box backgroundColor="green">` |
| `border-l-2 border-diff-border` | `<Box borderStyle="single" borderLeft borderColor="green">` |
| `animate-pulse` | `<Text>` + `useInterval` toggle visibility |
| `overflow-y-auto` | Ink `<ScrollArea>` or custom scroll with `useInput` |

### Input Handling

```tsx
import { useInput, useApp } from "ink"

useInput((input, key) => {
  if (key.escape) { /* interrupt tool */ }
  if (key.return) { /* submit prompt */ }
  if (key.tab && key.shift) { /* accept all edits */ }
  if (input === "1" || input === "2" || input === "3") { /* select option */ }
})
```

### AI SDK Integration

```tsx
import { streamText } from "ai"

const result = streamText({
  model: "anthropic/claude-sonnet-4-20250514",
  messages: [...],
  tools: {
    bash: { /* ... */ },
    readFile: { /* ... */ },
    updateFile: { /* ... */ },
  },
})

for await (const chunk of result.fullStream) {
  if (chunk.type === "text-delta") {
    // Render inside AgentMessage
  }
  if (chunk.type === "tool-call") {
    // Render appropriate ToolCallBlock
  }
  if (chunk.type === "tool-result") {
    // Update tool block with result
  }
}
```

---

## 9. Usage as an AI Agent Skill

To use this as a skill in an AI code agent, the agent should:

1. **Read this file** to understand the lifecycle and component API
2. **Import components** from the barrel: `@/components/pistachio`
3. **Compose phases** by following the rendering patterns in Section 2
4. **Map AI SDK events** to component updates as shown in Section 8
5. **Handle HITL** by rendering ConfirmationDialog and pausing until user responds
6. **Track tasks** with TaskTracker, updating status as phases complete

### Skill Invocation Pattern

```yaml
skill: pistachio-cli-lifecycle
trigger:
  - "render agent output"
  - "show tool call result"
  - "display confirmation dialog"
  - "update task tracker"
input:
  phase: string        # Current lifecycle phase
  toolName?: string    # Tool being called
  toolArgs?: string    # Tool arguments
  toolOutput?: string  # Tool result
  tasks?: TrackedTask[] # Current task list
output:
  jsx: ReactNode       # Rendered component tree
```

---

## 10. File Index

| File | Purpose |
|------|---------|
| `components/pistachio/index.ts` | Barrel export for all 19 components |
| `components/pistachio/COMPONENTS.md` | Per-component prop reference |
| `components/pistachio/LIFECYCLE.md` | This file -- lifecycle and skill spec |
| `components/cli-full-cycle-demo.tsx` | Interactive web demo of full lifecycle |
| `components/component-showcase.tsx` | Grid showcase of all components |
| `app/globals.css` | Terminal color tokens |
| `PISTACHIO-CLI-UI-REQUIREMENTS.md` | Original design requirements |
