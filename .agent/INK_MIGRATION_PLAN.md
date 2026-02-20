# Ink Migration Plan — React for CLI

> **Status:** Draft — pending review
> **Author:** Agent (Claude Sonnet 4.6)
> **Date:** 2026-02-20
> **Pistachio version at time of writing:** 0.1.5

---

## 1. Context & Motivation

Pistachio's `src/cli.ts` (1305 lines) manages all terminal rendering with raw `process.stdout.write`, manual ANSI cursor
control (`readline.moveCursor/cursorTo/clearLine`), `ora` spinners, `chalk`, `inquirer`, and a custom `LineEditor`
class. This monolith is fragile — every UI change requires understanding ANSI escape sequences, cursor row tracking (
`prevCursorRow`, `drawnRows`), and raw mode lifecycle.

**Ink** (React for CLI) replaces all of this with declarative React components. The terminal becomes a render target
like the DOM. Layout, redraws, cursor management, and input handling are all handled by Ink's reconciler + Yoga flexbox
engine.

**Used in production by:** Claude Code (Anthropic), Gemini CLI (Google), GitHub Copilot CLI, Cloudflare Wrangler,
Prisma, Gatsby, Linear, Shopify CLI. 35k+ GitHub stars, 20M+ npm downloads/month.

This migration replaces the **rendering layer only**. The agent core (`AgentCoreV2`), tools, AI SDK adapter, config,
context manager, and all business logic remain untouched.

---

## 2. Dependencies

### Install

```
npm install ink@^6.6.0 react@^19.0.0 @inkjs/ui
npm install -D @types/react@^19.0.0 ink-testing-library
```

`@inkjs/ui` provides: `TextInput`, `Select`, `ConfirmInput`, `Spinner`, `PasswordInput`, `Alert`, `StatusMessage`

### tsconfig.json change

```json
{
  "compilerOptions": {
    "jsx": "react-jsx"
  }
}
```

### Eventually remove

- `ora` — replaced by `@inkjs/ui Spinner`
- `inquirer` — replaced by `@inkjs/ui Select`, `TextInput`, `PasswordInput`, `ConfirmInput`

---

## 3. Component Architecture

```
src/
├── cli.ts                          # Entry: parse args, render(<App />)
├── ui/
│   ├── App.tsx                     # Root component, state machine, phase routing
│   ├── Banner.tsx                  # Figlet + gradient banner
│   ├── SessionHeader.tsx           # Workspace, provider, env info
│   ├── ChatHistory.tsx             # <Static> list of past messages
│   ├── MessageBubble.tsx           # Single user/assistant message
│   ├── StreamingResponse.tsx       # Live-updating response with spinner
│   ├── InputPrompt.tsx             # Text input with slash-command menu
│   ├── SlashMenu.tsx               # Command picker overlay below input
│   ├── HitlConfirm.tsx            # y/N single-keypress confirmation
│   ├── ToolStatus.tsx              # Per-tool spinner/tick/cross line
│   ├── ErrorDisplay.tsx            # Auth vs general error display
│   ├── Onboarding.tsx              # First-run wizard (provider + API key)
│   ├── SettingsMenu.tsx            # /settings interactive menu
│   ├── ResumePicker.tsx            # /resume session selector
│   ├── HelpMenu.tsx                # /help command list
│   ├── HistoryView.tsx             # /history last-10 display
│   ├── helpers.ts                  # Pure functions: expandMentions, isAuthError, fetchUrl
│   └── hooks/
│       ├── useAgent.ts             # Agent chat/stream lifecycle
│       ├── useSpinner.ts           # Spinner state + SpinnerFns bridge for adapter
│       └── useInputHistory.ts      # Input history navigation (100 max)
├── core/                           # ALL UNCHANGED
│   ├── agent.ts                    # AgentCoreV2
│   ├── line-editor.ts              # KEEP — reused by InputPrompt
│   ├── slash-commands.ts           # KEEP — pure filter logic, reused by SlashMenu
│   ├── token-manager.ts
│   ├── context-manager.ts
│   ├── prompt-builder.ts
│   ├── config.ts
│   └── logger.ts
├── tools/                          # ALL UNCHANGED
├── providers/                      # ALL UNCHANGED
└── types/                          # ALL UNCHANGED
```

---

## 4. State Management

Single `useReducer` in `App.tsx` managing the app state machine:

```typescript
type AppPhase =
  | { type: 'onboarding' }
  | { type: 'idle' }
  | { type: 'running'; startTime: number; chunks: string[]; cancelled: boolean }
  | { type: 'hitl'; toolName: string; message: string; resolve: (ok: boolean) => void }
  | { type: 'settings' }
  | { type: 'resume' }
  | { type: 'help' }
  | { type: 'history' }
  | { type: 'error'; error: string; isAuth: boolean };

interface AppState {
  phase: AppPhase;
  history: HistoryEntry[];       // conversation turns (user/assistant)
  toolStatuses: ToolStatus[];    // per-tool spinner/tick/cross
  inputHistory: string[];        // 100-max input history
  spinnerText: string | null;    // null = spinner hidden
}
```

### SpinnerFns Bridge (React ↔ AI SDK Adapter)

The `ai-sdk-adapter.ts` `SpinnerFns` interface is created once at startup and captured by `adaptTools()`. To communicate
with React state without stale closures, use a **ref-based bridge**:

```typescript
// In useSpinner.ts hook:
const [spinnerText, setSpinnerText] = useState<string | null>(null);
const spinnerRef = useRef({ stop: () => setSpinnerText(null), start: setSpinnerText });

// Returned to cli.ts for adaptTools():
const spinnerFns: SpinnerFns = {
  stop: () => spinnerRef.current.stop(),
  start: (text) => spinnerRef.current.start(text),
};
```

---

## 5. Component Mapping

| Current (cli.ts)                         | Ink Component           | Notes                                                           |
|------------------------------------------|-------------------------|-----------------------------------------------------------------|
| `printBanner()` — figlet + gradient      | `<Banner />`            | `<Static>` item, renders once. Keep figlet + gradient-string    |
| Session header lines                     | `<SessionHeader />`     | `<Static>` item after banner                                    |
| `collectInput()` — 300 lines of raw mode | `<InputPrompt />`       | `useInput` hook + `LineEditor` buffer for full keyboard support |
| Slash-command menu rendering             | `<SlashMenu />`         | Conditional below input. Reuses `slash-commands.ts` logic       |
| `GlobalSpinner` class + ora              | `@inkjs/ui Spinner`     | State-driven: render when `spinnerText !== null`                |
| Per-tool ora spinners                    | `<ToolStatus />`        | Append to `toolStatuses[]`, render in `<Static>`                |
| "✦ Pistachio" header + streaming chunks  | `<StreamingResponse />` | State updates from `streamChat()`                               |
| `renderMarkdown()` — marked              | `<MessageBubble />`     | `marked()` + `marked-terminal` output in `<Text>`               |
| `displayError()`                         | `<ErrorDisplay />`      | Conditional based on phase                                      |
| `hitlConfirm()` — raw y/N                | `<HitlConfirm />`       | `useInput` for single keypress, resolves promise via callback   |
| `runOnboarding()` — inquirer             | `<Onboarding />`        | `@inkjs/ui Select` + `TextInput` + `PasswordInput`              |
| `runSettings()` — inquirer               | `<SettingsMenu />`      | `@inkjs/ui Select` + `TextInput`                                |
| `/resume` — inquirer list                | `<ResumePicker />`      | `@inkjs/ui Select` with session list                            |
| `/help` output                           | `<HelpMenu />`          | `Box` + `Text` layout                                           |
| `/history` output                        | `<HistoryView />`       | `Box` + `Text` layout                                           |
| `expandMentions()`                       | `src/ui/helpers.ts`     | Pure async function, no UI                                      |
| `isAuthError()` / error helpers          | `src/ui/helpers.ts`     | Pure functions, no UI                                           |

---

## 6. Phases

### Phase 1: Scaffold + Banner + Session Header (Sprint 1)

**Goal**: Get Ink rendering. Replace the static top of the screen.

**Steps:**

1. Install `ink@^6.6.0`, `react@^19.0.0`, `@types/react@^19.0.0`, `@inkjs/ui`
2. Add `"jsx": "react-jsx"` to `tsconfig.json`
3. Create `src/ui/App.tsx` — minimal root component with phase state machine
4. Create `src/ui/Banner.tsx` — reuse figlet + gradient-string code
5. Create `src/ui/SessionHeader.tsx` — workspace, provider, env lines
6. Create `src/ui/helpers.ts` — move pure functions (`expandMentions`, `isAuthError`, `displayError`, `fetchUrl`)
7. Modify `src/cli.ts`:
    - Keep: commander setup, config, dotenv, version constant, ENV_KEY_MAP, PROVIDERS
    - Replace: `startChat()` body → instantiate agent + tools, pass as props, `render(<App />)`
    - Delete: `printBanner()`, session header console.log calls

**Files created**: `src/ui/App.tsx`, `src/ui/Banner.tsx`, `src/ui/SessionHeader.tsx`, `src/ui/helpers.ts`
**Files modified**: `src/cli.ts`, `tsconfig.json`, `package.json`

**Regression gate**: Banner + session header render identically. Build + tests pass.

---

### Phase 2: Chat History + Streaming Response (Sprint 2)

**Goal**: Replace the core chat output rendering.

**Steps:**

1. Create `src/ui/ChatHistory.tsx` — Ink `<Static>` for completed messages
2. Create `src/ui/MessageBubble.tsx` — single user/assistant message (marked for markdown)
3. Create `src/ui/StreamingResponse.tsx` — "✦ Pistachio" header + live text + timing
4. Create `src/ui/ToolStatus.tsx` — per-tool tick/cross lines (in `<Static>`)
5. Create `src/ui/hooks/useAgent.ts` — wraps `agent.chat()`/`agent.streamChat()` with React state
6. Create `src/ui/hooks/useSpinner.ts` — spinner state + `SpinnerFns` ref-based bridge
7. Wire streaming: `useAgent` calls `streamChat()`, pushes chunks to state
8. Wire blocking: `useAgent` calls `chat()`, sets completed response
9. Wire tool status: adapter pushes tool results via callback → `toolStatuses` state

**Files created**: `src/ui/ChatHistory.tsx`, `src/ui/MessageBubble.tsx`, `src/ui/StreamingResponse.tsx`,
`src/ui/ToolStatus.tsx`, `src/ui/hooks/useAgent.ts`, `src/ui/hooks/useSpinner.ts`

**Regression gate**: Multi-turn conversation renders correctly. Streaming chunks visible. Tool tick/cross visible.
Build + tests pass.

---

### Phase 3: Input Prompt + Slash Menu + HITL (Sprint 3)

**Goal**: Replace `collectInput()` (~300 lines) and HITL with Ink components.

**Steps:**

1. Create `src/ui/InputPrompt.tsx`:
    - `useInput` hook for keypress handling
    - Reuses `LineEditor` from `src/core/line-editor.ts` as buffer
    - Renders prompt (`❯`), text, cursor position via Ink `<Text>`
    - Shift+Enter multi-line, all keyboard shortcuts (Ctrl+U/K/W/A/E, Alt+arrows)
    - Calls `onSubmit(text)` prop when Enter pressed
2. Create `src/ui/hooks/useInputHistory.ts` — up/down history nav (100 max)
3. Create `src/ui/SlashMenu.tsx`:
    - Conditional render below `InputPrompt`
    - Reuses `filterSlashCommands()` and `shouldShowSlashMenu()` from `src/core/slash-commands.ts`
    - Arrow navigation, Enter/Tab select, Esc dismiss
4. Create `src/ui/HitlConfirm.tsx`:
    - Yellow warning + `[y/N]`
    - `useInput` for single keypress → calls `onConfirm(boolean)` prop
5. Delete `collectInput()`, `redraw()`, `onKeypress()` from cli.ts

**Files created**: `src/ui/InputPrompt.tsx`, `src/ui/SlashMenu.tsx`, `src/ui/HitlConfirm.tsx`,
`src/ui/hooks/useInputHistory.ts`
**Pure modules kept unchanged**: `src/core/line-editor.ts`, `src/core/slash-commands.ts`

**Regression gate**: Input, history, slash menu, HITL all work. Build + tests pass.

---

### Phase 4: Interactive Views + Error Display (Sprint 4)

**Goal**: Replace inquirer flows and remaining UI. Remove `inquirer` dependency.

**Steps:**

1. Create `src/ui/Onboarding.tsx` — `@inkjs/ui Select` for provider + `TextInput`/`PasswordInput` for key
2. Create `src/ui/SettingsMenu.tsx` — `Select` for field choice + input per field
3. Create `src/ui/ResumePicker.tsx` — `Select` with session file list
4. Create `src/ui/HelpMenu.tsx` — `Box` + `Text` command listing
5. Create `src/ui/HistoryView.tsx` — last 10 turns with timestamps
6. Create `src/ui/ErrorDisplay.tsx` — auth vs general, with fix hints
7. Wire phase transitions in `App.tsx`: idle ↔ settings, idle ↔ resume, idle ↔ help, etc.
8. Remove `inquirer` dependency from `package.json`

**Files created**: `src/ui/Onboarding.tsx`, `src/ui/SettingsMenu.tsx`, `src/ui/ResumePicker.tsx`, `src/ui/HelpMenu.tsx`,
`src/ui/HistoryView.tsx`, `src/ui/ErrorDisplay.tsx`
**Dependency removed**: `inquirer`

**Regression gate**: Onboarding, settings, resume, help, history all work. Build + tests pass.

---

### Phase 5: Cleanup + Polish + Tests (Sprint 5)

**Goal**: Remove all dead code, add component tests, update docs.

**Steps:**

1. Delete dead code from `src/cli.ts`:
    - `GlobalSpinner` class
    - `collectInput()` (~300 lines), `redraw()`, `onKeypress()`
    - `hitlConfirm()`, `runOnboarding()`, `runSettings()`
    - `printBanner()`, `getSeparator()`, `renderMarkdown()`
    - All manual `readline.moveCursor/cursorTo/clearLine`
    - Raw mode lifecycle management (`process.stdin.setRawMode`)
2. Evaluate `src/core/line-editor.ts`:
    - Keep if `InputPrompt.tsx` uses it as buffer
    - Delete (+ its tests) if `@inkjs/ui TextInput` fully replaces it
3. Remove unused deps: `ora`, `inquirer`
4. Add `ink-testing-library` dev dep + Vitest tests for key components
5. Update `.agent/` docs: FEATURES.md, ARCHITECTURE.md, CHANGE_LOG.md
6. Bump version to `0.1.6`

**Dependencies removed**: `ora`, `inquirer`
**Dependencies added**: `ink-testing-library` (dev)

**Regression gate**: Full test suite green. Manual smoke test all features. Build clean.

---

## 7. What Does NOT Change

| Module                            | Why                                                       |
|-----------------------------------|-----------------------------------------------------------|
| `src/core/agent.ts` (AgentCoreV2) | Business logic, no UI                                     |
| `src/core/token-manager.ts`       | Business logic                                            |
| `src/core/context-manager.ts`     | Business logic                                            |
| `src/core/prompt-builder.ts`      | Business logic                                            |
| `src/core/config.ts`              | Data layer                                                |
| `src/core/logger.ts`              | Data layer                                                |
| `src/core/slash-commands.ts`      | Pure logic, reused by `SlashMenu.tsx`                     |
| `src/core/line-editor.ts`         | Pure buffer, reused by `InputPrompt.tsx`                  |
| `src/tools/*`                     | Business logic + AI SDK adapter                           |
| `src/tools/ai-sdk-adapter.ts`     | `SpinnerFns` interface stays — bridged from React via ref |
| `src/providers/*`                 | AI SDK provider layer                                     |
| `src/types/*`                     | Type definitions                                          |

---

## 8. Key Design Decisions

1. **`<Static>` for chat history**: Completed messages go into Ink's `<Static>` list — they never re-render, giving
   excellent performance for long conversations.

2. **LineEditor reuse**: Keep `LineEditor` as the buffer for `InputPrompt`. It's a battle-tested pure class that handles
   all cursor operations (word-jump, Ctrl+U/K, multi-line). `@inkjs/ui TextInput` is single-line only — it can't handle
   our Shift+Enter multi-line or advanced shortcuts.

3. **SpinnerFns ref bridge**: Use `useRef` so the AI SDK adapter (created once at startup) can communicate with React
   state without stale closures.

4. **HITL as phase transition**: When an unsafe tool fires, `AppPhase` transitions to `hitl`, renders `<HitlConfirm />`,
   resolves the promise on keypress, then returns to `running`.

5. **chalk still works inside Ink**: `<Text>{chalk.red.bold('✦ Pistachio')}</Text>` renders correctly. No need to
   convert all chalk calls to JSX props. Migration can be gradual.

6. **marked stays**: `marked` + `marked-terminal` output is ANSI-styled text, which Ink renders fine inside `<Text>`.

7. **No Context needed**: Single `useReducer` + props drilling is sufficient for this component tree depth. No React
   Context or state library needed.

---

## 9. Verification Checklist

After each phase, verify:

1. `node_modules/.bin/tsc` — clean compile
2. `npx vitest run src` — all tests pass
3. Manual smoke tests:
    - [ ] Banner + session header display correctly
    - [ ] Type a message → get streaming response with "✦ Pistachio" header
    - [ ] Blocking mode (`LLM_RESPONSE=blocking`) renders markdown
    - [ ] Tool execution shows per-tool tick/cross spinners
    - [ ] HITL confirmation works (deny write_file → see cancellation)
    - [ ] Slash-command menu appears on `/`, filters, navigates, selects
    - [ ] `/export` → `/resume` round-trip preserves history
    - [ ] `/settings` changes model/provider
    - [ ] `/history` shows last 10 turns
    - [ ] `/help` shows command list
    - [ ] Ctrl+C: idle → exit; running → 1× hint, 2× cancel
    - [ ] Shift+Enter multi-line input
    - [ ] Up/down input history navigation
    - [ ] `@file` and `@url` mention expansion
    - [ ] "Worked for Xs" timing footer
    - [ ] Non-TTY: `echo "hello" | pistachio chat`
