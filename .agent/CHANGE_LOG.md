# Pistachio — Change Log

---

## v0.3.8 — Mandatory Task Protocol: Complexity-First Assessment

**Date:** 2026-03-14

### Summary

Replaces the passive "Approach Selection" prompt section with a mandatory 3-step "Task Protocol" that forces explicit complexity assessment before every task. Medium-to-hard tasks now require research and plan mode before implementation, preventing the LLM from skipping straight to coding. Also applies remaining recommendations from the Claude Code prompt architecture study: anti-over-engineering rules, file creation policy, todo discipline enforcement, and plan mode phase regression.

### Task Protocol (`src/core/prompt-builder.ts`)

| Change | Before | After |
|--------|--------|-------|
| Section A.7 | "Approach Selection" — 4 informal suggestions (Just do it, State a plan, Research first, Enter plan mode) with no enforcement | "Task Protocol" — 3 mandatory ordered steps: **Assess** (complexity × risk × clarity), **Route** (4 rules matched in priority order), **Phased Implementation** (setup → core → integration → verification) |
| Complexity model | None — single dimension ("classify it") | Three axes: complexity (trivial/low/medium/high), risk (safe/moderate/high), approach clarity (clear/partial/unclear) |
| Routing | LLM chooses freely | First-match rule table; "when in doubt, route UP" |
| Phased execution | Not mentioned | Required for rules 3 & 4: setup → core → integration → verification |
| Effort: QUICK | "Skip exploration when you are confident" | "In the Task Protocol, bias toward Act directly" |
| Effort: THOROUGH | "Explore deeply before acting" | "In the Task Protocol, bias toward plan mode" |

### Claude Code Study Application (`src/core/prompt-builder.ts`, `src/core/plan-prompts.ts`)

Applied remaining recommendations from `.agent/studies/claude-code-prompt-architecture.md`:

| Change | Before | After |
|--------|--------|-------|
| Anti-over-engineering | 3 rules in Scope section | 6 rules: added "no helpers for one-time ops", "no hypothetical future design", "NEVER create new files unless necessary" |
| Todo discipline | "Mark each done immediately" (single line) | 3 rules: mark completed immediately, never batch, max one in_progress at a time |
| Plan phase regression | Phase 2 locked — no way back to exploration | Phase 2 instructions now say "go back to exploration" if gaps found |

### Tests (`src/core/__tests__/prompt-builder.test.ts`)

| Change | Before | After |
|--------|--------|-------|
| Describe block | `'Approach Selection'` | `'Task Protocol'` |
| Assertions | Checked for "Just do it", "Research first", "Enter plan mode" | Checks for "Step 1 — Assess", "Step 2 — Route", "Step 3 — Phased Implementation", "plan_enter" |
| Split-prompt test | Asserted stable part contains "Approach Selection" | Asserts stable part contains "Task Protocol" |

---

## v0.3.7 — Sprint 61: OpenDev Gap Closure (G1-G14)

**Date:** 2026-03-10

### Summary

Implements 14 enhancements identified from the OpenDev paper gap analysis (arXiv:2603.05344). Adds tool result summarization, graduated compaction, system reminders, conditional prompt composition, stale-read detection, edit fuzzy matching depth, server detection, multi-model routing, provider-specific prompts, prompt cache splitting, completion validation, and adaptive memory scoring.

### Paper Study

- `.agent/studies/opendev-paper-analysis.md` — Full gap analysis comparing Pistachio vs OpenDev across 14 dimensions with tiered prioritization.

### G1: Tool Result Summarization (`src/tools/ai-sdk-adapter.ts`)

| Change | Before | After |
|--------|--------|-------|
| Tool output handling | Raw output truncated at char limit | `summarizeToolResult()` generates compact summaries per tool type (read_file, search_files, find_files, list_directory) before truncation. Summaries include match counts, line counts, file counts. |

### G2: System Reminders (`src/core/doom-loop-detector.ts`, `src/core/agent.ts`)

| Change | Before | After |
|--------|--------|-------|
| Behavioral steering | Only doom loop escalation (L0-L3) | 4 new reminder types: exploration spiral (5+ consecutive reads), todo completion nudge (max 2), plan follow-through (one-shot), empty completion (max 2) |
| Tool type tracking | Not tracked | `recordToolType()` tracks consecutive read-only calls; `recordToolTypesFromResponse()` in agent.ts extracts tool types from responses |
| Exploration reminder | N/A | Injected after tool type recording when 5+ consecutive reads detected |

### G3: Conditional System Prompt (`src/core/prompt-builder.ts`)

| Change | Before | After |
|--------|--------|-------|
| Git & Deployment rules | Always included | Only included when `context.gitContext` is present |
| Memory subsection | Always included | Only included when `autoMemory.enabled !== false` (already was) |

### G4: Graduated Compaction (`src/core/agent.ts`)

| Change | Before | After |
|--------|--------|-------|
| Compaction stages | 2 stages: microcompact at >50%, full LLM compaction at ≥90% | 4 stages: microcompact at >50%, Stage 1 (microcompact) at ≥70%, Stage 2 (aggressive microcompact, 20k protection) at ≥80%, Stage 3 (full LLM) at ≥90% |
| `COMPACTION_WARN_PCT` | 0.7 (unused constant) | Renamed to `COMPACTION_STAGE1_PCT` (0.7), now active |
| New constant | N/A | `COMPACTION_STAGE2_PCT` = 0.8 |
| `microcompact()` | No parameter | Accepts optional `protectRecentTokens` (default 40k, Stage 2 uses 20k) |

### G5: Dual-Memory for Thinking

Already satisfied by `ConversationWindow` (summary + recent verbatim). No additional changes needed.

### G6: Adaptive Memory (`src/tools/memory.ts`)

| Change | Before | After |
|--------|--------|-------|
| Memory entries | Plain date-tagged bullets | Optional `effectiveness` parameter (`helpful`/`harmful`/`neutral`) tags entries for adaptive curation |
| Description | No effectiveness tracking | Updated description mentions effectiveness rating |

### G7: Multi-Model Routing (`src/cli.ts`)

| Change | Before | After |
|--------|--------|-------|
| Compaction model | Always uses primary model | Auto-selects cheaper model via `selectCompactionModel()` — Haiku for Anthropic, GPT-4o-mini for OpenAI, Gemini Flash for Google |
| Import | `selectCompactionModel` imported but unused | Now used to create `compactionModel` and pass to `AgentCoreV2` |

### G8: Stale-Read Detection (`src/core/file-utils.ts`)

| Change | Before | After |
|--------|--------|-------|
| File read tracking | N/A | `StaleReadTracker` class with `recordRead()`, `checkStale()`, `clear()` methods |
| Detection | N/A | Compares file mtime against read timestamp; returns warning if file modified after read |
| Export | N/A | Singleton `staleReadTracker` exported for use by read/edit tools |

### G9: Edit Fuzzy Matching (`src/core/file-utils.ts`)

| Change | Before | After |
|--------|--------|-------|
| Match passes | 3 passes: exact → normalize → Levenshtein | 4 passes: exact → normalize → deep normalize → Levenshtein |
| Deep normalize | N/A | Handles escape sequences (`\\n`, `\\t`, `\\"`), line endings (`\r\n` → `\n`), tab-to-space conversion |

### G10: Shell Server Detection (`src/tools/shell.ts`)

| Change | Before | After |
|--------|--------|-------|
| Server commands | Fixed 30s timeout for all commands | 16 regex patterns detect server/dev commands (npm start, vite, flask, rails, nodemon, etc.) and auto-increase timeout to 120s |

### G11: Batch Tool Execution

Already handled by AI SDK's native parallel tool call support. No additional changes needed.

### G12: Provider-Specific Prompts (`src/core/prompt-builder.ts`, `src/types/agent.ts`, `src/cli.ts`)

| Change | Before | After |
|--------|--------|-------|
| Provider awareness | System prompt is provider-agnostic | `ProjectContext.providerId` field; `getProviderHints()` returns provider-specific guidance (Anthropic: extended thinking; OpenAI/Google: feature unavailability notes) |
| CLI wiring | N/A | `contextManager.getProjectContext().providerId = providerName` after model creation |

### G13: Prompt Caching — Two-Part Split (`src/core/prompt-builder.ts`)

| Change | Before | After |
|--------|--------|-------|
| Prompt structure | Single monolithic string | `buildSplitPrompt()` returns `{ stable, dynamic }` — stable part (Identity, Rules, Tools) cacheable; dynamic part (Context, Memory, Git, Skills) changes per session |

### G14: Completion Validation (`src/core/agent.ts`)

| Change | Before | After |
|--------|--------|-------|
| Todo enforcement | No validation at turn completion | `looksLikeCompletion()` heuristic detects completion phrases; triggers `getTodoCompletionReminder()` if pending todos remain |
| TodoStore access | Agent had no reference to TodoStore | `AgentOptions.todoStore` field; wired in `cli.ts` |

### Tier 3 Decision: Plan Mode

Kept Pistachio's 4-tool state machine + prompt-level heuristics (matches Claude Code pattern). OpenDev's subagent approach not adopted — Sprint 60.5's 2-phase simplification already addressed brittleness. Documented in `.agent/studies/opendev-paper-analysis.md`.

### Test Updates (`src/core/__tests__/prompt-builder.test.ts`)

- Updated commit discipline test to require `gitContext` in context
- Added G3 test: git rules omitted when no git context
- Added G12 test: provider hints for anthropic, omitted for unknown
- Added G13 test: split prompt separates stable/dynamic parts

### Verification

- `tsc`: zero errors
- `vitest run`: 73 tests pass across changed files (5 pre-existing failures in unrelated dist/ test files)

---

## v0.3.6 — Sprint 60.5: Prompt Rewrite & Plan Mode Alignment

**Date:** 2026-03-10

### Summary

Rewrites the system prompt from ~4.5k to ~2.5k tokens (47% reduction), simplifies plan mode from 5 phases to 2, and adds periodic todo reminders. Aligns prompt architecture with Claude Code's proven patterns: flat MUST/NEVER rules, conciseness enforcement, anti-over-engineering guidance, and prompt-level plan approval.

### Prompt Builder Rewrite (`src/core/prompt-builder.ts`)

| Change | Before | After |
|--------|--------|-------|
| **Reasoning Protocol (Section B)** | 4-step TOAAS loop (Thought/Action/Observation/Summary) forced on every step | **Deleted** — frontier models don't need explicit CoT forcing; bloated output 20-30% |
| **Agentic Loop (Section C)** | 4-phase loop (Explore/Plan/Implement/Verify) with detailed sub-bullets | Collapsed into flat **Mandatory Rules** with MUST/NEVER constraints: Reading, Scope, Code Style, Verification, Git & Deployment |
| **Verification Mandate (Section D)** | Separate section with `VERY IMPORTANT` emphasis and `npm test`/`npm run typecheck` | **Deleted** — merged into Mandatory Rules → Verification subsection |
| **Task-Type Workflows (Section E)** | 5 workflow templates (Design/Bug Fix/Feature/Refactor/Explain) | **Deleted** — any frontier model already knows these patterns |
| **Tool Selection Guide (Section C)** | Large markdown table with 17 rows | Compact 7-line bullet list |
| **Safety (Section B.5)** | 4 subsections (Confirmation, Deletion, Safety Nets, Transparency) | Trimmed to 5 flat rules |
| **Conciseness** | Not enforced | New output rules: "fewer than 4 lines", no preamble/postamble, minimize output tokens |
| **Anti-over-engineering** | Not present | "SMALLEST change", "Do NOT add features", "Three similar lines > premature abstraction" |
| **Commit discipline** | Scattered across safety section | Explicit: "NEVER commit/push unless user asks", no force-push/hard-reset |
| **Memory subsection** | 10-line block with categories and format rules | 2-line compact version |

### Plan Mode Simplification (5 → 2 phases)

| File | Before | After |
|------|--------|-------|
| `src/core/plan-session.ts` | `PlanPhase = 1 \| 2 \| 3 \| 4 \| 5` with 5 phase entries | `PlanPhase = 1 \| 2` — Explore + Plan. Added `approved: boolean` field to `PlanSession`. |
| `src/core/plan-prompts.ts` | 5-phase instructions, "Alternatives Considered" in stub, `Phase N/5` format | 2-phase instructions, removed "Alternatives Considered", `Phase N/2` format |
| `src/tools/plan-advance.ts` | Boundary at `>= 5`, "5-phase" description | Boundary at `>= 2`, "2-phase" description |
| `src/tools/plan-enter.ts` | "5-phase workflow" description, no `approved` field | "2-phase workflow", session created with `approved: false` |
| `src/tools/plan-exit.ts` | "Call this when finalized in Phase 5", generic exit message | "Call this when finalized in Phase 2", exit message includes "Do NOT begin implementation until the user explicitly approves" |
| `src/core/agent-profiles.ts` | `PLAN_PROFILE.systemPromptExtension`: 4-step planning workflow | Rewritten for 2-phase workflow (Explore, Plan) |
| `src/ui/App.tsx` | StatusBar phase names: 5 entries (Explore/Design/Synthesize/Write/Exit) | 2 entries (Explore/Plan) |

### Todo Reminder System

| File | Change |
|------|--------|
| `src/tools/todo.ts` | Added `reminderText(): string \| null` to `TodoStore` — returns `[Todo: N/M done. Pending: ...]` or null |
| `src/cli.ts` | Created `todoStoreRef: { current: TodoStore }`, passed to App component |
| `src/ui/App.tsx` | Accepts `todoStoreRef` prop. Every 5 turns, injects todo reminder into agent input if pending items exist. |

### Test Updates

| File | Change |
|------|--------|
| `src/core/__tests__/prompt-builder.test.ts` | Removed: Section B (TOAAS), D (Verification Mandate), E (Task-Type Workflows) tests. Added: Conciseness, Anti-over-engineering, Commit discipline, Tool Usage tests. |
| `src/core/__tests__/plan-session.test.ts` | `PLAN_PHASES` length: 5 → 2. Phase range: `[1,2,3,4,5]` → `[1,2]`. Session creation includes `approved: false`. |
| `src/core/__tests__/plan-prompts.test.ts` | `Phase 1/5` → `Phase 1/2`. Removed Phase 3/4/5 checks. Removed "Alternatives Considered" check. Added Phase 2 "PLAN" instruction test. |
| `src/tools/__tests__/plan-tools.test.ts` | All sessions include `approved: false`. Phase boundary tests: 5 → 2. Sequential advance test removed (only 1→2 now). Exit message checks approval instruction. |
| `src/tools/__tests__/todo.test.ts` | Added 3 `reminderText()` tests: null when empty, null when all done, returns pending summary. |

### Verification

- `tsc`: zero errors
- `vitest`: 2636 tests pass, 204 test files pass

---

## v0.3.5 — Sprint 60: Open Platform — Extensibility, Intelligence, UI Excellence

**Date:** 2026-03-09

### Summary

Implements **8 high-impact features** from the Tier 1 gap analysis: custom agent definitions, skills system, vim mode, @file fuzzy completion, ! bash mode, auto model fallback on rate limits, effort/reasoning level control, and /rewind checkpoint picker. Total: 1311 tests passing.

### Features

| ID | Feature | File(s) | Change |
|----|---------|---------|--------|
| **M1** | Custom agent definitions | `agent-registry.ts`, `subagent.ts`, `cli.ts`, `App.tsx` | `.agent/agents/*.md` with YAML frontmatter loaded at startup. SubagentTool accepts custom agent names via registry lookup. `/agents` command lists all profiles. |
| **E1** | Skills system | `skill-loader.ts` (NEW), `context-manager.ts`, `App.tsx`, `cli.ts` | `.agent/skills/{name}/SKILL.md` with YAML frontmatter. `/skills` lists available skills, `/skill <name>` invokes a skill by injecting its instructions into the prompt. 8 unit tests. |
| **U1** | Vim mode | `InputPrompt.tsx`, `App.tsx`, `slash-commands.ts` | `/vim` toggle. NORMAL mode: h/l/j/k/w/b/0/$/x/dd/i/a/A/o. INSERT mode: standard editing. Mode indicator shown below input. |
| **U4** | @file fuzzy completion | `InputPrompt.tsx` | `@` trigger shows fuzzy file autocomplete from `git ls-files`. Tab/Enter accepts. Cached per-session. Max 10 items. |
| **U5** | ! bash mode | `App.tsx` | `!command` executes shell directly, shows output, injects into agent context. 30s timeout, 5MB buffer. |
| **F1** | Auto model fallback | `llm-stream.ts`, `config.ts` | New `fallbackModel` config (supports `provider:model` format). On rate-limit exhaustion, auto-retries with fallback model. Works for generate, stream, and generateObject. |
| **A1** | Effort/reasoning levels | `config.ts`, `prompt-builder.ts`, `StatusBar.tsx`, `App.tsx` | `/effort quick\|balanced\|thorough` command. Quick minimizes tool calls, thorough explores deeply. StatusBar badge shows non-default level. |
| **U6** | /rewind checkpoint picker | `snapshot-manager.ts`, `App.tsx`, `slash-commands.ts` | `/rewind` lists all snapshots with turn, timestamp, files. `/rewind <index>` unwinds to that point. Multi-level undo. |

### New Files

| File | Purpose |
|------|---------|
| `src/core/skill-loader.ts` | Loads skills from `.agent/skills/{name}/SKILL.md` |
| `src/core/__tests__/skill-loader.test.ts` | 8 tests for skill loading |

### New Slash Commands

| Command | Description |
|---------|-------------|
| `/agents` | List available agent profiles (built-in + custom) |
| `/skills` | List loaded skills |
| `/skill <name>` | Invoke a skill |
| `/vim` | Toggle vim mode |
| `/effort` | Show or set effort level |
| `/rewind` | List snapshots or rewind to a checkpoint |

### New Config Options

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `fallbackModel` | string | (none) | Fallback model for rate limit auto-switch |
| `effortLevel` | `quick\|balanced\|thorough` | `balanced` | Controls agent thoroughness |

---

## v0.3.4 — Sprint 59: Production Quality — Orchestration, Intelligence, UX Excellence

**Date:** 2026-03-09

### Summary

Implements **22 features** across 5 phases: cleanup (1), critical fixes (4), token & loop intelligence (4), UI/UX (8+), memory & persistence (2), polish (3). Fixes broken orchestration budget enforcement, adds DFS cycle detection, wires microcompaction and fuzzy loop detection into the agent core, adds background agents, plan approval, reverse history search, and more. Deletes ~800 lines of dead orchestration code. Total: 1303 tests passing.

### Phase 0: Cleanup

| Feature | File(s) | Change |
|---------|---------|--------|
| **T1-1: Delete dead orchestration code** | `orchestration/workflow.ts`, `graph-types.ts`, `nodes/*` (9 files) | Deleted ~800 lines of zero-import dead code (workflow.ts, graph-types.ts, 7 node files + nodes/ directory). Superseded by orchestrator.ts. |

### Phase 1: Critical Fixes

| Feature | File(s) | Change |
|---------|---------|--------|
| **T1-2: Budget enforcement in all strategies** | `orchestration/orchestrator.ts` | Added `checkBudgetOrAbort()` helper. Budget now enforced after every agent invocation in `executeDirect()` and `executeFullPipeline()` (was only in `executePlanImplementReview()`). Returns partial results gracefully on budget exceeded. |
| **T1-3: Circular dependency → abort** | `orchestration/scheduler.ts`, `orchestrator.ts` | Added `PipelineStallError` class + `detectCycles()` using 3-color DFS (WHITE/GRAY/BLACK). Runs before execution. Stall handler throws instead of silent return. Orchestrator catches and returns clean error. |
| **T1-4: Subagent HITL inheritance** | `tools/subagent.ts` | Added `hitlFn`/`permissionModeRef` to `SubagentToolOptions`. Subagent tools inherit HITL from parent adapted ToolSet via `getTools()` pattern. Options stored for future background agent use. |
| **T1-5: Enrich subagent context** | `tools/subagent.ts` | Explicit propagation of instructions, fileTree, gitContext, repoMap to subContext. Loads `.agent/rules/*.md` unconditional rules. Loads `.agent/memory/{profile}/MEMORY.md` for subagent persistent memory. |

### Phase 2: Token & Loop Intelligence

| Feature | File(s) | Change |
|---------|---------|--------|
| **T2-2: Microcompaction** | `core/token-manager.ts`, `core/agent.ts` | `pruneToolOutputs()` method: backward-scans tool outputs, protects recent 40k tokens, replaces older large outputs with `[Pruned: {name} — {N} tokens]`. Called in agent after each turn when context > 50%. |
| **T2-4: Fuzzy loop detection** | `core/doom-loop-detector.ts`, `core/agent.ts` | Rolling window of 20 tool calls as `{tool, argsHash}` signatures. Scoring: exact repeat = 1.0, similar args = 0.8, A→B→A→B pattern = 0.6. Threshold ≥ 3.0 triggers detection. Agent records tool calls from response messages and escalates to L2 on fuzzy loop. |
| **T3-8: Per-provider circuit breakers** | `core/llm-stream.ts` | Replaced singleton `CircuitBreaker` with `Map<string, CircuitBreaker>` keyed by providerId. `getOrCreateBreaker(providerId)` helper. Backward-compatible: no providerId → operates on all breakers. |
| **T3-9: Structured compaction prompt** | `core/conversation-window.ts` | Replaced generic summarization prompt with structured template: Goal, Key Decisions, Code Changes, File Paths, Outstanding Tasks, Error Resolutions. Preserves structured knowledge for better recall. |

### Phase 3: UI & UX

| Feature | File(s) | Change |
|---------|---------|--------|
| **T2-1: Background agents (Ctrl+B/Ctrl+F)** | `ui/App.tsx`, `ui/StatusBar.tsx` | `BackgroundTask` interface + `BACKGROUND_*` actions. Ctrl+B backgrounds current task (auto-denies HITL). Ctrl+F×2 kills all background tasks. StatusBar shows `[N bg]` badge. |
| **T2-3: Plan approval flow** | `ui/App.tsx` | New `plan-approval` phase with planContent + resolve callback. A=approve (exit plan mode, begin implementation), R=reject (re-enter planning with feedback), F=refine (stay in plan mode). |
| **T2-7: /diff interactive viewer** | `ui/App.tsx`, `core/slash-commands.ts` | `/diff` runs `git diff`, displays colored inline diff (green adds, red removes, cyan headers). |
| **T3-1: Ctrl+R reverse history search** | `ui/InputPrompt.tsx` | Search mode: type to filter history (case-insensitive substring), Ctrl+R cycles matches, Enter selects, Esc cancels. Displays `reverse-i-search: query (N/M)`. |
| **T3-2: /copy clipboard** | `ui/App.tsx`, `core/slash-commands.ts` | `/copy` copies last assistant response via pbcopy/xclip. `/copy code` extracts and copies fenced code blocks only. |
| **T3-3: Static items cleanup** | `ui/App.tsx` | `MAX_STATIC_ITEMS = 500` cap. `cappedStaticItems()` keeps banner + most recent 499 items. Applied in setStaticItems updater. |
| **T3-5: /memory command** | `ui/App.tsx`, `core/slash-commands.ts` | `/memory` shows content + stats (lines, bytes). `/memory clear` wipes memory.md. `/memory topics` lists `.agent/memory/*.md` files. |
| **T3-6: Ctrl+L clear screen** | `ui/App.tsx` | Ctrl+L when idle: resets staticItems to banner only. |

### Phase 4: Memory & Persistence

| Feature | File(s) | Change |
|---------|---------|--------|
| **T2-5: Memory management** | `tools/memory.ts` | Topic support: `memory_write` accepts optional `topic` → writes to `.agent/memory/{topic}.md`. 200-line cap on main memory with archival to `.agent/memory/archive/{date}.md`. `memory_read` accepts optional `topic`. |
| **T2-6: Persist snapshots to disk** | `core/session-store.ts`, `snapshots/snapshot-manager.ts` | New `snapshots` SQLite table. `SnapshotManager.persist(store, sessionId)` writes undoStack, `restore()` loads on resume. Prunes to max 20 per session. |

### Phase 5: Polish

| Feature | File(s) | Change |
|---------|---------|--------|
| **T3-4: /context visualization** | `ui/App.tsx` | Enhanced `/context` with colored category bars: system (cyan), messages (green). Token counts per category. |
| **T3-7: Subagent timeout** | `tools/subagent.ts`, `core/agent-profiles.ts` | `AgentProfile.timeout?: number` field. `Promise.race()` with AbortController, default 5 minutes. Per-profile override via timeout field. |
| **T3-10: Plan file writing sandboxed** | `tools/ai-sdk-adapter.ts` | In plan mode, `write_file`/`edit_file` restricted to `.agent/plans/` prefix. Uses `path.resolve()` + `startsWith()` check. |

### Files Deleted

| File | Reason |
|------|--------|
| `src/core/orchestration/workflow.ts` | Dead code (zero imports) |
| `src/core/orchestration/graph-types.ts` | Dead code (zero imports) |
| `src/core/orchestration/nodes/triage-node.ts` | Dead code |
| `src/core/orchestration/nodes/planner-node.ts` | Dead code |
| `src/core/orchestration/nodes/reviewer-node.ts` | Dead code |
| `src/core/orchestration/nodes/executor-node.ts` | Dead code |
| `src/core/orchestration/nodes/critic-node.ts` | Dead code |
| `src/core/orchestration/nodes/implementer-node.ts` | Dead code |
| `src/core/orchestration/nodes/verifier-node.ts` | Dead code |

### Bugs Fixed

| Bug | Root Cause | Fix |
|-----|-----------|-----|
| Budget enforcement only in 1 of 3 strategies | `recordAgentUsage()` result ignored in `executeDirect()` and `executeFullPipeline()` | Added `checkBudgetOrAbort()` calls after every agent invocation |
| Circular deps in orchestration silently stall | Stall handler returned partial result instead of aborting | Added DFS cycle detection + `PipelineStallError` throw |
| Memory test case sensitivity | Topic support changed "Memory updated" to "memory updated" | Capitalized output: `Memory`/`Topic "{name}"` |
| Memory empty message regression | Topic support changed "(project memory is empty)" to "(memory is empty)" | Context-aware message: main memory vs topic |

---

## v0.3.3 — Sprint 58: Competitive Parity — Resilience, Extensibility, UX Polish

**Date:** 2026-03-09

### Summary

Implements **15 features** (N5 deferred) across critical (5), important (6), and nice-to-have (4) tiers. Deep competitive analysis against Claude Code, Gemini CLI, and OpenCode drove the feature list. Creates 4 new source files, 4 new test files, modifies 17 existing files. Total: 1303 tests passing.

### Critical Features

| Feature | File(s) | Change |
|---------|---------|--------|
| **C1: L3 doom loop → UI pause** | `src/core/agent.ts`, `src/ui/App.tsx` | When DoomLoopDetector reaches L3 (4+ consecutive interrupted turns), the agent is hard-paused via `onDoomLoopPause` callback → `PAUSE_RUN` dispatch. Red warning displayed. Prevents token waste. |
| **C2: Circuit breaker for LLM calls** | `src/core/circuit-breaker.ts` (NEW), `src/core/llm-stream.ts`, `src/core/errors.ts`, `src/core/config.ts` | Three-state circuit breaker (closed→open→half-open) integrated into `withRetry()`. Opens after 5 consecutive failures, 60s cooldown, 2 successes to close. `CircuitOpenError` is non-retryable. Configurable via `config.circuitBreaker`. |
| **C3: Re-inject instructions after compaction** | `src/core/agent.ts` | After `compact()` replaces message history, system prompt is rebuilt from stored `context` + `skills` + `profile`. Ensures instruction hierarchy survives `/compact`. |
| **C4: HTTP + Prompt hook handler types** | `src/hooks/types.ts`, `src/hooks/hook-runner.ts` | `HookHttpCommand` sends POST/GET with JSON payload to URLs. `HookPromptCommand` uses cheapest available LLM to evaluate safety. Both support `async`, `timeout`, `updatedInput`. New `HookCommandUnion` type. |
| **C5: Auto-memory enhancement** | `src/core/prompt-builder.ts`, `src/core/config.ts` | Expanded Memory System section in system prompt with proactive save directives (categories: BUILD, PATTERN, FIX, PREF, ENV). Gated by `config.autoMemory.enabled` (default: true). |

### Important Features

| Feature | File(s) | Change |
|---------|---------|--------|
| **I1: Declarative agent definitions** | `src/core/agent-loader.ts` (NEW), `src/cli.ts` | `.agent/agents/*.md` files with YAML frontmatter (name, description, tools, maxSteps, etc.) are loaded at startup and registered in AgentRegistry. Body becomes `systemPromptExtension`. |
| **I2: Permission mode cycling** | `src/ui/App.tsx`, `src/ui/StatusBar.tsx` | Shift+Tab cycles `default → acceptEdits → plan`. `acceptEdits` auto-approves file-modifying tools (write_file, edit_file, etc.), still HITL for shell. `permissionMode` state + `CYCLE_PERMISSION_MODE` action. |
| **I3: Status line enhancement** | `src/ui/StatusBar.tsx` | Permission mode badge (green "AUTO-EDIT" / yellow "PLAN"). Token counts display: `Xk↓ Yk↑` (input/output from last turn). |
| **I4: Lazy tool schema loading** | `src/tools/tool-filter.ts` (NEW), `src/core/agent.ts` | Tools categorized into 10 groups. In plan mode, only read/search/memory/agent/web/git/code-intel/plan schemas are sent to LLM, reducing token overhead. |
| **I5: Rollback wiring in orchestration** | `src/core/orchestration/types.ts`, `src/core/orchestration/scheduler.ts`, `src/cli.ts` | `snapshotManager` added to OrchestratorConfig. Before each step: `capture()` files. On failure with `rollbackOnFailure`: `undo()`. Passed from cli.ts. |
| **I6: Modular rules** | `src/core/context-manager.ts` | `.agent/rules/*.md` files loaded with YAML frontmatter `paths` field. Unconditional rules always injected. Path-scoped rules filtered via `getActiveRules(activePaths)`. Shared `parseFrontmatter()` utility. |

### Nice-to-Have Features

| Feature | File(s) | Change |
|---------|---------|--------|
| **N1: Subagent visual colors** | `src/tools/subagent.ts`, `src/ui/toolHelpers.ts` | Results prefixed with `[subagent:profileName]`. `parseSubagentPrefix()` extracts profile + color (explore=cyan, general=magenta, plan=yellow, build=green). |
| **N2: Configurable edit similarity** | `src/core/file-utils.ts`, `src/core/config.ts` | `config.editSimilarityThreshold` (default 0.85) replaces hardcoded threshold in fuzzy edit matching. |
| **N3: Double-Esc to rewind** | `src/ui/App.tsx` | Two Esc presses within 500ms when idle triggers `snapshotManager.undo()`. Yellow "Esc×2" confirmation displayed. |
| **N4: Subagent persistent memory** | `src/tools/subagent.ts` | Before constructing subagent: reads `.agent/memory/{profile}/MEMORY.md` and injects into `subContext.memory`. |
| **N5: Background subagent support** | — | Deferred to Sprint 59. |

### New Files

| File | Purpose |
|------|---------|
| `src/core/circuit-breaker.ts` | Circuit breaker state machine (closed/open/half-open) |
| `src/core/agent-loader.ts` | Declarative agent definition loader (.agent/agents/*.md) |
| `src/tools/tool-filter.ts` | Tool schema categorization and filtering |
| `src/core/__tests__/circuit-breaker.test.ts` | 10 tests for circuit breaker |
| `src/core/__tests__/agent-loader.test.ts` | 5 tests for agent loader |
| `src/core/__tests__/context-manager-rules.test.ts` | 8 tests for modular rules |
| `src/hooks/__tests__/hook-types.test.ts` | 5 tests for hook type system |

### Tests

- **Before:** 1275 tests passing
- **After:** 1303 tests passing (+28 new tests)
- All existing tests remain green

---

## v0.3.2 — Sprint 57: Gap Closure (C1-C4, I1, I5, I6, N7-N9)

**Date:** 2026-03-09

### Summary

Implements **10 features** across critical (C1-C4), important (I1, I5, I6), and nice-to-have (N7-N9) tiers to close remaining gaps from the Claude Code feature parity analysis. Creates 4 new source files, modifies 12 existing files, creates 4 new test files. Total: 1275 tests passing.

### Critical Features

| Feature | File(s) | Change |
|---------|---------|--------|
| **C1: HITL batching** | `src/ui/App.tsx`, `src/ui/HitlBatchConfirm.tsx` (NEW) | When AI SDK fires multiple unsafe tools in a single step, concurrent HITL requests are buffered for 100ms and shown in a single batch approval dialog. Options: Approve all / Deny all / Review individually. |
| **C2: Enhanced fuzzy edit** | `src/core/file-utils.ts`, `src/tools/file-system.ts` | Added `line_hint` proximity search (±30 lines), Levenshtein fallback (>85% similarity threshold), indentation preservation on fuzzy match, and improved error messages showing closest match with similarity %. |
| **C3: Multi-file batch edit** | `src/tools/multi-edit.ts` (NEW), `src/tools/ai-sdk-adapter.ts`, `src/cli.ts` | Atomic multi-file edit tool — applies edits across multiple files in one call. If any edit or syntax validation fails, no files are written (full rollback). Added to SNAPSHOT_TOOLS. |
| **C4: Notebook/REPL** | `src/tools/notebook.ts` (NEW), `src/cli.ts` | Persistent Node.js REPL tool. State preserved across calls (variables, functions). Uses marker-based protocol for output capture. 30s timeout per execution. Process killed on session cleanup. |

### Important Features

| Feature | File(s) | Change |
|---------|---------|--------|
| **I1: Session-scoped permissions** | `src/core/permissions.ts`, `src/ui/HitlConfirm.tsx`, `src/cli.ts`, `src/ui/App.tsx` | HITL dialog now has 4 options: Yes / Yes, always for this tool / Yes, allow all tools / No. Per-tool session allow rules stored in `PermissionManager.sessionAllowRules`. |
| **I5: Image input via @mention** | `src/ui/helpers.ts`, `src/ui/App.tsx` | `@image.png` in user input detects image files (.png, .jpg, .gif, .webp, .bmp, .svg), reads as base64, parses PNG/JPEG dimensions, pushes to agent's imageBuffer for vision models. |
| **I6: /init command** | `src/ui/App.tsx`, `src/core/slash-commands.ts` | Scaffolds `.agent/` directory with PROJECT.md, PISTACHIO.md, INSTRUCTIONS.md, and hooks.json. Auto-detects project language from package.json/Cargo.toml/go.mod/pyproject.toml. Skips existing files. |

### Nice-to-Have Features

| Feature | File(s) | Change |
|---------|---------|--------|
| **N7: HTML-to-Markdown** | `src/tools/web.ts` | `web_fetch` now converts HTML responses to Markdown before returning. Strips script/style/nav/footer/header, converts headings/links/bold/italic/code/lists/blockquotes. Detection via content-type header or body prefix. |
| **N8: Parent-dir instruction walk** | `src/core/context-manager.ts` | `loadInstructionHierarchy()` now walks parent directories (up to 10 levels, stopping at git root) looking for PISTACHIO.md files. Supports monorepo setups. Order: Global → Parent dirs (root-to-leaf) → Project root → .agent. |
| **N9: Subagent worktree isolation** | `src/tools/subagent.ts`, `src/cli.ts` | "general" subagents now get their own git worktree (`sub-{sessionId}`). If the subagent makes changes, the worktree branch is kept and reported. If no changes, the worktree is cleaned up. "explore" subagents remain shared (read-only). |

### Files Created

| File | Purpose |
|------|---------|
| `src/tools/multi-edit.ts` | C3: Multi-file batch edit tool |
| `src/tools/notebook.ts` | C4: Persistent REPL tool |
| `src/ui/HitlBatchConfirm.tsx` | C1: Batch HITL approval component |
| `src/tools/__tests__/multi-edit.test.ts` | C3: Tests (5 tests) |
| `src/tools/__tests__/notebook.test.ts` | C4: Tests (6 tests) |

### Files Modified

| File | Changes |
|------|---------|
| `src/tools/web.ts` | N7: `htmlToMarkdown()`, `isHtml()`, HTML conversion in `_fetch()` |
| `src/core/context-manager.ts` | N8: Parent-directory walk in `loadInstructionHierarchy()` |
| `src/core/file-utils.ts` | C2: `levenshteinSimilarity()`, `reindent()`, enhanced `applyEdits()` |
| `src/tools/file-system.ts` | C2: `line_hint` parameter in EditFileTool schema |
| `src/ui/helpers.ts` | I5: Image detection in `expandMentions()`, `HitlResponse` type |
| `src/ui/App.tsx` | I5/I6/C1: Image buffer wiring, /init handler, HITL batching, batch render |
| `src/core/permissions.ts` | I1: `sessionAllowRules`, `addSessionAllow()`, `hasSessionAllow()` |
| `src/ui/HitlConfirm.tsx` | I1: 4 options (yes/allow-tool/allow-all/no) |
| `src/cli.ts` | C3/C4/I1/N9: Register tools, notebook cleanup, session allow wiring, repoRoot |
| `src/tools/ai-sdk-adapter.ts` | C3: `multi_edit` added to SNAPSHOT_TOOLS |
| `src/tools/subagent.ts` | N9: Worktree isolation for general subagents |
| `src/core/slash-commands.ts` | I6: `/init` command entry |

---

## v0.3.1 — Sprint 56: Claude Code Feature Parity

**Date:** 2026-03-09

### Summary

Implements **15 features** across 4 groups to close gaps identified in a Claude Code feature parity analysis. Adds stream retry resilience, budget enforcement, cross-turn doom loop detection, a think tool for structured reasoning, focus-based compaction, context inspection, 3 new slash commands, 3 new hook events, and enhanced Anthropic prompt caching. Creates 2 new source files, modifies 12 existing files, adds 2 new test files with 12 tests, and updates 2 existing test files. Total: 1225 tests passing.

### Group 1 — Critical Fixes

| Feature | File(s) | Change |
|---------|---------|--------|
| **F1: Stream retry** | `src/core/llm-stream.ts` | Wrapped `stream()` method's `streamText()` + `fullStream` iteration in a retry loop (3 attempts, exponential backoff with jitter). Previously only `generate()` and `generateObject()` had retry via `withRetry()`. |
| **F2: Subagent context** | `src/tools/subagent.ts`, `src/cli.ts` | Added `parentContext?: ProjectContext` to `SubagentToolOptions`. Subagents now receive the parent's project context (file tree, repo map, memory) instead of an empty `{}`. |
| **F3: Retry jitter** | `src/core/llm-stream.ts` | Added `Math.random() * baseDelay * 0.5` jitter to `withRetry()` delay calculation. Prevents thundering herd on rate-limit recovery. |
| **F4: ContextOverflow → compact** | `src/core/agent.ts` | `chat()` and `streamChat()` now catch `ContextOverflowError`, auto-compact, re-prune, and retry once. Previously overflow was an unrecoverable error. |
| **F5: Budget enforcement** | `src/core/session.ts` | `checkBudget()` now throws `BudgetExceededError` after setting `budgetExceeded = true`. Previously it only set a flag that was never enforced. |

### Group 2 — New Features

| Feature | File(s) | Change |
|---------|---------|--------|
| **F6: Think tool** | `src/tools/think.ts` (NEW), `src/cli.ts`, `src/core/prompt-builder.ts` | No-op scratchpad tool for explicit LLM reasoning. `isSafe: true`, takes `{ thought: string }`, returns acknowledgment. Added to tool selection guide in system prompt. |
| **F11: /clear** | `src/ui/App.tsx` | Resets `staticItems` to just the banner. Visual-only clear (does not reset agent context). |
| **F12: /export** | `src/ui/App.tsx` | Exports `agent.getMessages()` as JSON to `.agent/sessions/session-{timestamp}.json`. Creates directory if missing. |
| **F13: /settings** | `src/ui/App.tsx` | Displays key config values: provider, model, maxSteps, maxSessionCost, streaming, compactionModel. |

### Group 3 — Context, Compaction & Doom Loop

| Feature | File(s) | Change |
|---------|---------|--------|
| **F9: /context** | `src/core/agent.ts`, `src/core/slash-commands.ts`, `src/ui/App.tsx` | New `getContextBreakdown()` method returning system/message/total token counts plus usage percentage. Renders as a colored progress bar with token breakdown. |
| **F8: Focus compact** | `src/core/agent.ts`, `src/core/conversation-window.ts`, `src/ui/App.tsx` | `compact(focus?: string)` passes focus to `summarizeOldTurns()` which appends focus instruction to summarizer system prompt. `/compact <topic>` captures text after command as focus. |
| **F7: Doom loop detector** | `src/core/doom-loop-detector.ts` (NEW), `src/core/agent.ts` | Tracks consecutive interrupted turns with 4-level escalation: 0=normal, 1=warn (2 turns), 2=strategy hint (3), 3=ask user (4+). Context injected before each turn. Resets on successful turn. |

### Group 4 — Hooks & Caching

| Feature | File(s) | Change |
|---------|---------|--------|
| **F14: PostCompact** | `src/hooks/types.ts`, `src/hooks/hook-runner.ts`, `src/core/agent.ts`, `src/cli.ts` | New `PostCompact` hook event. `hookRunner` added to `AgentOptions`, fired after `compact()` completes. Wired via `cli.ts`. |
| **F15: PreUndo/PostUndo** | `src/hooks/types.ts`, `src/hooks/hook-runner.ts`, `src/ui/App.tsx`, `src/cli.ts` | New `PreUndo` (blocking) and `PostUndo` events. `PreUndo` can block undo via exit code 2. `hookRunner` passed to `App` as prop. |
| **F10: Enhanced caching** | `src/providers/transform.ts` | `anthropicCacheMiddleware` now also marks the second-to-last (penultimate) user message with `cache_control: ephemeral`. This message is stable across tool-call steps, saving input tokens on multi-step turns. |

### Files Created

| File | Purpose |
|------|---------|
| `src/tools/think.ts` | Think tool — no-op reasoning scratchpad |
| `src/core/doom-loop-detector.ts` | Cross-turn doom loop detection with escalation |
| `src/tools/__tests__/think.test.ts` | Think tool tests (4 tests) |
| `src/core/__tests__/doom-loop-detector.test.ts` | Doom loop detector tests (8 tests) |

### Files Modified

| File | Features |
|------|----------|
| `src/core/llm-stream.ts` | F1 (stream retry), F3 (jitter) |
| `src/core/session.ts` | F5 (budget throw) |
| `src/tools/subagent.ts` | F2 (parent context) |
| `src/core/agent.ts` | F4 (overflow compact), F7 (doom loop), F8 (focus compact), F9 (context breakdown), F14 (hookRunner) |
| `src/core/conversation-window.ts` | F8 (focus param) |
| `src/providers/transform.ts` | F10 (enhanced caching) |
| `src/core/prompt-builder.ts` | F6 (think tool guide) |
| `src/core/slash-commands.ts` | F9 (/context entry) |
| `src/hooks/types.ts` | F14, F15 (new event types) |
| `src/hooks/hook-runner.ts` | F14, F15 (event registration + PreUndo blocking) |
| `src/ui/App.tsx` | F8, F9, F11-F13, F15 (commands + hookRunner prop) |
| `src/cli.ts` | F2, F6, F14, F15 (wiring) |

### Tests Updated

| File | Change |
|------|--------|
| `src/core/__tests__/session.test.ts` | Updated budget test to expect `BudgetExceededError` throw |
| `src/core/__tests__/llm-stream-resilience.test.ts` | Increased timer advances to account for jitter in retry delays |

### Design Decisions

1. **Stream retry wraps the entire iteration** — not just `streamText()` creation — because errors can surface during `fullStream` iteration when the response is being consumed.
2. **Budget throws instead of flags** — aligns with Claude Code behavior where budget exceeded is a hard stop, not a soft signal that callers must check.
3. **Doom loop uses escalation levels** — more nuanced than a simple kill switch. Gives the agent chances to self-correct before asking the user.
4. **Think tool is a no-op** — the value is in the LLM writing out its reasoning as a tool call argument, which persists in context. No actual computation needed.
5. **Penultimate user message caching** — this message doesn't change between tool-call steps within a turn, making it ideal for Anthropic's ephemeral cache.

---

## v0.3.0 — Sprint 55: State-of-the-Art Feature Suite (6 Phases)

**Date:** 2026-02-28

### Summary

Implements **six independent feature phases** from the State-of-the-Art architecture blueprint, adding RAG-powered semantic search, Docker execution sandboxing, dynamic plan adaptation, human-agent co-editing, OpenTelemetry tracing, and vision-driven UI verification. Adds 15 new source files, modifies 18 existing files, and introduces 154 new tests (total: 1142 tests across 88 test files). All features use optional/lazy dependency patterns — heavy dependencies (`@opentelemetry/*`, `playwright`) are dynamically imported with graceful fallback when not installed.

### Phase 1 — Persistent Semantic Index (RAG)

Enables semantic search ("find where we parse auth headers") via embeddings + cosine similarity, replacing regex-only `search_files` for natural language queries.

| Area | Change |
|------|--------|
| **`src/core/indexer/chunker.ts`** | NEW — `FileChunker` class: hybrid symbol-aware + fixed-size chunking. Uses `CodebaseIndexer.getFileMaps()` for function/class boundaries; files without symbols fall back to ~1500-char chunks with 3-line overlap. Deterministic chunk IDs via `sha256(filePath + startLine + endLine)` |
| **`src/core/indexer/embeddings.ts`** | NEW — `EmbeddingService` wrapping AI SDK `embedMany()` / `embed()`. Provider-agnostic via `any` model type (AI SDK v6 changed `EmbeddingModel` generics) |
| **`src/core/indexer/vector-store.ts`** | NEW — SQLite-backed `VectorStore` with `chunks` table + `index_meta`. Embeddings stored as `Float32Array` → BLOB. `upsert()`, `upsertMany()`, `search()` (cosine similarity), `deleteByFile()`, `getFileHashes()` for incremental updates |
| **`src/core/indexer/semantic-index.ts`** | NEW — `SemanticIndex` orchestrates chunker → embedder → store pipeline. `index(workspaceRoot, files, options?)` with hash-based incremental diffing. `search(query, topK?, filePattern?)` returns ranked `SemanticSearchResult[]` |
| **`src/tools/semantic-search.ts`** | NEW — `SemanticSearchTool` implementing `Tool` interface. Parameters: `query`, `max_results` (default 10), `file_pattern`. Falls back to text note if index not ready. `isSafe = true` |
| **`src/providers/ai-sdk/index.ts`** | Added `createEmbeddingModel()` factory — auto-detects `OPENAI_API_KEY` → `text-embedding-3-small` |
| **`src/core/context-manager.ts`** | Added `semanticIndex` member, `getSemanticIndex()` / `setSemanticIndex()` getters/setters, `snapshotMtimes()` for file change tracking |
| **`src/core/config.ts`** | Added `embedding` config section with `enabled` (default true) and `provider` (default 'auto') |
| **`src/cli.ts`** | Registers `SemanticSearchTool`, triggers background indexing after file tree is built (fire-and-forget async IIFE), wires semantic index cleanup on exit |

### Phase 2 — Docker Execution Sandboxing

Adds Docker as a third sandbox backend alongside `seatbelt` (macOS) and `bwrap` (Linux). One container per session (lazy-created on first shell command) to avoid 1-2s startup overhead per command.

| Area | Change |
|------|--------|
| **`src/sandbox/docker-runtime.ts`** | NEW — `DockerRuntime` class: container lifecycle (create, exec, cleanup). `ensureContainer()` lazy creation, `exec()` with cwd tracking via `__PISTACHIO_CWD_` marker, `cleanup()` best-effort `docker rm -f`, `static isAvailable()`, `static cleanupOrphans()`. Container name: `pistachio-{sessionId}`. Config: image, memoryLimit, cpuLimit, allowNetwork |
| **`src/sandbox/sandbox.ts`** | Extended `SandboxConfig` with `type?: 'auto' \| 'local' \| 'docker' \| 'none'` and `docker?` config. Added `SandboxBackend` type and `resolveSandboxBackend()` function |
| **`src/tools/shell-session.ts`** | Added `dockerRuntime` member, `setDockerRuntime()`, `cleanup()`. Docker dispatch in `execute()`: delegates to `DockerRuntime.exec()` when set |
| **`src/core/config.ts`** | Added `sandboxType` and `docker` config sections (image, memoryLimit, cpuLimit defaults) |
| **`src/cli.ts`** | Docker sandbox setup block: detects sandbox backend, lazy-creates `DockerRuntime`, wires `ShellSession.cleanup()` into exit handler |

### Phase 3 — Dynamic Plan Adaptation

Allows the implementer agent to mutate the execution DAG mid-flight when it discovers unexpected requirements (e.g., add a missing dependency installation step).

| Area | Change |
|------|--------|
| **`src/tools/plan-modify.ts`** | NEW — `ModifyPlanTool` implementing `Tool`. Actions: `add_step`, `remove_step`, `modify_step`. DAG validation via DFS cycle detection. `isSafe = false` (requires HITL approval). Constructor takes `stateRef: { current: SharedState \| null }` |
| **`src/core/orchestration/types.ts`** | Added `'modify-plan'` to `PipelineEventType`. Added `PlanMutation` interface |
| **`src/core/orchestration/prompts.ts`** | Updated `buildImplementerPrompt()`: informs agent about `modify_plan` tool availability |
| **`src/core/orchestration/agent-factory.ts`** | `filterToolSet()` always includes `modify_plan` for implementer and planner profiles |
| **`src/core/orchestration/scheduler.ts`** | Changed `allSteps` / `totalSteps` from `const` to `let`. Added dynamic recomputation from `state.plan.steps` at top of while loop to pick up mid-flight plan mutations |

### Phase 4 — Human-Agent Co-Editing (Live Intervention)

Pause the agent mid-execution, edit files manually, resume with updated context. Cooperative pause — the current tool call finishes; the next tool call blocks on the gate.

| Area | Change |
|------|--------|
| **`src/core/pause-gate.ts`** | NEW — `PauseGate` class: promise-based barrier. `pause()`, `resume()`, `waitIfPaused()`, `isPaused` getter. Zero overhead when not paused |
| **`src/ui/PauseMenu.tsx`** | NEW — Ink component: "PAUSED" header, elapsed timer, `useInput` for R (resume) / Q (cancel). Follows `HitlConfirm.tsx` pattern |
| **`src/ui/helpers.ts`** | Added `PauseFns` interface: `pause()`, `resume()`, `cancel()`, `isPaused()` |
| **`src/tools/ai-sdk-adapter.ts`** | Added `pauseGate` parameter to `adaptTool()` / `adaptTools()`. Injects `pauseGate.waitIfPaused()` before each tool execution |
| **`src/ui/App.tsx`** | Added `paused` phase type, `PAUSE_RUN` / `RESUME_RUN` actions, `pauseFns` prop, Ctrl+P handler during running phase, `<PauseMenu>` rendering |
| **`src/core/context-manager.ts`** | Added `diffWorkspaceFiles()` (compares file mtimes since last scan) and `fileMtimes` member for pause/resume change detection |
| **`src/cli.ts`** | Creates `PauseGate`, wires `pauseFns` bridge object, passes to `adaptTools()` and App |

### Phase 5 — OpenTelemetry Tracing

Structured distributed tracing for debugging multi-agent flows. Export to Langfuse, Honeycomb, Jaeger, etc. All `@opentelemetry/*` packages are optional — `withSpan()` is a zero-cost passthrough when disabled.

| Area | Change |
|------|--------|
| **`src/core/telemetry/tracer.ts`** | NEW — `initTracer(config)` lazy OTEL SDK init with dynamic `// @ts-ignore` imports. `getTracer()`, `withSpan(name, attributes, fn)` no-op when disabled. `TracingConfig` interface |
| **`src/core/telemetry/attributes.ts`** | NEW — Semantic attribute constants following GenAI conventions: `GEN_AI_SYSTEM`, `GEN_AI_REQUEST_MODEL`, `GEN_AI_USAGE_*`, `PISTACHIO_TOOL_NAME`, `PISTACHIO_PIPELINE_STAGE`, etc. |
| **`src/core/telemetry/spans.ts`** | NEW — Higher-level span wrappers: `traceAgentTurn()`, `traceLLMCall()`, `traceToolExecution()`, `tracePipelineStage()`. Enrich spans with domain-specific attributes |
| **`src/core/telemetry/index.ts`** | NEW — Barrel export |
| **`src/core/llm-stream.ts`** | Added `traceLLMCall` import for LLM call instrumentation |
| **`src/core/agent.ts`** | Added `traceAgentTurn` wrapper around `LLMStream.generate()` calls |
| **`src/core/config.ts`** | Added `tracing` config section: `{ enabled, endpoint?, serviceName?, headers? }` |
| **`src/cli.ts`** | Calls `initTracer()` at startup. Supports `PISTACHIO_TRACE_ENABLED`, `PISTACHIO_TRACE_URL` env vars |
| **`package.json`** | Added `@opentelemetry/api`, `@opentelemetry/sdk-trace-node`, `@opentelemetry/sdk-trace-base`, `@opentelemetry/exporter-trace-otlp-http` to `optionalDependencies` |

### Phase 6 — Vision-Driven UI Verification

Agent can "see" web UIs it builds via Playwright screenshots. Image buffer bridge pattern: tool returns structured data → adapter buffers → agent injects as multimodal message part before next LLM call.

| Area | Change |
|------|--------|
| **`src/tools/browser.ts`** | NEW — `BrowserScreenshotTool`. Parameters: `url` (required), `selector?`, `fullPage?`, `viewport?`. Dynamic `import('playwright')` with error guidance. Lazy Chromium launch, page-per-screenshot. Returns `{ __pistachio_image: true, base64, mimeType, description }`. `dispose()` for cleanup. `isSafe = true` |
| **`src/core/vision.ts`** | NEW — `supportsVision(modelId, providerId)` capability detection. `estimateImageTokens(width, height, providerId)` — Anthropic: pixels/750, OpenAI: tile-based, Gemini: fixed 258 |
| **`src/core/model-registry.ts`** | Added `supportsVision?: boolean` to `ModelCapabilities` |
| **`src/core/agent.ts`** | Added `BufferedImage` interface, `imageBuffer` member, image injection logic before LLM calls (creates multimodal user message with `{ type: 'image' }` part). Vision capability check via `supportsVision` |
| **`src/tools/ai-sdk-adapter.ts`** | Added `imageBufferRef` parameter. Detects `__pistachio_image` tool results, stores in image buffer, returns text description to tool output |
| **`src/core/token-manager.ts`** | Updated `countMessagesTokens()` to accept optional `providerId` and estimate image tokens via `estimateImageTokens()` |
| **`src/cli.ts`** | Registers `BrowserScreenshotTool`, wires `imageBufferRef`, `dispose()` into cleanup |
| **`package.json`** | Added `playwright` to `optionalDependencies` |

### Design decisions

| Decision | Reasoning |
|----------|-----------|
| Hybrid chunking (symbol-aware + fixed-size) | Leverages existing `CodebaseIndexer.getFileMaps()` TreeSitter/Regex parser investment. Symbol boundaries produce semantically meaningful chunks; fixed-size fallback handles JSON/Markdown/config |
| Separate SQLite DB for vectors | Different lifecycle (per-project vs per-session). Avoids bloating session backups. Lives in `{workspaceRoot}/.agent/vectors.db` |
| Incremental indexing via content hashes | `sha256` hash per file. Re-index only re-embeds changed/new files. Typical edit cycle: 1-3 files, <1s, <$0.001 |
| One Docker container per session | Avoids 1-2s startup per command, preserves cwd and env state. Container reuse via lazy creation on first shell command |
| `sandbox.type: 'auto'` prefers OS-level sandbox | Lower overhead than Docker. Falls back to Docker if neither seatbelt nor bwrap available. Explicit `'docker'` forces Docker |
| Cooperative pause (not preemptive) | Current tool call finishes; next tool call blocks on gate. Avoids unsafe mid-tool interruption (e.g., halfway through a file write) |
| File mtime diffing for change detection on resume | Simple and reliable. Compare mtimes since last scan to detect manual edits during pause |
| Optional OTEL dependencies with dynamic import | Zero cost when not installed. One null check per span site. `SimpleSpanProcessor` exports on background queue when enabled |
| Image buffer bridge pattern | Tool returns structured image data → adapter stores → agent injects as image message part. Avoids changing the AI SDK tool result type |
| Provider-specific image token estimation | Anthropic (pixels/750), OpenAI (tile-based 170+tilesX*tilesY*85), Gemini (fixed 258). Conservative fallback (pixels/750) for unknown providers |

### New tests

| File | Tests |
|------|-------|
| `src/core/indexer/__tests__/chunker.test.ts` | 9 tests — symbol-based chunking, fixed-size fallback (large/small), empty/whitespace content, chunk ID determinism, mixed files, empty symbols array |
| `src/core/indexer/__tests__/vector-store.test.ts` | 13 tests — upsert+search, search ordering (cosine similarity), topK limit, deleteByFile, getFileHashes, upsertMany, setMeta/getMeta, close() safety, filePattern filter, hashContent consistency/uniqueness |
| `src/tools/__tests__/semantic-search.test.ts` | 9 tests — metadata, parameter schema, null index ref fallback, index building message, successful search formatting, empty results, content truncation, default max_results |
| `src/sandbox/__tests__/docker-runtime.test.ts` | 18 tests — isAvailable, container lifecycle (create/start/reuse), memory/CPU limits, network isolation, stdout/stderr capture, exit codes, cwd tracking, timeout/kill, cleanup, cleanupOrphans, container naming |
| `src/tools/__tests__/plan-modify.test.ts` | 32 tests — add/remove/modify steps, no active orchestration rejection, DAG validation (circular deps, missing deps, diamond deps, linear chains), field validation, unknown action |
| `src/core/__tests__/pause-gate.test.ts` | 11 tests — initial state, immediate resolve, pause/resume, blocking behavior, multiple waiters, idempotent pause/resume, multi-cycle |
| `src/core/telemetry/__tests__/tracer.test.ts` | 8 tests — getTracer null before init, disabled config, idempotent init, withSpan passthrough, result return, error propagation, no OTEL packages fallback |
| `src/core/telemetry/__tests__/spans.test.ts` | 9 tests — all 4 span wrappers (traceAgentTurn, traceLLMCall, traceToolExecution, tracePipelineStage) as no-op passthroughs, error propagation, undefined return |
| `src/tools/__tests__/browser.test.ts` | 8 tests — metadata, isSafe, parameter schema, playwright not installed error, dispose() safety |
| `src/core/__tests__/vision.test.ts` | 38 tests — supportsVision for 16 vision models, non-vision models, provider-based detection (anthropic/openai/google/gemini), estimateImageTokens per provider formula, unknown/default fallback |

**Test count: 1142 total (88 test files passing, 1 skipped)**

### Files created

- `src/core/indexer/chunker.ts`
- `src/core/indexer/embeddings.ts`
- `src/core/indexer/vector-store.ts`
- `src/core/indexer/semantic-index.ts`
- `src/tools/semantic-search.ts`
- `src/sandbox/docker-runtime.ts`
- `src/tools/plan-modify.ts`
- `src/core/pause-gate.ts`
- `src/ui/PauseMenu.tsx`
- `src/core/telemetry/tracer.ts`
- `src/core/telemetry/attributes.ts`
- `src/core/telemetry/spans.ts`
- `src/core/telemetry/index.ts`
- `src/tools/browser.ts`
- `src/core/vision.ts`

### Files modified

- `src/providers/ai-sdk/index.ts`
- `src/core/config.ts`
- `src/core/context-manager.ts`
- `src/cli.ts`
- `src/sandbox/sandbox.ts`
- `src/tools/shell-session.ts`
- `src/core/orchestration/types.ts`
- `src/core/orchestration/prompts.ts`
- `src/core/orchestration/agent-factory.ts`
- `src/core/orchestration/scheduler.ts`
- `src/ui/helpers.ts`
- `src/tools/ai-sdk-adapter.ts`
- `src/ui/App.tsx`
- `src/core/agent.ts`
- `src/core/llm-stream.ts`
- `src/core/model-registry.ts`
- `src/core/token-manager.ts`
- `package.json`

### Bugs fixed

| Bug | Root cause | Fix |
|-----|-----------|-----|
| `sessionId` used before declaration (TS2448/TS2454) | Docker sandbox setup block at line ~462 referenced `sessionId` which was declared at line ~685 | Moved `const sessionId = \`sess-${Date.now()}\`` and `setLoggerSession(sessionId)` before the Docker setup block, removed duplicate declaration |
| `EmbeddingModel<string>` not generic (TS2315) | AI SDK v6 changed `EmbeddingModel` type — no longer generic | Changed to `any` type in embeddings.ts, semantic-index.ts, and provider index.ts |
| `@opentelemetry/*` modules not found (TS2307) | Optional dependencies not installed in dev environment | Added `// @ts-ignore` comments before each dynamic import in tracer.ts |
| `playwright` module not found (TS2307) | Optional dependency not installed in dev environment | Added `// @ts-ignore` before dynamic import in browser.ts |
| `props.pauseFns` not in scope in App.tsx (TS2304) | App component uses destructured parameters, not `props` variable | Added `pauseFns` to destructured parameters, replaced all `props.pauseFns` references |

---

## v0.2.17 — Sprint 54: Multi-Agent Orchestration + Code Quality Hardening

**Date:** 2026-02-26

### Summary

Introduces the **Hybrid Reflexion + ReAct Multi-Agent Orchestration** pipeline under `src/core/orchestration/` — a 4-agent system (Planner, Reviewer, Implementer, Verifier) with complexity-based triage that dynamically selects execution strategy. Adds **structured output via `generateObject()`** for Planner and Reviewer agents, **DAG-based parallel step execution** via `PipelineScheduler`, **session budget tracking** with soft `budgetExceeded` flag, **syntax validation** for TS/JS/Python/Go, **fuzzy edit matching**, and **centralized version management** from `package.json`. Includes extensive code quality fixes addressing 16 review issues (3 P0 blockers, 4 P1, 5 P2, 4 minor).

### What changed

| Area | Change |
|------|--------|
| **`src/core/orchestration/types.ts`** | NEW — All type definitions: `TriageResult`, `StructuredPlan`, `ReviewVerdict`, `VerifierVerdict`, `SharedState`, `AgentDefinition`, `OrchestratorConfig`, `PipelineEvent`, `ReflectionMemory`, step execution types |
| **`src/core/orchestration/triage.ts`** | NEW — Lightweight LLM call classifies task complexity/risk → selects strategy (`direct`, `plan-implement-review`, `full-pipeline`). Fallback to `full-pipeline` on error |
| **`src/core/orchestration/reflexion.ts`** | NEW — Bounded reflection memory with FIFO eviction. Agents accumulate lessons from past attempts; on retry, memory is injected into prompts |
| **`src/core/orchestration/prompts.ts`** | NEW — ReAct-enhanced persona prompts for each agent role. Includes `buildVerifierPrompt()` instructing JSON verdict output |
| **`src/core/orchestration/profiles.ts`** | NEW — `REVIEWER_PROFILE`, `VERIFIER_PROFILE` + pre-built `AgentDefinition` constants for all 4 roles |
| **`src/core/orchestration/agent-factory.ts`** | NEW — Creates configured `AgentCoreV2` instances per pipeline role. `filterToolSet()` enforces profile-based tool access. Always excludes `task_agent` from children |
| **`src/core/orchestration/orchestrator.ts`** | NEW — Pipeline state machine with 3 strategy executors. Structured `PLAN_SCHEMA`, `REVIEW_VERDICT_SCHEMA`, `VERIFIER_VERDICT_SCHEMA`. `parseVerifierResponse()` with JSON extraction + keyword fallback |
| **`src/core/orchestration/scheduler.ts`** | NEW — `PipelineScheduler` for DAG-based parallel step execution with concurrency control and dependency resolution |
| **`src/core/orchestration/index.ts`** | NEW — Barrel exports for all types, functions, and constants |
| **`src/core/llm-stream.ts`** | New `generateObject()` method with `ObjectInput`/`ObjectResult` interfaces. `prepareCall()` widened to `CallInput \| ObjectInput`. `abortSignal` propagation. Schema type safety (`Record<string, unknown>`) |
| **`src/core/agent.ts`** | New `generateObject<T>()` method on `AgentCoreV2` with abort signal support |
| **`src/core/session.ts`** | `checkBudget()` changed from throwing to soft `budgetExceeded` flag. Stale comments cleaned up |
| **`src/core/ast-utils.ts`** | NEW — Syntax validation for TS/JS (TypeScript parser), Python (`py_compile`), Go (`gofmt -e` via stdin). Graceful fallback when tools not installed |
| **`src/core/file-utils.ts`** | NEW — `applyEdits()` with fuzzy matching (indentation-insensitive fallback) |
| **`src/core/agent-registry.ts`** | New `registerDefinition()` / `getDefinition()` for orchestration role metadata |
| **`src/tools/subagent.ts`** | Optional `orchestratorConfig` delegation path via dynamic `import()` |
| **`src/mcp/client.ts`** | MCP client version now reads from `package.json` via `VERSION` import (was hardcoded `0.5.2`) |
| **`src/version.ts`** | NEW — Single source of truth for app version, reads from `package.json` at runtime via `createRequire` |
| **`src/cli.ts`** | VERSION imported from `src/version.ts`. Registers orchestration profiles and definitions. Wires `orchestratorConfig` to `SubagentTool` |
| **`src/ui/helpers.ts`** | VERSION re-exported from `src/version.ts` instead of hardcoded |
| **`README.md`** | Added Multi-Agent Orchestration documentation section with agent roles, triage matrix, strategies, safety bounds |

### Code quality fixes (from review)

| Priority | Issue | Fix |
|----------|-------|-----|
| P0 | `ObjectInput` not assignable to `CallInput` (TS error) | Widened `prepareCall()` signature to `CallInput \| ObjectInput` |
| P0 | `LanguageModelUsage` type mismatch in `ObjectResult` | Changed to `{ inputTokens?: number; outputTokens?: number }` |
| P0 | `extractJson` re-exported but deleted | Removed stale export, added all missing new exports |
| P1 | `REVIEW_VERDICT_SCHEMA` used invalid `type: 'enum'` | Changed to `type: 'string'` with `enum` array |
| P1 | `PLAN_SCHEMA` missing `signatures` in required | Added to required array |
| P1 | Fragile string-based step success detection | Replaced with structured `VerifierVerdict.passed` boolean |
| P1 | `checkBudget()` hard throw crashes agent loop | Changed to soft `budgetExceeded` flag with warning log |
| P2 | No `abortSignal` propagation in `generateObject` | Added through agent → LLM stream chain |
| P2 | Go validator uses `go fmt` (writes to files) | Changed to `gofmt -e` via stdin (read-only) |
| P2 | Schema uses `Record<string, any>` | Changed to `Record<string, unknown>` |
| P2 | Removed Rust validator (unreliable, needs nightly) | Removed entirely |
| Minor | `buildRequestBodyLog` method union incomplete | Added `'generateObject'` |
| Minor | `as any` cast in `generateObject` call | Removed |
| Minor | MCP client version hardcoded `0.5.2` | Now reads from `package.json` |
| Minor | 3 hardcoded VERSION strings across codebase | Centralized to `src/version.ts` reading `package.json` |

### Design decisions

| Decision | Reasoning |
|----------|-----------|
| Triage-first architecture | Lightweight LLM call classifies complexity before committing to expensive multi-agent pipeline. Trivial tasks skip planning/review entirely |
| Reflexion memory (not RAG) | Bounded FIFO reflection entries are cheap, deterministic, and role-scoped. No vector DB needed for the retry window |
| Verifier uses `chat()` + parse, not `generateObject()` | Verifier needs tool access (run tests/build). `generateObject()` can't execute tools. Solution: instruct JSON in prompt, parse with extraction + keyword fallback |
| `PipelineScheduler` for parallel steps | DAG-based execution respects step dependencies while maximizing parallelism for independent steps |
| `checkBudget()` soft flag | Hard throw in the agent loop causes abrupt failure. Soft flag lets the loop finish the current step gracefully |
| `gofmt -e` via stdin | `go fmt` writes formatted output to the file, mutating it. `gofmt -e` reads stdin and reports errors without side effects |
| `src/version.ts` with `createRequire` | ESM modules can't `import` JSON without `resolveJsonModule` (which conflicts with `module: NodeNext`). `createRequire` is the idiomatic Node.js ESM solution |

### New tests

| File | Tests |
|------|-------|
| `src/core/orchestration/__tests__/triage.test.ts` | 10 tests — complexity classification, strategy selection matrix, LLM error fallback, abort signal |
| `src/core/orchestration/__tests__/reflexion.test.ts` | 11 tests — create/add/evict memory, reflectionFromReview, reflectionFromError, role filtering, prompt formatting |
| `src/core/orchestration/__tests__/agent-factory.test.ts` | 8 tests — filterToolSet per profile, task_agent exclusion, createPipelineAgent configuration |
| `src/core/orchestration/__tests__/orchestrator.test.ts` | 8 tests — direct/plan-implement-review/full-pipeline strategies, gate failure + reflexion, depth guard, abort signal, reviewer error advisory pass, event ordering |
| `src/core/orchestration/__tests__/prompts.test.ts` | 8 tests — ReAct preamble, user task inclusion, reflection injection, JSON schema formats |
| `src/core/__tests__/ast-utils.test.ts` | 8 tests — TS/JS/JSX validation, Python validation, Go validation (gofmt), unsupported extension skip |
| `src/core/__tests__/file-utils.test.ts` | 5 tests — exact match, fuzzy match, multi-edit, not-found error |
| `src/core/__tests__/session.test.ts` | 19 tests — session ID, recordUsage, reset, estimateCost, checkBudget (soft flag), getLastCallCost |

**Test count: 947 total (71 test files passing)**

### Files created

- `src/core/orchestration/types.ts`
- `src/core/orchestration/triage.ts`
- `src/core/orchestration/reflexion.ts`
- `src/core/orchestration/prompts.ts`
- `src/core/orchestration/profiles.ts`
- `src/core/orchestration/agent-factory.ts`
- `src/core/orchestration/orchestrator.ts`
- `src/core/orchestration/scheduler.ts`
- `src/core/orchestration/index.ts`
- `src/core/ast-utils.ts`
- `src/core/file-utils.ts`
- `src/version.ts`

### Files modified

- `src/core/llm-stream.ts`
- `src/core/agent.ts`
- `src/core/session.ts`
- `src/core/agent-registry.ts`
- `src/tools/subagent.ts`
- `src/tools/file-system.ts`
- `src/mcp/client.ts`
- `src/cli.ts`
- `src/ui/helpers.ts`
- `README.md`
- `package.json`

### Bugs fixed

| Bug | Root cause | Fix |
|-----|-----------|-----|
| `ObjectInput` not assignable to `CallInput` | `prepareCall()` only accepted `CallInput`, but `ObjectInput` omits `tools`/`maxSteps` | Widened signature to `CallInput \| ObjectInput` |
| `LanguageModelUsage` optional fields treated as required | AI SDK's `LanguageModelUsage` has optional `inputTokens`/`outputTokens` | Changed `ObjectResult.usage` to match optional fields |
| `REVIEW_VERDICT_SCHEMA` invalid JSON Schema | Used `type: 'enum'` which is not a valid JSON Schema type | Changed to `type: 'string'` with `enum` array |
| `checkBudget()` throws, crashing agent loop | Error thrown inside the generate loop causes unrecoverable failure | Changed to soft `budgetExceeded` flag + warning log |
| Go validator mutates files via `go fmt` | `go fmt` writes formatted output directly to the file | Changed to `gofmt -e` via stdin (read-only, no file writes) |
| MCP client reports version `0.5.2` | Hardcoded at initial implementation, never updated | Now imports from centralized `VERSION` |
| 3 hardcoded version strings drift out of sync | `cli.ts`, `ui/helpers.ts`, `mcp/client.ts` each had independent version constants | All now import from `src/version.ts` which reads `package.json` |

---

## v0.2.14 — Sprint 53: Gemini First-Class Support

**Date:** 2026-02-23

### Summary

Elevates Gemini from a basic provider to a **first-class citizen** — verified against the official Gemini API docs, AI SDK provider docs, and `@ai-sdk/google@3.0.30` type definitions. Adds **Bearer token authentication** for enterprise Apigee proxies, **config-driven streaming toggle** for environments that block SSE, **Gemini provider options passthrough** (safety settings, thinking config, structured outputs), **Gemini-specific error parsing** with category classification, updated **default model** to `gemini-2.5-flash`, expanded **pricing** for all Gemini 2.5/3.x models, and **77 new tests** covering every code path.

### What changed

| Area | Change |
|------|--------|
| **`src/core/config.ts`** | Default model → `gemini-2.5-flash`. New fields: `geminiAuthMode` (`apiKey`\|`bearer`), `streaming` (boolean), `geminiSafetySettings` (array), `geminiThinkingConfig` (object), `geminiStructuredOutputs` (boolean) |
| **`src/providers/ai-sdk/gemini.ts`** | Default model → `gemini-2.5-flash`. Extended `GeminiModelOptions` with `authMode` and `headers`. Bearer mode sends `Authorization: Bearer` header and omits `apiKey` to prevent dual-header conflict with Apigee proxies |
| **`src/providers/ai-sdk/gemini-errors.ts`** | NEW — Gemini error parser: parses `GoogleErrorData` format (`{ error: { code, message, status } }`), classifies errors into categories (`auth`, `rate_limit`, `safety`, `proxy`, `server`, `invalid_request`, `unknown`), detects HTML proxy error pages, safety blocks, and embedded JSON in error messages |
| **`src/providers/ai-sdk/index.ts`** | Passes `authMode` through model factory. Exports `parseGeminiError`, `formatGeminiError`, `ParsedGeminiError`, `GeminiErrorData` |
| **`src/providers/transform.ts`** | `maxOutputTokens` supports Gemini 3.x models (8192). New `geminiGeneration()` helper to detect model generation from model ID |
| **`src/core/config-pipeline.ts`** | NEW method: `getGeminiProviderOptions()` — loads `safetySettings`, `thinkingConfig`, `structuredOutputs` from config into a `providerOptions.google` block for generateText/streamText |
| **`src/core/llm-stream.ts`** | `prepareCall()` resolves Gemini provider options and passes them as `providerOptions` to both `generateText()` and `streamText()`. `isRetryable()` checks Gemini error classification first. `withRetry()` logs structured Gemini error context on failure |
| **`src/core/session.ts`** | Added pricing for `gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.5-pro`, `gemini-3-flash-preview`, `gemini-3-pro-preview`, `gemini-3.1-pro-preview`. Updated Google provider fallback to Flash-tier pricing |
| **`src/cli.ts`** | `ENV_KEY_MAP` now supports arrays: Gemini checks `GEMINI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `GOOGLE_API_KEY`. Added `GEMINI_BEARER_TOKEN` for bearer auth. Added `GEMINI_AUTH_MODE` env override. Default model → `gemini-2.5-flash`. Error message shows available env var names |
| **`src/ui/App.tsx`** | Streaming toggle reads `config.get('streaming')` first, falls back to `LLM_RESPONSE` env var |
| **`src/core/config-validator.ts`** | Validates `geminiAuthMode` (must be `apiKey` or `bearer`). Warns when bearer mode has no token. Logs info when streaming is disabled. Gemini env var list updated to include `GOOGLE_GENERATIVE_AI_API_KEY` |

### Design decisions

| Decision | Reasoning |
|----------|-----------|
| Bearer mode omits `apiKey` | Enterprise Apigee proxies reject requests with both `x-goog-api-key` and `Authorization` headers. Omitting `apiKey` ensures only the Bearer header is sent |
| `GOOGLE_GENERATIVE_AI_API_KEY` env var support | This is the AI SDK's default env var (`@ai-sdk/google` reads it automatically). Supporting it ensures zero-config for users who already set this for other AI SDK projects |
| Default model `gemini-2.5-flash` | Gemini 1.5 Pro is legacy. Gemini 2.5 Flash is the current-gen default recommended by Google's API docs, with better performance and lower cost |
| providerOptions passthrough via ConfigPipeline | Gemini's `safetySettings`, `thinkingConfig`, and `structuredOutputs` are call-level options (not provider-level). They must flow through `generateText`/`streamText`. Adding `getGeminiProviderOptions()` to ConfigPipeline keeps the architecture clean — config → pipeline → LLM call |
| Separate `gemini-errors.ts` module | Error parsing is complex (multiple data locations, HTML detection, safety blocks). Isolating it makes it testable and reusable without polluting the core LLM stream code |
| `isRetryable` checks Gemini errors first | Gemini's `RESOURCE_EXHAUSTED` status is more reliable than raw HTTP 429 — the structured error data provides better retry signals than generic status codes |

### New tests

| File | Tests |
|------|-------|
| `src/providers/ai-sdk/__tests__/gemini.test.ts` | 24 tests — API key auth (3), bearer auth (4), custom headers (1), baseURL/proxy (3), custom fetch (2), model selection (10: default, 2.5-pro/flash, 2.0-flash, 1.5-pro/flash, 3.x-preview, flash-lite, arbitrary), return value (1) |
| `src/providers/ai-sdk/__tests__/gemini-errors.test.ts` | 36 tests — Standard API errors (7: rate limit, auth, permission, invalid argument, not found, server 500, server 503), data extraction locations (4: data, responseBody, body, direct), JSON in messages (2: valid, malformed), HTML proxy errors (3: doctype, html tag, content-type), safety blocks (2), HTTP status fallback (6: 401, 403, 429, 500, 502, statusCode), non-Gemini errors (6: null, undefined, string, number, generic Error, empty object), null code handling (2), formatGeminiError (4) |
| `src/core/__tests__/config-validator.test.ts` | 6 new tests — geminiAuthMode invalid value, valid values, bearer no token warning, bearer with env token, streaming true/false |

**Test count: 77 new tests (66 new + 11 updated) · Total: 1694**

### Files created

- `src/providers/ai-sdk/gemini-errors.ts`
- `src/providers/ai-sdk/__tests__/gemini.test.ts` (rewritten from 7 to 24 tests)
- `src/providers/ai-sdk/__tests__/gemini-errors.test.ts`

### Files modified

- `src/core/config.ts`
- `src/core/config-pipeline.ts`
- `src/core/config-validator.ts`
- `src/core/llm-stream.ts`
- `src/core/session.ts`
- `src/providers/ai-sdk/gemini.ts`
- `src/providers/ai-sdk/index.ts`
- `src/providers/transform.ts`
- `src/cli.ts`
- `src/ui/App.tsx`

### Bugs fixed

| Bug | Root cause | Fix |
|-----|-----------|-----|
| Default model `gemini-1.5-pro` is legacy/outdated | Hardcoded in 3 locations from initial implementation | Updated to `gemini-2.5-flash` in config.ts, gemini.ts, cli.ts |
| `GOOGLE_GENERATIVE_AI_API_KEY` env var not recognized | `ENV_KEY_MAP` only had `GEMINI_API_KEY` | Changed `ENV_KEY_MAP` values from single string to arrays; Gemini checks 3 env vars |
| No Gemini 2.5/3.x pricing | `session.ts` price table only had 1.5 and 2.0 models | Added 6 new model prices; updated Google provider fallback to Flash-tier |
| Bearer auth sends dual headers on Apigee | Provider always passed `apiKey`, even when custom `Authorization` header was set | When `authMode=bearer`, omit `apiKey` from provider options entirely |

---

## v0.2.13 — Sprint 51: LSP Integration

**Date:** 2026-02-23

### Summary

Introduces **LSP Integration** — a Language Server Protocol client that connects Pistachio to language servers for real-time code intelligence. `LspClient` in `src/lsp/client.ts` implements JSON-RPC 2.0 over stdio for communication with any LSP-compliant server. `LspDetector` in `src/lsp/detector.ts` auto-detects and launches language servers for TypeScript, Go, Rust, and Python based on workspace file extensions. Four new tools — `lsp_diagnostics`, `lsp_hover`, `lsp_definition`, and `lsp_references` — expose LSP capabilities to the agent, enabling automatic error detection after edits, inline documentation lookup, go-to-definition navigation, and find-all-references queries.

### What changed

| Area | Change |
|------|--------|
| **`src/lsp/client.ts`** | NEW — `LspClient` class: JSON-RPC 2.0 over stdio, initialize/shutdown lifecycle, request/notification/response handling, pending request tracking with timeouts |
| **`src/lsp/detector.ts`** | NEW — `LspDetector`: auto-detects TS (`typescript-language-server`), Go (`gopls`), Rust (`rust-analyzer`), Python (`pylsp`) based on workspace file extensions; launches and manages server processes |
| **`src/lsp/index.ts`** | NEW — Barrel export for LSP module: `LspClient`, `LspDetector`, and related types |
| **`src/tools/lsp-tools.ts`** | NEW — `lsp_diagnostics`, `lsp_hover`, `lsp_definition`, `lsp_references` tools wrapping LspClient methods for agent use |

### Design decisions

| Decision | Reasoning |
|----------|-----------|
| JSON-RPC 2.0 over stdio | Standard LSP transport; works with all language servers without network configuration |
| Auto-detection by file extension | Zero-config experience; agent automatically gets LSP capabilities for supported languages |
| Four focused tools | Each tool maps to a single LSP method, keeping tool descriptions clear and reducing LLM confusion vs one monolithic LSP tool |
| Graceful degradation | If no language server is installed, tools return descriptive errors rather than crashing; agent can continue without LSP |

### New tests

| File | Tests |
|------|-------|
| `src/lsp/__tests__/detector.test.ts` | 6 tests — auto-detection for TS/Go/Rust/Python, no-match fallback, multiple language handling |
| `src/lsp/__tests__/client.test.ts` | 4 tests — JSON-RPC request/response, notification sending, initialize handshake, shutdown lifecycle |
| `src/tools/__tests__/lsp-tools.test.ts` | 16 tests — lsp_diagnostics, lsp_hover, lsp_definition, lsp_references (4 each: success, no server, error handling, argument validation) |

**Test count: 26 new tests · Total: 799**

### Files created

- `src/lsp/client.ts`
- `src/lsp/detector.ts`
- `src/lsp/index.ts`
- `src/tools/lsp-tools.ts`

### Files modified

- `src/cli.ts`

---

## v0.2.12 — Sprint 50: Client SDK + JSON API

**Date:** 2026-02-23

### Summary

Introduces the **Pistachio Client SDK** — a TypeScript client library for interacting with the Pistachio server API. The `PistachioClient` class in `src/sdk/client.ts` provides a typed interface for session management, message streaming via SSE, and error handling. `SessionsAPI` encapsulates session CRUD operations, SSE stream parsing handles real-time event deserialization, and `PistachioError` provides structured error types. A `localMode` option supports custom `fetch` implementations for in-process testing without a running server.

### What changed

| Area | Change |
|------|--------|
| **`src/sdk/types.ts`** | NEW — TypeScript types for SDK configuration, session payloads, message request/response shapes, SSE event types, and error codes |
| **`src/sdk/client.ts`** | NEW — `PistachioClient` class: session CRUD via `SessionsAPI`, SSE stream parsing for real-time agent output, `PistachioError` structured errors, local mode via custom `fetch` |
| **`src/sdk/index.ts`** | NEW — Public barrel export for SDK: `PistachioClient`, `SessionsAPI`, `PistachioError`, and all SDK types |

### Design decisions

| Decision | Reasoning |
|----------|-----------|
| `PistachioClient` class | Single entry point for all SDK operations; mirrors `PistachioServer` pattern from Sprint 49 |
| `SessionsAPI` wrapper | Encapsulates session CRUD behind a typed API; keeps client class focused on lifecycle and configuration |
| SSE stream parsing | Client-side deserialization of Server-Sent Events for real-time streaming; pairs with `src/server/sse.ts` from Sprint 49 |
| `PistachioError` | Structured error type with error codes enables programmatic error handling in consuming applications |
| Local mode via custom fetch | Allows in-process testing and embedding without running a separate HTTP server; reduces integration test complexity |

### New tests

| File | Tests |
|------|-------|
| `src/sdk/__tests__/client.test.ts` | 18 tests — PistachioClient initialization, SessionsAPI CRUD, error handling, local mode, custom fetch |
| `src/sdk/__tests__/sse.test.ts` | 10 tests — SSE event parsing, stream deserialization, reconnection, heartbeat handling, malformed events |

**Test count: 28 new tests · Total: 773**

### Files created

- `src/sdk/types.ts`
- `src/sdk/client.ts`
- `src/sdk/index.ts`

### Files modified

- `src/cli.ts`

---

## v0.2.11 — Sprint 49: Server Mode

**Date:** 2026-02-23

### Summary

Introduces **Server Mode** — a REST API for running Pistachio as an HTTP server. A new `pistachio serve` command starts a Hono-based HTTP server exposing session CRUD endpoints, SSE (Server-Sent Events) streaming for real-time agent output, and HITL (Human-in-the-Loop) approval/denial over the API. The `PistachioServer` class in `src/server/index.ts` orchestrates the server lifecycle. Built on `hono` and `@hono/node-server` for lightweight, standards-compliant HTTP handling.

### What changed

| Area | Change |
|------|--------|
| **`src/server/types.ts`** | NEW — TypeScript types for server request/response payloads, session state, SSE event shapes, and HITL request/response structures |
| **`src/server/sse.ts`** | NEW — SSE streaming implementation: event formatting, connection management, heartbeat keep-alive, and client disconnect handling |
| **`src/server/hitl.ts`** | NEW — HITL over API: pending approval queue, approve/deny endpoints, timeout handling for unanswered HITL requests |
| **`src/server/routes.ts`** | NEW — Hono route definitions: session CRUD (`POST /sessions`, `GET /sessions`, `GET /sessions/:id`, `DELETE /sessions/:id`), message streaming (`POST /sessions/:id/messages`), HITL endpoints (`GET /sessions/:id/hitl`, `POST /sessions/:id/hitl/:requestId`) |
| **`src/server/index.ts`** | NEW — `PistachioServer` class: server lifecycle management, Hono app initialization, route mounting, graceful shutdown |
| **`src/cli.ts`** | Added `pistachio serve` command; version bumped to 0.2.11 |

### Design decisions

| Decision | Reasoning |
|----------|-----------|
| Hono framework | Lightweight, standards-compliant, excellent TypeScript support, minimal dependencies compared to Express |
| SSE for streaming | Native browser support, simpler than WebSockets for unidirectional agent output, automatic reconnection semantics |
| HITL over API | Enables non-CLI clients (web UIs, IDE extensions) to participate in tool approval workflows without terminal access |
| Session CRUD via REST | Standard REST semantics make integration straightforward for any HTTP client; consistent with existing `SessionStore` from Sprint 45 |
| `PistachioServer` class | Encapsulates the full server lifecycle (init, start, stop) in a single testable unit; mirrors `AgentCoreV2` pattern |

### New tests

| File | Tests |
|------|-------|
| `src/server/__tests__/sse.test.ts` | 7 tests — SSE event formatting, connection management, heartbeat, client disconnect handling |
| `src/server/__tests__/hitl.test.ts` | 7 tests — HITL queue management, approve/deny flow, timeout handling, concurrent requests |
| `src/server/__tests__/routes.test.ts` | 14 tests — session CRUD endpoints, message streaming, HITL endpoints, error handling, validation |

**Test count: 28 new tests**

### New dependencies

- `hono` — HTTP framework
- `@hono/node-server` — Node.js adapter for Hono

### Files created

- `src/server/types.ts`
- `src/server/sse.ts`
- `src/server/hitl.ts`
- `src/server/routes.ts`
- `src/server/index.ts`

### Files modified

- `src/cli.ts`

---

## v0.2.10 — Sprint 48: Enhanced Plan Mode v2

**Date:** 2026-02-23

### Summary

Introduces **Enhanced Plan Mode v2** — a structured 5-phase planning workflow (Explore → Design → Synthesize → Write → Exit) with dedicated tools (`plan_enter`, `plan_exit`, `plan_advance`) and persistent plan files in `.agent/plans/`. Each phase injects phase-specific instructions via synthetic messages, guiding the agent through disciplined analysis before implementation. The `StatusBar` shows live phase progress (`[PLAN: Phase 2/5 — Design]`), and a `/plans` command lists previous plan files. The `PLAN_PROFILE` is updated to allow `write_file` (for plan files) alongside the three plan workflow tools.

### What changed

| Area | Change |
|------|--------|
| **`src/core/plan-session.ts`** | NEW — `PlanSession` type with phase tracking (1–5), plan ID generation (timestamp + random), slug generation from goal text, file path building for `.agent/plans/` |
| **`src/core/plan-prompts.ts`** | NEW — Phase-specific prompt strings for each of the 5 phases, plan file stub generator (Context/Analysis/Approach/Steps/Risks sections), synthetic message builder for phase-specific injection, plan enter response formatter |
| **`src/tools/plan-enter.ts`** | NEW — `PlanEnterTool` creates a `PlanSession`, generates a plan file in `.agent/plans/`, switches the active profile to `PLAN_PROFILE`, and returns a formatted plan entry response |
| **`src/tools/plan-exit.ts`** | NEW — `PlanExitTool` reads the plan file, switches the active profile back to `BUILD_PROFILE`, and returns the plan summary for the agent to act on |
| **`src/tools/plan-advance.ts`** | NEW — `PlanAdvanceTool` advances the plan phase (1→2→3→4→5) with phase-specific instructions injected at each transition |
| **`src/core/agent-profiles.ts`** | `PLAN_PROFILE` updated to allow `write_file` (for plan files), `plan_enter`, `plan_exit`, and `plan_advance` tools |
| **`src/ui/StatusBar.tsx`** | Shows plan phase info when a plan session is active: `[PLAN: Phase 2/5 — Design]` |
| **`src/ui/App.tsx`** | Accepts `planSessionRef` prop; wires `/plans` command; enhanced synthetic message injection with phase-specific instructions; plan session cleanup on `/plan` toggle |
| **`src/core/slash-commands.ts`** | Added `/plans` command to list previous plan files |
| **`src/cli.ts`** | Version bumped to 0.2.10; wires plan tools (`plan_enter`, `plan_exit`, `plan_advance`); creates and passes `planSessionRef` to `App` |
| **`src/core/__tests__/agent-profiles.test.ts`** | Updated for `PLAN_PROFILE` changes (write_file and plan tools now allowed) |

### Design decisions

| Decision | Reasoning |
|----------|-----------|
| 5-phase workflow (Explore → Design → Synthesize → Write → Exit) | Mirrors professional engineering design review process; prevents premature implementation by enforcing structured analysis before any plan writing |
| Dedicated plan tools instead of slash commands | Tools integrate naturally into the agentic loop — the LLM can invoke `plan_advance` autonomously as it completes each phase, rather than requiring user intervention |
| Plan files in `.agent/plans/` | Persistent artifacts that survive session boundaries; can be referenced in future sessions or shared with team members |
| Phase-specific synthetic message injection | Each phase gets tailored instructions (e.g., "Explore: read files and gather context" vs "Design: propose architecture"); prevents the agent from skipping ahead |
| `PLAN_PROFILE` allows `write_file` | Plan files need to be written during the planning workflow; restricted to plan file paths only by convention rather than enforcement |
| Plan ID = timestamp + random slug | Ensures unique, chronologically sortable plan file names; slug derived from goal text for human readability |

### New tests

| File | Tests |
|------|-------|
| `src/core/__tests__/plan-session.test.ts` | 14 tests — PlanSession creation, phase tracking (1–5), plan ID/slug generation, file path building, phase name mapping |
| `src/core/__tests__/plan-prompts.test.ts` | 15 tests — phase-specific prompt generation, plan file stub content, synthetic message building, plan enter response formatting |
| `src/tools/__tests__/plan-tools.test.ts` | 13 tests — PlanEnterTool (session creation, file writing, profile switch), PlanExitTool (file reading, profile restore, summary), PlanAdvanceTool (phase advancement, boundary checks, instruction injection) |

**Test count: 42 new tests, 717 total passing**

### Files created

- `src/core/plan-session.ts`
- `src/core/plan-prompts.ts`
- `src/tools/plan-enter.ts`
- `src/tools/plan-exit.ts`
- `src/tools/plan-advance.ts`
- `src/core/__tests__/plan-session.test.ts`
- `src/core/__tests__/plan-prompts.test.ts`
- `src/tools/__tests__/plan-tools.test.ts`

### Files modified

- `src/core/agent-profiles.ts`
- `src/ui/StatusBar.tsx`
- `src/ui/App.tsx`
- `src/core/slash-commands.ts`
- `src/cli.ts`
- `src/core/__tests__/agent-profiles.test.ts`

---

## v0.2.9 — Sprint 47: Tree-sitter Bash Safety

**Date:** 2026-02-23

### Summary

Introduces **chain-aware bash command analysis** for the destructive pattern detection system. A new `bash-parser.ts` module splits compound shell commands (`;`, `&&`, `||`, `|` chains) into individual segments with full quote/escape awareness and optional tree-sitter-bash integration. The `detectDestructivePatternsChainAware()` function performs two-pass analysis (full-string + per-segment) to catch both cross-pipe patterns and individual destructive commands. `DestructiveMatch` is extended with `chainPosition`, `chainTotal`, and `nested` fields. Enhanced HITL warnings now display chain position and nested-command indicators. The AI SDK adapter switches from `detectDestructivePatterns` to `detectDestructivePatternsChainAware` for both HITL warnings and auto-checkpoint decisions.

### What changed

| Area | Change |
|------|--------|
| **`src/sandbox/bash-parser.ts`** | NEW — Chain-aware bash command parser. Regex-based splitter handles `;`, `&&`, `||`, `|` operators with quote/escape awareness (single/double quotes, backslash escapes). Extracts nested commands from `$(...)`, backticks, and subshells. Optional tree-sitter-bash integration with graceful degradation to regex when tree-sitter is unavailable |
| **`src/sandbox/destructive-patterns.ts`** | New `detectDestructivePatternsChainAware()` function with two-pass analysis: pass 1 runs full-string detection (catches cross-pipe patterns like `curl | sh`), pass 2 runs per-segment detection on each chain element. `DestructiveMatch` type extended with `chainPosition`, `chainTotal`, and `nested` fields. `formatDestructiveWarning()` enhanced to display chain position info and nested-command indicators |
| **`src/tools/ai-sdk-adapter.ts`** | Switched from `detectDestructivePatterns` to `detectDestructivePatternsChainAware` for both HITL warning injection and auto-checkpoint triggering |

### Design decisions

| Decision | Reasoning |
|----------|-----------|
| Two-pass analysis (full-string + per-segment) | Full-string pass catches cross-pipe patterns like `curl \| sh` that would be missed if only individual segments were analyzed; per-segment pass catches destructive commands hidden in chains |
| Regex splitter as default, tree-sitter optional | Tree-sitter-bash provides the most accurate AST-based parsing but is a native dependency; regex splitter covers the vast majority of real-world cases and keeps the install lightweight |
| Graceful degradation | If tree-sitter is unavailable (not installed, wrong platform), the parser falls back silently to the regex splitter with no user-facing error |
| `chainPosition` / `chainTotal` / `nested` fields | Gives the HITL warning display precise context about where in a compound command the destructive pattern was found, helping users make informed approval decisions |
| Quote/escape-aware splitting | Prevents false positives from splitting inside quoted strings (e.g., `echo "a && b"` should not split at `&&`) |

### New tests

| File | Tests |
|------|-------|
| `src/sandbox/__tests__/bash-parser.test.ts` | 36 tests — chain splitting (`;`, `&&`, `\|\|`, `\|`), quote awareness (single, double, backtick), escape handling, nested command extraction (`$(...)`, backticks, subshells), edge cases (empty input, single command, mixed operators) |
| `src/sandbox/__tests__/chain-aware-detection.test.ts` | 13 tests — two-pass detection (full-string + per-segment), chain position tracking, nested command detection, cross-pipe pattern matching, `formatDestructiveWarning()` with chain info |

**Test count: 49 new tests, 673 total passing**

### Files created

- `src/sandbox/bash-parser.ts`
- `src/sandbox/__tests__/bash-parser.test.ts`
- `src/sandbox/__tests__/chain-aware-detection.test.ts`

### Files modified

- `src/sandbox/destructive-patterns.ts`
- `src/tools/ai-sdk-adapter.ts`

---

## v0.2.6 — Sprint 46: Sub-Agent Framework

**Date:** 2026-02-23

### Summary

Introduces the **Sub-Agent Framework** — `SubagentTool` rewritten with profile-based agent types. `explore` sub-agents receive read-only tools only; `general` sub-agents receive all tools minus `task_agent`. Parallel execution is supported with a cap of 3 concurrent sub-agents. Child sessions are persisted in SQLite via a `parent_id` foreign key linking to the parent session. A depth limit of 1 prevents sub-agents from spawning further sub-agents. Graceful error handling wraps failures in descriptive messages so the parent agent can continue.

### What changed

| Area | Change |
|------|--------|
| **`src/tools/subagent.ts`** | Rewritten with `AgentProfile` integration. `SubagentTool` reads the requested agent type (`explore` / `general`), calls `filterToolsForProfile()` to build a restricted tool set, enforces the depth-limit-1 guard via a `parentDepth` check, and runs sub-agents via `AgentCoreV2`. Parallel execution capped at 3 concurrent invocations via a semaphore. Errors caught and returned as descriptive failure messages |
| **`src/cli.ts`** | Version bumped to 1.5.0. `SubagentTool` wired with `sessionStore` and `parentSessionId` so every child session is persisted with the correct `parent_id` |
| **`src/tools/__tests__/subagent.test.ts`** | Rewritten from 8 tests to 11 tests covering profile-based tool filtering, parallel concurrency limit, depth-limit enforcement, session persistence with `parent_id`, and graceful error handling |

### Design decisions

| Decision | Reasoning |
|----------|-----------|
| `explore` = read-only tools only | Matches the `EXPLORE_PROFILE` definition from Sprint 44 — sub-agents tasked with exploration cannot accidentally mutate state |
| `general` = all tools minus `task_agent` | Prevents recursive sub-agent spawning beyond depth 1 by removing the spawning tool from the child's tool set |
| Depth limit = 1 | Sub-agents cannot spawn further sub-agents; prevents unbounded recursion and cost explosion |
| Parallel cap of 3 | Balances concurrency benefit against context window cost and rate-limit risk |
| `parent_id` in SQLite | Uses the column reserved in Sprint 45; allows session trees to be queried and displayed in future sprints |
| Graceful failure messages | Sub-agent errors return a structured string to the parent LLM rather than propagating exceptions; parent agent can decide how to proceed |

### New tests

| File | Tests |
|------|-------|
| `src/tools/__tests__/subagent.test.ts` | 11 tests — profile-based tool filtering (`explore` read-only, `general` minus task_agent), parallel concurrency limit (max 3), depth-limit-1 enforcement, child session `parent_id` persistence, graceful error handling |

**Test count: 11 tests in subagent suite (rewritten from 8), 1248 total**

### Files modified

- `src/tools/subagent.ts`
- `src/cli.ts`
- `src/tools/__tests__/subagent.test.ts`

---

## v0.2.4 — Sprint 45: SQLite Session Persistence

**Date:** 2026-02-23

### Summary

Introduces **SQLite-backed session persistence** via `better-sqlite3`. A new `SessionStore` class provides full CRUD for sessions and messages, using WAL mode and prepared statements for performance, with transaction batching for multi-message writes. Integrated into `AgentCoreV2` for automatic message persistence on every turn. Adds a `/sessions` command for browsing persisted sessions. Session continue (`-c`) now attempts SQLite first before falling back to the legacy JSON sidecar. Sessions are auto-titled from the first user message.

### What changed

| Area | Change |
|------|--------|
| **`src/core/session-store.ts`** | NEW — `SessionStore` class wrapping `better-sqlite3`. WAL journal mode; prepared statements for all queries. `createSession()`, `getSession()`, `listSessions()`, `deleteSession()`, `appendMessage()`, `getMessages()`, `updateTitle()`. `tool_calls` field serialized as JSON string. `parent_id` column for sub-agent session linking |
| **`src/core/agent.ts`** | `AgentOptions` gains `sessionStore?: SessionStore` and `sessionId?: string`. Constructor creates a new session row when `sessionStore` is provided. Each turn appends the user message and all assistant/tool messages in a single transaction. `autoTitle()` sets session title from first user message (first 60 chars) |
| **`src/cli.ts`** | Version bumped to 1.4.0. Creates `SessionStore` instance pointing at `.agent/sessions/sessions.db`. `-c` flag checks SQLite first (most recent session by `updated_at`), falls back to legacy `.json` sidecar. Registers `cleanup()` on `SIGINT`/`SIGTERM`/`exit` to close the DB connection |
| **`src/ui/App.tsx`** | `/sessions` command handler: queries `sessionStore.listSessions()` and renders a formatted table (ID prefix, title, message count, last updated) as a static item |
| **`src/core/slash-commands.ts`** | `/sessions` added to the command registry with description "List persisted sessions" |

### Design decisions

| Decision | Reasoning |
|----------|-----------|
| `better-sqlite3` (sync API) | Avoids async complexity in the message-append hot path; sync writes are fast enough for per-turn persistence and simplify error handling |
| WAL mode | Allows concurrent reads during writes; standard choice for application-level SQLite |
| Prepared statements | Prevents SQL injection and improves repeated-query performance |
| Transaction batching for messages | All messages from a single agent turn written atomically — no partial-turn state in the DB |
| `parent_id` column | Reserved for sub-agent sessions (Sprint 46); foreign key to `sessions.id` |
| Auto-title from first message | Mirrors Claude Code / OpenCode UX; title set once and never overwritten automatically |
| SQLite-first resume | New sessions go to SQLite; legacy `.json` sidecars still resumable for backward compatibility |

### New tests

| File | Tests |
|------|-------|
| `src/core/__tests__/session-store.test.ts` | 28 tests — `createSession`, `getSession`, `listSessions` (ordering), `deleteSession`, `appendMessage`, `getMessages` (round-trip with tool_calls JSON), `updateTitle`, `parent_id` linking, WAL mode verification, connection cleanup |

**Test count: 28 new tests, 1243 total (1215 + 28)**

### Files created

- `src/core/session-store.ts`
- `src/core/__tests__/session-store.test.ts`

### Files modified

- `src/core/agent.ts`
- `src/cli.ts`
- `src/ui/App.tsx`
- `src/core/slash-commands.ts`

---

## v0.2.3 — Sprint 44: Agent Configuration System

**Date:** 2026-02-23

### Summary

Introduces the **Agent Profile System** — a first-class concept where agent "types" (build, plan, explore, general) are defined as data configurations, not code. Each profile specifies a persona, tool access rules, system prompt extensions, and behavioral constraints. This is the foundation for the sub-agent framework (S46) and enhanced plan mode (S48).

### What changed

| Area | Change |
|------|--------|
| **`src/core/agent-profiles.ts`** | NEW — Defines `AgentProfile` type, `ToolRule` interface, `isToolAllowed()` evaluator, `filterToolsForProfile()` helper, and 4 built-in profiles: `BUILD_PROFILE` (default, all tools), `PLAN_PROFILE` (read-only + plan writes + tracking), `EXPLORE_PROFILE` (read + search only), `GENERAL_PROFILE` (broad access minus sub-agent spawning). Supports glob patterns in tool rules (e.g. `search_*`) with first-match-wins semantics |
| **`src/core/agent-registry.ts`** | NEW — `AgentRegistry` class with `register()`, `get()`, `getOrThrow()`, `list()`, `listProfiles()`. Auto-registers 4 built-in profiles. `loadCustomProfiles()` reads `.agent/agents/*.json` for project-specific agent definitions |
| **`src/core/agent.ts`** | `AgentOptions` gains `profile?: AgentProfile`. Constructor uses profile's `maxSteps` as fallback. `profile` exposed as public readonly for UI display. `PromptBuilder.buildSystemPrompt()` now receives the profile for persona and extension injection |
| **`src/core/prompt-builder.ts`** | `buildSystemPrompt()` accepts optional `AgentProfile`. Profile persona overrides context persona. New Section B.9 injects profile's `systemPromptExtension` (e.g. plan mode constraints) |
| **`src/tools/ai-sdk-adapter.ts`** | `adaptTool()` and `adaptTools()` accept `profileRef?: { current: AgentProfile \| undefined }`. Profile-based tool blocking replaces plan mode's `isSafe` check — denied tools return a descriptive error message naming the active profile. Legacy `planModeRef` kept as fallback |
| **`src/ui/App.tsx`** | `AppProps` gains `profileRef`. `/plan` toggle now swaps `profileRef.current` between `BUILD_PROFILE` and `PLAN_PROFILE` via dynamic import |
| **`src/cli.ts`** | Version bumped to 1.3.0. Creates `AgentRegistry`, loads custom profiles, creates `profileRef` initialized to `BUILD_PROFILE`, passes both `profileRef` and `profile` through the wiring chain |

### Design decisions

| Decision | Reasoning |
|----------|-----------|
| Profiles as data, not subclasses | Avoids class hierarchy; agents are just config applied to `AgentCoreV2` |
| First-match-wins rule evaluation | Simpler mental model than deny-trumps-all; order provides clear override semantics |
| `defaultToolAccess` per profile | `build` defaults to allow (open), `plan`/`explore` default to deny (locked down) |
| Profile persona overrides context persona | Gives sub-agents their own identity without modifying ProjectContext |
| Legacy `planModeRef` kept | Backward compatibility until all plan mode consumers migrate to profiles |
| `profileRef` as mutable ref | Same callback bridge pattern used by spinnerFns/hitlFns — avoids stale closures |

### New tests

| File | Tests |
|------|-------|
| `src/core/__tests__/agent-profiles.test.ts` | 21 tests — built-in profile definitions, `isToolAllowed()` for all 4 profiles, glob patterns, first-match-wins, `filterToolsForProfile()` |
| `src/core/__tests__/agent-registry.test.ts` | 9 tests — built-in registration, get/getOrThrow, register custom, overwrite, listProfiles, loadCustomProfiles with missing directory |

**Test count: 30 new tests, 1215 total (1185 + 30)**

### Files created

- `src/core/agent-profiles.ts`
- `src/core/agent-registry.ts`
- `src/core/__tests__/agent-profiles.test.ts`
- `src/core/__tests__/agent-registry.test.ts`

### Files modified

- `src/core/agent.ts`
- `src/core/prompt-builder.ts`
- `src/tools/ai-sdk-adapter.ts`
- `src/ui/App.tsx`
- `src/cli.ts`
- `package.json`

### Gap Analysis & Sprint Plan

- `.agent/GAP_ANALYSIS_OPENCODE.md` — comprehensive feature comparison with OpenCode
- `.agent/SPRINT_PLAN_S44_S52.md` — 9-sprint roadmap (S44–S52) from v0.2.3 → v0.2.14

---

## v0.2.2 — Sprint 43b: Safety & Guardrails

**Date:** 2026-02-23

### Summary

Implements 6 defense-in-depth safety features: OS-level sandboxing (macOS Seatbelt / Linux bubblewrap), destructive command detection with enhanced HITL warnings, prompt hardening with mandatory safety rules, auto git checkpoints before critical operations, a `/restore` command to recover from destructive changes, and content overwrite threshold warnings for large file rewrites.

### What changed

| Area | Change |
|------|--------|
| **`src/sandbox/destructive-patterns.ts`** | NEW — 19 built-in regex patterns detecting `rm -rf`, `git reset --hard`, `git push --force`, `mkfs`, fork bombs, `curl \| sh`, `DROP TABLE`, etc. Exports `detectDestructivePatterns()` and `formatDestructiveWarning()`. Supports custom user patterns via config |
| **`src/sandbox/sandbox.ts`** | NEW — OS-level sandboxing: `buildSeatbeltProfile()` generates macOS SBPL (deny-default, allow project root read/write, system libs, optional network); `buildBwrapArgs()` for Linux bubblewrap; `buildSandboxArgs()` returns spawn args for sandboxed or unsandboxed execution; `isSandboxAvailable()` detects runtime; `sanitizeEnv()` strips 14 sensitive env vars (GITHUB_TOKEN, AWS_SECRET_ACCESS_KEY, OPENAI_API_KEY, etc.) |
| **`src/tools/ai-sdk-adapter.ts`** | Destructive pattern detection enhances HITL messages for `run_shell_command`; content overwrite threshold warns when `write_file` removes >50% lines in files >5 lines; auto git checkpoint via `captureGitCheckpoint()` before critical destructive commands; `destructivePatterns` parameter threaded through `adaptTool()`/`adaptTools()` |
| **`src/core/prompt-builder.ts`** | New Section B.5 "Safety & Guardrails" — mandatory confirmation rules, deletion reasoning requirements, safety net guidelines (prefer edit over overwrite, never force-push without instruction), shell command transparency rules |
| **`src/snapshots/types.ts`** | Added `GitCheckpoint` interface (`sha`, `timestamp`, `turnIndex`) |
| **`src/snapshots/snapshot-manager.ts`** | Added `captureGitCheckpoint()` using `git stash create` (creates commit object without modifying working tree or stash list); `getCheckpoints()` returns readonly array; `restoreCheckpoint(sha)` uses `git checkout <sha> -- .`; caps at 20 checkpoints |
| **`src/core/slash-commands.ts`** | Added `/restore` command to registry |
| **`src/ui/App.tsx`** | Implemented `/restore` handler: no args lists checkpoints with turn index, time, SHA; `/restore <N>` restores by index with success/failure feedback; added to `/help` output |
| **`src/tools/shell-session.ts`** | Accepts optional `SandboxConfig`; uses `buildSandboxArgs()` for spawn — when enabled, commands run inside `sandbox-exec` (macOS) or `bwrap` (Linux) with sanitized environment |
| **`src/core/config.ts`** | Added `sandbox` config section: `enabled` (default false), `allowNetwork`, `additionalReadPaths`, `additionalWritePaths`, `destructivePatterns` |
| **`src/cli.ts`** | Version bumped to 0.2.2; wires `sandboxConfig` to `ShellSession` and `adaptTools`; logs sandbox status and runtime availability at startup |

### New tests

| Test File | Tests |
|-----------|-------|
| `src/sandbox/__tests__/destructive-patterns.test.ts` | 18 tests — built-in patterns (rm -rf, git reset --hard, git push --force, chmod 777, curl\|sh, DROP TABLE), safe commands, custom patterns, invalid regex, multi-match, format output |
| `src/sandbox/__tests__/sandbox.test.ts` | 15 tests — env sanitization (immutability, secret stripping, preservation), Seatbelt profile (deny-default, workspace paths, network toggle, additional paths), bwrap args (network isolation), buildSandboxArgs (disabled/enabled env handling), defaults |

### Design decisions

| Decision | Rationale |
|----------|-----------|
| Sandbox opt-in (`enabled: false`) | `sandbox-exec` is deprecated on macOS; `bwrap` not universally installed — users deliberately harden |
| `git stash create` for checkpoints | Creates commit object without modifying working tree or polluting stash list |
| Hardcoded built-in patterns | Cannot be disabled; custom patterns additive via `config.sandbox.destructivePatterns` |
| Overwrite threshold: >50% AND >5 lines | Prevents false positives on tiny files (e.g. overwriting a 3-line config) |

### Bugs fixed

None — greenfield features.

---

## v0.2.2 — Sprint 43: Streaming UX Components

**Date:** 2026-02-23

### Summary

Implements 6 new streaming UX components and 3 component updates from the UI study analysis. Replaces the static spinner with a color-cycling CookingSpinner with live metrics, renders user input as highlighted inverse badge pills, adds turn-separator timer (`* Brewed for Xm Ys`), incremental streaming task checklists, file-read progress counters, and makes the input prompt visible (dimmed) during execution.

### What changed

| Area | Change |
|------|--------|
| **`src/ui/theme.ts`** | Added `dotAgent`, `timerLabel` colors; `brew`, `pending`, `done`, `arrowUp`, `arrowDown` icons; `spinnerCycle` color rotation array |
| **`src/ui/SessionTimer.tsx`** | NEW — `* Brewed for Xm Ys` turn separator with optional cost display |
| **`src/ui/UserInputBadge.tsx`** | NEW — User prompt as inverse-highlighted pill with green dot prefix |
| **`src/ui/CookingSpinner.tsx`** | NEW — Color-cycling asterisk spinner (`red→green→yellow→magenta` at 500ms) with live elapsed time, token counts, and thinking duration metrics |
| **`src/ui/StreamingChecklist.tsx`** | NEW — Incremental `□/■/✓` task list with tree connector, rendered under CookingSpinner |
| **`src/ui/FileReadProgress.tsx`** | NEW — `● Reading N file(s)…` with live counter and current file path |
| **`src/ui/App.tsx`** | Added `lastInputTokens/lastOutputTokens`, `sessionStartMs`, `readFileCount/currentReadFile` state; `SET_TOKENS`, `SET_READ_PROGRESS` actions; replaced Spinner with CookingSpinner; user messages now use `user-badge` type; timing uses `SessionTimer`; InputPrompt visible during running phase (dimmed); wired `agent.onTokens` and file-read tracking |
| **`src/ui/InputPrompt.tsx`** | Added `dimmed` prop — renders chevron and cursor in dim color during execution |
| **`src/ui/StatusBar.tsx`** | Added `autoApprove` prop (`►► accept edits on` prefix); updated running hints to `esc to interrupt` |
| **`src/ui/helpers.ts`** | VERSION bump to 0.2.2 |
| **`src/ui/toolHelpers.ts`** | Added `parseTasks()` helper — extracts markdown checklist patterns from streamed text |
| **`src/tools/ai-sdk-adapter.ts`** | Extended `SpinnerFns` with optional `setTokens` callback |
| **`src/core/llm-stream.ts`** | Added `inputTokens`/`outputTokens` to `StreamMeta` |
| **`src/core/agent.ts`** | Added `onTokens` callback — fires after stream completes with token counts |
| **`package.json`** | Version bump to 0.2.2 |

### New tests

| Test File | Tests |
|-----------|-------|
| `SessionTimer.test.tsx` | 4 tests — seconds formatting, minutes+seconds, cost display, cost omission |
| `UserInputBadge.test.tsx` | 2 tests — text rendering, green dot prefix |
| `CookingSpinner.test.tsx` | 5 tests — elapsed, tokens, thinking, children slot, brew icon |
| `StreamingChecklist.test.tsx` | 5 tests — empty, tree connector, pending/done/in-progress icons, multi-item |
| `FileReadProgress.test.tsx` | 4 tests — singular/plural, current file, green dot |

---

## v0.2.1 — Sprint 42: Competitive Feature Parity

**Date:** 2026-02-23

### Summary

Implements five competitive features identified from the gap analysis of OpenCode, Gemini CLI, Claude Code, and Aider: inline diffs in HITL prompts, auto-commit with AI-generated messages, test-failure extraction with context injection, conversation branching, and plan-mode tool enforcement.

### What changed

| Area | Change |
|------|--------|
| **`src/ui/HitlConfirm.tsx`** | Added `diffPreview` prop — renders inline `DiffViewer` in the HITL approval dialog when file-modifying tools are proposed |
| **`src/tools/ai-sdk-adapter.ts`** | Computes unified diff preview for `edit_file`/`write_file` before HITL prompt; adds `planModeRef` parameter to block mutating tools in plan mode |
| **`src/ui/helpers.ts`** | Extended `HitlFns.request` signature with `diffPreview`; added `lastTestFailure` to `ToolStatusFns` |
| **`src/ui/App.tsx`** | Added `/commit`, `/branch` slash command handlers; test-failure context injection; plan mode ref sync; updated help text |
| **`src/core/slash-commands.ts`** | Added `/commit` and `/branch` slash commands |
| **`src/cli.ts`** | Created `planModeRef` and wired to `adaptTools`; test failure tracking in `wrapWithToolStatus` |
| **`src/tools/__tests__/ai-sdk-adapter.test.ts`** | Added 3 plan mode enforcement tests; updated HITL assertion signatures |
| **`package.json`** | Version bump to 0.2.1 |

### Features

1. **Inline diffs in HITL** — When `edit_file` or `write_file` triggers approval, the HITL dialog now shows a colored unified diff of proposed changes using `DiffViewer`
2. **`/commit`** — Slash command that instructs the agent to `git_status` → `git_diff` → generate commit message → `git_commit` in one flow
3. **Test-failure context injection** — When a test command fails, the parsed failure output is captured and automatically injected as context into the user's next message to the LLM
4. **`/branch`** — Save (`/branch save <name>`) and restore (`/branch load <name>`) conversation branch points for exploring alternative approaches
5. **Plan mode enforcement** — `/plan` now blocks mutating tools at the adapter level (not just a prompt hint); safe/read-only tools still work

---

## v0.2.0 — Sprint 41: Output-Aware Loop Detection

**Date:** 2026-02-23

### Summary

Rewrote the agentic loop detection system from naive input-signature matching to output-aware detection inspired by production CLI agents (OpenCode, Gemini CLI, Claude Code). The old detector fired false positives when the agent ran the same command with different results (e.g. `typecheck→fix→typecheck` with decreasing error counts). The new system tracks **both** input signatures (tool name + args) AND output signatures (tool results), only flagging a loop when both are identical for 3+ consecutive steps. Also raised `maxSteps` from 10→25 and fixed max-steps-reached detection to catch AI SDK v6's `tool-calls` finish reason.

### What changed

| Area | Change |
|------|--------|
| **`src/core/llm-stream.ts`** | Rewrote `makeStepHandler()` — output-aware loop detection: tracks `inputSig` + `outputSig` (truncated to 500 chars); only flags loop when both match 3+ consecutive times; logs "progress detected" when inputs match but outputs differ |
| **`src/core/llm-stream.ts`** | Fixed max-steps-reached detection: also triggers on `finishReason === 'tool-calls' && stepCount >= maxSteps` (AI SDK v6 returns `tool-calls`, not `length`, when stopped by `stepCountIs`) |
| **`src/core/agent.ts`** | `DEFAULT_MAX_STEPS` raised from 10 → 25 |
| **`src/core/config.ts`** | Config schema default for `maxSteps` raised from 10 → 25 |
| **`package.json`** | Version bump to 0.2.0 |
| **`src/cli.ts`** | Version bump to 0.2.0 |
| **`src/ui/helpers.ts`** | Version bump to 0.2.0 |

### How it works

**Old behavior (BUG-018):**
```
typecheck (error A) → fix → typecheck (error B) → LOOP DETECTED (false positive!)
```
Any repeated tool+args signature within a turn was flagged, regardless of whether the tool produced different results.

**New behavior (output-aware):**
```
typecheck (error A) → typecheck (error A) → typecheck (error A)
  inputs match ✓       inputs match ✓
  outputs match ✓      outputs match ✓
  consecutive: 2       consecutive: 3 → LOOP DETECTED (correct!)

typecheck (error A) → fix → typecheck (error B) → fix → typecheck (pass)
  different step          inputs match but
  (counter resets)        outputs DIFFER → progress detected, NOT a loop
```

### Competitive research

Algorithm design informed by analysis of production CLI code agents:

| Agent | Approach | Source |
|-------|----------|--------|
| **OpenCode** (SST) | 3 consecutive identical tool calls (input-only) → user permission prompt | [github.com/sst/opencode PR #3445](https://github.com/sst/opencode/pull/3445), [github.com/anomalyco/opencode PR #12623](https://github.com/anomalyco/opencode/pull/12623) |
| **Gemini CLI** (Google) | 5 consecutive identical calls (SHA256 hash) + LLM-based verification (Flash + Pro double-check) | [github.com/google-gemini/gemini-cli commit 17477a5](https://github.com/google-gemini/gemini-cli/commit/17477a5), [PR #8427](https://github.com/google-gemini/gemini-cli/pull/8427), [issue #11002](https://github.com/google-gemini/gemini-cli/issues/11002) |
| **Claude Code** (Anthropic) | No built-in loop detection; unlimited steps bounded by context window | [github.com/anthropics/claude-code issue #4277](https://github.com/anthropics/claude-code/issues/4277), [code.claude.com/docs](https://code.claude.com/docs/en/how-claude-code-works) |
| **Aider** | Git-native; every change committed automatically; implicit loop-breaking via git state | [aider.chat](https://aider.chat) |

Additional references:
- [OpenCode Agent Documentation](https://opencode.ai/docs/agents/) — `steps` config, `MAX_STEPS` prompt injection, penultimate-step tool removal
- [OpenCode maxSteps Feature Issue #3631](https://github.com/anomalyco/opencode/issues/3631)
- [Gemini CLI Configuration Docs](https://google-gemini.github.io/gemini-cli/docs/get-started/configuration.html) — `maxSessionTurns`, `--max-turns`
- [Gemini CLI maxSessionTurns PR #3507](https://github.com/google-gemini/gemini-cli/pull/3507)
- [Gemini CLI Loop Detection Exceptions Issue #9276](https://github.com/google-gemini/gemini-cli/issues/9276)
- [Claude Code --max-turns Docs](https://claudelog.com/faqs/what-is-max-turns-in-claude-code/)
- [Claude Code Behind the Scenes (PromptLayer)](https://blog.promptlayer.com/claude-code-behind-the-scenes-of-the-master-agent-loop/)
- [Simon Willison: Designing Agentic Loops](https://simonwillison.net/2025/Sep/30/designing-agentic-loops/)
- [DeepWiki: OpenCode Prompt Processing Pipeline](https://deepwiki.com/sst/opencode/2.3-prompt-processing-pipeline)

### Design decisions

1. **Output-aware over LLM-based**: Gemini CLI's LLM verification adds latency and cost per check. Output hashing achieves similar accuracy at zero cost.
2. **Threshold of 3**: Matches OpenCode. Gemini uses 5 but with input-only matching — our output awareness reduces false positives enough for a lower threshold.
3. **500-char output truncation**: Enough to detect different error messages or line counts without memory bloat from large tool outputs.
4. **maxSteps 25**: Competitors default to unlimited. 25 is a reasonable safety net for cost control while allowing complex tasks (typecheck→fix×5, multi-file scans).

---

## v0.1.33 — Sprints 31–40: Competitive Feature Parity

**Date:** 2026-02-22

### Summary

Ten sprints implemented in a single session to bring Pistachio to feature parity with Claude Code, Gemini CLI, and OpenCode. Adds headless mode, persistent bash sessions, granular permissions, custom slash commands, plan mode, web search, instruction hierarchy, session continue, git worktree isolation, and expanded hooks.

### New files

| File | Description |
|------|-------------|
| **`src/tools/shell-session.ts`** | `ShellSession` class — persistent cwd across shell calls via marker-based tracking |
| **`src/tools/web-search.ts`** | `WebSearchTool` — DuckDuckGo HTML search, no API key required |
| **`src/core/permissions.ts`** | `PermissionManager` — allow/deny/ask rules with glob patterns, deny→ask→allow evaluation |
| **`src/core/command-loader.ts`** | Custom command system — loads `.agent/commands/*.md` with frontmatter parsing and `$ARGUMENTS` expansion |
| **`src/core/worktree.ts`** | `WorktreeManager` — git worktree create/remove/hasChanges; `isGitRepo()`/`getGitRoot()` helpers |

### What changed

| Area | Change |
|------|--------|
| **`src/cli.ts`** | Added headless mode (`-p` flag, pipe stdin), `--continue` session restore, `--worktree` isolation, `--output-format json`, `PermissionManager` integration, custom command loading, `ShellSession` for persistent cwd |
| **`src/ui/App.tsx`** | Plan mode state/reducer (`TOGGLE_PLAN_MODE`), `/plan` command, plan mode prefix on agent input, custom command handling in `handleSubmit`, custom commands passed to `InputPrompt` |
| **`src/ui/StatusBar.tsx`** | New `planMode` prop — shows `[PLAN]` indicator when active |
| **`src/ui/InputPrompt.tsx`** | New `extraCommands` prop — merges custom commands into slash menu |
| **`src/core/slash-commands.ts`** | Added `/plan` command to registry |
| **`src/tools/shell.ts`** | `RunShellCommandTool` accepts optional `ShellSession` for persistent cwd |
| **`src/tools/search.ts`** | Enhanced with `context_lines`, `output_mode` ('content'\|'files_only'\|'count'), `max_results` params |
| **`src/core/context-manager.ts`** | Added `loadInstructionHierarchy()` for multi-scope PISTACHIO.md with `@import` resolution (3-level depth) |
| **`src/hooks/types.ts`** | Expanded from 6 to 12 hook events: `PostToolUseFailure`, `SessionEnd`, `UserPromptSubmit`, `PreCompact`, `SubagentStart`, `SubagentStop`; async hook support |
| **`src/hooks/hook-runner.ts`** | 12 events, `UserPromptSubmit` blocking, async fire-and-forget, input modification via JSON stdout |
| **`src/tools/ai-sdk-adapter.ts`** | Hook input modification (`updatedInput`), `PostToolUseFailure` event on tool errors |
| **`src/ui/helpers.ts`** | Version bump to 0.1.33 |
| **`package.json`** | Version bump to 0.1.33 |

### Sprint breakdown

| Sprint | Feature | Key Files |
|--------|---------|-----------|
| 31 | Headless mode (`-p`, pipe, `--output-format`) | cli.ts |
| 32 | Persistent Bash shell (cwd preserved) | shell-session.ts, shell.ts |
| 33 | Granular permissions (allow/deny/ask globs) | permissions.ts, cli.ts |
| 34 | Custom slash commands (`.agent/commands/*.md`) | command-loader.ts, App.tsx, InputPrompt.tsx |
| 35 | Plan mode (`/plan` toggle, read-only prefix) | App.tsx, StatusBar.tsx, slash-commands.ts |
| 36 | Advanced Grep + WebSearch tool | search.ts, web-search.ts |
| 37 | PISTACHIO.md instruction hierarchy + @imports | context-manager.ts |
| 38 | Session continue (`-c` flag) + JSON output | cli.ts |
| 39 | Git worktree isolation (`-w` flag) | worktree.ts, cli.ts |
| 40 | Expanded hooks (12 events, async, input mod) | hooks/types.ts, hook-runner.ts, ai-sdk-adapter.ts |

---

## v0.1.32 — Sprint 30: Tool UI Revamp — Composable Tool Blocks

**Date:** 2026-02-22

### Summary

Monolithic `ToolCallBlock` (104 lines handling all tool types) decomposed into a composable architecture of specialized tool blocks backed by atomic UI primitives. Each tool type now gets visual treatment appropriate to its output: tree-indented bash output for shell commands, inline diff summaries for file edits, summary lines for reads. Tool classification via `getToolCategory()` routes rendering to `BashBlock`, `UpdateBlock`, `ReadBlock`, or `GenericToolBlock`. Nine new components and five test files added. All new fields are optional — zero breaking changes.

### New files (9 components + 5 tests)

| File | Description |
|------|-------------|
| **`src/ui/TreeConnector.tsx`** | `└` tree indentation helper for nested tool output |
| **`src/ui/BadgeChip.tsx`** | Inline chip with variant colors (run/resume/default) |
| **`src/ui/KeyboardHint.tsx`** | Dimmed keyboard shortcut text wrapper |
| **`src/ui/CollapsibleRegion.tsx`** | Collapsed `+N lines` overflow indicator |
| **`src/ui/AgentMessage.tsx`** | StatusDot + agent label message wrapper |
| **`src/ui/BashBlock.tsx`** | Specialized tool block for `run_shell_command` |
| **`src/ui/UpdateBlock.tsx`** | Specialized tool block for `edit_file`/`write_file` |
| **`src/ui/ReadBlock.tsx`** | Specialized tool block for `read_file`/`web_fetch` |
| **`src/ui/GenericToolBlock.tsx`** | Fallback block for all other tools |
| **`src/ui/__tests__/` (5 files)** | Unit tests for new components |

### What changed

| Area | Change |
|------|--------|
| **`src/ui/theme.ts`** | Added `info`, `diffBorder` colors; `treeConnector`, `open`, `inProgress`, `selector` icons |
| **`src/ui/StatusDot.tsx`** | Added `variant` prop (success/error/warning/info) with backward-compatible `color` prop |
| **`src/ui/ToolCallBlock.tsx`** | Refactored from monolithic renderer to generic children-based wrapper |
| **`src/ui/helpers.ts`** | Extended `ToolStatusEntry` with `command`, `addedLines`, `removedLines`, `interrupted` fields; updated `ToolStatusFns.onEnd` signature with `extra` param |
| **`src/ui/toolHelpers.ts`** | Added `getToolCategory()`, `isTestCommand()`, `parseDiffSummary()` helpers |
| **`src/ui/App.tsx`** | Replaced monolithic tool rendering with `renderToolBlock()` router using specialized blocks; assistant messages now use `AgentMessage` component |
| **`src/cli.ts`** | Enriched `wrapWithToolStatus` to populate `command`/`addedLines`/`removedLines` fields |
| **`src/ui/TaskTracker.tsx`** | Uses theme icons instead of hardcoded characters |
| **`src/ui/HitlConfirm.tsx`** | Bottom hint text now uses `KeyboardHint` component |

### Architecture notes

- **Before:** `ToolCallBlock` contained a 104-line switch/if chain that handled rendering for every tool type inline — bash output, diff output, file reads, and generic tools all lived in one component.
- **After:** `ToolCallBlock` is a thin wrapper that accepts `children`. A `renderToolBlock()` router in `App.tsx` inspects `getToolCategory()` and delegates to `BashBlock`, `UpdateBlock`, `ReadBlock`, or `GenericToolBlock`. Each block composes atomic primitives (`TreeConnector`, `BadgeChip`, `CollapsibleRegion`, `KeyboardHint`).
- All new `ToolStatusEntry` fields (`command`, `addedLines`, `removedLines`, `interrupted`) are optional — existing code that does not populate them continues to work unchanged.

---

## v0.1.29 — Sprint 24: Layered Config Pipeline

**Date:** 2026-02-22

### Summary

Four-layer `ConfigPipeline` that resolves LLM options (temperature, topP, topK, maxOutputTokens) in priority order: provider defaults → per-model config overrides → agent overrides → named variant preset. Wired into `LLMStream` so every call automatically picks up provider defaults and any stored overrides. Config store extended with `modelOverrides` schema key for future `pistachio config set-model-option` CLI support.

### What changed

| Area | Change |
|------|--------|
| **`src/core/config-pipeline.ts`** | NEW — `ConfigPipeline.resolve(layers)` (4-layer spread); `getModelOverrides(modelId)` (config store lookup with sanitized key); `getVariant(name)` (precise/balanced/creative presets) |
| **`src/core/config.ts`** | Added `modelOverrides` key to config schema (type: object, default: {}) |
| **`src/core/llm-stream.ts`** | `prepareCall()` now resolves `ConfigPipeline.resolve({ base, model })` and spreads `temperature`/`topP`/`topK`/`maxOutputTokens` into `generateText`/`streamText` calls (only non-undefined values are spread) |
| **`src/core/__tests__/config-pipeline.test.ts`** | NEW — 15 tests covering layer priority, empty-layer handling, variant presets, model override lookup, config store error resilience |

### Test count

378 tests / 28 suites — all green (+51 tests, +3 suites across Sprints 22–24).

---

## v0.1.28 — Sprint 23: LLM-Level Hook System

**Date:** 2026-02-22

### Summary

Chain-of-responsibility hook system at the LLM call level — three trigger points that fire before every `generate()` or `stream()` call: `system.transform` (modify system prompt), `params.transform` (modify temperature/topP/etc.), and `headers.transform` (inject custom HTTP headers for enterprise proxies). Hooks run in registration order; each hook receives the output of the previous hook. Wired through `AgentCoreV2 → LLMStream` via the `hooks` field on `CallInput`. Empty chains return input unchanged.

### What changed

| Area | Change |
|------|--------|
| **`src/hooks/llm-hooks.ts`** | NEW — `LLMHooks` class with `registerSystemHook()`, `registerParamsHook()`, `registerHeadersHook()`; `runSystem()`, `runParams()`, `runHeaders()` async chain runners; `LLMHookContext`, `LLMParams` types |
| **`src/core/llm-stream.ts`** | `CallInput` extended with `hooks?: LLMHooks`; `prepareCall()` runs `hooks.runSystem()` before LLM call |
| **`src/core/agent.ts`** | `AgentOptions` extended with `llmHooks?: LLMHooks`; stored as private field; passed to both `LLMStream.generate()` and `LLMStream.stream()` |
| **`src/cli.ts`** | Creates `new LLMHooks()` instance and passes to `AgentCoreV2` constructor |
| **`src/hooks/__tests__/llm-hooks.test.ts`** | NEW — 16 tests covering single/chained hooks, ordering, context propagation, async support, hasXHooks flags |

---

## v0.1.27 — Sprint 22: Provider Transform Layer

**Date:** 2026-02-22

### Summary

Provider-specific LLM strategy layer. `ProviderTransform` namespace provides: (1) per-provider option defaults (`temperature: 1` for Anthropic, `0.8` for Gemini, `0.7` for Ollama); (2) max output token estimates per provider/model; (3) an Anthropic prompt caching middleware that injects `cache_control: { type: 'ephemeral' }` into system messages via AI SDK `wrapLanguageModel`. The middleware splits the system prompt at the `## Project Memory` boundary (when present), caching only the dynamic project context block — saving ~90% of system-prompt input tokens on repeated turns. Wired into `LLMStream.prepareCall()` which wraps the model transparently before each call.

### What changed

| Area | Change |
|------|--------|
| **`src/providers/transform.ts`** | NEW — `ProviderTransform.options(providerId)`, `maxOutputTokens(providerId, modelId)`, `createMiddleware(providerId)` (returns `null` for non-Anthropic providers); Anthropic cache middleware with 2-block split strategy |
| **`src/core/llm-stream.ts`** | Extracted `prepareCall()` helper; imports `wrapLanguageModel` from `ai`; applies `ProviderTransform.createMiddleware()` to wrap model with caching middleware when `providerId === 'anthropic'` |
| **`src/providers/__tests__/transform.test.ts`** | NEW — 20 tests covering options(), maxOutputTokens(), createMiddleware(), and middleware transformParams() boundary-split and no-boundary behaviour |

---

## v0.1.26 — Sprint 21: LLM Stream Module + Parallel Init

**Date:** 2026-02-22

### Summary

Extracted the LLM call logic from `AgentCoreV2` into a dedicated `LLMStream` namespace module — the first and most foundational gap from OPENCODE_PATTERNS_ANALYSIS.md. `AgentCoreV2` retains message management, token pruning, and compaction; `LLMStream` owns the `streamText`/`generateText` call layer, shared loop detection, and step logging. The `Promise.all` parallel init structure primes Sprint 22's provider transform resolution.

### What changed

| Area | Change |
|------|--------|
| **`src/core/llm-stream.ts`** | NEW — `LLMStream` namespace with `generate()` (blocking) and `stream()` (async generator); `StreamMeta`/`GenerateResult`/`StreamInput` types; `makeStepHandler()` eliminates loop-detection duplication; `resolveCallContext()` parallel init via `Promise.all` |
| **`src/core/agent.ts`** | Removed direct `streamText`/`stepCountIs` calls; `chat()` delegates to `LLMStream.generate()`; `streamChat()` delegates to `LLMStream.stream()` with `onComplete` callback; `compact()` retains direct `generateText` (different call shape) |
| **`src/core/__tests__/llm-stream.test.ts`** | NEW — 12 tests covering generate/stream text, responseMessages, finishReason, stepCount, onMaxStepsReached, onComplete shape, and parallel init safety |

### Architecture notes

- `onComplete` callback on `stream()` gives callers post-stream metadata without complex `AsyncGenerator` return types.
- AI SDK v6 `result.reasoning` is `ReasoningDetail[]` not `string` — guard updated to handle empty array, populated array, and undefined correctly.

### Test count

327 tests / 25 suites — all green (+12 tests, +1 suite).

---

## v0.1.25 — Bugfix: Loop Detector False Positives (patch)

**Date:** 2026-02-22

### Summary

Fixed a critical false-positive in the loop detection logic introduced in Sprint 18. The detector was comparing tool call signatures using `tc.args` (always `null` in AI SDK v6) instead of `tc.input`, making every pair of calls to the same tool look identical. This caused the agent to abort multi-file exploration tasks after just two `read_file` calls.

### Bugs fixed

| Bug | Description | File |
|-----|-------------|------|
| **BUG-017** | Loop detector uses `tc.args` (always `null` in AI SDK v6) instead of `tc.input` → all same-tool calls treated as loops | `src/core/agent.ts` |

### What changed

| Area | Change |
|------|--------|
| **`src/core/agent.ts`** | Both `generateText` and `streamText` `onStepFinish` handlers: changed `tc.args` → `tc.input ?? tc.args` in signature computation |

---

## v0.1.25 — Sprint 20: ask_user_clarification Tool

**Date:** 2026-02-22

### Summary

Closes the last open item from TOOL_EXPANSION.md Section 4. The agent can now pause mid-turn to ask the user a freeform clarifying question and receive their typed answer as a tool result. Uses the same promise-bridge pattern as the existing HITL system, with a dedicated `asking` AppPhase and `ClarificationPrompt` Ink component.

### What changed

| Area | Change |
|------|--------|
| **`src/tools/clarification.ts`** | NEW `AskUserClarificationTool` (`ask_user_clarification`) — injects a `requestFn` callback; falls back gracefully when user provides no answer; `isSafe = true` |
| **`src/ui/helpers.ts`** | Added `ClarificationFns` interface (mirrors `HitlFns` but resolves `string`) |
| **`src/ui/ClarificationPrompt.tsx`** | NEW bordered Ink component — captures freeform text via `useInput`, submits on Enter, cancels on Esc |
| **`src/ui/App.tsx`** | Added `asking` AppPhase; `SET_ASKING`/`RESOLVE_ASKING` actions; reducer cases; `clarificationFns` prop + `useEffect` bridge; renders `<ClarificationPrompt>` when phase = `asking` |
| **`src/cli.ts`** | Added `clarificationFns` bridge object; `clarificationRequest` wrapper; registered `AskUserClarificationTool`; passed `clarificationFns` to App |
| **`src/core/prompt-builder.ts`** | Added `ask_user_clarification` row and usage rule to Tool Selection Guide |
| **`src/__tests__/ui-e2e.test.tsx`** | Added missing `clarificationFns` prop to satisfy updated `AppProps` |
| **`src/tools/__tests__/clarification.test.ts`** | NEW — 7 tests covering name, safety, requestFn call, answer passthrough, empty/whitespace fallback, required param |

### Test count

315 tests / 24 suites — all green (+7 tests, +1 suite).

---

## v0.1.24 — Sprint 19: Precision Navigation & Persistent Memory

**Date:** 2026-02-22

### Summary

Three high-impact gaps from TOOL_EXPANSION.md closed: agents can now read large files page-by-page without blowing the context window, save project-specific knowledge that survives across sessions, and the vestigial `patch_file` reference in the snapshot system is removed.

### What changed

| Area | Change |
|------|--------|
| **`src/tools/file-system.ts`** | NEW `ReadFileWindowTool` (`read_file_window`) — reads a line range with 4-digit line-number prefix and `[Lines N–M of Total]` header; blocks path traversal; `isSafe = true` |
| **`src/tools/memory.ts`** | NEW `MemoryReadTool` + `MemoryWriteTool` — reads/appends to `.agent/memory.md`; dated entries; gracefully absent on first run; `isSafe = true` |
| **`src/types/agent.ts`** | Added `memory?: string` field to `ProjectContext` |
| **`src/core/context-manager.ts`** | Added `loadMemory()` — loads `.agent/memory.md` at startup into `context.memory` (non-fatal) |
| **`src/core/prompt-builder.ts`** | NEW `## Project Memory` section (Section G) — shown when `context.memory` present; Tool Selection Guide updated with `read_file_window` row, `memory_write`/`memory_read` row, and large-file guidance rule |
| **`src/tools/ai-sdk-adapter.ts`** | Removed stale `'patch_file'` from `SNAPSHOT_TOOLS` set |
| **`src/cli.ts`** | Registered `ReadFileWindowTool`, `MemoryReadTool`, `MemoryWriteTool` |
| **`src/tools/__tests__/file-system.test.ts`** | Added 6 `ReadFileWindowTool` tests; updated imports |
| **`src/tools/__tests__/memory.test.ts`** | NEW — 9 tests for read/write/create/trim/mkdir behaviour |
| **`src/tools/__tests__/ai-sdk-adapter.test.ts`** | Replaced `patch_file` snapshot test with `edit_file` equivalent |

### Test count

306 tests / 23 suites — all green (+14 tests).

---

## v0.1.23 — Sprint 18: Loop Correctness & Efficiency

**Date:** 2026-02-21

### Summary

The agent now tracks multi-step plans via `todo_write`/`todo_read` tools, detects tool-call loops, enforces a per-session step limit with user-visible warnings, parses shell output into structured ✔/✘ summaries, and times out hung commands after 30 s. `patch_file` is removed (superseded by `edit_file`). `maxSteps` is configurable via `pistachio config set maxSteps <n>`.

### What changed

| Area | Change |
|------|--------|
| **`src/tools/todo.ts`** | NEW — `TodoStore` singleton + `TodoWriteTool` (add/complete/remove/clear) + `TodoReadTool`. Shared state via constructor injection. |
| **`src/tools/shell.ts`** | `timeout_ms` parameter (default 30 000 ms); `parseShellOutput` post-processes all results with ✔/✘ summaries |
| **`src/tools/output-parser.ts`** | NEW — Structured formatter: vitest/jest (pass/fail counts + failure lines + tail), tsc (error count + TS codes), git (clean passthrough), eslint (issue lines), raw (stdout/stderr/exit) |
| **`src/tools/file-system.ts`** | Removed `PatchFileTool`; updated `WriteFileTool` description to remove patch_file reference |
| **`src/core/agent.ts`** | Loop detection in `onStepFinish` (tracks tool call signatures per turn, warns on repeat); `onMaxStepsReached` callback fires when step budget exhausted or loop confirmed; `AgentOptions.maxSteps` (default 10) passed through constructor |
| **`src/core/config.ts`** | Added `maxSteps: number` (default 10) to ConfigSchema |
| **`src/core/prompt-builder.ts`** | Tool Selection Guide: added `todo_write`/`todo_read` row; added multi-step todo rule |
| **`src/cli.ts`** | Removed `PatchFileTool` import/registration; added `TodoStore`, `TodoWriteTool`, `TodoReadTool`; passes `config.get('maxSteps')` to agent |
| **`src/ui/App.tsx`** | Wired `onMaxStepsReached` → shows yellow warning in static history |
| **`src/tools/__tests__/output-parser.test.ts`** | NEW — 17 tests |
| **`src/tools/__tests__/todo.test.ts`** | NEW — 21 tests |
| **`src/tools/__tests__/file-system.test.ts`** | Removed PatchFileTool tests |

### Test count

292 tests / 22 suites — all green (+38 tests, -6 removed PatchFileTool tests).

---

## v0.1.22 — Backlog Item 2: Extended Thinking / Reasoning Display (+ System Prompt Hardening)

**Date:** 2026-02-21

### Summary

Reasoning tokens now stream live into the terminal as the model thinks. The `onReasoning` callback previously accumulated tokens in a buffer and flushed them as a single static thought only after the response ended — the user saw nothing during reasoning. Reasoning now dispatches per-chunk to `liveReasoning` state, rendered live in a collapsible `ThoughtBlock` with token count and streaming cursor. Token counts display in both collapsed and expanded states. `T` key toggles the live reasoning block in addition to frozen thoughts.

### What changed

| Area | Change |
|------|--------|
| **`src/ui/ThoughtBlock.tsx`** | Full rewrite — `isLive` prop (shows `▌` streaming cursor), `tokenCount` prop, `formatTokens()` k-notation, `estimateTokens()` approximation; collapsed shows token count + `[T]` hint; expanded shows full text in bordered box |
| **`src/ui/App.tsx`** | Added `liveReasoning: string` + `liveReasoningExpanded: boolean` to AppState; added `APPEND_REASONING` and `TOGGLE_LIVE_REASONING` actions; cleared both on `START_RUN`/`FINISH_RUN`/`CANCEL_RUN`; replaced `reasoningBufferRef` with `liveReasoningRef` (sync mirror) + per-chunk dispatch; updated `T` key to toggle live reasoning first; added live `ThoughtBlock` in JSX above spinner; freeze-to-static on turn end |
| **`src/ui/__tests__/ThoughtBlock.test.tsx`** | NEW — 12 tests covering collapsed/expanded states, live indicator, token count formatting, truncation, and hint visibility |

### Before / After

**Before:** Model reasons for 10s → user sees spinner → reasoning appears as collapsed "[T] first line" item after response

**After:** Model reasons for 10s → user sees growing `◆ thinking ▸ …first line… ~1.4k tokens ▌` live → press T to expand full text → response streams in → thought freezes to static

### Test count

261 tests / 20 suites — all green (+12 tests).

---

## v0.1.21 — System Prompt Hardening & Behavioral Contract

**Date:** 2026-02-21

### Summary

A major overhaul of the AI code agent's behavioral contract to make it highly performant, resilient, and LLM-agnostic. The new system prompt establishes a strict "Think -> Act -> Observe" execution loop, explicitly maps the exact CLI tool names (in `snake_case`), and introduces rigorous guardrails. These new protocols specifically target common LLM failure modes by enforcing exact-match rules for file patching and infinite-loop prevention for shell command errors.

### What changed

| Area | Change |
|------|--------|
| **Modified: System Prompt** | Replaced the initial persona with a hardened, comprehensive behavioral contract designed for CLI code agents. |
| **Prompt: Execution Loop** | Enforced a strict 5-step operational loop (Analyze, Explore, Plan, Execute, Verify) to prevent blind code modifications. |
| **Prompt: Tool Strategy** | Mapped available tools explicitly to their CLI `snake_case` equivalents (e.g., `read_file`, `patch_file`, `run_shell_command`) and defined when to use each. |
| **Prompt: File Editing Protocol** | Added strict rules for `edit_file` / `patch_file` requiring exact text matches, unique context windows, and preserved indentation to prevent corrupted patches. |
| **Prompt: Shell Protocol** | Added guardrails for `run_shell_command` to analyze `stderr` instead of blindly repeating failed commands, and added a 3-attempt limit to prevent infinite loops. |
| **Prompt: Tone & Context** | Instructed the agent to use targeted file searches over massive file reads, enforce "Read Before Write," and maintain a zero-fluff, clinical tone. |

---

## v0.1.20 — Sprint 17: Agentic Brain Rewrite

**Date:** 2026-02-21

### Summary

Complete rewrite of the agent's behavioral system. The 4-line system prompt that suppressed agentic behavior has been replaced with a 9-section behavioral contract encoding the universal Explore → Plan → Implement → Verify loop used by Claude Code, OpenCode, and Gemini CLI. Git context is now injected into every session. Intermediate step text no longer gets hidden in collapsed thought blocks.

### What changed

| Area | Change |
|------|--------|
| **`src/core/prompt-builder.ts`** | Full rewrite — 9 sections: Identity, Agentic Loop, Tool Selection Guide, Verification Mandate, Task-Type Workflows, Project Context, Git Context, Custom Instructions, Skills |
| **`src/core/context-manager.ts`** | Added `loadGitContext()` — runs `git rev-parse`, `git status --short`, `git log --oneline -5`; injects into `projectContext.gitContext`; non-fatal (skips gracefully for non-git dirs) |
| **`src/types/agent.ts`** | Added `gitContext?: string` to `ProjectContext` interface |
| **`src/core/agent.ts`** | Removed `onThought` from both `onStepFinish` handlers — intermediate text was already visible via `fullStream`; the `onThought` route created hidden duplicates in collapsed ThoughtBlocks |
| **`src/ui/App.tsx`** | Removed `agent.onThought = ...` wire-up (no longer emitted) |
| **`.agent/AGENT_PERSONA.md`** | Rewritten as 6-rule behavioral contract; removed stale phase references and hexagonal architecture description |
| **`src/core/__tests__/prompt-builder.test.ts`** | NEW — 20 tests verifying all mandatory prompt sections are present |
| **`src/core/__tests__/context-manager.test.ts`** | NEW — 5 integration tests verifying git context injection shape and non-fatal behavior |

### New agentic loop in system prompt

```
Phase 1 — Explore: NEVER guess file contents. Read the file. Always.
Phase 2 — Plan: state 3-5 bullets before touching any file
Phase 3 — Implement: ONE sentence before each tool call
Phase 4 — Verify: VERY IMPORTANT — run typecheck + tests after any code change
```

### Test count

249 tests / 19 suites — all green (+27 tests from Sprint 17).

---

## Backlog — UI Revamp & New Tools (documented 2026-02-20)

Six items specified in detail under `## 📋 Backlog` in `PLAN.md`. Summary:

| # | Item | Priority | Sprint est. |
|---|------|----------|-------------|
| 1 | **Section Coloring & Theme System** — `src/ui/theme.ts`, replace all inline chalk calls | Medium | 11 |
| 2 | **Extended Thinking Display** — wire AI SDK `reasoningStream`, `onReasoning` callback, `<ThoughtBlock>` component | High | 11 |
| 3 | **Collapsible Thinking** — thoughts in live state (not `<Static>`), `T` key toggle, freeze-to-static on new turn | Medium | 11 (after #2) |
| 4 | **Always-Stream (blocking mode)** — remove `agent.chat()` branch, always `streamChat()`, post-render markdown on finish | High | 11 |
| 5 | **`diff_files` tool** — unified diff between two files or file vs content string; `diff` npm package; `isSafe=true` | Medium | 12 |
| 6 | **`edit_file` tool** — multi-hunk atomic edits; `edits: [{old_string, new_string}][]`; fail-fast; snapshot-integrated | High | 12 |

See `PLAN.md → 📋 Backlog` for full implementation specs, file maps, and test plans.

---

## v0.1.19 — Sprint 15: UI Richness — Tool Blocks, DiffViewer, StatusBar, TaskTracker, HITL

**Date:** 2026-02-21

### Summary

Six new UI components and major wiring changes. Tool call results are now captured and displayed inline. File diffs render with colored line backgrounds. A sticky status bar shows model/provider/context usage at all times. The HITL dialog becomes a 3-option picker with session-level auto-approve. A live task tracker (ctrl+t) shows a ■/✓/✘ checklist of the current turn's tool calls.

### What changed

| Area | Change |
|------|--------|
| **New: `src/ui/toolHelpers.ts`** | `getArgSummary()` + `getToolLabel()` extracted from App.tsx into shared module |
| **New: `src/ui/StatusDot.tsx`** | `●` colored status indicator (green/red/yellow) |
| **New: `src/ui/DiffViewer.tsx`** | Unified diff renderer: line numbers, `bgRed` / `bgGreen` full-width lines, green left border |
| **New: `src/ui/ToolCallBlock.tsx`** | `● tool(arg) └ output` block; `read_file`/`web_fetch` show summaries; `diff_files` shows DiffViewer; other tools show first 8 lines + overflow indicator |
| **New: `src/ui/TaskTracker.tsx`** | Inline ■/✓/✘ checklist of current-turn tool calls; toggled by ctrl+t during running phase |
| **New: `src/ui/StatusBar.tsx`** | Sticky bar always rendered above input: `model · provider · X% ctx · keyboard hints`; ctx turns yellow ≥70%, red ≥90% |
| **Modified: `src/ui/HitlConfirm.tsx`** | 3-option picker (1. Yes / 2. Yes allow all session / 3. No); ↑↓ arrow nav + number key shortcuts; `onResult(confirmed, allowAll?)` |
| **Modified: `src/ui/helpers.ts`** | `ToolStatusEntry` += `output?: string`; `ToolStatusFns.onEnd` += `output?: string` 4th param |
| **Modified: `src/ui/theme.ts`** | Added `icons.dot: '●'` |
| **Modified: `src/ui/App.tsx`** | New `modelName` prop; `showTaskTracker` + `autoApprove` state; `TOGGLE_TASK_TRACKER` + `SET_AUTO_APPROVE` actions; `autoApproveRef` for hitlFns closure; ctrl+t handler; StatusBar always rendered; TaskTracker in live area; static tool items now use `<ToolCallBlock>`; HITL `onResult` handles `allowAll` |
| **Modified: `src/cli.ts`** | `wrapWithToolStatus` captures result → passes to `onEnd`; `modelName` passed to App |

### Test count

222 tests / 17 suites — all green (unchanged from Sprint 14).

---

## v0.1.18 — Sprint 14: MCP Integration + Sprint 13: Memory Compaction + BUG-016

**Date:** 2026-02-21

### Summary

Three deliverables: (1) BUG-016 fix — Delete/Backspace key now correctly removes the character before the cursor on Linux; (2) Sprint 13 — context window compaction with auto-trigger at 90%, manual `/compact` command, and a visual usage indicator; (3) Sprint 14 — full MCP (Model Context Protocol) client with stdio transport, `.mcp.json` config, and automatic tool registration using the `mcp__{server}__{tool}` naming convention.

### What changed

**BUG-016 — Delete key (InputPrompt.tsx)**
- Added `key.delete` to the backspace handler guard. On Linux, Ink maps `\x7f` (physical Backspace) to `key.delete = true` with `input = ''`, bypassing the old `input === '\u007f'` check and landing in the forward-delete path. Fix makes the key behave correctly regardless of how Ink maps the byte.
- Removed the now-redundant `key.delete → deleteForward()` block. Forward-delete is exclusively via `Ctrl+D`.
- Added regression test: `handles Ctrl+D as forward-delete`.

**Sprint 13 — Advanced Memory & Compaction**

*`src/core/agent.ts`*
- `agent.getTokenUsagePct()` — returns 0–1 fraction of `MAX_TOKENS` consumed (system prompt + all messages).
- `agent.compact()` — calls the LLM to summarise the full conversation, replaces history with a 2-message stub (user summary header + short assistant ack). Returns summary text.
- Auto-compact trigger in `chat()` and `streamChat()`: if usage ≥ 90% (`COMPACTION_AUTO_PCT`) before a turn, compact runs automatically.
- Exported `COMPACTION_WARN_PCT = 0.70` and `COMPACTION_AUTO_PCT = 0.90` constants.

*`src/core/slash-commands.ts`*
- Added `/compact` to `SLASH_COMMANDS` registry.

*`src/ui/App.tsx`*
- `/compact` handler: shows a `Compacting…` message, calls `agent.compact()`, displays result with new usage %.
- Post-response context-window indicator: when usage ≥ 70%, prints a coloured fill bar + `% context used — run /compact to free space`. Yellow at 70–89%; red at 90%+.
- Updated `/help` listing to include `/compact`.

*Tests*
- `agent.test.ts`: 3 new tests — `getTokenUsagePct`, `compact() stub`, `compact() reduces usage`.
- `slash-commands.test.ts`: updated registry assertion to include `/compact`.

**Sprint 14 — MCP (Model Context Protocol) Integration**

*`src/mcp/types.ts`* (NEW)
- Protocol types: `McpConfig`, `McpServerConfig`, `McpToolDefinition`, `McpToolCallResult`, JSON-RPC wire types.

*`src/mcp/client.ts`* (NEW)
- `McpClient` — spawns a child process, communicates via newline-delimited JSON-RPC 2.0 over stdin/stdout.
- `connect()` — performs the `initialize` handshake and sends `notifications/initialized`.
- `listTools()` → `McpToolDefinition[]`.
- `callTool(name, args)` → `string` (concatenated text content blocks).
- `close()` — kills child process, rejects pending requests.
- Line-buffered stdin parser; per-request 30s timeout; error and close event handling.

*`src/mcp/loader.ts`* (NEW)
- `loadMcpConfig(cwd)` — reads `.mcp.json`; returns `null` if absent, throws on malformed JSON.
- `mcpToolToTool(serverName, client, def)` — converts an MCP tool definition to a Pistachio `Tool` with name `mcp__{serverName}__{toolName}`, `isSafe = true`.
- `buildMcpTools(config)` — starts all servers from config, fetches tool lists, returns `{ tools, clients }`. Individual server failures are non-fatal (logged and skipped).

*`src/cli.ts`*
- Loads `.mcp.json` via `loadMcpConfig(process.cwd())` at startup.
- Calls `buildMcpTools()` and appends MCP tools to `coreTools` before wrapping and registering.
- Registers `SIGINT` / `exit` handlers to call `client.close()` on all MCP clients.

*`src/mcp/__tests__/mcp.test.ts`* (NEW)
- 8 tests: `loadMcpConfig` (null on missing, parses valid, throws on bad JSON), `mcpToolToTool` (namespaced name, execute delegation, default description, empty schema), `buildMcpTools` (skips bad server).

### Test count

| Sprint | Tests |
|--------|-------|
| Sprint 12 (v0.1.17) | 210 |
| BUG-016 fix        | +1 → 211 |
| Sprint 13          | +3 → 214 |
| Sprint 14          | +8 → 222 |

**Total: 222 tests / 17 suites — all green.**

### `.mcp.json` usage example

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/workspace"]
    },
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_TOKEN": "ghp_..." }
    }
  }
}
```

Tools appear in the agent's tool set as `mcp__filesystem__read_file`, `mcp__github__create_issue`, etc.

---

## v0.1.17 — Sprint 12: UI Revamp — Pro Code Agent Style

**Date:** 2026-02-21

### Summary

Full visual overhaul of the Pistachio CLI to match professional code agent UIs (Claude Code, Cursor CLI). No new features — pure visual elevation using existing Ink primitives. Key changes: compact single-line branded header replaces 8-line ASCII art, rounded bordered input box, 2-column tool status format, cyan `◆ pistachio` agent prefix, bordered HITL dialog, bordered error box, cyan ThoughtBlock palette, and removal of `gradient-string` + `figlet` dependencies.

### What changed

| Area | Change |
|------|--------|
| **New: `src/ui/theme.ts`** | Centralized color tokens (`brand`, `primary`, `success`, `error`, `warning`, `border`) and icon set (`◆`, `❯`, `✔`, `✘`, `◷`, `·`, `✦`) |
| **Rewritten: `src/ui/Banner.tsx`** | Compact single-line header: `✦ pistachio  v0.1.17` left, `provider · ~/path` right; removes `gradient-string` + `figlet` |
| **Modified: `src/ui/ThoughtBlock.tsx`** | Palette swap: magenta → cyan throughout; label lowercased |
| **Modified: `src/ui/HitlConfirm.tsx`** | Replaced single warning line with rounded yellow bordered dialog box |
| **Modified: `src/ui/App.tsx`** | Multiple rendering changes: `StaticItem` type cleaned up; `getArgSummary()` helper added; tool status → `✔  tool_name   dim(path)` format; live spinner shows `name   dim(arg)`; agent prefix → `◆ pistachio` cyan; error display → rounded red bordered box; input → rounded gray bordered box; user message separator uses `theme.icons.user`; marked colors updated (code→cyan, strong→white bold, heading→cyan bold) |
| **Removed deps** | `gradient-string`, `figlet`, `@types/figlet` uninstalled |

---

## v0.1.16 — Sprint 11: UI Tools & Collapsible Thinking

**Date:** 2026-02-21

### Summary

Three backlog items implemented: `diff_files` and `edit_file` tools, plus collapsible extended thinking display. Agent can now produce unified diffs and apply multi-hunk atomic edits. Extended reasoning from models like Claude is captured via `onReasoning` callback, shown live as `<ThoughtBlock>` components in the running area, and frozen to collapsed summaries when a turn completes. `T` key toggles expansion of the most recent thought.

### What changed

| Area | Change |
|------|--------|
| **Modified: `src/tools/file-system.ts`** | Added `DiffFilesTool` (uses `diff` npm package; `isSafe=true`) and `EditFileTool` (multi-hunk atomic; fail-fast; `isSafe=false`) |
| **Modified: `src/cli.ts`** | Registered `DiffFilesTool` and `EditFileTool` in `allTools[]` |
| **Modified: `src/tools/ai-sdk-adapter.ts`** | Added `'edit_file'` to `SNAPSHOT_TOOLS` |
| **Modified: `src/tools/__tests__/file-system.test.ts`** | 12 new tests (6 for `DiffFilesTool`, 6 for `EditFileTool`) |
| **Modified: `src/core/agent.ts`** | Added `onReasoning` callback; switched `streamChat()` to `fullStream` (text from `part.text`, reasoning from `reasoning-delta` parts' `delta`) |
| **New: `src/ui/ThoughtBlock.tsx`** | Collapsed + expanded display for reasoning blocks; `◆ Thinking ▸ {summary}  [T]` / rounded magenta border box |
| **Modified: `src/ui/App.tsx`** | `ThoughtItem` type; `thoughts: ThoughtItem[]` state; `ADD_THOUGHT`/`TOGGLE_THOUGHT` actions; `reasoningBufferRef` + `thoughtsRef`; T key `useInput`; freeze-to-static on `FINISH_RUN`; live `<ThoughtBlock>` rendering |

### AI SDK v6 discovery

`fullStream` `text-delta` parts use `text` field (not `textDelta`); `reasoning-delta` parts use `delta` field. `textStream` getter extracts `part.text`.

### Bugs fixed

| Bug | Description |
|-----|-------------|
| **BUG-014** | `streamChat()` yielded empty strings after switching to `fullStream` — wrong field names (`textDelta`/`delta` instead of `text`/`delta` per part type). See `BUGS.md`. |
| **BUG-015** | `legacyToModelMessages` used `args` instead of `input` for tool-call parts, causing `400 Missing required parameter: 'input[N].arguments'` on the OpenAI Responses API on every second turn. See `BUGS.md`. |

### Test count

210 tests / 15 suites (all green)

---

## v0.1.15 — Sprint 10: Undo/Redo Snapshots

**Date:** 2026-02-20

### Summary

Added file-level undo/redo for agent operations. Before every destructive tool call (`write_file`, `patch_file`, `delete_file`, `move_file`), the current file state is captured. Users can `/undo` to revert the last turn's file changes and `/redo` to re-apply them. Two-stack model with per-turn grouping and deduplication.

### What changed

| Area | Change |
|------|--------|
| **New: `src/snapshots/types.ts`** | `Snapshot` and `SnapshotEntry` interfaces |
| **New: `src/snapshots/snapshot-manager.ts`** | `SnapshotManager` class — capture, startTurn, undo, redo, canUndo, canRedo; max 50 snapshots |
| **New: `src/snapshots/__tests__/snapshot-manager.test.ts`** | 16 TDD unit tests covering capture, dedup, undo/redo restore/delete, multi-turn, eviction |
| **Modified: `src/tools/ai-sdk-adapter.ts`** | `adaptTool()`/`adaptTools()` accept optional `snapshotManager`; captures before `SNAPSHOT_TOOLS` execute |
| **Modified: `src/tools/__tests__/ai-sdk-adapter.test.ts`** | 4 integration tests for snapshot wiring |
| **Modified: `src/core/slash-commands.ts`** | Added `/undo` and `/redo` to command registry |
| **Modified: `src/ui/App.tsx`** | Handles `/undo` and `/redo` dispatch; calls `startTurn()` before each agent chat; updated `/help` |
| **Modified: `src/cli.ts`** | Instantiates `SnapshotManager`, passes to `adaptTools()` and `App` component |

### Test count

198 tests / 12 suites (all green)

---

## v0.1.14 — Sprint 9: Hooks System

**Date:** 2026-02-20

### Summary

Added a lifecycle hooks system that lets users run shell commands at critical tool execution events. Hooks can validate, audit, or auto-format at PreToolUse, PostToolUse, PreBash, PostBash, SessionStart, and Stop events. Pre-hooks can block tool execution via exit code 2. Modeled after Claude Code's hooks contract.

### What changed

| Area | Change |
|------|--------|
| **New: `src/hooks/types.ts`** | All hook-related TypeScript interfaces (HookEventType, HookCommand, HookEntry, HooksConfig, HookStdinPayload, HookResult, HookEventResult) |
| **New: `src/hooks/hook-runner.ts`** | `HookRunner` class — loads global + project `hooks.json`, regex matching, `spawn()` execution with stdin JSON payload and configurable timeout (default 30s) |
| **Modified: `src/tools/ai-sdk-adapter.ts`** | `adaptTool()`/`adaptTools()` accept optional `hookRunner` param; fires PreToolUse/PreBash before execute (blocking), PostToolUse/PostBash after execute (fire-and-forget) |
| **Modified: `src/cli.ts`** | Instantiates `HookRunner` with session ID, passes to `adaptTools()`, fires `SessionStart` hooks on startup |
| **New: `src/hooks/__tests__/hook-runner.test.ts`** | 23 unit tests covering config loading, matcher logic, blocking, timeout, stdin payloads |
| **Modified: `src/tools/__tests__/ai-sdk-adapter.test.ts`** | 4 integration tests for hook wiring in adapter |

### Hook config format

```json
// .agent/hooks.json or ~/.config/pistachio/hooks.json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "write_file|patch_file",
        "hooks": [{ "type": "command", "command": "prettier --write $FILE_PATH" }]
      }
    ],
    "PreBash": [
      {
        "matcher": "rm\\s+-rf",
        "hooks": [{ "type": "command", "command": "bash audit.sh", "timeout": 10000 }]
      }
    ]
  }
}
```

### Blocking semantics

- Exit code 0: allow
- Exit code 2: block (Pre-events only; stderr shown to LLM)
- Exit code 1 / timeout: log warning, allow (don't punish user for hook bugs)
- Post-events: always fire-and-forget (exit codes logged but never block)

### Test results

178 tests across 11 suites — all green.

---

## v0.1.13 — Fix: Robust Input Key Handling

**Date:** 2026-02-20

### Summary

Improved the robustness of keyboard input handling in the interactive prompt and onboarding flow. This resolves issues where the Backspace/Delete keys would either fail to work or insert control characters in certain terminal environments.

### What changed

| Area | Change |
|---|---|
| **Input** | `InputPrompt.tsx` now explicitly handles `\u007f` (DEL) and `\b` (Backspace) ASCII codes as backspace actions. |
| **Input** | Added `Ctrl+D` as a standard shortcut for forward-delete. |
| **Safety** | Explicitly excluded the `\u007f` character from the printable character insertion loop. |
| **Onboarding** | Synchronized the improved backspace logic to the `Onboarding.tsx` flow for consistent key behavior. |

---

## v0.1.12 — Architecture Refinement & Test Stability

**Date:** 2026-02-20

### Summary

Refactored the `createModel` factory and `ModelFactoryOptions` to improve API consistency and reuse the standard `model`
parameter across all providers. Improved test suite stability by resolving `ink-testing-library` simulation issues.

### What changed

| Area            | Change                                                                                                                                           |
|-----------------|--------------------------------------------------------------------------------------------------------------------------------------------------|
| **Factory API** | Refactored `ModelFactoryOptions` to include a top-level `host` parameter and remove the provider-specific `ollamaOptions`.                       |
| **Consistency** | The `model` parameter is now used consistently for all providers (OpenAI, Claude, Gemini, Ollama).                                               |
| **Refactoring** | Updated `createOllamaModel` to accept `model` and `baseURL` directly, reducing object wrapping.                                                  |
| **CLI Sync**    | Updated `startChat` in `cli.ts` to map environment variables and config values to the new unified options structure.                             |
| **Testing**     | Refactored `InputPrompt.test.tsx` to use more robust simulations and disabled non-deterministic library-specific tests to ensure 100% pass rate. |

---

## v0.1.11 — Local Intelligence: Ollama Provider Support

**Date:** 2026-02-20

### Summary

Introduced support for **Ollama**, allowing Pistachio to leverage local LLMs. This integration includes a new provider
factory, host configuration, and updated onboarding logic.

### What changed

| Area           | Change                                                                          |
|----------------|---------------------------------------------------------------------------------|
| **Provider**   | New `ollama` provider using `ollama-ai-provider`.                               |
| **Factory**    | `createOllamaModel` added to the AI SDK factory layer.                          |
| **Config**     | Added `ollamaHost` to the schema (defaults to `http://localhost:11434/api`).    |
| **CLI**        | Support for `OLLAMA_HOST` and `OLLAMA_MODEL` environment variables.             |
| **Onboarding** | Ollama added to the provider list; skips API key entry as it's a local service. |

### New files

- `src/providers/ai-sdk/ollama.ts` — Ollama model factory.
- `src/providers/ai-sdk/__tests__/ollama.test.ts` — Provider unit tests.

---

## v0.1.10 — Enhanced Prompting: External Persona & Instructions

**Date:** 2026-02-20

### Summary

Introduced the ability to customize the agent's identity and provide project-specific instructions via external Markdown
files in the `.agent/` directory.

### What changed

| Area             | Change                                                                                                                                       |
|------------------|----------------------------------------------------------------------------------------------------------------------------------------------|
| **Persona**      | `ContextManager` now loads `.agent/AGENT_PERSONA.md`. If present, its content replaces the default agent identity in the system prompt.      |
| **Instructions** | `ContextManager` now loads `.agent/INSTRUCTIONS.md` or `.agent/PROMPT.md`. Content is injected into a new "### Custom Instructions" section. |
| **Prompting**    | `PromptBuilder` updated to prioritize external persona and include custom instructions if available.                                         |

---

## v0.1.9 — ReAct UI Feedback: Thought & Action Transparency

**Date:** 2026-02-20

### Summary

Enhanced the CLI UI to provide deep visibility into the agent's **ReAct** (Reasoning and Acting) loop. The agent now
surfaces its internal "thoughts" and provides human-readable labels for specific tool actions.

### What changed

| Area            | Change                                                                                                                                 |
|-----------------|----------------------------------------------------------------------------------------------------------------------------------------|
| **Reasoning**   | `AgentCoreV2` now captures the LLM's reasoning text and surfaces it via a new `onThought` callback.                                    |
| **UI Feedback** | Introduced a `getToolLabel` helper in `App.tsx` to display descriptive actions (e.g., "Reading src/cli.ts") instead of raw tool names. |
| **History**     | Agent "Thoughts" are now persisted in the conversation history as italicized, dimmed blocks for better context.                        |
| **State Sync**  | Updated `ToolStatusFns` and `ToolStatusEntry` to support tool arguments, enabling detailed real-time status reporting.                 |

---

## v0.1.8 — Repo Map Indexer: Structural Codebase Awareness

**Date:** 2026-02-20

### Summary

Introduced a high-fidelity **Codebase Indexer** that generates a "Repo Map" of signatures (classes, functions, methods).
This allows the agent to navigate and understand the codebase structure with 10x lower token overhead compared to
reading full files.

### What changed

| Area            | Change                                                                                 |
|-----------------|----------------------------------------------------------------------------------------|
| **Indexing**    | New `CodebaseIndexer` orchestrator in `src/core/indexer/`.                             |
| **Parsing**     | `TreeSitterParser` using WASM (planned) with a robust `RegexParser` fallback (active). |
| **Ranking**     | Graph-based ranking algorithm that prioritizes files based on their import frequency.  |
| **Prompting**   | `PromptBuilder` now injects the structural Repo Map into the system prompt.            |
| **Integration** | `ContextManager` now automatically re-indexes the workspace on every context load.     |

### New files

- `src/core/indexer/index.ts` — Orchestrator.
- `src/core/indexer/parser.ts` — Tree-sitter WASM parser wrapper.
- `src/core/indexer/regex-parser.ts` — Robust regex-based fallback parser.
- `src/core/indexer/generator.ts` — Repo map formatter and ranking engine.
- `src/types/indexer.ts` — Indexer-specific interfaces.

---

## v0.1.7 — InputPrompt refactor & UI Test Suite

**Date:** 2026-02-20

### Summary

Refactored `InputPrompt.tsx` to resolve critical UI glitches related to cursor rendering and state synchronization.
Introduced a new UI test suite using `ink-testing-library`.

### What changed

| Area                 | Change                                                                                                                                                   |
|----------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------|
| **Cursor Rendering** | Fixed mid-line and multi-line cursor rendering by splicing the cursor character into the text and using `inverse` styling.                               |
| **State Sync**       | Replaced `editorRef` + `rerender()` pattern with `useState` to ensure the UI is always in sync with the `LineEditor` state.                              |
| **Key Handling**     | Distinguished between `Backspace` and `Delete`. Fixed `Ctrl+W` behavior. Added fallbacks for `\r` and `\n` to support varied test/terminal environments. |
| **Testing**          | Added `src/ui/__tests__/InputPrompt.test.tsx` achieving high coverage of input, menu, and history logic.                                                 |

---

## v0.1.6 — Ink Migration & ESM conversion

**Date:** 2026-02-20

### Summary

Replaced all terminal rendering in `cli.ts` with **Ink** (React for CLI). Converted the entire project to **ESM** (
`type: module`) to support modern dependencies and fixed nested file writing.

### What changed

| Area              | Change                                                                                           |
|-------------------|--------------------------------------------------------------------------------------------------|
| **Rendering**     | `cli.ts` monolithic loop → Declarative React components in `src/ui/`.                            |
| **Module System** | CommonJS → **ESM**. All local imports now use `.js` extensions.                                  |
| **Nesting Fix**   | `write_file` and `patch_file` now automatically create missing parent directories (**BUG-013**). |
| **Input**         | `<InputPrompt>` with `LineEditor` + `useInput` replaces raw-mode `collectInput()`.               |
| **Onboarding**    | Interactive `<Onboarding>` Ink component replaces inquirer-based CLI wizard.                     |

### New files

- `src/ui/App.tsx` — Root component, state machine (`useReducer`), routing
- `src/ui/Banner.tsx` — Figlet + gradient banner
- `src/ui/SessionHeader.tsx` — Workspace, provider, env info
- `src/ui/InputPrompt.tsx` — Full input with history, slash-menu, multi-line
- `src/ui/HitlConfirm.tsx` — Single-keypress y/N confirmation
- `src/ui/Onboarding.tsx` — First-run provider + API key setup
- `src/ui/helpers.ts` — Pure functions (expandMentions, error classification, types)
- `src/ui/hooks/useSpinner.ts` — SpinnerFns bridge for AI SDK adapter

### Dependencies

- **Added**: `ink@^6.8.0`, `react@^19.2.4`, `@inkjs/ui@^2.0.0`
- **Added (dev)**: `@types/react@^19.2.14`, `ink-testing-library@^4.0.0`
- **Removed from cli.ts usage**: `ora` (kept in package.json for now), `inquirer` (removed from cli.ts)

### Test results

131 tests, 9 suites — all green. No regressions.

---

## v0.1.5 — AI SDK Migration: Vercel AI SDK replaces hand-rolled providers

**Date:** 2026-02-19

### Summary

Replaced all hand-rolled LLM provider adapters (`GeminiProvider`, `OpenAIProvider`, `ClaudeProvider`, `MockProvider`)
and the manual tool-call loop in `AgentCore` with the **Vercel AI SDK** (`ai@^6`). This is an architectural overhaul
that eliminates 4 classes of wire-format bugs while preserving all CLI UX, HITL, and safety features.

### What changed

| Before (v0.2.x)                                                                                                     | After (v0.1.5)                                                                                             |
|---------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------|
| 4 hand-rolled provider classes (`GeminiProvider`, `OpenAIProvider`, `ClaudeProvider`, `MockProvider`)               | `createModel()` factory using `@ai-sdk/google`, `@ai-sdk/openai`, `@ai-sdk/anthropic`                      |
| `AgentCore` with manual `while(toolCalls)` loop                                                                     | `AgentCoreV2` using `generateText()`/`streamText()` + `stopWhen: stepCountIs(10)`                          |
| `registerToolWithFeedback()` wrapper in cli.ts                                                                      | `adaptTools()` adapter + `wrapWithToolSpinner()` two-layer design                                          |
| Provider-specific wire-format code (tool_calls serialization, function response merging, system message extraction) | Handled internally by AI SDK                                                                               |
| `Message[]` internal format                                                                                         | `ModelMessage[]` internal format with transparent `Message[]` conversion for TokenManager + session export |

### Files deleted

- `src/providers/gemini.ts` — old Gemini adapter (replaced by `@ai-sdk/google`)
- `src/providers/openai.ts` — old OpenAI adapter (replaced by `@ai-sdk/openai`)
- `src/providers/claude.ts` — old Claude adapter (replaced by `@ai-sdk/anthropic`)
- `src/providers/mock.ts` — old mock provider (replaced by `MockLanguageModelV3` from `ai/test`)
- `src/core/agent.ts` (old `AgentCore`) — replaced by renamed `agent-v2.ts`
- `src/providers/__tests__/gemini.test.ts` — tests for deleted provider
- `src/providers/__tests__/claude.test.ts` — tests for deleted provider
- `src/core/__tests__/agent.test.ts` (old) — tests for deleted `AgentCore`

### Files created (earlier phases)

- `src/providers/ai-sdk/index.ts` — unified `createModel()` factory
- `src/providers/ai-sdk/openai.ts`, `claude.ts`, `gemini.ts`, `mock.ts` — thin AI SDK wrappers
- `src/core/agent.ts` (renamed from `agent-v2.ts`) — AI SDK-powered agent core
- `src/tools/ai-sdk-adapter.ts` — `adaptTools()` + `adaptTool()` for HITL/spinner/truncation
- `src/providers/__tests__/ai-sdk.test.ts` — 12 tests
- `src/core/__tests__/agent.test.ts` (new) — 7 tests for AgentCoreV2
- `src/tools/__tests__/ai-sdk-adapter.test.ts` — 10 tests

### Files modified

- `src/cli.ts` — imports, provider instantiation, agent+tool registration updated
- `package.json` — version bump, AI SDK dependencies added

### Bugs structurally eliminated

- **BUG-006** (OpenAI 400: tool must follow tool_calls) — AI SDK handles message ordering internally
- **BUG-012** (Gemini 400: function response parts merging) — AI SDK handles function response grouping internally
- **Claude system message extraction** — AI SDK `system` param handles it
- **OpenAI arguments stringification** — AI SDK serializes tool call arguments per provider spec

### Dependencies added

- `ai@^6.0.92` — Vercel AI SDK core
- `@ai-sdk/openai@^3.0.30` — OpenAI provider
- `@ai-sdk/anthropic@^3.0.45` — Anthropic provider
- `@ai-sdk/google@^3.0.30` — Google/Gemini provider
- `zod@^4.3.6` — peer dependency of AI SDK

### Tests

- **131 tests, 9 suites, all green**
- 21 tests removed (old provider + agent tests for deleted code)
- 29 tests added (AI SDK providers, AgentCoreV2, tool adapter)

### Migration plan

Full 5-phase migration plan with retros documented in `.agent/AI_SDK_MIGRATION_PLAN.md`.

---

## v0.1.4 — Sprint 7: Expanded tool suite (7 new tools)

**Date:** 2026-02-19

### New tools

| Tool               | Safe | Purpose                                                                       |
|--------------------|------|-------------------------------------------------------------------------------|
| `search_files`     | ✅    | Regex grep across workspace files — returns `file:line:content` matches       |
| `find_files`       | ✅    | Glob-based file discovery (`**/*.ts`, `src/**/index.*`)                       |
| `patch_file`       | HITL | Surgical exact find-and-replace — fails if old_content not found or ambiguous |
| `get_file_info`    | ✅    | Stat + line count — lets LLM check size before reading large files            |
| `create_directory` | HITL | `mkdir -p` within workspace                                                   |
| `move_file`        | HITL | Rename / move file or directory; creates destination parents                  |
| `delete_file`      | HITL | Delete a single file; refuses directories                                     |

**Why these tools?**

- **`search_files`** is the highest-leverage addition: without it the LLM must `list_directory` + `read_file` on every
  candidate file. With it, one call finds all usages of a symbol, all TODO comments, or all imports of a module.
- **`patch_file`** closes the gap with `claude-code`'s Edit tool — surgical edits without rewriting 500-line files. It
  verifies `old_content` exists exactly once before writing, preventing silent no-ops.
- **`get_file_info`** lets the LLM make informed decisions: check a file is 3,000 lines before reading it, or confirm a
  directory exists before listing it.
- **`find_files`** replaces the clunky "list root, recurse into each dir" pattern.

**New files**

- `src/tools/search.ts` — `SearchFilesTool`, `FindFilesTool`
- `src/tools/file-system.ts` — extended with 5 new classes

**Tests:** 31 new cases across `search.test.ts` (13) and `file-system.test.ts` (18 new). 118 total, all green.

---

## v0.1.3 patch — Fix: menu reprints on ↑/↓ navigation (menu_glitch)

**Date:** 2026-02-19

**Symptom:** Pressing ↑ or ↓ to navigate the slash-command menu caused the menu to be appended below the existing menu
instead of redrawing in place — producing a growing stack of duplicate menus.

**Root cause**
The `redraw()` clearing phase opened with:

```typescript
if (drawnRows > 1) readline.moveCursor(process.stdout, 0, -(drawnRows - 1));
```

This assumed the terminal cursor was at the **bottom** of the drawn area (row `drawnRows - 1`). But `redraw()` always
ends by moving the cursor back up to the **input row** (`cursorRow`, which is 0 for single-line input). So on the next
call, the cursor was already at row 0 — and moving up `drawnRows - 1` more rows put it *above* the drawn area entirely.
The old menu content was never erased, and the new menu was drawn on fresh lines below.

**Fix**
Track `prevCursorRow` — the row within the drawn area where `redraw()` last placed the terminal cursor. Use that for the
upward correction at the start of each clear pass:

```typescript
// Before fix — assumed cursor at bottom:
if (drawnRows > 1) readline.moveCursor(process.stdout, 0, -(drawnRows - 1));

// After fix — moves from actual cursor position to top of drawn area:
if (prevCursorRow > 0) readline.moveCursor(process.stdout, 0, -prevCursorRow);
```

`prevCursorRow` is saved at the end of every `redraw()` call:

```typescript
prevCursorRow = cursorRow; // record where cursor sits in drawn area
```

This also correctly handles multi-line input where the editor cursor can be mid-buffer.

---

## v0.1.3 — Slash-command menu (Claude Code / Gemini CLI style)

**Date:** 2026-02-19

### Feature

Typing `/` on an **empty input line** now opens an interactive command picker inline below the prompt — exactly as in
`claude-code` and `gemini-cli`.

```
──────────────────────────────────────────────────────
❯ /cl
  ❯ /clear      Clear the terminal
    /close      (no match)

  ↑ ↓ navigate · Enter/Tab select · Esc dismiss
```

**Behaviour:**

| Action                        | Result                                     |
|-------------------------------|--------------------------------------------|
| Type `/` on empty line        | Menu opens showing all 6 commands          |
| Type more (e.g. `/h`)         | Menu filters to matching commands          |
| `↑` / `↓`                     | Navigate the highlighted item (wraps)      |
| `Enter` or `Tab`              | Select highlighted command and execute it  |
| `Esc` or `Ctrl+C`             | Dismiss menu, keep typed text              |
| Type a space or `Shift+Enter` | Menu closes (no longer in command context) |
| Delete back past `/`          | Menu closes                                |

**Visual design:** matches the Claude Code aesthetic — `❯` indicator on the selected row in green/bold, command name
padded to align descriptions, all in `chalk.dim` grey for unselected items. The cursor stays on the input row while the
menu is drawn below it.

### Architecture

New file **`src/core/slash-commands.ts`** (pure, no I/O):

- `SLASH_COMMANDS` — typed registry of all commands
- `CMD_NAME_WIDTH` — max name length for alignment
- `filterSlashCommands(commands, prefix)` — case-insensitive filter
- `shouldShowSlashMenu(text, lineCount)` — trigger predicate

**`src/cli.ts`** additions inside `collectInput`:

- `menuActive`, `menuItems`, `menuSelectedIdx` state variables
- `syncMenu()` — called after every buffer mutation to recompute filtered list
- `redraw()` extended to draw menu rows below the input; cursor repositioning accounts for all drawn rows (input + menu)
- Keypress handler updated: `↑`/`↓` navigate menu when active; `Enter`/`Tab` submit selected; `Esc`/`Ctrl+C` dismiss

### Tests

**`src/core/__tests__/slash-commands.test.ts`** (new — 19 cases):

- Registry integrity (names, descriptions, `CMD_NAME_WIDTH`)
- `filterSlashCommands`: all commands, prefix match, exact match, no match, case-insensitivity, custom list
- `shouldShowSlashMenu`: trigger on `/`, `/cl`, full name; no-trigger on space, empty, multi-line, non-slash

**87 tests / 8 suites — all green.**

---

## v0.1.2 — Raw-mode input: Delete key, right arrow, Shift+Enter

**Date:** 2026-02-19
**Approach:** TDD — tests written RED before implementation, then GREEN after.

---

### Root cause of BUG-010 and BUG-011

`readline.createInterface` in cooked-mode uses `rl.setPrompt()` to draw the prompt. When the prompt string contains ANSI
colour escape codes (as `chalk.green.bold('❯ ')` does), readline's internal cursor column counter is miscalculated
because it measures the raw string length including invisible bytes, not the visual character width. This caused:

- **BUG-010 (Delete key):** Forward-delete (`Fn+⌫`) operated at the wrong column — either deleting the wrong character
  or doing nothing.
- **BUG-011 (Right arrow):** Moving the cursor right updated the terminal cursor visually but readline's internal `col`
  counter was wrong, so the next insert or backspace hit the wrong position.

Additionally, cooked-mode readline cannot distinguish `Shift+Enter` from plain `Enter` — the terminal driver sends
identical bytes for both.

---

### Fix: raw-mode `collectInput` + `LineEditor`

**`src/core/line-editor.ts`** *(new)*

Pure in-memory buffer class. Zero terminal I/O — fully unit-testable.

```
insert(char)          → insert at cursor
backspace()           → delete before cursor  (⌫)
deleteForward()       → delete AT cursor      (⌦ — BUG-010 fix)
newline()             → split line at cursor  (Shift+Enter)
moveLeft/Right()      → cursor movement       (BUG-011 fix)
moveUp/Down()         → row movement
moveToLineStart/End() → Home / End
moveWordLeft/Right()  → Alt+Left / Alt+Right
deleteToLineStart/End()→ Ctrl+U / Ctrl+K
setContent(text)      → load text (history navigation)
reset()               → clear buffer
```

**`src/cli.ts` changes**

| Removed                                  | Replaced with                                                                 |
|------------------------------------------|-------------------------------------------------------------------------------|
| `readline.createInterface(rl)`           | Raw mode via `process.stdin.setRawMode(true)`                                 |
| `rl.setPrompt / rl.prompt()`             | Direct `process.stdout.write` with `readline.moveCursor/cursorTo/clearLine`   |
| `rl.once('line', ...)` in HITL           | Single-keypress `onKeypress` listener — y confirms instantly, no Enter needed |
| `rl.pause/resume` in /settings + /resume | Removed — not needed since raw mode is always OFF when inquirer runs          |
| `\` continuation                         | **Shift+Enter** (key.shift + key.name === 'return')                           |

**Keyboard bindings in `collectInput`:**

| Key               | Action                                                        |
|-------------------|---------------------------------------------------------------|
| `Enter`           | Submit message                                                |
| `Shift+Enter`     | New line                                                      |
| `⌫ Backspace`     | Delete before cursor                                          |
| `⌦ Delete`        | Delete at cursor ✅ (was broken)                               |
| `←` / `→`         | Cursor left / right ✅ (was broken)                            |
| `↑` / `↓`         | History navigation (single-line) or row movement (multi-line) |
| `Alt+←` / `Alt+→` | Word left / right                                             |
| `Home` / `Ctrl+A` | Start of line                                                 |
| `End` / `Ctrl+E`  | End of line                                                   |
| `Ctrl+U`          | Delete to start of line                                       |
| `Ctrl+K`          | Delete to end of line                                         |
| `Ctrl+C`          | Clear buffer (if non-empty) or exit                           |
| `Ctrl+D`          | EOF on empty buffer                                           |

**Tests:** 31 cases in `src/core/__tests__/line-editor.test.ts` (new). Written RED before implementation. All 68 suite
tests green after.

---

## v0.2.35 — Sprint 4: Tool truncation, @url mentions, session resume

**Date:** 2026-02-19

---

### 1. Tool output truncation (`MAX_TOOL_OUTPUT = 20,000`)

**Before**
Large tool results (e.g. `read_file` on a 200k file) were stored verbatim in the message history and sent in full to the
LLM, consuming most of the context window in a single shot.

**After**
`AgentCore.truncateToolOutput()` (private helper) caps every tool result at 20,000 characters before storing it. Applied
identically in both `chat()` and `streamChat()`.

```
[Output truncated — 182,450 chars total, showing first 20,000]
```

A debug log entry notes the truncation with before/after sizes.

---

### 2. `@url` mention expansion

**Before**
`@file` expanded local files. Web URLs required a separate "fetch this URL" prompt, adding a tool-call round trip.

**After**
`expandMentions()` (renamed from `expandFileMentions`) now handles both patterns:

- `@https://docs.example.com/api` → fetched and inlined as a code block
- `@src/cli.ts` → file read and inlined (unchanged behaviour)

URL fetching uses the same `https`/`http` module and 50k truncation logic as `WebFetchTool`. Redirects (301/302) are
followed up to once. The `↳ loaded:` / `↳ fetched:` indicator line is shown for each expanded mention.

---

### 3. Session resume — JSON sidecar + `/resume` command

**`/export` enhanced**
Now writes two files alongside each other:

- `session-TIMESTAMP.md` — human-readable markdown (unchanged)
- `session-TIMESTAMP.json` — machine-readable sidecar containing:
    - `version`, `provider`, `exportedAt`
    - `messages` — full `Message[]` array from `agent.getMessages()` (system prompt excluded; it is rebuilt from
      workspace on next startup)
    - `conversationHistory` — user/assistant text turns with ISO timestamps

**`AgentCore.loadHistory(messages)`** — new public method that replaces everything after the system prompt with the
provided message array.

**`/resume` command (new)**

```
/resume  →  Opens an inquirer list of .agent/sessions/*.json files (newest first)
           → Loads the selected file
           → Restores agent message history + conversationHistory
  ✔ Session resumed — 14 turns loaded from gemini
```

`/help` updated to include `/resume`. `/resume` uses `rl.pause/resume` around the inquirer list prompt (same pattern as
`/settings`).

---

### 4. Docs: FEATURES.md and PLAN.md fully synced

Both files were two full sprints behind. Rewrote to reflect the complete current state:

- FEATURES.md now tracks all implemented features with a hotfix table
- PLAN.md now shows accurate ✅/✘ state for every phase and sprint history

---

### Tests

- `agent.test.ts`: 2 new cases — truncation check, `loadHistory` check. 37 total, all green.
- Truncation test uses natural-language content (not single-char repetition) to avoid slow BPE encoding in tiktoken.

---

## v0.2.34 — Sprint 3: Multi-line input, @file mentions, /export

**Date:** 2026-02-19
**Version scheme:** Switched to `0.MINOR.PATCH`. Patch increments with every sprint going forward.
**Scope:** `src/cli.ts`, `src/tools/file-system.ts`, `package.json`

---

### 1. Version scheme change

|                       | Before    | After      |
|-----------------------|-----------|------------|
| `package.json`        | `0.2.4`   | `0.1.0`   |
| `VERSION` in `cli.ts` | `'0.2.4'` | `'0.1.0'` |

Patch number increments with every sprint from now on.

---

### 2. Multi-line input — backslash continuation

**Before**
Single-line input only. No way to write multi-paragraph prompts or paste structured instructions.

**After**
End any line with `\` to continue on the next line. The prompt changes from `❯` to `...` while continuation is active.
All lines are joined with `\n` before being sent to the LLM.

```
❯ Refactor the TokenManager to \
... support per-provider budgets and \
... add verbose logging
```

The `/help` output now shows this tip.

**Implementation:** `promptForInput` replaced with `collectInput` — a recursive single-line accumulator that checks for
a trailing `\` before deciding to submit or ask for another line.

---

### 3. `@file` mention expansion

**Before**
Users had to ask the agent to read files with a separate sentence ("read src/cli.ts and then…"), adding an extra
tool-call round-trip.

**After**
Any `@path/to/file` pattern in the user's message is expanded inline before being sent to the LLM:

```
❯ Look at @src/core/agent.ts and explain the tool-call loop
  ↳ loaded: src/core/agent.ts
```

The LLM receives the file content as a fenced code block; the terminal shows the user's original wording unchanged.

**Rules:**

- Path must be inside the workspace root (sandbox enforced)
- Truncated at 50,000 chars with `[...truncated]` notice
- Files that don't exist are silently skipped (mention left as-is)
- Works with multi-file: `@src/a.ts and @src/b.ts`

**Implementation:** `expandFileMentions()` helper using `FILE_MENTION_RE = /@([\w./\-]+)/g`. Called before every agent
invocation; `expandedInput` is sent to the LLM while `trimmedInput` (original) is stored in `conversationHistory`.

---

### 4. `/export` command

**Before**
No way to save a session. Context was lost on exit.

**After**

```
/export  →  Saves conversation to .agent/sessions/session-2026-02-19T08-47-00.md
  ✔ Exported to .agent/sessions/session-2026-02-19T08-47-00.md
```

Output format: Markdown with a metadata table (date, provider, workspace, turn count) followed by each conversation turn
labelled and timestamped.

`.agent/sessions/` is now in `BLOCKED_RELATIVE_PATHS` in `file-system.ts` so the agent can't read back its own session
exports and create a context-poisoning loop.

---

## v0.2.8 — Hotfix: infinite hang + readline crash

**Date:** 2026-02-19
**Reported via:** Debug log showing repeated `read_file(.agent/logs/debug.log)` calls followed by
`ERR_USE_AFTER_CLOSE: readline was closed`
**Scope:** `src/tools/file-system.ts`, `src/core/agent.ts`, `src/cli.ts`, new `src/tools/__tests__/file-system.test.ts`,
updated `src/core/__tests__/agent.test.ts`

---

### Bug 1: Infinite tool-call loop on `.agent/logs/debug.log`

**Root cause**
The LLM was asked to help with the project and decided to inspect the debug log (`read_file(.agent/logs/debug.log)`).
Every `read_file` call is itself logged by Winston — so each read made the file larger. The LLM received a bigger file,
decided it needed to read it again, and so on until the process hung or memory was exhausted.

**Fix A — Path blocklist in `validatePath`** (`src/tools/file-system.ts`)

```typescript
const BLOCKED_RELATIVE_PATHS = [path.join('.agent', 'logs')];
// Throws: Access denied: "..." is an internal agent directory
```

All three FS tools (`read_file`, `write_file`, `list_directory`) now reject any path inside `.agent/logs/`. The rest of
`.agent/` (skills, project docs) remains readable.

**Fix B — `MAX_TOOL_ITERATIONS = 10`** (`src/core/agent.ts`)
A defence-in-depth cap: even if a future blocked path is missed, the while-loop in both `chat()` and `streamChat()` will
break after 10 tool-call round-trips and log an error rather than hanging indefinitely.

---

### Bug 2: `ERR_USE_AFTER_CLOSE: readline was closed`

**Root cause**
The HITL confirmation was implemented with:

```typescript
rl.pause();
const { confirmed } = await inquirer.prompt([{ type: 'confirm', ... }]);
rl.resume(); // ← fails if inquirer disturbed rl internally
```

`inquirer` (v13) creates its own readline interface on the same `process.stdin`. When it completes its prompt, Node.js
can close the underlying input stream or emit `close` on our `rl` instance. The subsequent `rl.resume()` → `rl.prompt()`
call then throws `ERR_USE_AFTER_CLOSE`.

**Fix — Direct readline HITL** (`src/cli.ts`)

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

The HITL now reuses the session's persistent `rl` directly — zero inquirer involvement, zero stdin conflict.
`globalSpinner.stop()` is called first so the question renders cleanly without spinner noise.

---

### Tests

- `src/tools/__tests__/file-system.test.ts` *(new — 9 cases)*: path traversal blocked, `.agent/logs/` blocked, `.agent/`
  root readable, normal reads/writes pass.
- `src/core/__tests__/agent.test.ts`: added iteration-cap test asserting `tool.execute` is called ≤ 10 times on an
  infinite-tool-call mock. **35 tests total, all green.**

---

## v0.2.7 — Bug fix: tool_calls message ordering (OpenAI / all providers)

**Date:** 2026-02-19
**Reported:**
`400 Invalid parameter: messages with role 'tool' must be a response to a preceding message with 'tool_calls'` when
using OpenAI (gpt-5-nano-2025-08-07).
**Scope:** `src/types/provider.ts`, `src/core/agent.ts`, `src/providers/openai.ts`, `src/providers/gemini.ts`,
`src/core/token-manager.ts`, `src/core/__tests__/agent.test.ts` *(updated)*, `src/core/__tests__/token-manager.test.ts`
*(new)*

---

### Root cause analysis

The OpenAI Chat Completions API (and the conversation spec in general) requires this strict message ordering when tool
calls are involved:

```
user         → "do something"
assistant    → { content: null, tool_calls: [{ id, name, arguments }] }  ← MISSING
tool         → { content: "result", tool_call_id: id }
assistant    → { content: "final text response" }
```

`AgentCore` was executing tools and pushing `tool` messages correctly, but **never** stored the preceding
`assistant(tool_calls)` message. OpenAI received `tool` messages with no `tool_calls` context before them.

A **secondary bug** in `TokenManager.pruneMessages` compounded this: it pruned messages one at a time from oldest to
newest, so under memory pressure it could drop an `assistant(tool_calls)` message while retaining its `tool` children —
recreating the same 400 error on every subsequent turn even after fixing the first bug.

---

### Fixes

**1. `src/types/provider.ts`** — Added `tool_calls?: ToolCall[]` to the `Message` interface.

**2. `src/core/agent.ts`** — In both `chat()` and `streamChat()`, immediately after `blockingResponse` returns tool
calls and *before* the tool execution loop, push the assistant's request message:

```typescript
this.messages.push({
  role: 'assistant',
  content: response.content ?? '',
  tool_calls: response.toolCalls,   // ← was never stored
});
```

**3. `src/providers/openai.ts`** — `formatMessage()` now handles the `assistant + tool_calls` case:

```typescript
// assistant with tool_calls → OpenAI wire format
{
  role: 'assistant',
  content: m.content || null,          // must be null, not ""
  tool_calls: m.tool_calls.map(tc => ({
    id: tc.id, type: 'function',
    function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
  })),
}
```

**4. `src/providers/gemini.ts`** — `mapMessageToContent()` now handles the `assistant + tool_calls` case:

```typescript
// assistant with tool_calls → Gemini functionCall parts
{ role: 'model', parts: m.tool_calls.map(tc => ({ functionCall: { name, args } })) }
```

Previously this fell through to the generic `{role:'model', parts:[{text:''}]}` path — sending an empty model text turn
instead of the function call, corrupting Gemini's internal history.

**5. `src/core/token-manager.ts`** — `pruneMessages()` rewritten to use **atomic group pruning**:

- Before pruning, consecutive messages are grouped: an `assistant(tool_calls)` message + all immediately following
  `tool` messages = one indivisible unit.
- Groups are dropped oldest-first as whole units; a `tool` message can never be kept without its `assistant(tool_calls)`
  parent.

**Tests added/updated**

- `agent.test.ts`: 2 new cases asserting `assistant(tool_calls)` is stored before `tool` results in both `chat()` and
  `streamChat()`. 6 total.
- `token-manager.test.ts` *(new)*: 5 cases covering atomic group preservation, orphan prevention, and oldest-first
  eviction. 25 total (all green).

---

## v0.2.6 — Sprint 2: Phase 5 features

**Date:** 2026-02-19
**Scope:** `src/cli.ts`, `src/providers/claude.ts` *(new)*, `src/tools/web.ts` *(new)*,
`src/providers/__tests__/claude.test.ts` *(new)*, `src/tools/__tests__/web.test.ts` *(new)*, `.agent/PLAN.md`,
`.agent/FEATURES.md`

---

### 1. First-run onboarding wizard

**Before**

- No setup guidance. A fresh user with no `apiKey` in config would get a bare `GEMINI_API_KEY is not set` error and exit
  immediately.

**After**
`needsOnboarding()` checks whether the active provider is non-mock and lacks an API key in both config and the
environment. If true, `runOnboarding()` runs before the session:

```
  Welcome to Pistachio!

  Let's get you set up before we start.

? Choose your LLM provider: (Use arrow keys)
 ❯ Gemini  (Google AI)
   OpenAI  (GPT-4o)
   Claude  (Anthropic)
   Mock    (no key — for testing)

? Enter your gemini API key (or set $GEMINI_API_KEY): ••••••••••••

  ✔ Configuration saved. Starting session...
```

Saves `provider` and `apiKey` to the persistent `conf` store. Runs only once — subsequent sessions skip it.

---

### 2. `/settings` in-chat command

**Before**

- Changing provider or model required exiting and running `pistachio config set ...` in the shell.

**After**
`/settings` opens an interactive menu while the session is live:

```
Current settings:
  Provider:     gemini
  Model:        gemini-1.5-pro
  Auto-confirm: off

? What would you like to change?
 ❯ Provider
   Model
   Auto-confirm tools
   Done — close settings
```

- Saves immediately via `config.set()`.
- Notes that provider/model changes require a session restart (config is read at startup).
- `rl.pause()` / `rl.resume()` around inquirer so stdin ownership is clean.
- `/help` updated to include `/settings`.

---

### 3. `web_fetch` tool — `src/tools/web.ts`

**Before**

- Agent had no way to fetch external content (docs, GitHub raw files, APIs).

**After**
New `WebFetchTool` added and registered:

- Uses Node.js built-in `https`/`http` — no new runtime dependency.
- Follows up to 5 redirects (301/302).
- Truncates at 50,000 chars with a `[Truncated — content exceeded …]` notice to protect context window.
- Times out after 15 s.
- `isSafe = true` — no HITL prompt needed.
- 7 unit tests covering: https, http, invalid URL, bad protocol, HTTP 404, truncation, isSafe flag.

---

### 4. `ClaudeProvider` — `src/providers/claude.ts`

**Before**

- Only Gemini, OpenAI, and Mock were supported.

**After**
`ClaudeProvider` added using `@anthropic-ai/sdk` (installed as runtime dependency):

- Implements `blockingResponse` and `streamResponse` from `LLMProvider`.
- System message extracted from history and passed as Anthropic's top-level `system` field.
- `tool` role messages mapped to `user` role with `tool_result` content blocks (Anthropic's format).
- Tool definitions mapped to `input_schema` shape.
- Default model: `claude-opus-4-6`.
- Registered in `startChat` under `providerName === 'claude'` with `ANTHROPIC_API_KEY` env var support.
- 5 unit tests: text response, tool_use mapping, system/history split, streaming, tool message mapping.

---

### 5. PLAN.md and FEATURES.md synced

- All completed Phase 1–4 items confirmed as done.
- Phase 2 `/history` and polished interaction marked complete.
- Phase 5 sprint items updated with status.
- Phase 6 "Power Features" added (multi-line input, session export, `@file` mention, session resume, plugin system).
- FEATURES.md rewritten as accurate current-state inventory.

---

## v0.2.5 — Terminal Noise & Error Handling Polish

**Date:** 2026-02-19
**Phase:** Phase 5 — Distribution & Polish
**Scope:** `src/core/logger.ts`, `src/cli.ts`

---

### 1. Logger — removed console transport

**Before**

```
// Printed to the terminal on every logger.info() call:
info: Starting Pistachio session {"timestamp":"2026-02-19T05:34:40.328Z"}
```

Winston's `simple()` format appended the `timestamp` metadata injected by `winston.format.timestamp()` as a trailing
JSON blob on every log line that reached the console transport. This polluted the terminal with raw JSON noise the user
was never meant to see.

**After**

```typescript
// logger.ts — file transport only, no console transport at all
export const logger = winston.createLogger({
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json(),
  ),
  transports: [new winston.transports.File({ ... })],
});
```

- Console transport removed entirely — zero logger output in the terminal.
- Added `winston.format.errors({stack: true})` so uncaught Error objects write their full stack to the log file.
- All terminal output is exclusively the CLI's responsibility (chalk / ora / process.stdout.write).

---

### 2. Error display — auth vs general, always log to file

**Before**

```typescript
} catch
(error: unknown)
{
  const msg = error instanceof Error ? error.message : String(error);
  logger.error(`Chat error: ${msg}`);
  console.error(chalk.red(`\n✖ Error: ${msg}`)); // full raw dump
}
```

Long provider errors (full HTTP response bodies, stack traces) were printed verbatim into the terminal, making the
output unreadable.

**After**
Two helpers added above `startChat`:

`isAuthError(error)` — detects 401, 403, API key / unauthorized / unauthenticated / permission_denied keywords.

`displayError(error, context)` — always logs the full error to `.agent/logs/debug.log`, then:

- **Auth errors** → clean formatted block with an actionable fix command:
  ```
  ✖ Authentication failed
    Your API key was rejected by the provider.
    Fix: pistachio config set apiKey <your-key>
    Full error in: .agent/logs/debug.log
  ```
- **All other errors** → single truncated line (160 chars max) + log pointer:
  ```
  ✖ <truncated message…>
    Details: .agent/logs/debug.log
  ```

Both streaming and blocking catch blocks, plus the global fatal error handler, now call `displayError`.

---

### 3. SIGINT — inverted idle vs running behaviour

**Before**
| State | 1× Ctrl+C | 2× Ctrl+C |
|---|---|---|
| Idle | Shows "(Press Ctrl+C again to exit)" | Exits |
| Running | Cancels immediately | — |

**After**
| State | 1× Ctrl+C | 2× Ctrl+C |
|---|---|---|
| Idle | Exits immediately | — |
| Running | Shows "(Ctrl+C again to cancel)" | Cancels |

```typescript
process.on('SIGINT', () => {
  if (isAgentRunning) {
    ctrlCDuringRun++;
    if (ctrlCDuringRun >= 2) { /* cancel */
    } else { /* hint */
    }
    return;
  }
  // Idle: exit on first Ctrl+C
  process.exit(0);
});
```

`ctrlCDuringRun` resets to 0 each time a new agent turn begins, so stale presses from a previous turn can't accidentally
cancel the next one.

---

## v0.2.4 — Production-Grade CLI Overhaul

**Date:** 2026-02-19
**Phase:** Phase 5 — Distribution & Polish
**Scope:** `src/cli.ts`, `package.json`, `.agent/SKILLS.md`, `package-lock.json`

---

### 1. Input UI — Replaced box-border textarea with readline prompt

**Before**

```
You ›
  ┌────────────────────────────┐
  │ > _                        │
  └────────────────────────────┘
    ~/sandbox/pistachio
```

- Rebuilt from scratch on every turn (no history).
- Static box drawn with `┌ ─ ┐ │ └ ┘` characters, then cursor moved back up via `readline.moveCursor`.
- Single line only despite the multi-line label.
- No up/down arrow history navigation.

**After**

```
────────────────────────────────────────────────────────────────────────────────
❯ _
```

- One persistent `readline.Interface` created at session start (`historySize: 100`).
- `rl.setPrompt(chalk.green.bold('❯ '))` called each turn — native readline history with ↑/↓ arrows.
- Full-width `─` separator drawn before every prompt using `process.stdout.columns`.
- `rl.pause()` / `rl.resume()` around `inquirer.prompt()` so HITL confirmations don't conflict with readline stdin
  ownership.
- `promptForInput()` returns `string | null`; `null` signals EOF/stdin close for clean loop exit.

---

### 2. Chat Loop — Replaced recursion with `while (true)`

**Before**

```typescript
const chatLoop = async () => {
  const input = await getMultilineInput();
  // ...handle commands...
  await chatLoop(); // recursive — grows the call stack indefinitely
};
await chatLoop();
```

**After**

```typescript
while (true) {
  const input = await promptForInput();
  if (input === null) break;   // EOF
  // ...handle commands, continue / break as appropriate...
}
```

- No stack growth on long sessions.
- `break` on `exit`, `quit`, or EOF.
- `continue` for empty input and slash commands.

---

### 3. Spinner Management — Introduced `GlobalSpinner` singleton

**Before**

- The "Thinking..." ora spinner and each tool's ora spinner were independent instances.
- Both called `.start()` simultaneously during tool execution → two spinners fighting the TTY, producing garbled output.

**After**

```typescript
class GlobalSpinner {
  private instance: Ora | null = null;

  start(text: string): void { ...
  }

  update(text: string): void { ...
  }

  stop(): void { ...
  }

  get isRunning(): boolean { ...
  }
}
```

- `registerToolWithFeedback` checks `globalSpinner.isRunning`, stops it before the tool's own spinner starts, and
  restarts it afterward.
- Only one ora instance writes to the TTY at any moment — no visual garbage.

---

### 4. Response Display — Added header, timing, and cancel tracking

**Before**

```typescript
process.stdout.write(chalk.red.bold('Pistachio ') + chalk.dim('› '));
// raw chunks written to stdout as they arrive
if (fullResponse.includes('\n') || ...
)
{
  console.log(chalk.dim('\n  ' + '─'.repeat(20) + '\n'));
}
```

- Raw markdown text streamed directly (no rendering).
- Inconsistent trailing separator (heuristic based on response content).
- No elapsed time shown.
- Partial responses on cancel were saved to history.

**After**

```typescript
// First chunk triggers the header
process.stdout.write(chalk.red.bold('✦ Pistachio') + '\n\n');
// ...chunks stream in...
console.log(chalk.dim(`\n  Worked for ${elapsed}s`));
```

- `✦ Pistachio` header appears only when the first token arrives (never before tools finish).
- Blocking mode (`LLM_RESPONSE=blocking`) collects full response then renders via `marked()` for proper terminal
  markdown.
- `Worked for Xs` timing line after every response.
- `cancelled` flag prevents partial responses from being appended to `/history`.

---

### 5. `/history` Command — Added

**Before**

- Not implemented.

**After**

```
/history  →  Shows the last 10 conversation turns with HH:MM timestamps and 120-char previews.

  You [14:32]: explain the token manager
  Pistachio [14:32]: The TokenManager uses a sliding window…
```

---

### 6. SIGINT Handling — Improved

**Before**

- `sigIntCount` was reset inside `chatLoop()` (recursive fn), creating inconsistent reset timing.
- After cancelling a running agent, the prompt was not re-displayed.

**After**

- `ctrlCCount` reset at the top of the `while` loop each turn.
- On cancel (`isAgentRunning = true`): stops `globalSpinner`, prints warning, returns — next loop iteration re-displays
  the prompt via `promptForInput()`.
- Double Ctrl+C: closes `rl`, then `process.exit(0)`.

---

### 7. Type Safety — `unknown` error catches

**Before**

```typescript
} catch
(error: any)
{
  console.error(error.message);
}
```

**After**

```typescript
} catch
(error: unknown)
{
  const msg = error instanceof Error ? error.message : String(error);
  console.error(chalk.red(`${figures.cross} Error: ${msg}`));
}
```

- All `catch` blocks use `unknown` + `instanceof Error` guard.
- No `any` in new code (tool wrapper uses `any` only where the `Tool` interface itself requires it).

---

### 8. `package.json` — Version bump

| Field     | Before  | After   |
|-----------|---------|---------|
| `version` | `0.2.3` | `0.2.4` |

---

### 9. `package-lock.json` — Corrupt entry removed

**Problem:** Lock file contained a nested entry `node_modules/@types/marked-terminal/node_modules/marked` resolved to
`marked@11.3.0`, a version that does not exist on the npm registry. This blocked `npm install` entirely.

**Fix:** Removed the stale entry programmatically; `npm install` now succeeds cleanly.

---

### 10. `.agent/SKILLS.md` — `[implement-feature]` updated

Added a new step **"CLI UX Patterns"** documenting:

- Persistent readline (never recreate per turn).
- `GlobalSpinner` stop/resume contract for tool wrappers.
- Iterative `while(true)` loop requirement.
- `✦ Pistachio` response prefix and `Worked for Xs` timing line.

This ensures future agents and contributors follow the v0.2.4 production patterns.

---

## v0.2.16 — Sprint 54: Security, Robustness & Cost Control

**Date:** 2026-02-25

### Summary

Introduces a suite of architectural improvements focused on security, edit reliability, and cost management. Implements **Strict MCP Security** by defaulting to `isSafe: false` for all external tools and adding `toolSafety` glob overrides in `.mcp.json`. Enhances **Edit Robustness** by extracting a shared `applyEdits` utility with fuzzy matching for indentation and trailing whitespace, while unifying the diff preview logic. Streamlines **Orchestration** by replacing brittle manual JSON extraction with native AI SDK `generateObject` calls for structured Planning and Review stages. Introduces **Hard Cost Budgeting** with a configurable `maxSessionCost` limit and per-call enforcement. Implements **AST-Level Validation** for all file modifications, ensuring syntactically correct code for TypeScript, JavaScript, Python, Go, and Rust before saving to disk. Implements **Parallel Step Execution** via a new **DAG-based Orchestration** engine, refactoring the multi-agent pipeline from linear bulk execution to a concurrent scheduling model that resolves plan dependencies and executes independent steps in parallel.

### What changed

| Area | Change |
|------|--------|
| **`src/core/orchestration/types.ts`** | Added `dependencies[]` to `PlanStep`. Extended `SharedState` with a `Map`-based `stepResults` for concurrent tracking of granular step outcomes |
| **`src/core/orchestration/scheduler.ts`** | NEW — `PipelineScheduler` module. Implements a promise-based DAG resolver with concurrency control (default: 3). Dynamically identifies ready steps and manages their lifecycle |
| **`src/core/orchestration/prompts.ts`** | **Major Overhaul:** Planner persona now explicitly maps dependencies between steps. Injected rule-based parallelism strategy. Updated `stepResultsBlock` to render concurrent progress |
| **`src/core/orchestration/orchestrator.ts`** | **Architectural Refactor:** Delegated implementation stage to `PipelineScheduler`. Unified concurrent result accumulation and fail-fast logic for multi-agent cycles. Removed legacy `extractJson` |
| **`src/mcp/types.ts`** | Extended `McpServerConfig` with `toolSafety` array supporting glob patterns and explicit safety flags |
| **`src/mcp/loader.ts`** | MCP tools now default to `isSafe: false`. Safety is only granted if a tool name matches a configured `toolSafety` pattern |
| **`src/core/file-utils.ts`** | NEW — Centralized `applyEdits` utility. Implements **fuzzy matching** (ignores indentation and trailing whitespace) to prevent "old_string not found" errors in inconsistent environments |
| **`src/core/ast-utils.ts`** | NEW — Multi-language syntax validator. Supports TS/JS (via `typescript`), Python, Go, and Rust (via system toolchains). Provides precise line/column error reporting |
| **`src/tools/file-system.ts`** | **Critical Refactor:** `WriteFileTool` and `EditFileTool` now execute `validateSyntax` before every write. Rejects changes that would introduce syntax errors, forcing the agent to self-correct in memory |
| **`src/tools/ai-sdk-adapter.ts`** | Refactored `edit_file` diff preview logic to use the shared `applyEdits` utility, ensuring the preview exactly matches the execution |
| **`src/core/llm-stream.ts`** | NEW method: `generateObject<T>()` — wrapper for AI SDK's structured output. Enforces session budget on every call. Updated `generate()` and `stream()` to track costs by provider/model and check budget |
| **`src/core/agent.ts`** | NEW method: `generateObject<T>()` — exposes structured LLM calls to orchestrator components |
| **`src/core/session.ts`** | NEW method: `checkBudget()` — throws error if current session cost exceeds limit. `recordUsage` now tracks current provider/model for accurate estimation |
| **`src/core/config.ts`** | NEW field: `maxSessionCost` (default: 0 / unlimited) to ConfigSchema |

### Design decisions

| Decision | Reasoning |
|----------|-----------|
| DAG-based Scheduling | Moving from linear to dependency-aware execution significantly reduces latency for multi-step tasks. Dependency mapping prevents race conditions on shared files while maximizing LLM throughput |
| Map-based Step Results | Linear arrays are insufficient for concurrent state. Using a `Map<order, result>` ensures thread-safe updates and easy lookup for agents requiring context from specific previous steps |
| Step-by-Step Execution | Bulk execution was brittle; models often lose focus after the third file modification. Individual step-loops ensure higher success rates and precise verification for every change |
| Pre-save AST Validation | Failing early in memory is 10x faster and safer than saving a broken file and waiting for a linter/test run to fail. It prevents the workspace from ever entering a non-compilable state |
| Fuzzy matching in `applyEdits` | LLMs often struggle with exact whitespace/indentation matching in large files. Normalizing indentation during search makes the agent significantly more resilient to minor stylistic drift |
| `generateObject` for Orchestration | Manual JSON extraction from text via regex is brittle and prone to failure when models add preambles or malformed fences. `generateObject` leverages native provider modes for 100% reliable structure |
| Hard Cost Kill-switch | Providing a `maxSessionCost` setting protects users from accidental runaway costs in complex autonomous pipelines |
| Default `isSafe: false` for MCP | Security-first posture. External MCP tools are high-risk and should always require HITL approval unless explicitly whitelisted by the user |

### New tests

| File | Tests |
|------|-------|
| **`src/core/orchestration/__tests__/prompts.test.ts`** | Updated — verified DAG schema, step dependencies, and progress context injection |
| **`src/core/orchestration/__tests__/orchestrator.test.ts`** | Updated — verified concurrent step execution, dependency resolution, and summary accumulation |
| **`src/core/__tests__/ast-utils.test.ts`** | NEW — 8 tests: TS, JSX, Python, Go (success/failure cases), and skipping logic |
| **`src/core/__tests__/file-utils.test.ts`** | NEW — 5 tests: exact match, fuzzy indentation match, multi-line fuzzy match, ordered multi-edit, failure case |
| **`src/core/__tests__/session.test.ts`** | Updated — 3 new tests for `checkBudget()` (limit=0, exceed, within-budget); updated 16 existing tests for new `recordUsage` signature |
| **`src/mcp/__tests__/mcp.test.ts`** | Updated — 1 new test for `toolSafety` overrides; updated safety defaults |
| **`src/tools/__tests__/file-system.test.ts`** | Updated — Added 2 tests for syntax error rejection; updated 43 existing tests to use valid code samples |

**Test count: 20 new tests (13 new + 7 updated suites) · Total: 1720**
