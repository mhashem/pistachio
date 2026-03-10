# Sprint 60 — Gap Analysis: Pistachio vs Claude Code, Gemini CLI, OpenCode

**Date:** 2026-03-09
**Post:** Sprint 59 (v0.3.4) — 22 features shipped
**Methodology:** Full codebase audit + competitor research (official docs, March 2026)

---

## Executive Summary

Pistachio has strong fundamentals — hybrid Reflexion+ReAct orchestration, 4-level doom loop detection, SQLite session persistence, per-provider circuit breakers, snapshot undo/redo, and a 35+ tool inventory. But **the gap with Claude Code has widened significantly** since their Agent Teams, Plugin System, Skills framework, and 1M-token context launches. Gemini CLI has also leapfrogged with BeforeTool/AfterTool hook chaining, tool output masking, JIT context, and A2A remote agents. OpenCode's client-server architecture with multi-frontend support (TUI + Desktop + VS Code + Web) is architecturally ahead.

### Biggest Gaps (by business impact)

| Priority | Gap | Why it matters |
|----------|-----|----------------|
| **P0** | No Skills/Prompt Template system | Claude Code, Gemini, OpenCode all have reusable task templates. Without them, users repeat instructions every session. |
| **P0** | No Plugin/Extension system | All three competitors have plugin ecosystems. Pistachio is a closed system. |
| ~~P0~~ | ~~MCP tools bypass HITL/hooks/snapshots~~ | **FALSE POSITIVE** — MCP tools DO go through `adaptTool()` via `coreTools.push()` + `adaptTools()` in cli.ts. |
| **P1** | No effort/reasoning level control | Claude Code has low/medium/high effort + extended thinking toggle. Gemini has thinking budget. Pistachio has none. |
| **P1** | No session forking | Claude Code has `--fork-session`. Pistachio has no way to branch a conversation. |
| **P1** | No `/rewind` (checkpoint picker) | Claude Code auto-checkpoints every edit; `Esc+Esc` opens rewind menu with 4 restore options. Pistachio has `/undo` (one level) only. |
| ~~P1~~ | ~~Subagent HITL still broken~~ | **FALSE POSITIVE** — `getTools()` returns parent's already-adapted ToolSet with HITL baked in. |
| **P2** | No agent teams / multi-session coordination | Claude Code has full agent teams with shared task lists, mailbox messaging, teammate modes. |
| **P2** | No prompt suggestions | Claude Code shows grayed-out suggestions based on git history. |
| **P2** | No output style modes | Claude Code: Default/Explanatory/Learning. Gemini: inline thinking. |

---

## Category-by-Category Analysis

---

### 1. ORCHESTRATION

#### What Pistachio Has (Strong)
- Hybrid Reflexion + ReAct pattern with 3 strategies (direct, plan-implement-review, full-pipeline)
- Triage agent classifies complexity/risk/strategy via structured output
- DAG scheduler with concurrency=3, conditional steps, sub-steps
- DFS cycle detection (`PipelineStallError`) — better than Gemini (which has no formal cycle detection)
- Reflexion ring buffer (10 entries) with structured lesson extraction
- Partial replan (S4) — only re-plans affected steps, not full pipeline
- Verifier false-positive detection (regex-based output scanning)
- Budget enforcement in all 3 strategies with per-role limits
- Pipeline event observability (10 event types)
- Depth guard (max 2)

#### Gaps

| ID | Gap | Claude Code | Gemini | OpenCode | Severity |
|----|-----|------------|--------|----------|----------|
| O1 | **No `/batch` parallel pipeline** | `/batch` decomposes work into 5-30 units, spawns parallel worktree agents, each opens a PR | — | — | HIGH |
| O2 | **No A2A remote agent delegation** | — | A2A protocol for delegating to remote agents | — | LOW |
| ~~O3~~ | ~~`modify_plan` tool referenced but not implemented~~ | N/A | N/A | N/A | ✅ FALSE POSITIVE — fully implemented in `src/tools/plan-modify.ts` |
| O4 | **Orchestration depth counter is module-level global** | Not documented | Not documented | Session-scoped | LOW — Node.js single-threaded, but brittle |
| O5 | **No pipeline retry with user feedback** | Agent teams: `TaskCompleted` hook can reject and provide feedback | `AfterAgent` hook can trigger retry | — | MEDIUM |
| O6 | **Worktree changes not auto-merged** | Worktree cleanup prompts user; PR-based | — | — | MEDIUM |

**Verdict:** Pistachio's orchestration is **architecturally superior** to all three competitors for single-pipeline execution. The DAG scheduler + reflexion + partial replan is the most sophisticated pipeline engine. But Claude Code's `/batch` parallel pipeline and agent teams are higher-level orchestration that Pistachio lacks entirely.

---

### 2. PLANNING

#### What Pistachio Has
- 5-phase plan session (Explore → Design → Synthesize → Write → Exit)
- Plan files in `.agent/plans/` with slug naming
- Plan mode profile (read-only tools + write restricted to `.agent/plans/`)
- Plan approval flow (A=approve, R=reject, F=refine) — Sprint 59
- `plan_enter`, `plan_advance`, `plan_exit` tools
- `/plan` slash command to toggle

#### Gaps

| ID | Gap | Claude Code | Gemini | OpenCode | Severity |
|----|-----|------------|--------|----------|----------|
| P1 | **No `opusplan` model routing** | Uses Opus for planning, Sonnet for execution — optimizes cost/quality | `plan.modelRouting: true` auto-switches Pro/Flash | Custom agent model in config | MEDIUM |
| P2 | **No plan edit in external editor** | `Ctrl+G` opens plan in default editor | `/editor` for external editing | `ctrl+x e` for editor | MEDIUM |
| P3 | **Plan approval doesn't work in headless mode** | Headless plan mode: `--permission-mode plan -p "query"` | Plan mode works in headless | Plan agent works headless | HIGH |
| P4 | **No implementation tracking from plan** | Task list persists across compactions; `Ctrl+T` toggles view; task IDs shared across sessions | — | — | MEDIUM |
| P5 | **Plan phases are tool-driven, not automatic** | AI decides when to plan vs execute based on mode | Automatic plan → execute transition | Tab toggles build/plan | LOW |

**Verdict:** Pistachio's plan system is **structurally good** (5-phase, plan files, approval flow). The model routing gap (P1) is the most impactful — using a cheaper model for planning and a stronger model for execution saves cost significantly.

---

### 3. MULTI-AGENT SYSTEM

#### What Pistachio Has
- `task_agent` tool with `explore`/`general` types
- Max 3 concurrent subagents
- Profile-based tool filtering (4 profiles)
- Worktree isolation for general subagents
- Session persistence (child sessions linked via parent_id)
- Context enrichment (parent context + rules + memory)
- Per-profile timeout (default 5 min)
- Depth limit = 1 (no recursive spawning)

#### Gaps

| ID | Gap | Claude Code | Gemini | OpenCode | Severity |
|----|-----|------------|--------|----------|----------|
| M1 | **No custom subagent definitions** | `.claude/agents/` with full YAML frontmatter (model, tools, permissions, hooks, memory, isolation, background) | `.gemini/agents/` with YAML frontmatter | `opencode.json` agent config | **CRITICAL** |
| M2 | **No background subagents** | `Ctrl+B` backgrounds running task; background agents auto-deny HITL; `Ctrl+F` kills all | — | Partial (community) | **HIGH** |
| M3 | **No agent teams** | Full team system: lead + teammates, shared task list, mailbox messaging, tmux/in-process display modes | — | — | HIGH |
| ~~M4~~ | ~~Subagent HITL actually broken~~ | Subagent permissions inherited from spawn config | YOLO mode for subagents | Inherits parent permission config | ✅ FALSE POSITIVE — `getTools()` returns parent's adapted ToolSet with HITL |
| M5 | **No subagent-scoped hooks** | Hooks in subagent frontmatter fire only during that subagent's lifecycle | — | Plugin hooks per agent | MEDIUM |
| M6 | **Only 2 subagent types** | 6+ built-in types (Explore, Plan, general-purpose, Bash, statusline-setup, Claude Code Guide) + unlimited custom | 4 built-in (codebase_investigator, cli_help, generalist_agent, browser_agent) + custom | 3 built-in + custom | HIGH |
| M7 | **No subagent model override** | `model` field per subagent (sonnet, opus, haiku, inherit) | Per-agent model in config | Per-agent model in config | MEDIUM |
| M8 | **No subagent resume** | Resumed subagents retain full context | — | Sessions resumable | MEDIUM |
| M9 | **No subagent permission mode** | `permissionMode` per subagent (default, acceptEdits, dontAsk, bypassPermissions, plan) | `security.disableYoloMode` | Per-agent permission in config | HIGH |

**Verdict:** This is **Pistachio's biggest gap area**. The lack of custom agent definitions (M1) alone is a dealbreaker for power users. ~~M4 (subagent HITL) was a false alarm~~ — `getTools()` returns the parent's already-adapted ToolSet with HITL baked in, so subagents inherit approval flows correctly. The background agent system (M2) was partially added in Sprint 59 (Ctrl+B/Ctrl+F in UI) but the actual background execution with auto-deny HITL is not fully implemented at the agent level.

---

### 4. MEMORY

#### What Pistachio Has
- `.agent/memory.md` with auto-append + date headers
- Topic files: `.agent/memory/{topic}.md`
- 200-line cap with archival to `.agent/memory/archive/`
- Auto-memory directives in system prompt (categories: BUILD, PATTERN, FIX, PREF, ENV)
- `/memory`, `/memory clear`, `/memory topics` commands
- Memory injected into system prompt via PromptBuilder
- Subagent memory: `.agent/memory/{profile}/MEMORY.md`

#### Gaps

| ID | Gap | Claude Code | Gemini | OpenCode | Severity |
|----|-----|------------|--------|----------|----------|
| ME1 | **No hierarchical context files** | CLAUDE.md at 6 levels (managed, project, user, local, subdirectory, rules directory) with `@import` syntax | GEMINI.md at 3 levels (global, project, subdirectory) | AGENTS.md + instructions array | **HIGH** |
| ME2 | **No rules directory with path scoping** | `.claude/rules/*.md` with `paths` frontmatter for file-scope-specific rules | — | Instructions globs | HIGH |
| ME3 | **No `/init` auto-generation** | `/init` analyzes project and generates tailored CLAUDE.md | `/init` generates GEMINI.md | `/init` or `ctrl+x i` generates AGENTS.md | MEDIUM |
| ME4 | **No `@import` in context files** | `@path/to/file` import syntax (max 5 hops) | — | Instructions array | LOW |
| ~~ME5~~ | ~~Memory not re-injected after compaction~~ | CLAUDE.md re-read from disk after compaction | — | — | ✅ FIXED — `compact()` now re-reads `.agent/memory.md` from disk |
| ME6 | **No managed/org-level context** | Managed CLAUDE.md in system dirs; cannot be excluded | `admin.mcp.config` | — | LOW (enterprise feature) |
| ME7 | **Topic files can grow unboundedly** | First 200 lines loaded; rest excluded | — | — | MEDIUM |
| ME8 | **No subdirectory context loading** | Subdirectory CLAUDE.md loaded on demand when Claude reads files there | Subdirectory GEMINI.md scoped to context | — | MEDIUM |

**Verdict:** The hierarchical context system (ME1) is the most impactful gap. Claude Code's 6-level CLAUDE.md hierarchy with path-scoped rules is significantly more powerful than Pistachio's flat `.agent/memory.md`. ~~ME5 has been fixed~~ — `compact()` now re-reads `.agent/memory.md` from disk before rebuilding the system prompt, ensuring in-session memory writes survive compaction.

---

### 5. ACCURACY & INTELLIGENCE

#### What Pistachio Has
- Fuzzy edit matching (3-tier: exact → indent-insensitive → similarity-based, threshold 0.85)
- Multi-hunk atomic edits
- Structured compaction prompt (Goal, Key Decisions, Code Changes, File Paths, Outstanding Tasks, Error Resolutions)
- Microcompaction (prune old tool outputs at >50% context)
- Scored message pruning (recency + role + error content + length penalty)
- Verification mandate in system prompt (typecheck → test → lint)

#### Gaps

| ID | Gap | Claude Code | Gemini | OpenCode | Severity |
|----|-----|------------|--------|----------|----------|
| A1 | **No effort/reasoning level control** | `low`/`medium`/`high` effort levels; `ultrathink` keyword; `Option+T` thinking toggle; `MAX_THINKING_TOKENS` | `geminiThinkingConfig.thinkingBudget/thinkingLevel` | `/thinking` toggle | **HIGH** |
| A2 | **No tool output masking/JIT pruning** | Auto-clear older tool outputs | `experimental.toolOutputMasking` with protection thresholds (50k tokens) + per-turn protection | Tool output pruning with 40k recency window | MEDIUM (Pistachio has microcompaction, but it's simpler) |
| A3 | **No JIT context loading** | Skills load descriptions at start, full content on invocation | `experimental.jitContext` | Skills loaded on demand | HIGH |
| A4 | **No prompt caching** | Auto-enabled; `DISABLE_PROMPT_CACHING` to turn off | — | — | HIGH (cost savings) |
| A5 | **No adaptive thinking** | Adaptive thinking adjusts reasoning budget per task | — | — | MEDIUM |
| A6 | **No 1M token context** | `sonnet[1m]`, `opus[1m]` for 1M context | 1M context native (Gemini 2.5 Pro) | Depends on provider | LOW (provider-dependent) |
| A7 | **No LLM-based tool error correction** | — | `tools.disableLLMCorrection` (on by default — auto-corrects tool failures) | — | MEDIUM |
| A8 | **No structured output for triage/review** | — | — | Zod schemas for all structured outputs | LOW (Pistachio uses Zod via AI SDK) |
| A9 | **Compaction model auto-selection could be smarter** | — | `plan.modelRouting` switches Pro/Flash per phase | Dedicated compaction agent/model | MEDIUM |

**Verdict:** The effort level control (A1) is the most impactful gap. Users need to control how much "thinking" the agent does per task — quick questions shouldn't burn expensive reasoning tokens. Prompt caching (A4) is a significant cost optimization that Pistachio doesn't leverage.

---

### 6. FAULT / LOOP DETECTION

#### What Pistachio Has (Strong)
- 4-level doom loop detector (L0-L3) with escalating interventions
- Fuzzy loop detection (20-call window, similarity scoring, A→B→A→B pattern detection)
- Per-provider circuit breakers (closed → open → half-open, 5 failures, 60s cooldown)
- LLMStream per-turn call-signature loop detection
- Auto-checkpoint before critical destructive shell commands
- Chain-aware destructive pattern detection
- `ContextOverflowError` → auto-compact and retry
- Step limit summary with structured log

#### Gaps

| ID | Gap | Claude Code | Gemini | OpenCode | Severity |
|----|-----|------------|--------|----------|----------|
| F1 | **No automatic model fallback on rate limits** | `--fallback-model` auto-switches when overloaded | Auto-switches Pro → Flash on rate limit | — | **HIGH** |
| F2 | **No budget/cost limit enforcement** | `--max-budget-usd N` stops when dollar limit hit | `billing.overageStrategy` (ask/always/never) | — | MEDIUM (Pistachio has `maxSessionCost` but it's not enforced in the main chat loop) |
| F3 | **L3 doom loop only injects context, doesn't actually stop** | — | — | `doom_loop` permission key triggers user ask | MEDIUM — L3 fires `onDoomLoopPause` but the agent can still make tool calls if the context injection doesn't convince it to stop |
| F4 | **No hook-based quality gates** | `TaskCompleted` hook can reject completion; `TeammateIdle` hook sends feedback | `AfterAgent` hook can trigger retry via `decision: "deny"` | Plugin hooks for tool execution | MEDIUM |
| F5 | **Circuit breaker error classification may miss edge cases** | Not documented | — | — | LOW |
| F6 | **No session cost tracking UI** | `/cost` command shows token usage | `/stats` shows metrics | — | LOW (Pistachio has session cost in StatusBar, but no dedicated `/cost` command) |

**Verdict:** Pistachio's fault detection is **the most advanced** of all four systems. The 4-level doom loop + fuzzy detection + circuit breakers + auto-checkpoint combination is unmatched. The model fallback gap (F1) is the most impactful missing feature — when a provider rate-limits, Pistachio should auto-switch to a fallback model.

---

### 7. CLI UI QUALITY

#### What Pistachio Has
- Ink v6 + React v19 declarative UI
- useReducer state machine (10 phases)
- StatusBar with model, context %, tokens, cost, hints
- DiffViewer with colored diffs
- HitlConfirm with 4 options + batch mode
- StreamingChecklist for todos
- HierarchicalTaskGrid for pipeline status
- Reverse history search (Ctrl+R)
- Background agent indicators
- Plan approval dialog
- 20+ slash commands
- Responsive layout (adapts to terminal width)

#### Gaps

| ID | Gap | Claude Code | Gemini | OpenCode | Severity |
|----|-----|------------|--------|----------|----------|
| U1 | **No Vim mode** | `/vim` with full NORMAL/INSERT/VISUAL, text objects, `.` repeat | `/vim` with full mode support | — | **HIGH** |
| U2 | **No theming** | `/theme` (light, dark, daltonized, ANSI) | `/theme` with custom hex themes + auto dark/light switching | Full theme system | HIGH |
| U3 | **No session picker UI** | Interactive picker with ↑↓ navigation, preview (P), rename (R), search (/), branch filter (B) | `/chat list` + `/chat resume` | `ctrl+x l` session picker | HIGH |
| U4 | **No `@file` fuzzy completion** | `@` triggers autocomplete with fuzzy search | `@path` with fuzzy search via `fileFiltering.enableFuzzySearch` | `@filename` fuzzy file search | **HIGH** |
| U5 | **No `!` bash mode** | `!` prefix runs command directly, adds output to context; tab autocomplete from history | `!` toggles persistent shell mode | `!command` inline execution | HIGH |
| U6 | **No `/rewind` checkpoint picker** | `Esc+Esc` opens menu: restore code+conversation, restore conversation only, restore code only, summarize from here | `/restore [checkpoint]` from shadow git repo | `ctrl+x u` undo + `ctrl+x r` redo | **HIGH** |
| U7 | **No model picker UI** | `/model` with effort level arrows; `Option+P` to switch without clearing | `/settings` model selection | `ctrl+x m` or `/models` picker | MEDIUM |
| U8 | **No verbose/thinking toggle** | `Ctrl+O` toggles verbose; `Option+T` toggles thinking | `ui.inlineThinkingMode` off/full | `/thinking` toggle; `/details` toggle | MEDIUM |
| U9 | **No prompt suggestions** | Grayed-out suggestions based on git history; Tab to accept | — | — | MEDIUM |
| U10 | **No output styles** | Default/Explanatory/Learning via `/output-style` | — | — | LOW |
| U11 | **No `/doctor` diagnostics** | `/doctor` checks installation, settings, connectivity | — | — | LOW |
| U12 | **No `/stats` usage dashboard** | `/cost` + `/usage` with plan limits | `/stats` token/session metrics | — | MEDIUM |
| U13 | **No image paste** | `Ctrl+V`/`Cmd+V`/`Alt+V` pastes clipboard image | — | — | MEDIUM |
| U14 | **No external editor integration** | `Ctrl+G` opens in default editor | `/editor` for editing | `ctrl+x e` editor | MEDIUM |
| U15 | **No multi-directory workspace** | — | `/directory` to add/display workspace dirs; `context.includeDirectories` | — | LOW |
| U16 | **No `/bug` feedback command** | `/feedback` or `/bug` submits feedback | `/bug` files GitHub issue | — | LOW |
| U17 | **No session sharing** | — | `/chat share` | `/share` public URL | LOW |
| U18 | **No Ctrl+Y yank/paste ring** | `Ctrl+K` → `Ctrl+Y` paste; `Alt+Y` cycle history | — | — | LOW |
| U19 | **No kill-line paste buffer** | Ctrl+U/Ctrl+K delete but don't store for paste | `Ctrl+Z` undo / `Ctrl+Shift+Z` redo | — | LOW |
| U20 | **No permission mode badge updates** | Shows current mode; keyboard hint changes | Model/sandbox/context in footer | — | LOW (Pistachio has this) |

**Verdict:** The UI gaps are **numerous but individually addressable**. The highest-impact gaps are: Vim mode (U1) for power users, theming (U2) for personalization, `@file` fuzzy completion (U4) for workflow speed, `!` bash mode (U5) for quick commands, and checkpoint picker (U6) for safety.

---

### 8. TOOLS & EXTENSIBILITY

#### What Pistachio Has
- 35+ built-in tools across 10 categories
- MCP support (loads `.agent/mcp.json`)
- LSP tools (diagnostics, hover, definition, references)
- Tool adapter with HITL, hooks, snapshots, output truncation
- Tool status UI with category-specific renderers

#### Gaps

| ID | Gap | Claude Code | Gemini | OpenCode | Severity |
|----|-----|------------|--------|----------|----------|
| E1 | **No Skills/Prompt Template system** | `.claude/skills/` with YAML frontmatter, `context: fork`, subagent delegation, skill-scoped hooks | `skills.enabled`, SKILL.md files, disable per-name | SKILL.md with discovery paths, scripts subdirectory | **CRITICAL** |
| E2 | **No Plugin system** | Full plugin ecosystem: skills, commands, agents, hooks, MCP, LSP, settings; marketplace; namespaced invocation | Extensions system with registry browser, live reload | Plugin loading from filesystem or NPM; hooks API | **CRITICAL** |
| ~~E3~~ | ~~MCP tools bypass HITL/hooks/snapshots~~ | MCP tools go through same permission system | MCP tools respect `BeforeTool` hooks | MCP tools integrated alongside built-in | ✅ FALSE POSITIVE — MCP tools go through `adaptTools()` in cli.ts |
| E4 | **No MCP OAuth** | Full OAuth 2.0 for remote MCP servers; auto-refresh | — | OAuth via Dynamic Client Registration | MEDIUM |
| E5 | **No MCP Tool Search** | Auto-activates when MCP tools >10% of context; defers loading | — | — | MEDIUM |
| E6 | **No hook chaining / tool modification** | PostToolUse receives both input and response | `AfterTool` can chain via `tailToolCallRequest`; `BeforeTool` can modify `tool_input` | `tool.execute.before/after` hooks | HIGH |
| E7 | **No `BeforeToolSelection` hook** | — | Filter available tools per turn via `toolConfig.allowedFunctionNames` | — | MEDIUM |
| E8 | **No LSP auto-format on edit** | — | — | Auto-formats after every `edit` call; 25+ formatters | MEDIUM |
| E9 | **No custom commands** | — | — | `command` key in config with templates | LOW |
| E10 | **`ShellSession` tool may be unused** | — | `tools.shell.enableInteractiveShell` | — | LOW (verify) |
| E11 | **`notebook` tool available in explore profile** | — | — | — | LOW (potential write operation in read-only profile) |

**Verdict:** The Skills (E1) and Plugin (E2) gaps are **the most critical extensibility gaps**. Without them, Pistachio cannot build an ecosystem. ~~E3 (MCP security hole) was a false positive~~ — MCP tools go through the same `adaptTools()` pipeline as built-in tools.

---

### 9. HOOKS

#### What Pistachio Has
- 15 hook events (Pre/PostToolUse, Pre/PostBash, SessionStart/End, UserPromptSubmit, Pre/PostCompact, Pre/PostUndo, SubagentStart/Stop, Stop)
- 3 handler types (command, http, prompt)
- Exit code blocking (exit 2 = block)
- Input modification via `updatedInput`
- Matcher regex on tool name or shell command
- Global + project config concatenation

#### Gaps

| ID | Gap | Claude Code | Gemini | OpenCode | Severity |
|----|-----|------------|--------|----------|----------|
| H1 | **No `AfterTool` with response access** | PostToolUse receives both input and response | `AfterTool` gets full response; can append context or chain tools | `tool.execute.after` with result | HIGH |
| H2 | **No tool chaining from hooks** | — | `tailToolCallRequest` in AfterTool chains a follow-on tool call | — | MEDIUM |
| H3 | **No `BeforeModel` / `AfterModel` hooks** | — | Full request/response interception; PII filtering; synthetic response injection | — | MEDIUM |
| H4 | **No `BeforeToolSelection` hook** | — | Filter available tools per turn | — | MEDIUM |
| H5 | **No hook-scoped `clearContext`** | — | `AfterAgent` can selectively clear memory via `hookSpecificOutput.clearContext` | — | LOW |
| H6 | **No subagent-scoped hooks** | Hooks in subagent frontmatter | — | Plugin hooks per agent | MEDIUM |
| H7 | **PostToolUse is fire-and-forget, no response access** | — | `AfterTool` is blocking and receives tool response | — | HIGH — hooks can't inspect or react to tool output |
| H8 | **No `Notification` hook** | `Notification` hook for permission_prompt, idle_prompt, auth_success, elicitation_dialog | `Notification` hook for system alerts | — | LOW |

**Verdict:** The hook system is **solid but lacks response-aware post-hooks** (H1, H7). The fire-and-forget PostToolUse means hooks can't inspect tool results, which limits observability and quality gate use cases.

---

### 10. SESSION & PERSISTENCE

#### What Pistachio Has
- SQLite-backed sessions (sessions, messages, snapshots tables)
- WAL mode for concurrent reads
- Child session linking (parent_id)
- Session resume via `/resume`
- Session list via `/sessions`
- Auto-title from first user message
- Cleanup of old sessions (30 days)
- Storage stats
- Snapshot persistence (max 20 per session)

#### Gaps

| ID | Gap | Claude Code | Gemini | OpenCode | Severity |
|----|-----|------------|--------|----------|----------|
| S1 | **No session forking** | `--fork-session` creates new session preserving history | — | — | HIGH |
| S2 | **No session picker UI with search/preview/rename** | Interactive picker with ↑↓, search, preview, rename, branch filter | `/chat list` + `/chat resume <tag>` | `ctrl+x l` with TUI picker | HIGH |
| S3 | **No session naming** | `/rename auth-refactor`; resume by name | `/chat save <tag>` | — | MEDIUM |
| S4 | **No session sharing** | — | `/chat share` | `/share` public URL | LOW |
| S5 | **No session export to Markdown** | `/export [filename]` as plain text | — | `ctrl+x x` or `/export` | LOW |
| S6 | **No branch-scoped session filtering** | Session picker filters by git branch | — | Per-project sessions | MEDIUM |
| S7 | **No cross-session task list** | `CLAUDE_CODE_TASK_LIST_ID` shares tasks | — | — | LOW |

---

## Priority Matrix — Sprint 60 Recommendations

### Tier 0: Must Fix (Security / Broken) — RESOLVED

All 4 items investigated. 3 were **false positives**, 1 was a real bug (now fixed).

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| **E3** | ~~Fix MCP tools to go through `adaptTool()` pipeline~~ | ✅ FALSE POSITIVE | MCP tools ARE pushed into `coreTools[]` in cli.ts, then go through `adaptTools()` with full HITL/hooks/snapshots/truncation |
| **M4** | ~~Fix subagent HITL~~ | ✅ FALSE POSITIVE | `getTools()` returns parent's already-adapted ToolSet with HITL baked in — subagents inherit HITL correctly |
| **O3** | ~~Remove `modify_plan` dead reference~~ | ✅ FALSE POSITIVE | `modify_plan` IS fully implemented in `src/tools/plan-modify.ts` with DAG validation |
| **ME5** | Fix memory lost after compaction | ✅ FIXED | `memory_write` wrote to disk but `this.context.memory` wasn't updated. On compaction, stale startup snapshot was used. Fixed: `compact()` now re-reads `.agent/memory.md` from disk before rebuilding system prompt. |

### Tier 1: High-Impact Features

| ID | Feature | Effort | Impact |
|----|---------|--------|--------|
| **M1** | Custom agent definitions (`.agent/agents/*.md` with YAML frontmatter) | 8h | Unlocks extensibility |
| **E1** | Skills system (`.agent/skills/*/SKILL.md` with on-demand loading) | 8h | Reusable task templates |
| **U1** | Vim mode (NORMAL/INSERT with common motions) | 6h | Power user retention |
| **U4** | `@file` fuzzy completion in input | 4h | Workflow speed |
| **U5** | `!` bash mode (prefix runs command, adds output to context) | 3h | Quick commands |
| **F1** | Auto model fallback on rate limits | 4h | Resilience |
| **A1** | Effort/reasoning level control (low/medium/high) | 4h | Cost optimization |
| **U6** | `/rewind` checkpoint picker (multi-level, restore options) | 6h | Safety |

### Tier 2: Competitive Parity

| ID | Feature | Effort | Impact |
|----|---------|--------|--------|
| **ME1** | Hierarchical context files (global, project, local, subdirectory) | 6h | Better context management |
| **U2** | Theming system (light/dark/custom + auto-switching) | 4h | Personalization |
| **U3** | Session picker UI (search, preview, rename, branch filter) | 6h | Session management |
| **M2** | Background subagents with auto-deny HITL (complete Sprint 59 work) | 4h | Parallel work |
| **H1/H7** | PostToolUse with response access (blocking, not fire-and-forget) | 3h | Hook quality gates |
| **S1** | Session forking (`/fork`) | 3h | Exploration branching |
| **E6** | Hook tool modification (BeforeTool input mutation, AfterTool chaining) | 4h | Hook power |
| **P1** | Plan model routing (cheaper model for planning, stronger for execution) | 3h | Cost savings |
| **A4** | Prompt caching (Anthropic provider) | 2h | Cost savings |

### Tier 3: Polish

| ID | Feature | Effort | Impact |
|----|---------|--------|--------|
| **E2** | Plugin system (discovery, loading, namespacing) | 16h | Ecosystem |
| **M3** | Agent teams (shared task list, messaging, multi-pane) | 20h | Enterprise |
| **U14** | External editor integration (Ctrl+G) | 2h | Convenience |
| **U9** | Prompt suggestions from git history | 4h | Discoverability |
| **U13** | Clipboard image paste | 2h | Multimodal input |
| **ME3** | `/init` auto-generation of context file | 3h | Onboarding |
| **S3** | Session naming (`/rename`) | 1h | Organization |
| **U12** | `/stats` usage dashboard | 2h | Observability |

---

## Scorecard (Post-Sprint 59)

| Category | Pistachio | Claude Code | Gemini CLI | OpenCode |
|----------|-----------|------------|------------|----------|
| Orchestration | ★★★★☆ | ★★★☆☆ | ★★☆☆☆ | ★★☆☆☆ |
| Planning | ★★★★☆ | ★★★★☆ | ★★★☆☆ | ★★☆☆☆ |
| Multi-Agent | ★★☆☆☆ | ★★★★★ | ★★★☆☆ | ★★★☆☆ |
| Memory | ★★★☆☆ | ★★★★★ | ★★★★☆ | ★★★☆☆ |
| Accuracy | ★★★☆☆ | ★★★★★ | ★★★★☆ | ★★★☆☆ |
| Fault Detection | ★★★★★ | ★★★☆☆ | ★★☆☆☆ | ★★☆☆☆ |
| CLI UI | ★★★☆☆ | ★★★★★ | ★★★★☆ | ★★★★☆ |
| Tools | ★★★★☆ | ★★★★★ | ★★★★☆ | ★★★☆☆ |
| Hooks | ★★★★☆ | ★★★★☆ | ★★★★★ | ★★★☆☆ |
| Sessions | ★★★☆☆ | ★★★★★ | ★★★☆☆ | ★★★★☆ |
| Extensibility | ★★☆☆☆ | ★★★★★ | ★★★★☆ | ★★★★☆ |
| **Overall** | **★★★☆☆** | **★★★★★** | **★★★★☆** | **★★★☆☆** |

### Where Pistachio Leads
1. **Orchestration pipeline** — most sophisticated DAG scheduler + reflexion + partial replan
2. **Fault detection** — 4-level doom loop + fuzzy detection + circuit breakers + auto-checkpoint (unmatched)
3. **Snapshot system** — file-level undo/redo with git checkpoints (more granular than competitors)

### Where Pistachio Trails
1. **Multi-agent** — no custom agents, no teams (massive gap vs Claude Code)
2. **Extensibility** — no skills, no plugins (closed system vs open ecosystems)
3. **CLI UI** — no vim mode, no theming, no fuzzy file completion, no bash mode
4. **Memory** — flat file vs hierarchical context systems

---

## Recommended Sprint 60 Focus

**Theme:** "Open Platform" — Fix security holes, unlock extensibility, close the multi-agent gap.

**Sprint scope:** ~~Tier 0 (all 4)~~ DONE + Tier 1 (top 8) = **8 features remaining**

Tier 0 resolved (3 false positives, 1 fixed). Completing Tier 1 would move the scorecard from ★★★☆☆ overall to approximately ★★★★☆, closing the gap with Gemini CLI and approaching Claude Code in key areas.
