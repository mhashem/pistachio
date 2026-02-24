# Pistachio — Feature Inventory

Single source of truth for **what is currently implemented and shipped**.
Updated at the end of every sprint.

*Version: 0.2.13 · Last Updated: 2026-02-23 (Sprint 51 — LSP Integration)*

---

## Phase 1: Foundation ✅

| Feature                     | Detail                                                                                                                                                                        |
|-----------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **Vercel AI SDK** (`ai@^6`) | Unified provider layer via `@ai-sdk/openai`, `@ai-sdk/anthropic`, `@ai-sdk/google`; wire-format handled internally                                                            |
| `createModel()` factory     | Single function creates any provider's `LanguageModel`; no hand-rolled adapters                                                                                               |
| `AgentCoreV2`               | Uses `generateText()` / `streamText()` with `stopWhen: stepCountIs(10)` for automatic tool loop                                                                               |
| AI SDK tool adapter         | `adaptTools()` converts Pistachio `Tool[]` → AI SDK `ToolSet` with HITL, spinner, and truncation preserved                                                                    |
| Persistent config           | `conf` store at `~/.config/pistachio/config.json`; keys: `apiKey`, `model`, `provider`, `theme`, `autoConfirmTools`, `allowInsecureTLS`, `proxy`                           |
| File-only logging           | `winston` → `.agent/logs/debug.log`; 5 MB / 5 files rotation; **zero** console output                                                                                         |
| Error display               | `isAuthError` + `displayError`; auth errors → actionable fix hint; others → 160-char truncation + log pointer                                                                 |
| Unit tests                  | 198 tests across 12 suites (`AgentCoreV2`, `TokenManager`, `AI SDK providers`, `AI SDK adapter`, `FileSystem`, `Search`, `Web`, `LineEditor`, `SlashCommands`, `InputPrompt`, `HookRunner`, `SnapshotManager`) |

---

## Phase 2: UX/UI ✅ (Ink Migration v0.1.6, Refactor v0.1.7, UI Revamp v0.1.17, Composable Tool Blocks v0.1.32)

| Feature                        | Detail                                                                                                                                                       |
|--------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **Ink rendering**              | React for CLI via `ink@^6` + `react@^19`; declarative components replace all manual ANSI/cursor control                                                      |
| **Component architecture**     | `src/ui/` — `App.tsx` (root state machine), `Banner.tsx`, `InputPrompt.tsx`, `HitlConfirm.tsx`, `ThoughtBlock.tsx`, `Onboarding.tsx`, `theme.ts`, plus specialized tool blocks and atomic primitives |
| **Theme system**               | `src/ui/theme.ts` — color tokens (`info`, `diffBorder`, etc.) + icon set (`dot: ●`, `agent: ◆`, `treeConnector`, `open`, `inProgress`, `selector`); all components import from here |
| **Composable tool blocks**     | `renderToolBlock()` router classifies tools via `getToolCategory()` and delegates to specialized blocks: `BashBlock` (shell), `UpdateBlock` (edit/write), `ReadBlock` (read/fetch), `GenericToolBlock` (fallback) |
| **`<ToolCallBlock>`**          | Refactored from monolithic 104-line renderer to generic children-based wrapper; specialized blocks compose inside it                                          |
| **`<BashBlock>`**              | Specialized block for `run_shell_command` — tree-indented output, test command detection via `isTestCommand()`                                                |
| **`<UpdateBlock>`**            | Specialized block for `edit_file`/`write_file` — inline diff summaries with `addedLines`/`removedLines` counts via `parseDiffSummary()`                      |
| **`<ReadBlock>`**              | Specialized block for `read_file`/`web_fetch` — compact summary lines                                                                                        |
| **`<GenericToolBlock>`**       | Fallback block for all other tools — preserves existing truncated output behavior                                                                             |
| **Atomic UI primitives**       | `<TreeConnector>` (`└` indentation), `<BadgeChip>` (variant-colored inline chips), `<KeyboardHint>` (dimmed shortcut text), `<CollapsibleRegion>` (`+N lines` overflow) |
| **`<AgentMessage>`**           | StatusDot + agent label message wrapper; used for assistant messages in `App.tsx`                                                                              |
| **Inline diff viewer**         | `<DiffViewer>` — unified diff: line numbers, `bgRed` removed / `bgGreen` added lines, green left border                                                     |
| **`<SessionTimer>`**           | Turn separator: `* Brewed for Xm Ys · ~$0.00` — replaces raw `◷ Xs` timing line                                                                             |
| **`<UserInputBadge>`**         | User prompt as inverse-highlighted pill with green `●` prefix — replaces `❯ text` rendering                                                                  |
| **`<CookingSpinner>`**         | Color-cycling `*` (red→green→yellow→magenta at 500ms) with `Cooking…` label and live metrics: elapsed, tokens, thinking duration; replaces `@inkjs/ui Spinner` |
| **`<StreamingChecklist>`**     | Incremental `□/■/✓` task list parsed from streamed markdown; rendered as children of CookingSpinner                                                           |
| **`<FileReadProgress>`**       | `● Reading N file(s)…` with live counter and current file path under CookingSpinner                                                                           |
| **Status bar**                 | `<StatusBar>` — sticky bar: model · provider · X% ctx (yellow ≥70%, red ≥90%) · `►► accept edits on` when autoApprove; contextual keyboard hints             |
| **Live task tracker**          | `<TaskTracker>` — ■/✓/✘ checklist of current-turn tool calls; ctrl+t toggle; uses theme icons                                                               |
| **Status dot**                 | `<StatusDot>` — `●` indicator with `variant` prop (success/error/warning/info); backward-compatible `color` prop                                              |
| **`useReducer` state machine** | `AppPhase`: `onboarding` → `idle` → `running` → `hitl` → `error`; single source of truth                                                                     |
| Streaming                      | Token-by-token via `streamChat`; chunks collected in React state; `◆ pistachio` cyan header on first chunk                                                   |
| Markdown rendering             | `marked` + `marked-terminal`; code→cyan, strong→white bold, heading→cyan bold                                                                                |
| Compact banner                 | `<Banner />` — single-line header: `✦ pistachio  v0.1.17` left, `provider · ~/path` right; no ASCII art, no `gradient-string`/`figlet`                       |
| Tool status                    | Callback-based `ToolStatusFns` bridge → React state; `onEnd` signature enriched with `extra` param (`command`, `addedLines`, `removedLines`, `interrupted`); `✔  tool_name   dim(path)` 2-column format in `<Static>` |
| Tool helpers                   | `src/ui/toolHelpers.ts` — `getToolCategory()`, `isTestCommand()`, `parseDiffSummary()`, `getArgSummary()`, `getToolLabel()`                                  |
| Spinner                        | `@inkjs/ui` `<Spinner>` component; `useSpinner` hook bridges `SpinnerFns` → React dispatch                                                                   |
| Input                          | `<InputPrompt />` wrapped in rounded gray bordered `<Box>`; 100-entry history; shortcuts; Shift+Enter                                                        |
| Slash-command menu             | Inline in `<InputPrompt />`; reuses `slash-commands.ts` filter logic; arrow nav, Enter/Tab select                                                            |
| Response footer                | `◷ Xs` timing rendered in `<Static>` after each turn                                                                                                         |
| HITL confirmation              | `<HitlConfirm />` — rounded yellow bordered dialog; 3-option picker; ↑↓ nav + number keys; bottom hint uses `<KeyboardHint>` component                       |
| Error display                  | Rounded red bordered box; auth errors → fix hint; general errors → message + log pointer                                                                     |
| Extended thinking              | `<ThoughtBlock />` — collapsed `◆ thinking ▸ summary [T]` or expanded cyan bordered box; T key toggles                                                       |
| Dotenv                         | `{ quiet: true }` suppresses dotenv output; var count shown in header right side                                                                             |
| UI Tests                       | `InputPrompt.test.tsx` + 5 new component test files for composable tool blocks and atomic primitives                                                          |

---

## Phase 3: Context & Skills ✅

| Feature               | Detail                                                                                                            |
|-----------------------|-------------------------------------------------------------------------------------------------------------------|
| Token management      | `js-tiktoken`; 100k sliding-window; **atomic group pruning** keeps `assistant(tool_calls)+tool` pairs indivisible |
| Workspace indexing    | Recursive file tree on startup; `.gitignore` respected via `ignore` library                                       |
| Dynamic system prompt | Project name, description, file tree, skills injected via `PromptBuilder`                                         |
| Skill parsing         | `ContextManager` parses `SKILLS.md` → `Skill[]` (name, description, instructions)                                 |

---

## Phase 4: Safety & Security ✅ (Hardened in Sprint 43b)

| Feature                | Detail                                                                                     |
|------------------------|--------------------------------------------------------------------------------------------|
| HITL                   | `isSafe=false` tools → `<HitlConfirm />` Ink component; single-keypress y/N via `useInput` |
| Path sandboxing        | `validatePath()` enforces `process.cwd()` boundary; rejects `../../` traversal             |
| Blocked internal paths | `.agent/logs/` and `.agent/sessions/` blocked from all FS tools to prevent read-loops      |
| Tool iteration cap     | `stopWhen: stepCountIs(25)` in AI SDK `generateText`/`streamText`; output-aware loop detection (see below) |
| Tool call ordering     | Handled internally by AI SDK — no manual message ordering needed                           |
| **OS-level sandboxing** | `src/sandbox/sandbox.ts` — opt-in via `config.sandbox.enabled`; macOS Seatbelt (`sandbox-exec`) and Linux bubblewrap (`bwrap`); deny-default profiles allow project root read/write, system libs, optional network; `sanitizeEnv()` strips 14 sensitive env vars |
| **Destructive command detection** | `src/sandbox/destructive-patterns.ts` — 19 built-in regex patterns (rm -rf, git reset --hard, git push --force, mkfs, fork bombs, curl\|sh, DROP TABLE); custom patterns via `config.sandbox.destructivePatterns`; severity levels (critical/warning); warnings injected into HITL messages |
| **Prompt hardening** | System prompt Section B.5 — mandatory confirmation rules, deletion reasoning, safety nets (prefer edit over overwrite), shell command transparency |
| **Auto git checkpoints** | `SnapshotManager.captureGitCheckpoint()` via `git stash create` before critical destructive shell commands; creates commit object without modifying working tree; caps at 20 checkpoints |
| **`/restore` command** | Lists git checkpoints with turn index, time, SHA; `/restore <N>` restores workspace to checkpoint via `git checkout <sha> -- .` |
| **Content overwrite threshold** | HITL warns when `write_file` removes >50% of lines in files with >5 lines |

**Available tools:**

| Tool                | Safe | Notes                                                              |
|---------------------|------|--------------------------------------------------------------------|
| `read_file`         | ✅    | sandboxed, `.agent/logs/` + `.agent/sessions/` blocked             |
| `write_file`        | HITL | sandboxed; overwrite threshold warning; **creates missing parent directories** (BUG-013) |
| `list_directory`    | ✅    | sandboxed, blocked paths excluded                                  |
| `run_shell_command` | HITL | confirm shows exact command; destructive pattern detection; auto git checkpoint before critical commands; optional OS-level sandbox |
| `web_fetch`         | ✅    | https/http; 5 redirects; 50k truncation; 15s timeout               |
| `search_files`      | ✅    | regex grep; `file:line:content`; .gitignore-aware; max 100 results |
| `find_files`        | ✅    | glob discovery (`**/*.ts`); .gitignore-aware; max 500 results      |
| `patch_file`        | HITL | exact find/replace; **creates missing parent directories**         |
| `get_file_info`     | ✅    | stat + line count; use before reading large files                  |
| `create_directory`  | HITL | mkdir -p within workspace                                          |
| `move_file`         | HITL | rename/move; creates destination parents                           |
| `delete_file`       | HITL | files only; refuses directories                                    |
| `diff_files`        | ✅    | unified diff between two files or file vs inline content; `diff` package |
| `edit_file`         | HITL | multi-hunk atomic edits; fail-fast; snapshot-integrated (`SNAPSHOT_TOOLS`) |

---

## Phase 5: Distribution & Polish ✅

| Feature              | Detail                                                                                                                        |
|----------------------|-------------------------------------------------------------------------------------------------------------------------------|
| First-run onboarding | `<Onboarding />` Ink component; `needsOnboarding()` detects missing key; provider select + masked key input → saved to `conf` |
| `/settings` command  | In-session menu (provider, model, auto-confirm); planned for Ink `<SettingsMenu />` component                                 |
| `/export` command    | Saves session to `.agent/sessions/session-TIMESTAMP.md` + `.json` sidecar; markdown with metadata table                       |
| `/history` command   | Last 10 turns with HH:MM timestamps and 120-char previews                                                                     |
| `/clear` command     | Clears terminal and reprints banner                                                                                           |
| `/help` command      | Lists all commands + tips for `\` continuation and `@file`                                                                    |

---

## Phase 6: Power Features ✅ (Sprints 3–4)

| Feature                     | Detail                                                                                                       |
|-----------------------------|--------------------------------------------------------------------------------------------------------------|
| `@file` mention             | `@src/foo.ts` inlines file as fenced code block; sandboxed + 50k truncation; `↳ loaded:` indicator           |
| `@url` mention              | `@https://...` fetches URL and inlines content; same 50k truncation; `↳ fetched:` indicator                  |
| Multi-line input            | **Shift+Enter** inserts newline in buffer; Enter submits; `LineEditor` manages multi-row state               |
| `/export`                   | Saves `.agent/sessions/session-TIMESTAMP.md` + `.json` sidecar; sidecar contains full `Message[]` for resume |
| `/resume`                   | Lists `.agent/sessions/*.json`; restores `agent.messages` + `conversationHistory`; uses `rl.pause/resume`    |
| Tool output truncation      | `MAX_TOOL_OUTPUT = 20,000` chars; applied in AI SDK tool adapter `truncateToolOutput()` wrapper              |
| `AgentCoreV2.loadHistory()` | Converts legacy `Message[]` → `ModelMessage[]` and restores conversation; used by `/resume`                  |

---

## Phase 8: Hooks System ✅ (Sprint 9)

| Feature                  | Detail                                                                                                        |
|--------------------------|---------------------------------------------------------------------------------------------------------------|
| `HookRunner` class       | `src/hooks/hook-runner.ts` — loads config, matches events, executes via `spawn()` with stdin JSON + timeout   |
| Lifecycle events         | `PreToolUse`, `PostToolUse`, `PreBash`, `PostBash`, `SessionStart`, `Stop`                                    |
| Config loading           | `~/.config/pistachio/hooks.json` (global) + `.agent/hooks.json` (project); arrays concatenated             |
| Matcher patterns         | Regex tested against tool name (PreToolUse/PostToolUse) or shell command string (PreBash/PostBash)            |
| State passing            | JSON payload via stdin: `session_id`, `event`, `tool_name`, `tool_input`, `shell_command`                     |
| Execution blocking       | Exit code 2 blocks Pre-events (stderr shown to LLM); exit 1 = hook bug (logged, not blocked); 30s timeout    |
| Adapter integration      | `adaptTool()` fires Pre-hooks after HITL, Post-hooks after execute (fire-and-forget)                          |
| Shell command hooks      | `run_shell_command` fires both `PreToolUse` + `PreBash` (and Post equivalents); either can block              |
| Tests                    | 23 unit tests (config loading, matching, blocking, timeout, stdin) + 4 adapter integration tests              |

## Phase 9: Undo/Redo Snapshots ✅ (Sprint 10)

| Feature                  | Detail                                                                                                        |
|--------------------------|---------------------------------------------------------------------------------------------------------------|
| `SnapshotManager` class  | `src/snapshots/snapshot-manager.ts` — captures file state before destructive tools; two-stack undo/redo model |
| Per-turn grouping        | `startTurn()` groups captures; deduplication per-path-per-turn (first capture = original state)               |
| `/undo` command          | Reverts all file changes from the last agent turn; files created by agent are deleted                          |
| `/redo` command          | Re-applies previously undone changes; redo stack clears on new agent modifications                             |
| Snapshot capture         | `SNAPSHOT_TOOLS` = `write_file`, `patch_file`, `delete_file`, `move_file`, `edit_file`; in `adaptTool()`      |
| Max snapshots            | 50 in-memory snapshots; oldest evicted when exceeded                                                           |
| Types                    | `src/snapshots/types.ts` — `Snapshot`, `SnapshotEntry` interfaces                                             |
| Tests                    | 16 unit tests (capture, dedup, undo/redo, multi-turn, eviction) + 4 adapter integration tests                  |

## Phase 10: UI Tools & Collapsible Thinking ✅ (Sprint 11)

| Feature                    | Detail                                                                                                               |
|----------------------------|----------------------------------------------------------------------------------------------------------------------|
| `diff_files` tool          | Unified diff between two workspace files, or a file vs inline `content_b` string; uses `diff` npm package           |
| `edit_file` tool           | Atomic multi-hunk edit: `edits: [{old_string, new_string}][]`; fails fast if any match not found; no partial writes  |
| `AgentCoreV2.onReasoning`  | New callback fires with each reasoning/thinking chunk from AI SDK `fullStream` `reasoning-delta` parts               |
| `ThoughtBlock` component   | `src/ui/ThoughtBlock.tsx` — collapsed `◆ Thinking ▸ {summary}  [T]` / expanded rounded magenta border box           |
| Live thought display       | Current-turn `ThoughtItem[]` in `state.thoughts`; rendered above spinner; `T` key toggles last thought's expansion   |
| Frozen thought freeze      | On `FINISH_RUN`: `reasoningBufferRef` flushed → `ADD_THOUGHT`; thoughts frozen to `staticItems` as collapsed lines   |
| `reasoningBufferRef`       | Accumulates streaming reasoning chunks without per-chunk re-renders; single `ADD_THOUGHT` dispatch at stream end     |
| AI SDK fullStream fix      | `text-delta` parts expose content via `part.text` (not `textDelta`); `reasoning-delta` parts use `part.delta`        |

---

## Phase 12: Output-Aware Loop Detection ✅ (Sprint 41)

| Feature | Detail |
|---------|--------|
| **Output-aware loop detection** | `makeStepHandler()` tracks input signatures (tool name + args) AND output signatures (tool results, 500-char truncated). Only flags loop when **both** match for 3+ consecutive steps. If inputs match but outputs differ → "progress detected", counter resets. Eliminates false positives on typecheck→fix→typecheck workflows |
| **maxSteps raised to 25** | Default increased from 10 → 25 in `agent.ts` and `config.ts`. Matches competitive agents while maintaining cost safety |
| **Fixed max-steps detection** | Also triggers on `finishReason === 'tool-calls' && stepCount >= maxSteps` — AI SDK v6 returns `tool-calls` (not `length`) when stopped by `stepCountIs()` |

---

## Phase 11: Competitive Feature Parity ✅ (Sprints 31–40)

| Feature | Detail |
|---------|--------|
| **Headless mode** | `pistachio chat -p "prompt"` or piped stdin; `--output-format json`; auto-approves tools; exits after single response |
| **Persistent Bash** | `ShellSession` class preserves cwd across `run_shell_command` calls; marker-based tracking of working directory |
| **Granular permissions** | `PermissionManager` with allow/deny/ask rules from `~/.config/pistachio/permissions.json` + `.agent/permissions.json`; glob patterns like `Bash(npm test *)` |
| **Custom slash commands** | `.agent/commands/*.md` files become `/commandname`; frontmatter for description; `$ARGUMENTS` placeholder; appears in slash menu |
| **Plan mode** | `/plan` toggles read-only exploration mode; `[PLAN]` indicator in status bar; agent input prefixed with read-only instruction |
| **Web search** | `WebSearchTool` via DuckDuckGo HTML; no API key; extracts titles, URLs, snippets; max 10 results |
| **Advanced grep** | `SearchFilesTool` enhanced: `context_lines`, `output_mode` (content/files_only/count), `max_results` |
| **Instruction hierarchy** | `loadInstructionHierarchy()` loads PISTACHIO.md from project, parent dirs, home; `@import` directive with 3-level depth |
| **Session continue** | `pistachio chat -c` resumes latest `.agent/sessions/*.json`; restores full message history |
| **Git worktree** | `pistachio chat -w [name]` creates isolated worktree in `.claude/worktrees/`; auto-cleanup if no changes |
| **Expanded hooks** | 12 lifecycle events (was 6): `PostToolUseFailure`, `SessionEnd`, `UserPromptSubmit`, `PreCompact`, `SubagentStart`, `SubagentStop`; async hooks; input modification via JSON stdout |

---

## Phase 13: Competitive Feature Parity (Sprint 42) ✅

| Feature | Detail |
|---------|--------|
| **Inline diffs in HITL** | HITL approval dialog shows colored unified diff preview for `edit_file`/`write_file` using `DiffViewer` component |
| **`/commit` slash command** | Auto-commit flow: agent runs `git_status` → `git_diff` → generates commit message → `git_commit` |
| **Test-failure context injection** | Failed test output auto-captured and injected as structured context into next LLM turn |
| **`/branch` slash command** | Save/load conversation branch points: `/branch save <name>`, `/branch load <name>`, `/branch list` |
| **Plan mode tool enforcement** | `/plan` blocks mutating tools at adapter level via `planModeRef`; read-only tools still work |

## Phase 14: Agent Configuration System (Sprint 44) ✅

| Feature | Detail |
|---------|--------|
| **`AgentProfile` type** | Data-driven agent configuration: `name`, `persona`, `systemPromptExtension`, `toolRules` (glob patterns with allow/deny), `defaultToolAccess`, `maxSteps`, `canSpawnSubagents` |
| **4 built-in profiles** | `build` (default, all tools, 25 steps), `plan` (read-only + plan writes, 15 steps), `explore` (read + search only, 10 steps), `general` (broad access minus sub-agents, 10 steps) |
| **`AgentRegistry`** | Registry class: `register()`, `get()`, `getOrThrow()`, `list()`, `listProfiles()`. Loads built-in + custom `.agent/agents/*.json` profiles |
| **Profile-based tool filtering** | `isToolAllowed()` evaluates tool name against profile rules (first-match-wins, glob support). `filterToolsForProfile()` filters tool arrays |
| **Profile in `AgentCoreV2`** | Constructor accepts `AgentProfile` via `AgentOptions.profile`. Profile persona and `systemPromptExtension` injected into system prompt |
| **Profile-based adapter blocking** | `adaptTool()` checks active `profileRef` — denied tools return descriptive error naming the profile. Replaces plan mode's `isSafe` check |
| **`/plan` profile swap** | Toggling `/plan` now swaps `profileRef.current` between `BUILD_PROFILE` and `PLAN_PROFILE` |

---

## Phase 15: SQLite Session Persistence (Sprint 45) ✅

| Feature | Detail |
|---------|--------|
| **`SessionStore` class** | `src/core/session-store.ts` — wraps `better-sqlite3` with WAL journal mode and prepared statements for all queries; synchronous API avoids async complexity in the message-append hot path |
| **Session CRUD** | `createSession()`, `getSession()`, `listSessions()` (ordered by `updated_at` desc), `deleteSession()`, `updateTitle()`; `parent_id` column for sub-agent session linking |
| **Message persistence** | `appendMessage()` and `getMessages()` with `tool_calls` serialized as JSON string; all messages from a single agent turn written in one transaction via `appendMessages()` batch method |
| **`AgentCoreV2` integration** | `AgentOptions` gains `sessionStore?: SessionStore` and `sessionId?: string`; constructor creates session row on init; each turn appends user + assistant/tool messages atomically; `autoTitle()` sets title from first user message (first 60 chars) |
| **`/sessions` command** | Lists persisted sessions as a formatted table: ID prefix, title, message count, last updated timestamp |
| **SQLite-first session resume** | `pistachio chat -c` checks SQLite for the most recent session (by `updated_at`) before falling back to legacy `.agent/sessions/*.json` sidecar |
| **Auto-title from first message** | Session title derived from first 60 characters of the first user message; set once, never automatically overwritten |
| **`parent_id` column** | Foreign key reserved for sub-agent sessions (Sprint 46); allows session trees to be queried and displayed |

---

## Phase 16: Sub-Agent Framework (Sprint 46) ✅

| Feature | Detail |
|---------|--------|
| **Profile-based subagent types** | `SubagentTool` accepts an `agentType` parameter (`explore` or `general`); maps directly to `EXPLORE_PROFILE` and `GENERAL_PROFILE` from the Agent Configuration System (Sprint 44) |
| **Tool filtering per profile** | `explore` sub-agents receive read-only tools only (no write, shell, or spawning tools); `general` sub-agents receive all tools minus `task_agent`; filtering applied via `filterToolsForProfile()` |
| **Parallel execution (up to 3 concurrent)** | Multiple sub-agent invocations requested in the same turn are executed concurrently; a semaphore caps concurrency at 3 to limit rate-limit risk and context window cost |
| **Child session persistence (`parent_id`)** | Every sub-agent run creates a new SQLite session row with `parent_id` set to the parent session's ID; uses the column reserved in Sprint 45; enables future session-tree queries |
| **Depth limit = 1** | Sub-agents cannot spawn further sub-agents; the `task_agent` tool is removed from all sub-agent tool sets and a `parentDepth` guard enforces the limit at runtime |
| **Graceful error handling** | Sub-agent failures are caught and returned as structured descriptive strings to the parent LLM rather than propagating exceptions; parent agent can reason about and recover from sub-agent errors |

---

## Phase 17: Tree-sitter Bash Safety (Sprint 47) ✅

| Feature | Detail |
|---------|--------|
| **Chain-aware command analysis** | `src/sandbox/bash-parser.ts` — splits compound shell commands at `;`, `&&`, `||`, `|` operators into individual segments for per-command destructive pattern analysis |
| **Nested command extraction** | Extracts commands from `$(...)` command substitutions, backtick substitutions, and subshell `(...)` groups for recursive analysis |
| **Per-command destructive classification** | `detectDestructivePatternsChainAware()` returns `DestructiveMatch` objects with `chainPosition`, `chainTotal`, and `nested` fields indicating exactly where in a compound command the threat was found |
| **Two-pass detection** | Pass 1: full-string analysis catches cross-pipe patterns (e.g., `curl \| sh`); Pass 2: per-segment analysis catches individual destructive commands hidden in chains |
| **Quote/escape-aware splitting** | Regex splitter respects single quotes, double quotes, and backslash escapes — prevents false positives from splitting inside quoted strings |
| **Optional tree-sitter-bash integration** | When `tree-sitter-bash` is available, uses AST-based parsing for maximum accuracy; gracefully degrades to regex splitter when unavailable |
| **Enhanced HITL warnings** | `formatDestructiveWarning()` displays chain position (e.g., "command 2 of 3 in chain") and nested-command indicators for compound shell commands |

---

## Phase 18: Enhanced Plan Mode v2 (Sprint 48) ✅

| Feature | Detail |
|---------|--------|
| **5-phase structured planning workflow** | Explore → Design → Synthesize → Write → Exit; each phase has dedicated instructions injected as synthetic messages, enforcing disciplined analysis before implementation |
| **`plan_enter` tool** | Creates a `PlanSession`, generates a plan file in `.agent/plans/` with Context/Analysis/Approach/Steps/Risks sections, switches the active profile to `PLAN_PROFILE` |
| **`plan_exit` tool** | Reads the completed plan file, switches the active profile back to `BUILD_PROFILE`, and returns the plan summary for the agent to act on |
| **`plan_advance` tool** | Advances the plan phase (1→2→3→4→5) with phase-specific instructions injected at each transition |
| **Plan files in `.agent/plans/`** | Persistent plan artifacts with structured sections: Context, Analysis, Approach, Steps, Risks; filenames include timestamp + goal-derived slug for human readability |
| **Phase-specific synthetic injection** | Each turn injects phase-appropriate instructions into the conversation (e.g., Phase 1: "Read files and gather context"; Phase 3: "Synthesize findings into a coherent approach") |
| **StatusBar plan phase display** | `[PLAN: Phase X/5 — PhaseName]` shown in the status bar when a plan session is active; updates live as phases advance |
| **`/plans` command** | Lists previous plan files from `.agent/plans/` directory |
| **PLAN_PROFILE updated** | Allows `write_file` (for plan files), `plan_enter`, `plan_exit`, and `plan_advance` tools in addition to existing read-only tools |

---

## Phase 19: Server Mode (Sprint 49) ✅

| Feature | Detail |
|---------|--------|
| **`pistachio serve` command** | Starts Pistachio as an HTTP server exposing a REST API for session management, streaming, and HITL |
| **`PistachioServer` class** | `src/server/index.ts` — server lifecycle management: Hono app init, route mounting, graceful shutdown |
| **Session CRUD endpoints** | `POST /sessions`, `GET /sessions`, `GET /sessions/:id`, `DELETE /sessions/:id` — standard REST semantics backed by `SessionStore` |
| **SSE streaming** | `src/server/sse.ts` — Server-Sent Events for real-time agent output; event formatting, heartbeat keep-alive, client disconnect handling |
| **HITL over API** | `src/server/hitl.ts` — pending approval queue with approve/deny endpoints; timeout handling for unanswered requests; enables non-CLI clients to participate in tool approval |
| **Hono framework** | Lightweight, standards-compliant HTTP framework with `@hono/node-server` adapter; minimal dependency footprint |
| **Server types** | `src/server/types.ts` — TypeScript types for request/response payloads, session state, SSE event shapes, and HITL structures |
| **Route definitions** | `src/server/routes.ts` — all API routes including message streaming (`POST /sessions/:id/messages`) and HITL management (`GET /sessions/:id/hitl`, `POST /sessions/:id/hitl/:requestId`) |

---

## Phase 20: Client SDK + JSON API (Sprint 50) ✅

| Feature | Detail |
|---------|--------|
| **`PistachioClient` class** | `src/sdk/client.ts` — typed SDK client for Pistachio server API; session management, message streaming, structured error handling |
| **`SessionsAPI`** | Encapsulates session CRUD operations (create, get, list, delete) behind a typed interface; delegates HTTP to client's configured `fetch` |
| **SSE stream parsing** | Client-side deserialization of Server-Sent Events for real-time agent output; pairs with server-side `src/server/sse.ts` from Sprint 49 |
| **`PistachioError`** | Structured error type with error codes for programmatic error handling in consuming applications |
| **Local mode** | Custom `fetch` option enables in-process testing and embedding without a running HTTP server |
| **SDK types** | `src/sdk/types.ts` — TypeScript types for SDK configuration, session payloads, message shapes, SSE event types, and error codes |
| **Barrel export** | `src/sdk/index.ts` — public entry point exporting `PistachioClient`, `SessionsAPI`, `PistachioError`, and all SDK types |

---

## Phase 21: LSP Integration (Sprint 51) ✅

| Feature | Detail |
|---------|--------|
| **`LspClient` class** | `src/lsp/client.ts` — JSON-RPC 2.0 over stdio; initialize/shutdown lifecycle, request/notification/response handling, pending request tracking with timeouts |
| **`LspDetector`** | `src/lsp/detector.ts` — auto-detects and launches language servers for TypeScript (`typescript-language-server`), Go (`gopls`), Rust (`rust-analyzer`), Python (`pylsp`) based on workspace file extensions |
| **Barrel export** | `src/lsp/index.ts` — public entry point for `LspClient`, `LspDetector`, and related types |
| **`lsp_diagnostics` tool** | Retrieves diagnostics (errors, warnings) from the language server for a given file; enables automatic error detection after edits |
| **`lsp_hover` tool** | Returns hover information (type signatures, documentation) for a symbol at a given file position |
| **`lsp_definition` tool** | Navigates to the definition location of a symbol at a given file position |
| **`lsp_references` tool** | Finds all references to a symbol at a given file position across the workspace |

---

## Hotfixes Applied

| Bug     | Symptom                                             | Fix                                                                                    |
|---------|-----------------------------------------------------|----------------------------------------------------------------------------------------|
| BUG-013 | `write_file` fails with ENOENT for nested paths     | Automatically create parent directories via `fs.mkdir(..., {recursive:true})`          |
| BUG-008 | Infinite hang on `read_file(.agent/logs/debug.log)` | Blocked `.agent/logs/` + `MAX_TOOL_ITERATIONS=10`                                      |
| BUG-007 | `ERR_USE_AFTER_CLOSE` readline crash after HITL     | Replaced inquirer HITL with direct `rl.once('line')`                                   |
| BUG-006 | OpenAI 400: `tool` must follow `tool_calls`         | Persist `assistant(tool_calls)` msg before tool execution; atomic TokenManager pruning |
| BUG-005 | Winston JSON timestamps in terminal                 | Removed console transport; logger is file-only                                         |
| BUG-004 | Concurrent `ora` spinners garble TTY                | `GlobalSpinner` singleton                                                              |
| BUG-003 | Recursive `chatLoop` stack growth                   | Converted to `while(true)` iterative loop                                              |
| BUG-002 | `marked@11.3.0` in lock file blocks `npm install`   | Removed stale lock entry                                                               |
| BUG-001 | Pre-session incidents (see `ERRORS.md`)             | See `ERRORS.md`                                                                        |
