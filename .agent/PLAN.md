# Pistachio — Living Roadmap

Updated at the end of every sprint to reflect reality, not aspirations.

**Current version:** `0.1.19` · **Patch increments each sprint**

---

## Phase 1: Foundation ✅ DONE

- [x] LLM-agnostic `LLMProvider` — `GeminiProvider`, `OpenAIProvider`, `ClaudeProvider`, `MockProvider`
- [x] Persistent config (`conf`) — API keys, model, provider, TLS, proxy
- [x] File-only logging (`winston`) → `.agent/logs/debug.log` (5 MB / 5 files)
- [x] Global error boundary — `isAuthError` + `displayError`; auth vs general display
- [x] Unit tests (`vitest`) — 35 tests / 6 suites

## Phase 2: UX/UI ✅ DONE

- [x] Real-time streaming + blocking mode
- [x] Markdown + syntax highlighting in terminal
- [x] Gradient ASCII banner
- [x] `GlobalSpinner` singleton — no concurrent ora TTY conflicts
- [x] `❯ ` readline prompt with 100-entry history
- [x] Multi-line input (`\` continuation)
- [x] `✦ Pistachio` header + `Worked for Xs` timing
- [x] `/clear`, `/help`, `/history`, `/settings`, `/export` commands
- [x] Polished error boundaries
- [x] Dotenv quiet mode + session header

## Phase 3: Context & Skills ✅ DONE

- [x] `js-tiktoken` token counting; atomic group sliding-window pruning
- [x] Workspace file-tree indexing (`.gitignore` respected)
- [x] Dynamic system prompt injection
- [x] Skill parsing (`SKILLS.md` → `Skill[]`)
- [x] **Repo Map Indexer** — Tree-sitter/Regex structural indexing

## Phase 4: Safety & Security ✅ DONE

- [x] HITL via direct `rl.once('line')` — no two-readline stdin conflict
- [x] Path sandboxing + blocked internal paths (`.agent/logs/`, `.agent/sessions/`)
- [x] `MAX_TOOL_ITERATIONS = 10` anti-loop guard
- [x] `assistant(tool_calls)` message ordering fix (OpenAI/Gemini/Claude)

## Phase 5: Distribution & Polish ✅ DONE

- [x] First-run onboarding wizard
- [x] `/settings` in-chat command
- [x] `web_fetch` tool
- [x] `ClaudeProvider`

## Phase 6: Power Features ✅ DONE (Sprint 3)

- [x] `@file` mention expansion
- [x] Multi-line input
- [x] `/export` — session save to `.agent/sessions/`

---

## 📝 Sprint History

### Sprint 1 — Production CLI Overhaul

`readline` prompt, `GlobalSpinner`, iterative loop, error handling, SIGINT, logger file-only, dotenv quiet.

### Sprint 2 — Phase 5 Features

`/settings`, onboarding wizard, `web_fetch`, `ClaudeProvider`, 35 tests.

### Hotfix 1 — tool_calls ordering (v0.2.7)

`assistant(tool_calls)` message persistence; OpenAI/Gemini wire format; atomic TokenManager pruning.

### Hotfix 2 — infinite hang + readline crash (v0.2.8)

`.agent/logs/` blocked; `MAX_TOOL_ITERATIONS`; inquirer HITL replaced with direct readline.

### Sprint 3 — v0.1.0

Multi-line input (`\` continuation), `@file` expansion, `/export`, `.agent/sessions/` blocked.

### Sprint 4 — v0.1.1

Tool output truncation (`MAX_TOOL_OUTPUT`), `@url` mentions, session resume (`/resume` + JSON sidecar),
`AgentCore.loadHistory()`, full doc sync.

---

## 📝 Sprint 4 — Done ✅

| # | Item                                                   | Status |
|---|--------------------------------------------------------|--------|
| 1 | Tool output truncation (`MAX_TOOL_OUTPUT = 20k`)       | ✅      |
| 2 | `@url` mention — inline fetched web content            | ✅      |
| 3 | Session resume (`/resume`) + JSON sidecar in `/export` | ✅      |
| 4 | `AgentCore.loadHistory()` method                       | ✅      |
| 5 | FEATURES.md + PLAN.md fully synced                     | ✅      |

### Sprint 5 — v0.1.2

TDD raw-mode input: `LineEditor` (31 tests), `collectInput` via `setRawMode`, Shift+Enter, Delete (BUG-010) +
right-arrow (BUG-011) fixed, single-keypress HITL.

---

## 📝 Sprint 5 — Done ✅

| # | Item                                                 | Status |
|---|------------------------------------------------------|--------|
| 1 | `LineEditor` pure buffer class (31 unit tests, TDD)  | ✅      |
| 2 | Raw-mode `collectInput` — fixes Delete + right-arrow | ✅      |
| 3 | Shift+Enter multi-line input                         | ✅      |
| 4 | Single-keypress HITL confirmation                    | ✅      |
| 5 | Remove readline interface dependency                 | ✅      |

### Sprint 6 — v0.1.3

Slash-command menu: type `/` on empty line → inline command picker (claude-code / gemini-cli style). `slash-commands.ts`
extracted (19 tests). `↑↓` navigate, `Enter`/`Tab` select, `Esc` dismiss.

---

## 📝 Sprint 6 — Done ✅

| # | Item                                                                           | Status |
|---|--------------------------------------------------------------------------------|--------|
| 1 | `slash-commands.ts` — registry + `filterSlashCommands` + `shouldShowSlashMenu` | ✅      |
| 2 | 19 unit tests for slash-commands (TDD)                                         | ✅      |
| 3 | Menu state + rendering in `collectInput`                                       | ✅      |
| 4 | `↑↓` navigate · `Enter`/`Tab` select · `Esc`/`Ctrl+C` dismiss                  | ✅      |

### Sprint 7 — v0.1.4

7 new actuation tools: `search_files`, `find_files`, `patch_file`, `get_file_info`, `create_directory`, `move_file`,
`delete_file`. 31 new tests. 118 total green.

---

## 📝 Sprint 7 — Done ✅

| # | Item                                             | Status |
|---|--------------------------------------------------|--------|
| 1 | `search_files` — regex grep, .gitignore-aware    | ✅      |
| 2 | `find_files` — glob discovery                    | ✅      |
| 3 | `patch_file` — surgical exact find/replace       | ✅      |
| 4 | `get_file_info` — stat + line count              | ✅      |
| 5 | `create_directory` / `move_file` / `delete_file` | ✅      |
| 6 | TDD: 31 new tests                                | ✅      |

## 📝 Sprint 8 — Paused (Won't implement at current time)

| # | Item                                                                 | Priority | Status |
|---|----------------------------------------------------------------------|----------|--------|
| 1 | **Bun Migration** — Transition to Bun runtime & tooling              | High     | ⏸️ Paused |
| 2 | **Session Management** — Persistent history, resume, and forking     | High     | ⏸️ Paused |
| 3 | **Repo Map Indexer** — Tree-sitter structural indexing (Aider style) | High     | ✅ DONE |
| 4 | Plugin system — load custom tools from `.agent/tools/`               | Medium   | ⏸️ Paused |

## 📝 Sprint 9 — Control Flow: Hooks System ✅ DONE

| # | Item                                                                 | Priority | Status |
|---|----------------------------------------------------------------------|----------|--------|
| 1 | **Hook Runner** — Secure executor for shell commands at lifecycles   | High     | ✅      |
| 2 | **Lifecycle Events** — PreToolUse, PostToolUse, PreBash, PostBash    | High     | ✅      |
| 3 | **State Passing** — Pass tool execution context via stdin to hooks   | High     | ✅      |
| 4 | **Execution Blocking** — Respect hook exit codes to block execution  | High     | ✅      |

## 📝 Sprint 10 — Undo/Redo Snapshots ✅ DONE

| # | Item                                                                 | Priority | Status |
|---|----------------------------------------------------------------------|----------|--------|
| 1 | **SnapshotManager** — Capture file state before destructive tools    | High     | ✅      |
| 2 | **Undo** — `/undo` reverts last turn's file changes                  | High     | ✅      |
| 3 | **Redo** — `/redo` re-applies undone file changes                    | High     | ✅      |
| 4 | **Adapter integration** — Snapshot capture wired into `adaptTool()`  | High     | ✅      |

## 📝 Sprint 11 — UI Tools & Collapsible Thinking ✅ DONE

| # | Item                                                                                    | Priority | Status |
|---|-----------------------------------------------------------------------------------------|----------|--------|
| 1 | **`diff_files` tool** — unified diff between two files or file vs content string        | Medium   | ✅      |
| 2 | **`edit_file` tool** — multi-hunk atomic edits; fail-fast; snapshot-integrated         | High     | ✅      |
| 3 | **Collapsible Thinking** — `onReasoning` callback, live `ThoughtBlock`, T key toggle   | High     | ✅      |

## 📝 Sprint 12 — UI Revamp: Pro Code Agent Style ✅ DONE

| # | Item                                                                                          | Priority | Status |
|---|-----------------------------------------------------------------------------------------------|----------|--------|
| 1 | **`theme.ts`** — Centralized color tokens and icon set                                       | High     | ✅      |
| 2 | **Compact header** — Replace 8-line ASCII art banner with single-line branded header          | High     | ✅      |
| 3 | **Bordered input** — Rounded border around input area; remove standalone separator            | High     | ✅      |
| 4 | **Tool status redesign** — `✔  tool_name   path` 2-column format; spinner on same line       | High     | ✅      |
| 5 | **Agent prefix** — `✦ Pistachio` red → `◆ pistachio` cyan; fix markdown colors               | High     | ✅      |
| 6 | **Bordered HITL dialog** — Yellow rounded box with tool name + action on separate lines       | Medium   | ✅      |
| 7 | **Bordered error display** — Red rounded box replacing plain text error lines                 | Medium   | ✅      |
| 8 | **ThoughtBlock palette** — Swap magenta → cyan                                               | Medium   | ✅      |
| 9 | **Remove `gradient-string` + `figlet` deps** — No longer needed after Banner rewrite         | Low      | ✅      |

## 📝 Sprint 13 — Advanced Memory & Compaction ✅ DONE

| # | Item                                                                 | Priority | Status |
|---|----------------------------------------------------------------------|----------|--------|
| 1 | **Auto-Compaction** — LLM summarizes history when context ≥ 90%      | High     | ✅      |
| 2 | **Manual Compaction** — `/compact` command                           | High     | ✅      |
| 3 | **Context indicator** — Bar + % shown when usage ≥ 70%              | Medium   | ✅      |

## 📝 Sprint 14 — MCP (Model Context Protocol) Integration ✅ DONE

| # | Item                                                                 | Priority | Status |
|---|----------------------------------------------------------------------|----------|--------|
| 1 | **MCP Client** — `stdio` transport, JSON-RPC 2.0, full handshake    | High     | ✅      |
| 2 | **Dynamic Tool Registration** — MCP tools → Pistachio `Tool[]`      | High     | ✅      |
| 3 | **Config Management** — `.mcp.json` auto-loaded at startup          | High     | ✅      |

## 📝 Sprint 15 — UI Richness: Tool Blocks, DiffViewer, StatusBar, TaskTracker, HITL ✅ DONE

| # | Item                                                                                          | Priority | Status |
|---|-----------------------------------------------------------------------------------------------|----------|--------|
| 1 | **`toolHelpers.ts`** — Extract `getArgSummary` + `getToolLabel` to shared module             | High     | ✅      |
| 2 | **`<StatusDot>`** — Colored `●` indicator for tool blocks and agent messages                 | High     | ✅      |
| 3 | **`<DiffViewer>`** — Unified diff renderer: line numbers, red/green bg, green left border    | High     | ✅      |
| 4 | **`<ToolCallBlock>`** — `● tool(arg) └ output` block; shows DiffViewer for diffs            | High     | ✅      |
| 5 | **`<TaskTracker>`** — Live ■/✓/✘ checklist of current-turn tools; ctrl+t toggle             | Medium   | ✅      |
| 6 | **`<StatusBar>`** — Sticky bar: model · provider · X% ctx · keyboard hints                  | High     | ✅      |
| 7 | **HITL enhancement** — 3-option picker (Yes/Yes all/No), arrow nav, session auto-approve     | Medium   | ✅      |
| 8 | **Tool output capture** — `wrapWithToolStatus` passes result to `onEnd`; shown in blocks     | High     | ✅      |
| 9 | **`modelName` prop** — Pass resolved model name from `cli.ts` → `App` → `StatusBar`         | Medium   | ✅      |

## 📝 Sprint 16 — Extension Layer: Custom Commands & Plugins

| # | Item                                                                 | Priority | Status |
|---|----------------------------------------------------------------------|----------|--------|
| 1 | **Custom Slash Commands** — Parse `.agent/commands/*.md` files       | High     |        |
| 2 | **Autocomplete Integration** — Expose commands in `/` menu           | High     |        |
| 3 | **Plugin Bundling** — Shareable directories of skills/hooks/commands | Medium   |        |

---

## 📋 Backlog — UI Revamp & New Tools

Detailed specifications for six planned improvements. Each section covers motivation, current state, implementation design, files touched, and test strategy.

---

### Backlog Item 1 — Section Coloring & Theme System

**Motivation**

The UI currently mixes hardcoded `chalk` calls across `App.tsx`, `Banner.tsx`, `SessionHeader.tsx`, and helpers. There is no consistent visual language: user prompts get `chalk.green.bold('')` (the icon is an empty string), assistant responses get `chalk.red.bold('✦ Pistachio')`, tool calls use `chalk.dim(...)` — but all other structural elements (separators, loaded-file indicators, timing lines, error boxes) use whatever was convenient at the time. Adding a theme means one change affects all renders.

**Current state**

- `chalk.*` calls are scattered across `App.tsx` (>15 distinct call sites), `Banner.tsx`, `SessionHeader.tsx`
- No `theme.ts` abstraction exists
- Colors are not user-configurable

**Design**

Create `src/ui/theme.ts` exporting a `Theme` interface and a `defaultTheme` object:

```typescript
// src/ui/theme.ts
export interface Theme {
  userLabel:    chalk.Chalk;   // "You" / separator header
  userText:     chalk.Chalk;   // user message body
  separator:    chalk.Chalk;   // ─── divider line
  assistantLabel: chalk.Chalk; // "✦ Pistachio" header
  assistantText:  chalk.Chalk; // assistant response body
  toolSuccess:  chalk.Chalk;   // ✓ tool completed
  toolRunning:  chalk.Chalk;   // ⠋ tool in progress
  toolError:    chalk.Chalk;   // ✗ tool failed
  thinkingLabel: chalk.Chalk;  // "Thinking..." prefix
  thinkingText:  chalk.Chalk;  // reasoning body (dimmed)
  errorLabel:   chalk.Chalk;   // ✗ error header
  errorText:    chalk.Chalk;   // error message body
  dimText:      chalk.Chalk;   // timestamps, hints, dim info
  loaded:       chalk.Chalk;   // "↳ loaded:" file indicator
}

export const defaultTheme: Theme = {
  userLabel:       chalk.green.bold,
  userText:        chalk.white,
  separator:       chalk.dim,
  assistantLabel:  chalk.red.bold,
  assistantText:   chalk.white,
  toolSuccess:     chalk.green,
  toolRunning:     chalk.yellow,
  toolError:       chalk.red,
  thinkingLabel:   chalk.magenta.dim,
  thinkingText:    chalk.magenta.dim,
  errorLabel:      chalk.red.bold,
  errorText:       chalk.red,
  dimText:         chalk.dim,
  loaded:          chalk.cyan.dim,
};
```

App.tsx imports `defaultTheme` and replaces all inline chalk calls. The theme is passed as a prop or imported as a singleton. Future sprints can add theme selection via `/settings`.

**Files touched**

| File | Change |
|------|--------|
| `src/ui/theme.ts` | NEW — Theme interface + defaultTheme |
| `src/ui/App.tsx` | Replace ~15 inline chalk calls with `theme.*` |
| `src/ui/Banner.tsx` | Replace chalk calls |
| `src/ui/SessionHeader.tsx` | Replace chalk calls |
| `src/ui/helpers.ts` | `formatErrorMessage` chalk → theme |

**Tests**

- Unit: `theme.ts` exports valid chalk instances for all keys
- Visual regression: snapshot tests of Static item rendering with theme applied

**Priority:** Medium — cosmetic but foundational for theming future

---

### Backlog Item 2 — Extended Thinking / Reasoning Display

**Motivation**

Claude 3.7+ and Gemini 2.0+ expose reasoning/thinking tokens that show the model's internal chain-of-thought. These are distinct from the final response. Currently, `AgentCoreV2.onThought` is called in `onStepFinish({ text })` — which fires for *intermediate step text* (text before a tool call within a multi-step turn), not for actual reasoning tokens. Extended thinking tokens are never surfaced.

**Current state**

- `agent.onThought?: (text: string) => void` exists in `AgentCoreV2`
- AI SDK v6 `streamText()` exposes `result.reasoningStream` (async iterable of reasoning text chunks) for providers that support it
- AI SDK v6 `generateText()` returns `result.reasoning` (full reasoning text) similarly
- App.tsx renders thought items as dimmed text in static items — but only for mid-step text, never reasoning

**Design**

**Agent changes (`src/core/agent.ts`):**

Add a second callback `onReasoning` and wire it to the AI SDK reasoning stream:

```typescript
export class AgentCoreV2 {
  public onThought?: (text: string) => void;
  public onReasoning?: (chunk: string) => void;  // NEW

  async *streamChat(userInput: string): AsyncIterable<string> {
    const result = streamText({ ... });

    // Concurrently consume reasoning stream
    (async () => {
      for await (const chunk of result.reasoningStream) {
        this.onReasoning?.(chunk);
      }
    })().catch(() => {});  // fire-and-forget, model may not support it

    for await (const chunk of result.textStream) {
      yield chunk;
    }
    // ...
  }
}
```

For `generateText()` (blocking mode): `result.reasoning` contains the full reasoning string. Fire `onReasoning(result.reasoning)` before returning `result.text`.

**App.tsx changes:**

Wire `agent.onReasoning` in a `useEffect`, accumulate reasoning chunks, display in a `<ThoughtBlock>` component:

```typescript
useEffect(() => {
  agent.onReasoning = (chunk: string) => {
    dispatch({ type: 'APPEND_REASONING', chunk });
  };
}, [agent]);
```

New action `APPEND_REASONING` + `reasoningText` in state — rendered live as a dim magenta streaming block above the main response.

**UI appearance:**

```
  ◆ Thinking  ▸ (3.2k tokens)                   ← collapsed header
                                                  ← or when expanded:
  ╭─ Thinking ──────────────────────────────────╮
  │ The user wants to refactor the auth module. │
  │ I should first read the existing code...    │
  ╰─────────────────────────────────────────────╯
```

**Files touched**

| File | Change |
|------|--------|
| `src/core/agent.ts` | Add `onReasoning` callback, wire `reasoningStream`/`result.reasoning` |
| `src/ui/App.tsx` | Wire `onReasoning`, new `APPEND_REASONING` action, render ThoughtBlock |
| `src/ui/ThoughtBlock.tsx` | NEW — collapsible reasoning display component |

**Tests**

- Unit: `onReasoning` is called when AI SDK yields reasoning chunks (mock model)
- Unit: reasoning does not appear in final `getMessages()` (not part of conversation history)

**Priority:** High — key differentiator vs standard chat UIs

---

### Backlog Item 3 — Collapsible Thinking Sections

**Motivation**

Extended reasoning from Claude 3.7 can be thousands of tokens long. Showing it all inline makes the terminal output unreadably verbose. The thinking section should be collapsed by default (showing only a summary header) and expand on user interaction. This requires thought items to live outside the immutable `<Static>` list.

**Current state**

- Thought items are added to `staticItems` via `setStaticItems` — `<Static>` in Ink renders items exactly once and never re-renders them, so collapsed/expanded toggle is impossible for items in `<Static>`
- There is no `isExpanded` state per thought

**Design**

**Separate thoughts from static items:**

Thoughts must be stored in a separate mutable state array, rendered in the *live* area (outside `<Static>`), so they can toggle:

```typescript
interface ThoughtItem {
  id: string;
  text: string;
  tokenCount?: number;
  isExpanded: boolean;
}

// In AppState:
thoughts: ThoughtItem[];
```

New actions: `ADD_THOUGHT`, `TOGGLE_THOUGHT`

**Rendering:**

```tsx
{/* Live thought blocks — sit above the spinner, below static items */}
{state.thoughts.map((t) => (
  <ThoughtBlock
    key={t.id}
    text={t.text}
    tokenCount={t.tokenCount}
    isExpanded={t.isExpanded}
    onToggle={() => dispatch({ type: 'TOGGLE_THOUGHT', id: t.id })}
  />
))}
```

**ThoughtBlock component:**

```tsx
// Collapsed:   ◆ Thinking  ▸  (1.2k tokens)  [press T to expand]
// Expanded:
//   ╭─ Thinking ─────────────────────╮
//   │ ... full reasoning text ...    │
//   ╰────────────────────────────────╯
```

Toggle key: `T` (or `Ctrl+T`) via `useInput` — only active when there are thoughts in the current turn.

**Persistence:** When a new turn starts, thoughts from the previous turn are pushed into `staticItems` in their final collapsed/expanded state (frozen), clearing `state.thoughts` for the new turn.

**Files touched**

| File | Change |
|------|--------|
| `src/ui/App.tsx` | New `thoughts` state, `ADD_THOUGHT`/`TOGGLE_THOUGHT` actions, `T` key handler, freeze-to-static on new turn |
| `src/ui/ThoughtBlock.tsx` | NEW — collapsed/expanded rendering with Box borders |

**Tests**

- Unit: `TOGGLE_THOUGHT` flips `isExpanded`
- Unit: thoughts freeze to staticItems on `START_RUN`
- Component: ThoughtBlock renders correct collapsed/expanded markup

**Priority:** Medium — depends on Backlog Item 2 (thinking display) being done first

---

### Backlog Item 4 — Always-Stream (Streaming in Blocking Mode)

**Motivation**

When `LLM_RESPONSE=blocking`, the app calls `agent.chat()` which uses `generateText()`. The user sees nothing until the full response arrives — no progress indicator, no partial text, just a spinner. For long responses (with tool use, multi-step reasoning), this means 10–30 seconds of silence. Streaming always shows progress.

The `blocking` mode was originally intended to ensure full markdown rendering (so the terminal doesn't show raw markdown fragments mid-stream). But that can be solved without sacrificing streaming: always stream chunks live, then re-render the full response as formatted markdown when the stream ends.

**Current state**

```typescript
// App.tsx
const isStreaming = process.env.LLM_RESPONSE !== 'blocking';

if (isStreaming) {
  const stream = agent.streamChat(expandedInput);
  for await (const chunk of stream) { ... }
} else {
  fullResponse = await agent.chat(expandedInput);
}

// Static item rendering:
const renderedContent = isStreaming ? fullResponse : renderMarkdown(fullResponse);
```

**Design**

Remove the `isStreaming` / `agent.chat()` branch entirely. Always use `agent.streamChat()`. Introduce a `RENDER_MODE` concept instead:

- `LLM_RESPONSE=blocking` → after stream completes, replace the live streamed chunks with a fully markdown-rendered static item
- `LLM_RESPONSE=streaming` (default) → keep raw streamed text as-is

```typescript
// New behavior — always stream:
const stream = agent.streamChat(expandedInput);
for await (const chunk of stream) {
  fullResponse += chunk;
  dispatch({ type: 'STREAM_CHUNK', chunk });
}

// On finish: render markdown if blocking mode was set
const renderMarkdown = process.env.LLM_RESPONSE === 'blocking';
const renderedContent = renderMarkdown ? renderMarkdown(fullResponse) : fullResponse;
setStaticItems((prev) => [...prev, { type: 'assistant', content: renderedContent }]);
```

This means:
- **Both modes** show live streaming chunks in the terminal
- **Blocking mode** replaces those chunks with a clean markdown-rendered version when done
- The live chunk display is cleared when `FINISH_RUN` dispatches (chunks are in transient state)

`agent.chat()` remains in `AgentCoreV2` for programmatic use and tests, but App.tsx no longer calls it.

**Files touched**

| File | Change |
|------|--------|
| `src/ui/App.tsx` | Remove `isStreaming` conditional, always call `streamChat()`, post-render markdown on finish if blocking mode |
| `src/core/agent.ts` | No change needed |

**Tests**

- E2E: In blocking mode, streaming chunks appear before final response (mock model with delayed chunks)
- E2E: Final static item in blocking mode contains rendered markdown
- E2E: Final static item in streaming mode contains raw text

**Priority:** High — simple change, high UX impact

---

### Backlog Item 5 — `diff_files` Tool

**Motivation**

The agent currently has no way to compare file versions. It must `read_file` both paths, mentally compute the diff, and describe changes in prose. A `diff_files` tool lets the agent:

- Show the user exactly what changed between two versions of a file
- Compare its proposed edit (as a string) against the current file before applying
- Verify that a `patch_file` was applied correctly

**Design**

```typescript
// src/tools/file-system.ts
export class DiffFilesTool implements Tool {
  name = 'diff_files';
  description =
    'Produce a unified diff between two files or between a file and provided content. ' +
    'Use before applying edits to preview changes, or to compare two file versions.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      path_a: { type: 'string', description: 'First file path (required).' },
      path_b: { type: 'string', description: 'Second file path. Mutually exclusive with content_b.' },
      content_b: { type: 'string', description: 'Content to diff against path_a. Mutually exclusive with path_b.' },
      context_lines: { type: 'number', description: 'Lines of context around each change (default: 3).' },
    },
    required: ['path_a'],
  };

  async execute({ path_a, path_b, content_b, context_lines = 3 }: {
    path_a: string; path_b?: string; content_b?: string; context_lines?: number;
  }): Promise<string> {
    const validatedA = validatePath(path_a);
    const textA = await fs.readFile(validatedA, 'utf-8');
    const textB = path_b
      ? await fs.readFile(validatePath(path_b), 'utf-8')
      : content_b ?? '';

    // Use 'diff' npm package or built-in structuredPatch
    const { createPatch } = await import('diff');
    const patch = createPatch(path_a, textA, textB, '', '', { context: context_lines });
    return patch || '(no differences)';
  }
}
```

**New dependency:** `diff` npm package (lightweight, zero deps, MIT). Already widely used in the Node ecosystem.

**HITL / Snapshot:** `isSafe = true` — read-only, no HITL, no snapshot needed.

**CLI registration** (`src/cli.ts`): add `new DiffFilesTool()` to `allTools[]`.

**Files touched**

| File | Change |
|------|--------|
| `src/tools/file-system.ts` | Add `DiffFilesTool` class |
| `src/cli.ts` | Register `DiffFilesTool` in `allTools` |
| `src/tools/__tests__/file-system.test.ts` | Add tests: diff two files, diff file vs content, identical files |

**Tests (~4)**

1. `diff_files` with two different files → unified diff output
2. `diff_files` with identical files → `(no differences)`
3. `diff_files` with `content_b` string → inline content comparison
4. `diff_files` with path outside workspace → throws access denied

**Priority:** Medium — useful quality-of-life for the agent's edit workflow

---

### Backlog Item 6 — `edit_file` Tool (Multi-Hunk Surgical Editing)

**Motivation**

The existing `patch_file` tool applies a single `old_content → new_content` replacement per call. When the agent needs to make multiple changes to the same file (e.g., rename a variable in 3 places, add an import and modify a function body), it must call `patch_file` N times — N HITL prompts, N snapshot captures, N round-trips. This is wasteful and disruptive.

`edit_file` accepts an array of edits applied in a single atomic operation.

**Design**

```typescript
// src/tools/file-system.ts
export class EditFileTool implements Tool {
  name = 'edit_file';
  description =
    'Apply multiple targeted string replacements to a file in one atomic operation. ' +
    'Each edit replaces an exact old_string with new_string. ' +
    'Edits are applied in order — later edits see the result of earlier ones. ' +
    'Fails with a clear error if any old_string is not found (no partial application).';
  isSafe = false;
  confirmMessage = (args: any) =>
    `Apply ${args.edits?.length ?? 0} edit(s) to ${args.path}?`;

  parameters = {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Path to the file to edit.' },
      edits: {
        type: 'array',
        description: 'Ordered list of find/replace operations.',
        items: {
          type: 'object',
          properties: {
            old_string: { type: 'string', description: 'Exact text to find (must be unique in file).' },
            new_string: { type: 'string', description: 'Text to replace it with.' },
          },
          required: ['old_string', 'new_string'],
        },
      },
    },
    required: ['path', 'edits'],
  };

  async execute({ path: filePath, edits }: {
    path: string;
    edits: Array<{ old_string: string; new_string: string }>;
  }): Promise<string> {
    const validatedPath = validatePath(filePath);
    let content = await fs.readFile(validatedPath, 'utf-8');

    for (let i = 0; i < edits.length; i++) {
      const { old_string, new_string } = edits[i];
      if (!content.includes(old_string)) {
        throw new Error(
          `Edit ${i + 1}/${edits.length}: old_string not found in ${filePath}.\n` +
          `Expected:\n${old_string.slice(0, 200)}`
        );
      }
      content = content.replace(old_string, new_string);
    }

    await fs.mkdir(path.dirname(validatedPath), { recursive: true });
    await fs.writeFile(validatedPath, content, 'utf-8');
    return `Applied ${edits.length} edit(s) to ${filePath}`;
  }
}
```

**Key design decisions:**

- **Fail-fast, no partial application**: if edit 3 of 5 fails, nothing is written. The file stays unchanged.
- **Sequential application**: edits see the cumulative result of prior edits — allows "rename X then use renamed X" in one call.
- **Unique match required**: if `old_string` appears more than once, use `replace()` (replaces first occurrence). The LLM is expected to provide enough context to make matches unique.
- **Snapshot integration**: `edit_file` is added to `SNAPSHOT_TOOLS` in `ai-sdk-adapter.ts` so undo/redo works.

**Files touched**

| File | Change |
|------|--------|
| `src/tools/file-system.ts` | Add `EditFileTool` class |
| `src/tools/ai-sdk-adapter.ts` | Add `'edit_file'` to `SNAPSHOT_TOOLS` set |
| `src/cli.ts` | Register `EditFileTool` in `allTools` |
| `src/tools/__tests__/file-system.test.ts` | Tests: single edit, multi-edit, fail-fast on missing old_string, no partial write |

**Tests (~6)**

1. Single edit applies correctly
2. Multiple edits applied in order (later edit sees result of earlier)
3. Fails fast if any `old_string` not found — file unchanged
4. Error message identifies which edit (1-indexed) failed
5. Path outside workspace → access denied
6. All edits applied atomically (file not written until all pass)

**Priority:** High — directly reduces HITL friction for multi-location edits; the most impactful new tool
