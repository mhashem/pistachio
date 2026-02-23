# UI Study — `cli-behaviour.mov` (2026-02-23)

> Frame-by-frame analysis of a 25-second screen recording (3024x722, 60fps) showing the Pistachio CLI agent executing a multi-feature implementation task. Extracted at 2fps = 50 frames analyzed.

---

## Video Summary

The recording captures the agent receiving user input "implement all features", then entering a **streaming + file-reading** phase. It demonstrates the full lifecycle: prior assistant output (feature table), session timer, user input submission, agent response streaming, thinking/cooking spinner with live metrics, incremental task list build-up, and parallel file reading with real-time progress.

---

## UI/UX Components Extracted

### 1. Feature Table (Markdown Table Rendering)

**Observed at:** Frames 1-15 (top of viewport, scrolls up over time)

A structured table rendered inline in the conversation stream showing feature proposals.

```
| # | Feature Name (bold)                             | Size | Priority |
|---|--------------------------------------------------|------|----------|
| 2 | Auto-commit with message generation — /commit    | S    | High     |
| 3 | Test-failure extraction + context injection — ... | M    | High     |
| 4 | Conversation branching — fork from any point      | M    | Medium   |
| 5 | Plan-only agent mode — restrict tools during /plan| M    | Medium   |
```

**Rendering rules:**
| Element | Style |
|---|---|
| Column headers | Implied (not visible in clip — rows 2-5 visible, row 1 scrolled off) |
| Row number | Right-aligned in first column, normal weight |
| Feature name | **Bold white** text, followed by em-dash `—` and description in normal weight |
| Size column | Single letter (`S`, `M`), center-aligned |
| Priority column | Text label (`High`, `Medium`), normal weight |
| Cell borders | Visible column separators (dim vertical bars) |
| Row borders | Horizontal lines between rows |

**Requirement:**
- `<MarkdownTable>` component capable of rendering agent-generated tables with bold cell content, column alignment, and full-width row rendering.
- Must support mixed formatting within cells (bold + normal text).

---

### 2. Session Duration Timer

**Observed at:** All frames — persistent across the entire recording

```
* Brewed for 4m 52s
```

**Rendering rules:**
| Element | Style |
|---|---|
| Prefix | `*` asterisk character (dim/gray) |
| Label | `Brewed for` in dim/gray text |
| Duration | `4m 52s` in normal or slightly brighter text |
| Position | Appears between the prior assistant output and user input — acts as a turn separator |

**Requirement:**
- `<SessionTimer>` component displaying cumulative session elapsed time.
- Positioned as a separator between conversation turns.
- Uses a coffee/brew metaphor for the timer label.
- Updates in real-time (though this video shows a static `4m 52s` value during the recording).

---

### 3. User Input Badge

**Observed at:** Frames 1+ — remains in the conversation stream after submission

```
 implement all features
```

**Rendering rules:**
| Element | Style |
|---|---|
| Background | Dark highlighted background — distinct from terminal bg (appears as a darker pill/badge, approximately `#1a1f2e` or inverted) |
| Text | White/bright monospace text |
| Shape | Inline badge/pill with slight padding — stands out from both agent text and tool blocks |
| Prefix | Small colored dot (green/yellow) to the left of the badge |
| Position | Appears in the conversation stream after the session timer, before the agent response |

**Requirement:**
- `<UserInputBadge>` component rendering the user's submitted prompt as a visually distinct highlighted badge.
- Must be clearly distinguishable from agent messages (which use `●` dot prefix + plain text).
- The badge format makes it easy to scan conversation history and identify user turns.

---

### 4. Agent Message with Blue Dot

**Observed at:** Frames 1+ and frame 19+

```
● I'll implement all 5 features. Let me start by reading the key files...
● Let me read all the key files I need to understand first.
```

**Rendering rules:**
| Element | Style |
|---|---|
| Prefix dot | Blue/purple dot (`●`) — different from the green dot used for tool completions |
| Text | Light gray/white, standard monospace, wraps to terminal width |
| Position | Appears sequentially in the conversation stream |

**Color semantic update:**
| Dot Color | Meaning |
|---|---|
| Green (`●`) | Completed tool call / success |
| Blue (`●`) | Agent text message (thinking/planning output) |
| Red (`●`) | Error / interrupted |
| Yellow (`●`) | Paused / awaiting user action |

**Requirement:**
- `<AgentMessage>` must support a blue/purple dot variant for standard agent narrative text, distinct from tool-call success green dots.
- This provides visual separation between "agent is explaining" vs "tool completed successfully."

---

### 5. Thinking/Cooking Spinner with Live Metrics

**Observed at:** All frames — the primary active element throughout the video

The spinner evolves through three distinct phases:

**Phase A — Initial (frames 1-8):**
```
* Cooking… (thought for 3s)
```

**Phase B — With elapsed time and input tokens (frames 46):**
```
* Cooking… (31s · ↑ 831 tokens · thought for 3s)
```

**Phase C — With elapsed time and output tokens (frame 50):**
```
* Cooking… (33s · ↓ 836 tokens · thought for 3s)
```

**Rendering rules:**
| Element | Style |
|---|---|
| Animated prefix | `*` asterisk that **cycles through colors** (observed: red, green, yellow, purple/magenta) on each frame — acts as an animated spinner |
| Label | `Cooking…` in the current spinner color (matches the asterisk) |
| Metrics parenthetical | Gray/dim text in parentheses |
| Elapsed time | `30s`, `31s`, `33s` — live-updating wall-clock duration |
| Token counter (input) | `↑ 831 tokens` — up-arrow prefix indicates input/prompt tokens consumed |
| Token counter (output) | `↓ 836 tokens` — down-arrow prefix indicates output tokens generated |
| Thinking duration | `thought for 3s` — time spent in extended thinking/reasoning |
| Separator | Middle dot `·` between metric segments |

**Animation detail:**
- The asterisk and "Cooking..." text cycle through colors approximately every 0.5s
- Observed color sequence: red → green → yellow → purple → (repeat)
- This creates a pulsing/breathing effect indicating active processing

**Requirement:**
- `<CookingSpinner>` component with:
  - Color-cycling animated asterisk prefix
  - "Cooking..." label in matching color
  - Live-updating parenthetical metrics: elapsed time, token counters (↑ input, ↓ output), thinking duration
  - Metrics appear progressively — thinking time first, then elapsed + tokens after initial streaming begins
  - Middle-dot separators between metric segments

---

### 6. Incremental Task Checklist (Streaming Build-up)

**Observed at:** Frames 1-15 (builds incrementally as agent streams)

The task list appears below the spinner, growing item-by-item as the agent generates them.

**Build-up sequence:**
```
Frame 1-4:   └ □ Implement inline diffs in HITL prompts
Frame 5-8:       □ Implement /commit slash command with auto-generated messages
Frame 8-10:      □ Implement test-failure extraction and context injection
Frame 10-12:     □ Implement conversation branching
Frame 15:        □ Implement plan-only agent mode with read-only tool restriction
```

**Final state:**
```
└ □ Implement inline diffs in HITL prompts
    □ Implement /commit slash command with auto-generated messages
    □ Implement test-failure extraction and context injection
    □ Implement conversation branching
    □ Implement plan-only agent mode with read-only tool restriction
```

**Rendering rules:**
| Element | Style |
|---|---|
| Tree connector | `└` on the first item only, connecting to the spinner/cooking line above |
| Checkbox | `□` (hollow square — U+25A1) indicating pending/unchecked state |
| Task text | Normal weight, light gray text |
| Indentation | First item uses `└ □`, subsequent items are indented with spaces to align with the first item's text |
| Streaming behavior | Items appear one-by-one as the LLM streams tokens — not all at once |

**Requirement:**
- `<StreamingChecklist>` component that:
  - Renders task items incrementally as they stream from the LLM
  - Uses `□` for pending, connected to parent via `└` tree connector on first item
  - Aligns subsequent items with space indentation
  - Visually nested under the Cooking spinner as child content
  - Supports future state transitions: `□` → `■` (in-progress) → `✓` (done)

---

### 7. File Reading Progress with Live Counter

**Observed at:** Frames 19-50 (appears after the agent decides to read files)

A real-time progress indicator for batch file reading operations.

**Evolution sequence:**
```
Frame 19:  ● Reading 1 file… (ctrl+o to expand)
Frame 21:    Reading 1 file… (ctrl+o to expand)
             └ src/ui/HitlConfirm.tsx
Frame 22:  ● Reading 2 files… (ctrl+o to expand)
             └ src/ui/App.tsx
Frame 23:  ● Reading 3 files… (ctrl+o to expand)
             └ src/core/slash-commands.ts
Frame 24:  ● Reading 4 files… (ctrl+o to expand)
             └ src/ui/helpers.ts
Frame 31:    Reading 5 files… (ctrl+o to expand)
             └ src/cli.ts
Frame 34:    Reading 6 files… (ctrl+o to expand)
             └ src/tools/ai-sdk-adapter.ts
Frame 36:    Reading 7 files… (ctrl+o to expand)
             └ src/core/agent.ts
```

**Rendering rules:**
| Element | Style |
|---|---|
| Status dot | `●` green/blue dot (present on some frames, disappears during updates — may be animated) |
| Counter text | `Reading N file(s)…` where N **increments in real-time** as each file read completes |
| Expand hint | `(ctrl+o to expand)` in dim/gray text |
| Current file | Tree connector `└` followed by relative file path in normal text |
| File path | Shows the **most recently read** file — updates as each new file is processed |
| Pluralization | `1 file` (singular) → `2 files…` (plural) |

**Behavior:**
- The counter updates in-place (same line) — the number increments without adding new lines
- Only the **current/latest file** path is shown below, not the full list
- Previous files are collapsed — expandable via `ctrl+o`
- The dot on the "Reading" line sometimes appears filled (●) and sometimes not — suggesting bullet styling variations or animation

**Requirement:**
- `<FileReadProgress>` component with:
  - Live-incrementing file counter (`Reading N file(s)...`)
  - Current file path shown below with tree connector
  - Collapsible full file list via `ctrl+o`
  - In-place counter update (no line accumulation)
  - Proper pluralization handling

---

### 8. Status Bar — Contextual Keyboard Shortcuts

**Observed at:** All frames — persistent sticky bottom bar

```
►► accept edits on (shift+tab to cycle) · esc to interrupt · ctrl+t to hide tasks
```

**Rendering rules:**
| Element | Style |
|---|---|
| Double arrow prefix | `►►` in accent color (green/teal) |
| Mode label | `accept edits on` — current permission mode |
| Cycle hint | `(shift+tab to cycle)` in dim text |
| Separator | ` · ` (space-middle dot-space) between shortcut groups |
| Interrupt hint | `esc to interrupt` — available during agent execution |
| Task toggle | `ctrl+t to hide tasks` — toggles task panel |

**Contextual variations observed:**
- During agent execution: shows `esc to interrupt`
- Persistent: `shift+tab to cycle` for edit acceptance mode
- Persistent: `ctrl+t to hide tasks` (toggles to `show tasks` when hidden)

**Requirement:**
- `<StatusBar>` must dynamically update its content based on the current application state:
  - **Idle**: Show input-related shortcuts
  - **Running/Streaming**: Show `esc to interrupt`
  - **HITL/Confirmation**: Show approval shortcuts
- The `accept edits on` mode indicator reflects the current HITL auto-approval setting

---

### 9. Input Prompt (Idle State During Execution)

**Observed at:** All frames — bottom of viewport

```
> █
```

**Rendering rules:**
| Element | Style |
|---|---|
| Chevron | `>` in dim/gray text |
| Cursor | `█` blinking block cursor |
| Collapse indicator | Small `>` chevron on the far left of the line (separate from the input chevron) — possibly a fold/expand toggle for the input area |

**Behavior during agent execution:**
- The input prompt remains visible but is not focused/active
- The cursor appears as a static block (not actively blinking)
- User can still type to queue input or press `esc` to interrupt

**Requirement:**
- `<InputPrompt>` must remain visible during agent execution (not hidden)
- Should appear dimmed/inactive while agent is running
- Must still accept `esc` keypress for interruption

---

## Component Inventory (New / Updated)

Components identified in this video that are **new or updated** relative to the existing `PISTACHIO-CLI-UI-REQUIREMENTS.md`:

| # | Component | Status | Description |
|---|---|---|---|
| 1 | `<MarkdownTable>` | **NEW** | Renders structured tables with bold cells, column alignment, borders |
| 2 | `<SessionTimer>` | **NEW** | `* Brewed for Xm Ys` — session elapsed time separator between turns |
| 3 | `<UserInputBadge>` | **NEW** | User's submitted prompt rendered as a highlighted pill/badge |
| 4 | `<CookingSpinner>` | **NEW** | Color-cycling animated spinner with live metrics (elapsed, tokens, thinking) |
| 5 | `<StreamingChecklist>` | **NEW** | Incrementally-built task checklist with `□` checkboxes, streamed item-by-item |
| 6 | `<FileReadProgress>` | **NEW** | Live-incrementing file counter with current file path, collapsible |
| 7 | `<AgentMessage>` | **UPDATED** | Now uses blue dot for narrative text (not just green) |
| 8 | `<StatusBar>` | **UPDATED** | Shows `accept edits on` mode + `esc to interrupt` during execution |
| 9 | `<StatusDot>` | **UPDATED** | Added blue color semantic for agent narrative messages |

---

## Updated Component Tree

```
<App>
  ├── <ConversationStream>
  │   ├── <AgentMessage>                    (blue ● dot)
  │   │   └── <StatusDot color="blue">
  │   ├── <MarkdownTable>                   ← NEW
  │   ├── <SessionTimer>                    ← NEW
  │   ├── <UserInputBadge>                  ← NEW
  │   ├── <CookingSpinner>                  ← NEW
  │   │   ├── animated color-cycling asterisk
  │   │   ├── elapsed time + token counters
  │   │   └── <StreamingChecklist>          ← NEW (nested under spinner)
  │   │       └── □ task items (streaming)
  │   ├── <FileReadProgress>                ← NEW
  │   │   └── <TreeConnector>
  │   │       └── current file path
  │   ├── <ToolCallBlock>
  │   │   ├── <BashBlock>
  │   │   ├── <UpdateBlock> → <DiffViewer>
  │   │   └── <ReadBlock> → <CollapsibleRegion>
  │   ├── <TaskTracker>                     (■/✓ icons)
  │   ├── <ConfirmationDialog>
  │   └── <ResumeButton>
  ├── <StatusBar>                           (UPDATED — mode + interrupt)
  └── <InputPrompt>                         (visible during execution)
```

---

## Color System Additions

| Token | Hex (approx) | Usage |
|---|---|---|
| `dot-agent` | `#58a6ff` | Blue dot for agent narrative messages |
| `spinner-red` | `#f85149` | Spinner color cycle — red phase |
| `spinner-green` | `#22c55e` | Spinner color cycle — green phase |
| `spinner-yellow` | `#e3b341` | Spinner color cycle — yellow phase |
| `spinner-purple` | `#bc8cff` | Spinner color cycle — purple/magenta phase |
| `badge-user-bg` | `#1a1f2e` | User input badge background |
| `badge-user-text` | `#e5e7eb` | User input badge text |
| `timer-label` | `#6e7681` | Session timer "Brewed for" text |
| `token-up` | `#22c55e` | ↑ input token counter (green) |
| `token-down` | `#58a6ff` | ↓ output token counter (blue) |

---

## Interaction Observations

1. **Streaming is the dominant UX paradigm** — The entire 25 seconds shows continuous streaming with no user interaction. The UI must handle long-running operations gracefully.

2. **In-place updates** — The file reading counter and spinner metrics update in-place without adding lines, preventing the conversation stream from growing uncontrollably during tool execution.

3. **Progressive disclosure** — Task list items stream in one-by-one, file counts increment, and metrics appear progressively. This creates a sense of visible progress rather than a "loading... done" pattern.

4. **The spinner is the heartbeat** — The color-cycling `Cooking…` spinner serves as the primary "alive" indicator. When it's animating, the user knows the agent is working.

5. **Parallel information channels** — During execution, the user simultaneously sees: (a) the cooking spinner with metrics, (b) the task checklist, (c) the file reading progress. These three information channels coexist without conflicting.
