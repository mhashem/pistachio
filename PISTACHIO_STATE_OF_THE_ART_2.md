# Pistachio — State of the Art Analysis (Part 2)

## Multi-Agent Orchestration: Missing Features & Context Window Management

*Date: 2026-02-27 | Version: v0.2.17 (Sprint 54)*

---

## 1. Orchestration — Current Implementation (Working)

| Component | Status | Details |
|-----------|--------|---------|
| Triage system | ✅ | LLM classification → strategy selection (direct / plan-implement-review / full-pipeline) |
| 4 agent roles | ✅ | Planner (read-only, 15 steps), Reviewer (read-only + shell, 15 steps), Implementer (full access, 25 steps), Verifier (read-only + shell + temp writes, 10 steps) |
| Reflexion memory | ✅ | FIFO-bounded (10 entries), role-scoped filtering, retry injection |
| DAG scheduler | ✅ | Parallel execution (limit 3), fail-fast, dependency-aware |
| ReAct protocol | ✅ | Enforced Thought→Action→Observation→Summary in all prompts |
| Safety guards | ✅ | Depth guard (max 2), AbortSignal propagation, reviewer advisory-pass |
| Integration | ✅ | SubagentTool wiring, dynamic import, event callbacks |
| Test coverage | ✅ | 49 tests across 5 files |

---

## 2. Orchestration — Missing Features

### 2.1 High Priority — Robustness

| Gap | Impact |
|-----|--------|
| **No error categorization per agent** | Can't distinguish timeout vs LLM refusal vs parse error → smart retries impossible |
| **Verifier verdict parsing is fragile** | Keyword regex fallback defaults to `passed: true` when JSON parse fails — silently hides real failures |
| **PipelineScheduler undertested** | No direct unit tests for stall detection, concurrency boundaries, or individual step failures |
| **No partial success reporting** | Fail-fast stops entire pipeline on first step failure; no "3/5 steps completed" |
| **No failure recovery docs** | What happens when all retries fail? No manual intervention path |

### 2.2 Medium Priority — Capabilities

| Gap | Impact |
|-----|--------|
| **Plan refinement** | Planner retries the *entire* task on rejection instead of refining the rejected section |
| **No step-level severity** | Can't mark steps as "blocker" vs "warning" — everything is fatal |
| **No model override per stage** | `AgentProfile.modelOverride` field exists but orchestration ignores it |
| **No dynamic step generation** | Plan is static — can't add steps based on intermediate results |
| **Orchestration depth logging** | Module-level `orchestrationDepth` has no logging when limit is hit |
| **No reflection effectiveness metrics** | No way to measure if reflections actually improve retry outcomes |

### 2.3 Low Priority — Advanced Patterns

| Pattern | Status |
|---------|--------|
| **Hierarchical task breakdown** | ❌ — Planner can't spawn sub-tasks; monolithic plan only |
| **Cross-step state sharing** | ⚠️ Partial — `SharedState.stepResults` exists but steps can't reference prior outputs directly |
| **Conditional/branching steps** | ❌ — No "if condition, skip step" logic |
| **Rollback on failure** | ❌ — If step 3 fails, steps 1-2 aren't undone |
| **Per-agent budget tracking** | ❌ — Token tracking is global only, no per-role budgets |
| **Adaptive planning** | ❌ — Plan doesn't adjust as implementation proceeds |

### 2.4 Edge Cases Not Handled

| Scenario | Current Behavior |
|----------|-----------------|
| Empty plan (0 steps) | Scheduler stalls (stall detection catches, but error unclear) |
| AbortSignal mid-execution | Throws error but doesn't clean up in-progress steps |
| Reviewer returns non-verdicts | Advisory pass silently masks the issue |
| Concurrent subagents + orchestration | Depth guard may be overly restrictive |

---

## 3. Context Window Management — Current State

### 3.1 What Exists

| Feature | Implementation | Location |
|---------|---------------|----------|
| Token counting | `js-tiktoken` / `cl100k_base` | `src/core/token-manager.ts` |
| Atomic pruning | Groups tool-call + result as indivisible units | `src/core/token-manager.ts` |
| Auto-compaction | LLM summarizes history at 90% capacity | `src/core/agent.ts:332-338` |
| Warning threshold | Logs at 70% capacity | `src/core/agent.ts:14-18` |
| Tool output truncation | 20K character cap on every tool result | `src/tools/ai-sdk-adapter.ts:18` |
| Reflexion memory cap | FIFO eviction at 10 entries | `src/core/orchestration/reflexion.ts` |
| Repo map truncation | Hard character caps (10K tree, 20K repo map) | `src/core/context-manager.ts` |

### 3.2 Key Constants

```typescript
const MAX_TOKENS = 1_000_000;           // Hardcoded for ALL models
export const COMPACTION_WARN_PCT = 0.7; // 70% = warning threshold
export const COMPACTION_AUTO_PCT = 0.9; // 90% = auto-compact trigger
const MAX_TOOL_OUTPUT = 20_000;         // Characters, not tokens
```

---

## 4. Context Window Management — Missing Features

### 4.1 No Model-Specific Context Windows

```typescript
const MAX_TOKENS = 1_000_000; // Same for ALL models
```

- Claude Opus: 200K context window
- GPT-4o: 128K context window
- Gemini 2.0 Flash: 1M context window
- Ollama local models: typically 4K-32K

An agent running on GPT-4o will overshoot its real context window long before compaction triggers at 90% of 1M.

### 4.2 No Cross-Pipeline Context Budget

Child agents in orchestration get fresh empty history — good for isolation, but there's zero accounting for total pipeline token spend. A 5-stage pipeline could burn 500K+ tokens with no visibility or throttling.

### 4.3 No Pre-Call Token Estimation

Token checks happen *after* compaction, not *before* building the request. If system prompt (5-15K tokens) + messages + tool results exceed the model's real limit, you only find out when the provider rejects it.

### 4.4 Compaction is All-or-Nothing

Only two modes: full history or compacted 2-message stub. No incremental summarization — e.g., "summarize messages 1-20, keep 21-35 verbatim." Loses all detail from early turns in one shot.

### 4.5 Compaction Uses the Same Expensive Model

When context hits 90%, the agent asks *itself* to summarize — same model, same cost tier. Claude Opus summarizing its own 150K context is expensive when Haiku could do it for 1/60th the cost.

### 4.6 No Cache-Aware Token Accounting

Anthropic's prompt caching can save 90% on repeated system prompts. Pistachio adds `cacheControl` headers via middleware, but token accounting doesn't distinguish cached vs uncached tokens — so cost estimates are inaccurate and compaction triggers at wrong thresholds.

### 4.7 Character-Based Tool Truncation (Not Token-Based)

```typescript
const MAX_TOOL_OUTPUT = 20_000; // Characters, not tokens
```

20K chars ≈ 5K tokens, but the ratio varies. Always chops the **tail** — if a command's error message is at the end, the agent never sees it.

### 4.8 No Relevance-Weighted Pruning

Pruning is pure recency (oldest messages dropped first). A critical error message from turn 3 gets dropped before a trivial "ok" from turn 15.

### 4.9 System Prompt Rebuilt Every Turn

Full system prompt (persona + repo map + file tree + memory + rules) is reconstructed and sent with every LLM call. No delta-based approach, deduplication, or caching awareness.

### 4.10 SQLite Grows Unbounded

Every message from every session (including orchestration child sessions) persists forever. No TTL, archival, or cleanup.

---

## 5. Prioritized Roadmap

### P0 — Critical (prevents real failures)

| # | Feature | Impact |
|---|---------|--------|
| 1 | Model-specific context window registry | Prevents silent overflow on smaller models (GPT-4o, Ollama) |
| 2 | Pre-call token estimation with overflow guard | Avoids provider rejections mid-conversation |
| 3 | Error categorization per agent | Enables smart retry logic (timeout vs refusal vs parse error) |

### P1 — High (significant quality improvement)

| # | Feature | Impact |
|---|---------|--------|
| 4 | Incremental summarization (rolling window) | Preserves recent detail while compressing old turns |
| 5 | Cheaper model for compaction (Haiku) | 10-50x cost reduction on compaction calls |
| 6 | Token-aware tool output truncation (head+tail) | Preserves error messages at end of output |
| 7 | Verifier verdict parsing hardening | Prevents false-positive "passed" on parse failure |
| 8 | Plan refinement instead of full replan | Saves tokens, faster iteration on rejected plans |

### P2 — Medium (operational excellence)

| # | Feature | Impact |
|---|---------|--------|
| 9 | Cross-pipeline token budget | Prevents runaway orchestration costs |
| 10 | Cache-aware accounting (Anthropic/Google) | Accurate cost tracking, better compaction timing |
| 11 | Relevance-weighted pruning | Keeps important messages longer than trivial ones |
| 12 | Per-stage model selection | Cost optimization (fast model for triage, capable for implementation) |
| 13 | Partial success reporting | "3/5 steps completed" instead of full abort |

### P3 — Low (advanced / future)

| # | Feature | Impact |
|---|---------|--------|
| 14 | Session storage cleanup/TTL | Prevents unbounded disk growth |
| 15 | Lazy repo map loading | Reduces system prompt size for large repos |
| 16 | Hierarchical task breakdown | Sub-tasks within plan steps |
| 17 | Conditional/branching steps | Dynamic pipeline flow |
| 18 | Rollback on failure | Undo completed steps when later steps fail |
| 19 | Per-agent budget tracking | Token budgets per orchestration role |
| 20 | Adaptive planning | Plan adjusts as implementation proceeds |

---

## 6. Code Statistics

### Orchestration Module

| Component | Lines | Tests | Status |
|-----------|-------|-------|--------|
| `triage.ts` | 116 | 10 | ✅ Complete |
| `reflexion.ts` | 98 | 11 | ✅ Complete |
| `prompts.ts` | 311 | 8 | ✅ Complete |
| `types.ts` | 163 | — | ✅ Complete |
| `profiles.ts` | 106 | — | ✅ Complete |
| `agent-factory.ts` | 76 | 8 | ✅ Complete |
| `orchestrator.ts` | 688 | 8 | ✅ Complete |
| `scheduler.ts` | 168 | Partial | ⚠️ Undertested |
| **Total** | **1,726** | **49** | **6/8 fully tested** |

### Context Window Management

| Component | Lines | Key Concern |
|-----------|-------|-------------|
| `token-manager.ts` | ~200 | No model-specific limits |
| `agent.ts` (context logic) | ~80 | Hardcoded 1M MAX_TOKENS |
| `ai-sdk-adapter.ts` (truncation) | ~20 | Character-based, tail-only |
| `session-store.ts` | ~150 | Unbounded growth |
| `prompt-builder.ts` | ~200 | Full rebuild every turn |
