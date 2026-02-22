# Pistachio CLI Components -- AI Agent Skills Guide

> Machine-readable reference for AI code agents to use Pistachio terminal UI components.
> Tech stack: TypeScript, React/Ink, AI SDK. Web preview uses Next.js + Tailwind.
>
> **See also:** [LIFECYCLE.md](./LIFECYCLE.md) for full agent lifecycle phases, state machine, and skill spec.

---

## Skill Metadata

```yaml
name: pistachio-cli-components
version: 0.1.18
description: Terminal UI primitives for rendering code-agent output
tech_stack:
  runtime: TypeScript / Node.js
  ui_framework: React Ink (terminal) | React + Tailwind (web preview)
  ai_sdk: Vercel AI SDK 6+
license: MIT
trigger:
  - "render terminal component"
  - "show bash output"
  - "display diff"
  - "show task list"
  - "confirmation dialog"
input:
  component: string     # Component name from the library
  props: Record<string, any>  # Component props
output:
  jsx: ReactNode
```

---

## Quick Import

All components export from a single barrel:

```tsx
import {
  StatusDot, BadgeChip, TreeConnector, KeyboardHint, Kbd,
  CollapsibleRegion, AgentMessage, ToolCallBlock, BashBlock,
  TestResultLine, DiffViewer, UpdateBlock, ResumeButton,
  ConfirmationDialog, TaskTracker, FilePreview, StatusBar,
  InputPrompt, ReadBlock, ConversationStream,
} from "@/components/pistachio"
```

---

## Component Reference

### 1. `<StatusDot>`
Color-coded circular indicator for message/tool status.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `variant` | `"success" \| "error" \| "warning" \| "info"` | `"success"` | Semantic color |
| `size` | `"sm" \| "md"` | `"md"` | Dot diameter |
| `pulse` | `boolean` | `false` | Animate with pulse |

```tsx
<StatusDot variant="success" />
<StatusDot variant="error" pulse />
```

---

### 2. `<BadgeChip>`
Inline chip/tag for labels like RUN, resume, version strings.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `variant` | `"run" \| "resume" \| "default"` | `"default"` | Visual style preset |
| `children` | `ReactNode` | -- | Badge content |

```tsx
<BadgeChip variant="run">RUN</BadgeChip>
<BadgeChip variant="resume">resume</BadgeChip>
```

---

### 3. `<TreeConnector>`
Box-drawing `└` prefix for indented tool output lines.

| Prop | Type | Description |
|------|------|-------------|
| `children` | `ReactNode` | Content after the connector |

```tsx
<TreeConnector>
  <span>> tsc && chmod +x dist/cli.js</span>
</TreeConnector>
```

---

### 4. `<KeyboardHint>` / `<Kbd>`
Dimmed shortcut hint text and styled keyboard key indicators.

```tsx
<KeyboardHint>Esc to cancel · Tab to amend</KeyboardHint>
<Kbd>ctrl+o</Kbd>
```

---

### 5. `<CollapsibleRegion>`
Expandable content area with line count and hotkey hint.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `lineCount` | `number` | -- | Lines hidden |
| `hotkey` | `string` | `"ctrl+o"` | Shortcut label |
| `defaultExpanded` | `boolean` | `false` | Initial state |
| `children` | `ReactNode` | -- | Expanded content |

```tsx
<CollapsibleRegion lineCount={7}>
  <p>Hidden content revealed on expand</p>
</CollapsibleRegion>
```

---

### 6. `<AgentMessage>`
Plain-text agent message with a status dot prefix.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `variant` | `StatusDotVariant` | `"success"` | Dot color |
| `children` | `ReactNode` | -- | Message text |

```tsx
<AgentMessage>Clean compile. Now run the full test suite.</AgentMessage>
<AgentMessage variant="error">Build failed with 3 errors.</AgentMessage>
```

---

### 7. `<ToolCallBlock>`
Generic wrapper for any tool invocation -- renders header (dot + name + args) and optional body.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `toolName` | `string` | -- | Tool identifier |
| `args` | `string` | -- | Arguments shown in parens |
| `variant` | `StatusDotVariant` | `"success"` | Status color |
| `children` | `ReactNode` | -- | Body content |

```tsx
<ToolCallBlock toolName="Bash" args="npm run build" variant="success">
  <TreeConnector><span>output here</span></TreeConnector>
</ToolCallBlock>
```

---

### 8. `<BashBlock>`
Complete Bash tool execution block with badges, output, timeouts, and collapsible regions.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `command` | `string` | -- | Shell command |
| `variant` | `StatusDotVariant` | `"success"` | Status |
| `outputLines` | `{ text: string; color?: string }[]` | `[]` | Stdout lines |
| `timeout` | `string` | -- | e.g. `"1m"`, `"2m"` |
| `badge` | `{ label, version?, path? }` | -- | RUN badge with metadata |
| `collapsedLines` | `number` | -- | Truncated line count |
| `interrupted` | `string` | -- | Interruption message |

```tsx
<BashBlock
  command="npx vitest run ..."
  badge={{ label: "RUN", version: "v4.0.18", path: "/home/ai/sandbox" }}
  timeout="2m"
/>
```

---

### 9. `<TestResultLine>`
Single test file result with pass/fail icon, count, and duration.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `filePath` | `string` | -- | Test file path |
| `testCount` | `number` | -- | Number of tests |
| `duration` | `string` | -- | e.g. `"100ms"` |
| `skipped` | `number` | -- | Skipped count |
| `passed` | `boolean` | `true` | Pass or fail |

Duration color: green (<5s), warning (5-10s), red (>10s).

---

### 10. `<DiffViewer>`
Unified diff display with line numbers, full-width red/green backgrounds, green left border.

| Prop | Type | Description |
|------|------|-------------|
| `lines` | `DiffLine[]` | Array of diff lines |

```ts
type DiffLine = {
  type: "context" | "added" | "removed"
  lineNumber: number
  content: string
}
```

---

### 11. `<UpdateBlock>`
File update tool combining ToolCallBlock + TreeConnector summary + DiffViewer.

| Prop | Type | Description |
|------|------|-------------|
| `filePath` | `string` | File being updated |
| `addedLines` | `number` | Lines added |
| `removedLines` | `number` | Lines removed |
| `diffLines` | `DiffLine[]` | Inline diff data |

---

### 12. `<ResumeButton>`
Badge button to resume interrupted/paused tool actions.

| Prop | Type | Description |
|------|------|-------------|
| `onClick` | `() => void` | Click handler |

---

### 13. `<ConfirmationDialog>`
Numbered selection prompt with keyboard navigation hints.

| Prop | Type | Description |
|------|------|-------------|
| `question` | `string` | Prompt text |
| `fileName` | `string` | Bold filename in prompt |
| `options` | `{ label: string; shortcut?: string }[]` | Selectable options |
| `onSelect` | `(index: number) => void` | Selection callback |

---

### 14. `<TaskTracker>`
Inline task list with in-progress, done (strikethrough), and open states.

| Prop | Type | Description |
|------|------|-------------|
| `tasks` | `TrackedTask[]` | Task array |

```ts
type TrackedTask = {
  label: string
  status: "done" | "in-progress" | "open"
}
```

Icons: in-progress = red square, done = green check + strikethrough, open = hollow circle.

---

### 15. `<FilePreview>`
File content with line numbers and optional highlight styles.

| Prop | Type | Description |
|------|------|-------------|
| `lines` | `{ lineNumber: number; content: string; highlight?: string }[]` | File lines |

Highlight values: `"bold"`, `"dim"`, `"error"`, `"warning"`.

---

### 16. `<StatusBar>`
Persistent bottom bar showing contextual action, file path, and keyboard shortcuts.

| Prop | Type | Description |
|------|------|-------------|
| `action` | `string` | Action label (e.g. "Edit file") |
| `filePath` | `string` | Current file |
| `lineNumber` | `number` | Cursor line |
| `shortcuts` | `string` | Shortcut hint text |

---

### 17. `<InputPrompt>`
User text input with `>` chevron and blinking block cursor.

| Prop | Type | Description |
|------|------|-------------|
| `value` | `string` | Current input text |
| `placeholder` | `string` | Placeholder text |

---

### 18. `<ReadBlock>`
File read tool with collapsible content region.

| Prop | Type | Description |
|------|------|-------------|
| `fileCount` | `number` | Files read |
| `expandedContent` | `ReactNode` | Content when expanded |

---

### 19. `<ConversationStream>`
Scrollable container wrapping all conversation elements. Apply `max-h-*` for constrained height.

| Prop | Type | Description |
|------|------|-------------|
| `children` | `ReactNode` | Stream items |

---

## Color Tokens

| Token | Hex | Usage |
|-------|-----|-------|
| `terminal-bg` | `#0d1117` | Background |
| `terminal-text` | `#c9d1d9` | Default text |
| `terminal-dim` | `#6e7681` | Secondary/hint text |
| `terminal-bold` | `#ffffff` | Bold/emphasis |
| `terminal-success` | `#22c55e` | Green dots, checks |
| `terminal-error` | `#f85149` | Red dots, failures |
| `terminal-warning` | `#e3b341` | Yellow, slow timings |
| `terminal-info` | `#58a6ff` | Info highlights |
| `diff-removed-bg` | `#3d1117` | Removed line bg |
| `diff-added-bg` | `#1a3a1a` | Added line bg |
| `diff-border` | `#22c55e` | Diff left border |

---

## Composition Pattern

The canonical terminal layout stacks three zones:

```tsx
<div className="flex flex-col h-screen">
  <ConversationStream className="flex-1">
    <AgentMessage>...</AgentMessage>
    <BashBlock ... />
    <UpdateBlock ... />
    <TaskTracker tasks={[...]} />
  </ConversationStream>
  <StatusBar action="Edit file" filePath=".agent/BUGS.md" lineNumber={5} />
  <InputPrompt />
</div>
```

---

## Ink (Terminal) Mapping

When porting to React/Ink for the actual CLI:

| Web Component | Ink Equivalent |
|----------------|---------------|
| `<div>` | `<Box>` |
| `<span>` | `<Text>` |
| `className="text-terminal-success"` | `<Text color="green">` |
| `className="font-bold"` | `<Text bold>` |
| `className="line-through"` | `<Text strikethrough>` |
| `className="text-terminal-dim"` | `<Text dimColor>` |
| `bg-diff-removed-bg` | `<Box backgroundColor="red">` (terminal red) |
| `border-l-2` | `<Box borderStyle="single" borderLeft>` |

---

## Related Files

| File | Purpose |
|------|---------|
| `components/pistachio/index.ts` | Barrel export -- single import point |
| `components/pistachio/COMPONENTS.md` | This file -- per-component API reference |
| `components/pistachio/LIFECYCLE.md` | Agent lifecycle phases, state machine, skill spec |
| `components/cli-full-cycle-demo.tsx` | Interactive demo: prompt -> think -> plan -> HITL -> complete |
| `components/component-showcase.tsx` | Grid of all 19 components with live examples |
| `app/globals.css` | Terminal color tokens (Tailwind v4) |
| `PISTACHIO-CLI-UI-REQUIREMENTS.md` | Original UI extraction from screenshots |
