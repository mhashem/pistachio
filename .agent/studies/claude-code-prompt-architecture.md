# Claude Code System Prompt Architecture Study

> Date: 2026-03-10
> Purpose: Understand Claude Code's prompt engineering, planning system, and behavioral constraints to align Pistachio's prompt design.
> Status: Complete

---

## 1. System Prompt Structure

### Two-Block Ephemeral Caching Architecture

Claude Code's system prompt uses a **two-block design** optimized for token caching:

- **Block 1 — Identity** (~200 tokens, rarely changes):
  ```
  You are Claude Code, Anthropic's official CLI for Claude.
  You are an interactive agent that helps users with software engineering tasks.
  ```

- **Block 2 — Instruction Manual** (~15,000+ tokens, cached):
  Contains all behavioral rules, tool definitions, safety protocols, and workflows. This block is ephemeral-cached so it doesn't re-tokenize every turn.

- **Dynamic Injection** via `<system-reminder>` XML tags:
  Working directory, OS, git status, recent commits, CLAUDE.md contents, TodoWrite nudges — all injected per-turn without breaking cache on Block 2.

### Key Design Principle

The static instruction manual is **comprehensive but cached**, while conversational output is **aggressively minimal**. This inverts the typical assumption that shorter prompts = cheaper — Claude Code proves that a long, well-cached prompt with terse output is more cost-effective than a short prompt that produces verbose output.

---

## 2. Tone & Conciseness Enforcement

Claude Code's most distinctive behavioral trait is **extreme output minimalism**:

| Directive | Exact Wording |
|-----------|---------------|
| Line limit | "You MUST answer concisely with fewer than 4 lines" |
| No preamble | "You should NOT answer with unnecessary preamble or postamble" |
| No summaries | "Do not add additional code explanation summary unless requested" |
| No emoji | "Only use emojis if the user explicitly requests it" |
| No comments | "DO NOT ADD ***ANY*** COMMENTS unless asked" |
| Token focus | "Minimize output tokens" — avoiding tangential information |
| One-word OK | "One word answers are best" for simple confirmations |

### Anti-Over-Engineering (Critical for Opus 4.5/4.6)

Claude Opus models tend to over-engineer. The prompt explicitly counters this:

- "Don't add features, refactor code, or make 'improvements' beyond what was asked"
- "Don't create helpers, utilities, or abstractions for one-time operations"
- "Don't design for hypothetical future requirements"
- "Three similar lines of code is better than a premature abstraction"
- "Keep Things Simple, Dummy. LLMs are terrible enough to debug and evaluate. Any additional complexity you introduce...only makes debugging 10x harder"

---

## 3. Tool Architecture

### 14 Core Tools

Claude Code uses exactly 14 tools organized into four categories:

| Category | Tools |
|----------|-------|
| Command line | `Bash`, `Glob`, `Grep`, `LS` |
| File interaction | `Read`, `Write`, `Edit`, `MultiEdit`, `NotebookRead`, `NotebookEdit` |
| Web | `WebSearch`, `WebFetch` |
| Control flow | `TodoWrite`, `Task` (sub-agent) |

### Tool Usage Rules

- **Read before Edit**: "You must use your 'Read' tool at least once in the conversation before editing. This tool will error if you attempt an edit without reading."
- **Prefer Edit over Write**: "ALWAYS prefer editing existing files. NEVER write new files unless explicitly required."
- **Prefer dedicated tools over Bash**: Read > cat, Glob > find, Grep > grep, Edit > sed
- **Sub-agents**: Task tool spawns parallel sub-agent instances with identical system prompts but no recursive sub-agent spawning. Provides "token length savings" since subprocess executions don't fill main conversation history.

### Search Strategy

Claude Code deliberately avoids RAG:
> "Claude Code searches your code base just as you would, with really complex ripgrep, jq and find commands. Since the LLM understands code really well, it can use sophisticated regex."

---

## 4. Planning System

### Tool-Based Plan Mode

Claude Code uses `EnterPlanMode` / `ExitPlanMode` as actual tools the LLM calls (not slash commands):

- **EnterPlanMode**: Transitions to plan mode. The LLM is proactive about calling this for non-trivial tasks.
- **ExitPlanMode**: Presents the plan for user approval with options: approve, reject, or refine.

### Plan File Storage

Plans are stored as markdown files in `~/.claude/plans/` with random names (e.g., `lively-stargazing-leaf.md`). Project-local paths configurable via `.claude/settings.json`.

### Plan Mode Restrictions

During planning, only read-only tools are allowed:
- Allowed: `Read`, `Glob`, `Grep`, `LS`, `WebSearch`, `WebFetch`, `Task`, `AskUserQuestion`
- Blocked: `Edit`, `Write`, `Bash`, `NotebookEdit`, and all code execution

### Mode Switching

- `Shift+Tab` cycles through: Plan → Auto-Accept → Normal → Plan
- `Ctrl+G` opens current plan in default editor with automatic sync back

### Approval Flow

`ExitPlanMode` inherently requests user approval — the LLM does NOT use `AskUserQuestion` to ask "Is my plan okay?" Instead, `ExitPlanMode` signals readiness and the system presents the plan for review.

---

## 5. Task Management

### TodoWrite Discipline

Claude Code enforces aggressive task tracking:

- "Mark todos as completed as soon as you are done with a task. Do not batch up multiple tasks before marking them as completed."
- "It is critical that you mark todos as completed immediately."
- Plan "VERY frequently" for transparency and real-time progress tracking.
- "Mark tasks as in_progress BEFORE beginning work. Ideally you should only have one todo as in_progress at a time."
- "ONLY mark a task as completed when you have FULLY accomplished it."

### Periodic Reminders

The system injects `<system-reminder>` messages periodically nudging the LLM to use TodoWrite when working on multi-step tasks. This prevents the LLM from "forgetting" to track progress after many tool calls.

---

## 6. Safety & Guardrails

### Constraint Language Hierarchy

Claude Code uses a deliberate hierarchy of constraint strength:

| Level | Usage | Example |
|-------|-------|---------|
| `NEVER` | Critical safety | "NEVER run destructive git commands unless explicitly requested" |
| `must` / `MUST` | Deterministic requirements | "You must use Read tool before editing" |
| `always` / `ALWAYS` | Edge case handling | "ALWAYS quote file paths with spaces" |
| `should` | Best practice | "You should prefer Edit over Write" |

### Git Safety Protocol

Detailed protocol covering:
- Never update git config
- Never skip hooks (--no-verify) unless user explicitly requests
- Never force push to main/master
- Always create NEW commits rather than amending (critical: after hook failure, --amend would modify PREVIOUS commit)
- Prefer specific file staging over `git add -A`
- Never commit unless explicitly asked

### Security Boundaries

- Assists with pentesting, CTF, security research, defensive use cases
- Refuses destructive techniques, DoS attacks, supply chain compromise
- Uses Claude Haiku as security layer to extract file paths from bash commands for approval

---

## 7. Pistachio vs Claude Code — Gap Analysis

### Prompt Verbosity

| Aspect | Claude Code | Pistachio |
|--------|-------------|-----------|
| System prompt size | ~15k tokens (cached) | ~2k tokens (not cached) |
| Output conciseness | "fewer than 4 lines", "one word answers" | No conciseness directives |
| Anti-over-engineering | Explicit, detailed | Implicit ("minimal change") |
| Constraint language | Hierarchical (NEVER/must/always/should) | Mixed, inconsistent |

### Planning

| Aspect | Claude Code | Pistachio |
|--------|-------------|-----------|
| Entry mechanism | `EnterPlanMode` tool (LLM-initiated) | `/plan` slash command (user-initiated) |
| Phases | 2 (explore + plan) | 5 (explore → design → synthesize → write → exit) |
| Approval | ExitPlanMode → user review | No approval step |
| Phase rollback | Implicit (LLM re-enters freely) | No rollback support |
| Plan persistence | `~/.claude/plans/` | `.agent/plans/` (same pattern) |

### Task Tracking

| Aspect | Claude Code | Pistachio |
|--------|-------------|-----------|
| Tool | `TodoWrite` / `TodoRead` | `todo_write` / `todo_read` |
| Periodic reminders | Yes (system-reminder injection) | No |
| Completion discipline | "Mark immediately", "ONLY when FULLY done" | Basic |
| Single-threading | "One in_progress at a time" | Not enforced |

### Behavioral Enforcement

| Aspect | Claude Code | Pistachio |
|--------|-------------|-----------|
| Read-before-edit | Machine-enforced (tool errors) | Prose instruction only |
| Commit policy | "NEVER commit unless explicitly asked" | Not stated |
| File creation | "NEVER create unless absolutely necessary" | "Prefer edit over write" |
| Comments | "DO NOT ADD ANY COMMENTS unless asked" | Not stated |

---

## 8. Concrete Improvement Recommendations

### Priority 1: Prompt Rewrite (High Impact, Low Risk)

1. **Add conciseness directives** — Mirror Claude Code's "fewer than 4 lines" and "no preamble" rules
2. **Add anti-over-engineering section** — Critical for Opus models
3. **Standardize constraint language** — Use NEVER/MUST/ALWAYS/should hierarchy consistently
4. **Add commit/push policy** — "Never commit/push unless explicitly asked"
5. **Add comment policy** — "Don't add comments to code you didn't change"
6. **Compress reasoning protocol** — Current 4-step TOAAS is verbose; simplify to "think then act"

### Priority 2: Plan Mode Alignment (Medium Impact)

1. **Simplify phases** — 5 phases → 2-3 (Explore + Plan + optional Review)
2. **Add plan approval flow** — ExitPlanMode-style user review before execution
3. **Allow phase regression** — Let the LLM go back from Design to Explore if needed

### Priority 3: Task Tracking Enhancement (Medium Impact)

1. **Add periodic reminders** — Inject system messages nudging todo usage every N turns
2. **Enforce single-threading** — "One in_progress task at a time"
3. **Immediate completion** — "Mark completed immediately, don't batch"

### Not Priority (Cost Awareness)

Cost tracking / budget enforcement in prompts is not a priority per user direction.

---

## Resources

- [Claude Code System Prompt (GitHub Gist)](https://gist.github.com/agokrani/919b536246dd272a55157c21d46eda14) — Full extracted system prompt
- [Claude Code Architecture Analysis (rastrigin.systems)](https://rastrigin.systems) — Two-block caching design, tool architecture, behavioral analysis
- [Anthropic Claude Code Documentation](https://docs.anthropic.com/en/docs/claude-code) — Official feature docs, plan mode, task management
- [Claude Code Best Practices (Anthropic)](https://docs.anthropic.com/en/docs/claude-code/best-practices) — Recommended workflows and CLAUDE.md patterns
- [Claude Code System Prompt Gist (kp-forks)](https://gist.github.com/kp-forks/2e58a094dd2605c04c7be49f24a6d52c) — Alternative system prompt extraction
- Internal research: MCP memory observations #783–#810 (Claude Code prompt structure, plan mode, behavioral guidelines)
