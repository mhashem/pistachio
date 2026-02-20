# Pistachio — Bug Registry

Canonical list of all bugs found, their root cause, and how they were resolved.
Ordered from most recent to oldest.

---

## BUG-013 · `write_file` fails with ENOENT for nested directories

**Date:** 2026-02-20
**Severity:** Medium — friction for LLM when scaffolding
**Reported via:** User feedback (CLI error log)
**Fixed in:** v0.1.6

**Symptoms**
When the LLM tried to write a file to a nested path (e.g., `src/pages/Home.tsx`) where the parent directory (
`src/pages`) didn't exist yet, `fs.writeFile` threw `ENOENT`. The agent had to manually call `create_directory` first,
leading to unnecessary tool-call round-trips or total failure.

**Root Cause**
`WriteFileTool` called `fs.writeFile` directly without ensuring the parent directory structure existed.

**Fix**
Added `await fs.mkdir(path.dirname(validatedPath), {recursive: true});` to `WriteFileTool` and `PatchFileTool`. They now
behave like `mkdir -p` followed by the write, matching the behavior of modern AI code agents. Updated unit tests to
verify `fs.mkdir` call on nested paths.

---

## BUG-008 · Infinite tool-call hang on `.agent/logs/debug.log`

**Date:** 2026-02-19
**Severity:** Critical — process hangs indefinitely
**Reported via:** Live session log
**Fixed in:** v0.2.8

**Symptoms**

- CLI shows "Thinking..." spinner and never returns a response.
- Debug log fills with repeated entries:
  ```
  {"message":"Executing tool: read_file",...}
  {"message":"Tool calls received: [{\"name\":\"read_file\",\"arguments\":{\"path\":\".agent/logs/debug.log\"}}]",...}
  ```

**Root Cause**
The LLM decided to inspect the debug log to understand the project. Every `read_file` call is itself recorded by
Winston — making the file larger. The LLM received a longer file, decided it needed to re-read it, and the loop
continued until the process hung or ran out of memory.

**Fix**

- **`src/tools/file-system.ts`** — Added `BLOCKED_RELATIVE_PATHS = ['.agent/logs']` to `validatePath()`. Any attempt to
  read, write, or list `.agent/logs/` now throws `Access denied: internal agent directory`.
- **`src/core/agent.ts`** — Added `MAX_TOOL_ITERATIONS = 10` guard in both `chat()` and `streamChat()`. The tool-call
  while-loop breaks and logs an error if exceeded, regardless of what caused the loop.

---

## BUG-007 · `ERR_USE_AFTER_CLOSE: readline was closed` during HITL

**Date:** 2026-02-19
**Severity:** Critical — crashes the session
**Reported via:** Live session log / fatal startup error
**Fixed in:** v0.2.8

**Symptoms**

```
Fatal startup error: readline was closed
Error [ERR_USE_AFTER_CLOSE]: readline was closed
    at Interface.resume (node:internal/readline/interface:579:13)
    at Interface.prompt (...)
    at promptForInput (dist/cli.js:...)
```

- Occurred after a tool-call HITL confirmation prompt was shown.
- Session crashed; user had to restart.

**Root Cause**
The HITL confirmation used:

```typescript
rl.pause();
const { confirmed } = await inquirer.prompt([{ type: 'confirm', ... }]);
rl.resume(); // ← throws ERR_USE_AFTER_CLOSE
```

`inquirer` (v13) creates its own readline interface on the same `process.stdin`. When inquirer completes, Node.js can
emit `close` on our persistent `rl` instance. The subsequent `rl.resume()` / `rl.prompt()` call then throws because the
interface is already closed.

**Fix**
Replaced the `inquirer.prompt` HITL with a direct `rl.once('line', …)` question on the existing readline interface:

```typescript
const hitlConfirm = (toolName, message) => {
  globalSpinner.stop();
  process.stdout.write(`\n  ⚠  ${message}  [y/N] `);
  return new Promise<boolean>((resolve) => {
    rl.once('line', (line) => resolve(line.trim().toLowerCase() === 'y'));
    rl.resume();
  });
};
```

Zero inquirer involvement in the hot path — no two-readline stdin conflict possible.

---

## BUG-006 · OpenAI 400: `tool` messages must follow `tool_calls`

**Date:** 2026-02-19
**Severity:** High — tool use broken for all OpenAI models
**Reported via:**
`400 Invalid parameter: messages with role 'tool' must be a response to a preceding message with 'tool_calls'`
**Fixed in:** v0.2.7

**Symptoms**

- Any prompt that triggers tool use with an OpenAI provider returns a 400 error.
- Agent cannot read files, run commands, or use any tool when using OpenAI.

**Root Cause**
`AgentCore` executed tools and pushed `tool` result messages to history, but never stored the preceding
`assistant(tool_calls)` message. OpenAI requires the strict sequence:

```
user → assistant(tool_calls) → tool → tool → assistant(final)
```

but the history contained only:

```
user → tool → tool → assistant(final)
```

A secondary bug in `TokenManager.pruneMessages` could also split an `assistant(tool_calls)` message from its `tool`
children under memory pressure, recreating the error on subsequent turns.

**Fix**

- **`src/types/provider.ts`** — Added `tool_calls?: ToolCall[]` to the `Message` interface.
- **`src/core/agent.ts`** — In both `chat()` and `streamChat()`, push `{role:'assistant', content, tool_calls}` to
  history **before** executing tools.
- **`src/providers/openai.ts`** — `formatMessage()` now serialises assistant tool_call messages to OpenAI wire format (
  `content: null`, `tool_calls: [{id, type:'function', function:{name, arguments}}]`).
- **`src/providers/gemini.ts`** — `mapMessageToContent()` now maps assistant tool_call messages to
  `{role:'model', parts:[{functionCall:{name,args}}]}` instead of falling through to an empty text part.
- **`src/core/token-manager.ts`** — `pruneMessages()` rewritten with atomic group pruning:
  `assistant(tool_calls) + following tool messages` are treated as one indivisible unit and dropped together or kept
  together.

---

## BUG-005 · Winston JSON timestamp noise printed to terminal

**Date:** 2026-02-19
**Severity:** Medium — visual noise, not a crash
**Reported via:** Screenshot showing `{"timestamp":"2026-02-19T05:34:40.328Z"}` inline with output
**Fixed in:** v0.2.5

**Symptoms**
Every `logger.info()` / `logger.debug()` call printed a line like:

```
info: Starting Pistachio session {"timestamp":"2026-02-19T05:34:40.328Z"}
```

directly to the terminal, interleaved with normal CLI output.

**Root Cause**
The logger had a console transport using `winston.format.simple()`. The logger-level format (
`winston.format.combine(timestamp(), json())`) attached a `timestamp` key to every log record. `simple()` appended all
extra metadata fields as a trailing JSON object, so the timestamp appeared in every terminal log line.

**Fix**
Removed the console transport entirely from `src/core/logger.ts`. The logger now writes exclusively to
`.agent/logs/debug.log`. All terminal output is the CLI's responsibility (chalk / ora / process.stdout.write).

---

## BUG-004 · Concurrent `ora` spinners garble the terminal

**Date:** 2026-02-19
**Severity:** Medium — visual corruption
**Reported via:** Code review during production overhaul
**Fixed in:** v0.2.4

**Symptoms**
When the agent executed a tool, two `ora` spinners (the global "Thinking…" and the per-tool spinner) were both running
simultaneously, causing overwriting and garbled output in the terminal.

**Root Cause**
Each `ora()` call creates an independent instance with its own `setInterval` writing to stdout. Multiple concurrent
instances alternate writes, producing corrupted output.

**Fix**
Introduced `GlobalSpinner` singleton in `src/cli.ts`. Tool wrappers (`registerToolWithFeedback`) call
`globalSpinner.stop()` before starting their own spinner and `globalSpinner.start('Thinking...')` after — ensuring only
one `ora` instance writes to the TTY at any moment.

---

## BUG-003 · Recursive `chatLoop` grows call stack indefinitely

**Date:** 2026-02-19
**Severity:** Medium — memory leak on long sessions
**Reported via:** Code review during production overhaul
**Fixed in:** v0.2.4

**Symptoms**
On very long sessions, Node.js heap usage grew continuously. In theory, a sufficiently long session would hit
`RangeError: Maximum call stack size exceeded`.

**Root Cause**
The main input loop was implemented as a self-calling async function:

```typescript
const chatLoop = async () => {
  // ...
  await chatLoop(); // tail-recursive, but async — does NOT optimise away
};
```

Each turn added a new stack frame that was never freed.

**Fix**
Replaced with a `while (true)` iterative loop in `src/cli.ts`. `break` on `exit`/`quit`/EOF, `continue` for commands and
empty input. Zero stack growth.

---

## BUG-002 · `package-lock.json` references non-existent `marked@11.3.0`

**Date:** 2026-02-19
**Severity:** High — blocks all `npm install` runs
**Reported via:** `npm install` failure
**Fixed in:** v0.2.4

**Symptoms**

```
npm error 404 Not Found — GET https://registry.npmjs.org/marked/-/marked-11.3.0.tgz
```

`npm install` failed completely; no `node_modules` directory could be created.

**Root Cause**
`@types/marked-terminal` has a peer dependency `marked: >=6.0.0 <12`. npm resolved this to `marked@11.3.0` as a nested
dependency, but that specific version does not exist on the npm registry (it was likely generated on a machine with a
private registry that had a custom build).

**Fix**
Removed the stale `node_modules/@types/marked-terminal/node_modules/marked` entry from `package-lock.json`
programmatically. `npm install` now resolves `@types/marked-terminal`'s peer dependency against the top-level
`marked@15` without creating a nested copy.

---

## BUG-001 · Pre-session incidents (from `ERRORS.md`)

These four bugs predate the current development session and are documented in full in `.agent/ERRORS.md`.

| #   | Date       | Symptom                                                               | Root Cause                                                                                   | Fix                                                |
|-----|------------|-----------------------------------------------------------------------|----------------------------------------------------------------------------------------------|----------------------------------------------------|
| E-1 | 2026-02-17 | `Error: cannot add command 'config' as already have command 'config'` | `config` command registered twice in `src/cli.ts`                                            | Defined once, chained subcommands correctly        |
| E-2 | 2026-02-18 | `zsh: permission denied: pistachio`                                   | `tsc` does not set executable bit on `dist/cli.js`                                           | Added `chmod +x dist/cli.js` to build script       |
| E-3 | 2026-02-18 | `Vitest cannot be imported in a CommonJS module` for `dist/` files    | Vitest scanned compiled output in `dist/`                                                    | Changed test script to `vitest run src`            |
| E-4 | 2026-02-18 | `Error: renderer 'o' does not exist` on startup                       | `marked` v15 strict renderer validation rejects non-renderer properties in `marked-terminal` | Replaced `marked.use()` with `marked.setOptions()` |

---

*Last updated: 2026-02-19 · 12 bugs tracked · 12 resolved · 0 open*

> **v0.1.5 note:** BUG-006 (OpenAI tool ordering) and the Gemini function-response merging bug are now
> **structurally eliminated** by the AI SDK migration. The SDK handles wire-format conversion internally,
> making these bug classes impossible to reproduce.

---

## BUG-012 · Slash-command menu reprints on ↑/↓ navigation

**Date:** 2026-02-19 · **Severity:** High — visible corruption · **Fixed in:** v0.1.3 patch

**Symptoms:** Pressing ↑ or ↓ while the slash-command menu was open caused the entire menu to be appended below itself
on every keystroke, producing a growing stack of duplicates.

**Root Cause:** `redraw()` clears the previously drawn area by first moving UP to row 0. The code used
`readline.moveCursor(process.stdout, 0, -(drawnRows - 1))`, assuming the cursor was at the *bottom* of the drawn area.
But `redraw()` always ends by repositioning the cursor to the *input row* (row 0 for single-line input). On the next
call, the cursor was already at row 0 — moving up `drawnRows - 1` more rows went above the drawn area entirely. The old
menu was never erased.

**Fix:** Added `prevCursorRow` to track where `redraw()` last placed the terminal cursor. The clearing phase now moves
up by `prevCursorRow` (not `drawnRows - 1`) to correctly reach row 0 of the drawn area before erasing.

---

> **Versioning note:** From v0.1.0 onward the patch number increments with every sprint. New bugs will be tracked here
> as BUG-009, BUG-010, etc.

---

## BUG-010 · Delete key (forward-delete) broken in readline-based input

**Date:** 2026-02-19 · **Severity:** High · **Fixed in:** v0.1.2

**Symptoms:** `⌦ Delete` either did nothing or deleted the wrong character.

**Root Cause:** `chalk.green.bold('❯ ')` in `rl.setPrompt()` contains invisible ANSI bytes. readline measured the raw
byte length (not visual width) when tracking cursor position, so its internal `col` counter was wrong. Forward-delete
used this miscounted offset to choose which character to remove.

**Fix:** Replaced `readline.createInterface` with raw-mode keypress handling + `LineEditor`. `LineEditor` tracks `col`
as a plain integer in the buffer object — no terminal state, no drift.

---

## BUG-011 · Right-arrow cursor movement desynced from actual position

**Date:** 2026-02-19 · **Severity:** High · **Fixed in:** v0.1.2

**Symptoms:** `→` moved the terminal cursor visually but subsequent inserts/deletes hit the wrong column.

**Root Cause:** Same ANSI-code cursor miscounting as BUG-010. Right-arrow updated the internal counter, but since the
counter started from a wrong baseline, every subsequent operation was off-by-N.

**Fix:** Same as BUG-010 — `LineEditor.moveRight()` increments `this.col` in the buffer, completely independent of
terminal state.

---

## BUG-009 · Vitest timeout on tiktoken encoding of repetitive 20k-char strings

**Date:** 2026-02-19
**Severity:** Low — test-only issue, no production impact
**Fixed in:** v0.1.1

**Symptoms**
`truncates tool output exceeding MAX_TOOL_OUTPUT` test timed out at 5000 ms (ran for ~16 s) when the mock tool returned
`'x'.repeat(25_000)`.

**Root Cause**
`TokenManager.pruneMessages` tokenises every message via `js-tiktoken` (WASM). Single ASCII characters like `x` each map
to an individual BPE token in `cl100k_base`. Encoding 20,000 single-byte tokens in WASM is slow enough to exceed the
default 5 s vitest timeout.

**Fix**
Replaced the repetitive single-char string with natural-language text (`'The quick brown fox…'.repeat(460)` ≈ 21 k
chars). Natural phrases merge into multi-character BPE tokens (~5 k tokens instead of ~20 k), completing in <1 s. Added
an explicit `10_000` ms timeout to the test as a safety margin.
