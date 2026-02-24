# Google ADK Deep Study Analysis & Migration Evaluation

**Date:** 2026-02-24
**Pistachio Version:** 0.2.14 (Sprint 53)
**ADK Version Evaluated:** TypeScript `@google/adk` v0.3.0, Python `google-adk` (latest)

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [What Is Google ADK?](#2-what-is-google-adk)
3. [ADK Architecture Deep Dive](#3-adk-architecture-deep-dive)
4. [Pistachio vs ADK — Feature Matrix](#4-pistachio-vs-adk--feature-matrix)
5. [What Pistachio Does Better](#5-what-pistachio-does-better)
6. [What ADK Does Better](#6-what-adk-does-better)
7. [Adoption Strategies Evaluated](#7-adoption-strategies-evaluated)
8. [Recommended Strategy: Concept Adoption](#8-recommended-strategy-concept-adoption)
9. [Migration Plan — Sprint Breakdown](#9-migration-plan--sprint-breakdown)
10. [Risk Assessment](#10-risk-assessment)
11. [Decision Log](#11-decision-log)

---

## 1. Executive Summary

Google's Agent Development Kit (ADK) is an open-source, code-first framework for building multi-agent systems. It powers Google's own Agentspace and CES products. After thorough analysis against Pistachio's v2.1.0 architecture, the recommendation is:

**Do NOT adopt ADK as a dependency. Instead, adopt specific ADK architectural concepts that fill gaps in Pistachio's design.**

**Rationale:**
- Pistachio's AI SDK v6 integration is deeply embedded (tool loop, streaming, message format, middleware) — replacing it with ADK's runtime would be a complete rewrite
- Pistachio's safety layer (HITL, snapshots, destructive detection, hooks) is significantly more mature than ADK's — migrating would regress safety
- ADK's TypeScript SDK is v0.3.0 — not production-ready, missing features that the Python SDK has
- Pistachio's Ink/React CLI UI has no equivalent in ADK (ADK targets web/API, not terminal)

**What Pistachio should adopt from ADK:**
1. **Event-driven architecture** — Formal event system for observability, debugging, replay
2. **Multi-agent orchestration patterns** — Sequential, Parallel, Loop agent abstractions
3. **Scoped state management** — session/user/app/temp state scopes
4. **Evaluation framework** — Built-in agent testing with tool trajectory and response matching
5. **A2A protocol awareness** — Agent-to-agent communication standard
6. **Artifact management** — Versioned binary data handling

---

## 2. What Is Google ADK?

**Google Agent Development Kit** is an open-source (Apache 2.0), code-first framework announced at Google Cloud NEXT 2025. Available in Python, TypeScript, Go, and Java.

### Design Principles
- **Code-first**: Agent logic defined in code, not YAML/drag-and-drop
- **Model-agnostic**: Optimized for Gemini, supports any LLM via LiteLLM
- **Deployment-agnostic**: Local, Docker, Cloud Run, GKE, Vertex AI Agent Engine
- **Protocol-native**: Supports MCP (tool interop) and A2A (agent interop)

### Core Abstractions

| Abstraction | Purpose |
|---|---|
| `BaseAgent` | Fundamental unit — all agent types inherit from this |
| `LlmAgent` | LLM-powered agent with tools, sub-agents, callbacks |
| `SequentialAgent` | Executes sub-agents in strict order |
| `ParallelAgent` | Executes sub-agents concurrently |
| `LoopAgent` | Repeats sub-agents until condition met |
| `Runner` | Main coordinator — handles sessions, event loop |
| `Event` | Core communication unit — every action is a permanent Event |
| `Session` | Conversation container — holds events, state, metadata |
| `State` | Scoped key-value store (session/user/app/temp) |
| `MemoryService` | Long-term recall across sessions |
| `ArtifactService` | Versioned binary data (images, PDFs) |

### TypeScript SDK Status (v0.1.5)
- Requires Node.js 24.13.0+, npm 11.8.0+
- Uses Zod for tool schemas
- Dev tools: `@google/adk-devtools`
- Feature parity with Python is a **goal**, not a reality — several features (evaluation, some memory services) are Python-only

---

## 3. ADK Architecture Deep Dive

### 3.1 Event-Driven Runtime

Every action in ADK produces an `Event`:

```
Event {
  id: string              // Unique identifier
  author: string          // "user" or agent name
  invocation_id: string   // Interaction cycle ID
  timestamp: datetime
  content: Content        // Text, function calls, function responses
  partial: boolean        // Streaming chunk indicator
  actions: EventActions   // Side effects: state_delta, transfer_to_agent, escalate
  branch: string          // Hierarchy path
  turn_complete: boolean  // Turn completion signal
  error_code/message      // Error details
}
```

Events serve six roles: user input, agent responses, tool requests, tool results, state updates, and control signals (agent transfers, escalation).

**Execution flow:**
1. Runner creates/resumes Session via SessionService
2. Runner passes Session (with state + event history) to Agent
3. Agent processes query, generates Events
4. Runner persists Events via `sessionService.append_event()`
5. State deltas applied atomically with event persistence

### 3.2 Multi-Agent Orchestration

ADK's killer feature — first-class orchestration patterns:

**Agent Transfer (LLM-driven routing):**
```typescript
const router = new LlmAgent({
  name: "router",
  model: "gemini-2.5-flash",
  sub_agents: [billing_agent, support_agent, sales_agent],
  instruction: "Route to the appropriate specialist..."
});
```

**Sequential Pipeline:**
```typescript
const pipeline = new SequentialAgent({
  name: "pipeline",
  sub_agents: [fetch_agent, process_agent, summarize_agent]
});
// Shared session state enables data passing between steps
```

**Parallel Fan-Out:**
```typescript
const research = new ParallelAgent({
  name: "research",
  sub_agents: [news_agent, social_agent, finance_agent]
});
// Each writes to unique state keys, gathered by downstream agent
```

**Iterative Refinement:**
```typescript
const refiner = new LoopAgent({
  name: "refiner",
  sub_agents: [draft_agent, critique_agent],
  max_iterations: 5
});
// Agents signal completion via escalate=true in EventActions
```

### 3.3 Callback & Plugin System

Six callback hooks on LlmAgent:

| Hook | Short-Circuit | Purpose |
|---|---|---|
| `before_agent_callback` | Return Content → skip agent | Pre-processing, caching |
| `after_agent_callback` | Return Content → replace output | Post-processing, filtering |
| `before_model_callback` | Return LlmResponse → bypass LLM | Prompt modification, mock |
| `after_model_callback` | Return LlmResponse → replace | Output filtering, logging |
| `before_tool_callback` | Return dict → skip tool | Validation, authorization |
| `after_tool_callback` | Return dict → replace result | Result transformation |

**Plugins** are global (Runner-level), run BEFORE agent callbacks:
```typescript
class CustomPlugin extends BasePlugin {
  async before_model_callback(agent, context, request) {
    // Global guardrail logic
  }
}
```

Built-in plugins: Gemini-as-Judge (safety evaluation), BigQuery Analytics, Context Filter, Reflect & Retry Tools.

### 3.4 State Scoping

| Scope | Prefix | Lifetime | Example |
|---|---|---|---|
| Session | _(none)_ | Current session | `state['intent'] = 'book'` |
| User | `user:` | All sessions for user | `state['user:lang'] = 'fr'` |
| App | `app:` | All users/sessions | `state['app:version'] = '2.1'` |
| Temp | `temp:` | Current invocation only | `state['temp:raw'] = {...}` |

State updates flow exclusively through events — never mutated directly. This ensures persistence, history tracking, and thread safety.

### 3.5 Memory & Artifacts

**Memory** (cross-session):
- `InMemoryMemoryService` — keyword matching (dev only)
- `VertexAiMemoryBankService` — semantic search, LLM-powered extraction

**Artifacts** (versioned binary data):
- `InMemoryArtifactService` / `GcsArtifactService`
- Automatic versioning, session or user scoped
- Stored as `Part` objects with inline data + MIME type

### 3.6 Evaluation Framework

Built-in testing:
- `.test.json` files for unit testing (expected tool calls, expected responses)
- Eval sets for integration testing (multi-turn, multi-session)
- Criteria: tool trajectory matching, ROUGE-1 similarity, LLM-judged quality, hallucination detection
- User simulation via LLM-powered synthetic users

### 3.7 Deployment Targets

| Target | Description |
|---|---|
| Local | `adk run` (CLI), `adk web` (dev UI) |
| Vertex AI Agent Engine | Managed, auto-scaling, `adk deploy` |
| Cloud Run | Container-based |
| GKE | Kubernetes |
| Docker | Manual containerization |

---

## 4. Pistachio vs ADK — Feature Matrix

### Pistachio Advantages (Green = Pistachio is stronger)

| Capability | Pistachio v2.1.0 | ADK (TS v0.3.0) | Verdict |
|---|---|---|---|
| **Safety/HITL** | Multi-layered: path sandboxing, destructive detection (chain-aware bash parsing), HITL with diff preview, content overwrite warnings, profile-based tool restrictions, hooks that can block execution | Basic: safety filters on model output, before_tool_callback for validation | **Pistachio far ahead** |
| **Snapshot/Undo** | SnapshotManager: captures pre-mutation state, undo/redo stacks (50 deep), git checkpoints (20 deep) | None | **Pistachio unique** |
| **CLI UX** | Ink v6 + React 19: full line editor, Shift+Enter multiline, 100-entry history, slash commands, streaming markdown, diff viewer, tool status blocks | `adk run` basic CLI, `adk web` for browser | **Pistachio far ahead** |
| **Prompt Engineering** | PromptBuilder: 10-section structured system prompt, mandatory agentic loop, safety guardrails, verification mandate, repo map, project context, custom instructions | LlmAgent instruction string (no structure) | **Pistachio far ahead** |
| **Token Management** | TokenManager: atomic group pruning (assistant+tool_calls+tool_results kept together), sliding window, auto-compaction at 90% | No explicit token management — relies on model context window | **Pistachio ahead** |
| **Provider Middleware** | ProviderTransform: Anthropic prompt caching (~90% savings), per-provider defaults, max output token lookup | LiteLLM wrapper — no provider-specific optimization | **Pistachio ahead** |
| **Loop Detection** | Output-aware: compares inputs AND outputs across iterations | No built-in loop detection | **Pistachio ahead** |
| **Code Intelligence** | Tree-sitter indexing, LSP integration (diagnostics, hover, definition, references), CodebaseIndexer repo map | Google Search, code_execution (run code), no static analysis | **Pistachio ahead** |
| **Destructive Detection** | Chain-aware bash parser: detects `rm`, `git reset --hard`, pipe chains, compound commands | No equivalent | **Pistachio unique** |

### ADK Advantages (Blue = ADK is stronger)

| Capability | Pistachio v2.1.0 | ADK | Verdict |
|---|---|---|---|
| **Multi-Agent Orchestration** | Single subagent via `task_agent`, manual coordination, `activeSubagents` counter | First-class: Sequential, Parallel, Loop, Custom agents, LLM-driven routing, agent transfers | **ADK far ahead** |
| **Event System** | No formal event system — message history + SQLite persistence | Event-driven architecture: every action is a permanent, auditable Event | **ADK ahead** |
| **State Scoping** | Flat: config store + session messages, no cross-session user state | 4 scopes: session/user/app/temp with event-sourced updates | **ADK ahead** |
| **Evaluation** | No eval framework (Vitest for unit tests only) | Built-in: tool trajectory matching, response scoring, user simulation, web UI | **ADK far ahead** |
| **A2A Protocol** | No inter-agent network communication | A2AServer + RemoteA2aAgent for cross-framework agent communication | **ADK ahead** |
| **Artifact Management** | No formal artifact handling (files on disk only) | Versioned binary data with scoping and storage backends | **ADK ahead** |
| **Agent-as-Tool** | No equivalent (subagents are separate processes) | `AgentTool` wraps any agent as a callable tool for other agents | **ADK ahead** |
| **OpenAPI Tool Generation** | Manual tool definitions only | Auto-generates tools from OpenAPI v3.x specs | **ADK ahead** |
| **Deployment Targets** | Hono server (local/remote), no managed deployment | Vertex AI Agent Engine, Cloud Run, GKE, Docker | **ADK ahead** |
| **Plugin System** | Hooks (shell-based) + LLM hooks (in-process) | Runner-level plugins with full lifecycle hooks + built-in plugins (Gemini-as-Judge, analytics) | **ADK ahead** |

### Parity Areas

| Capability | Both |
|---|---|
| **MCP Support** | Both support MCP tool consumption via stdio transport |
| **Multi-Model** | Both support Gemini, OpenAI, Anthropic, Ollama |
| **Streaming** | Both support text streaming (ADK also supports bidi audio/video) |
| **Session Persistence** | Both support persistent sessions (Pistachio: SQLite; ADK: SQL/Vertex) |
| **Custom Tools** | Both support function-based custom tools with schema validation |
| **Callbacks** | Both support before/after hooks on tool execution |
| **Memory** | Both have memory mechanisms (Pistachio: file-based; ADK: service-based) |

---

## 5. What Pistachio Does Better

### 5.1 Safety Architecture
Pistachio's multi-layered safety is the most comprehensive of any agent framework evaluated:
- **Path sandboxing** prevents file operations outside workspace
- **Chain-aware destructive detection** parses compound bash commands (`&&`, `||`, `;`, pipes)
- **HITL with diff preview** shows exact file changes before approval
- **Content overwrite threshold** warns when >50% of lines removed
- **Profile-based tool filtering** restricts tools by agent role
- **Shell hooks** enable external policy enforcement
- **Snapshot/undo** provides post-hoc recovery

ADK's safety is model-level (Gemini safety filters) + basic callback hooks. No equivalent to destructive detection, diff preview, or snapshots.

### 5.2 CLI Experience
Pistachio's Ink/React UI is purpose-built for terminal interaction. ADK has no CLI UI framework — `adk run` is a basic REPL, `adk web` is browser-based. For a code agent that lives in the terminal, this is a critical advantage.

### 5.3 Provider Optimization
Pistachio's Anthropic prompt caching middleware achieves ~90% input token savings on system prompts. The Gemini OAuth2 token manager with concurrent request coalescing is battle-tested. ADK treats all providers uniformly through LiteLLM, missing these optimizations.

### 5.4 Code Intelligence
Tree-sitter indexing, LSP integration, CodebaseIndexer repo maps, and regex-based grep/glob tools make Pistachio a genuine code agent. ADK has no static analysis or language server support.

---

## 6. What ADK Does Better

### 6.1 Multi-Agent Orchestration
This is ADK's strongest advantage. Pistachio's subagent model is primitive — `task_agent` spawns a child agent as a separate process, coordinated by a module-level counter. ADK's orchestration patterns (Sequential, Parallel, Loop, Custom) with shared session state and event-driven coordination are architecturally superior.

### 6.2 Event-Driven Architecture
Every ADK action produces a permanent, auditable Event. This enables:
- **Replay**: Re-run conversations from event history
- **Debugging**: Trace exact sequence of actions, tool calls, state changes
- **Analytics**: Measure tool usage, response quality, latency
- **Branching**: Explore alternative paths from any event

Pistachio has message history but no formal event system. Debugging requires log files, and there's no replay capability.

### 6.3 Evaluation Framework
ADK's built-in evaluation is production-grade:
- Tool trajectory matching (exact, in-order, any-order)
- Response scoring (ROUGE-1, LLM-judged)
- User simulation for dynamic testing
- Web UI for interactive evaluation

Pistachio has Vitest unit tests but no agent-level evaluation framework.

### 6.4 State Scoping
ADK's 4-scope state model (session/user/app/temp) with event-sourced updates is clean and well-designed. Pistachio's state is scattered across config store, session messages, and file-based memory — no unified state management.

---

## 7. Adoption Strategies Evaluated

### Strategy A: Full Migration to ADK Runtime
**Replace AI SDK v6 with ADK as the core runtime.**

| Pros | Cons |
|---|---|
| Get all ADK features for free | ADK TS is v0.3.0 — immature, missing features |
| Google-backed, production-proven | Complete rewrite of provider layer, tool adapter, LLM stream |
| Multi-agent orchestration built-in | Lose Pistachio's safety layer (HITL, snapshots, destructive detection) |
| Event system included | Lose Anthropic prompt caching middleware |
| | Lose Ink CLI UI (ADK has no terminal UI framework) |
| | Lose token management (atomic group pruning) |
| | Lose loop detection |
| | ADK requires Node.js 24.13+ (Pistachio supports broader range) |
| | 6-12 month effort minimum, high regression risk |

**Verdict: REJECT.** The cost-benefit ratio is terrible. Pistachio would lose its strongest features for an immature TypeScript SDK.

### Strategy B: ADK as Optional Provider
**Add ADK as an alternative runtime alongside AI SDK v6.**

| Pros | Cons |
|---|---|
| Preserves existing architecture | Dual-runtime maintenance burden |
| Access ADK features when using Gemini | Feature disparity between runtimes |
| Gradual adoption possible | Users confused by two code paths |
| | ADK TS maturity still a risk |

**Verdict: REJECT.** Dual runtimes create more problems than they solve.

### Strategy C: Concept Adoption (Recommended)
**Adopt ADK's best architectural patterns as native Pistachio features, without taking ADK as a dependency.**

| Pros | Cons |
|---|---|
| Cherry-pick only what's valuable | Must implement ourselves |
| No new dependency risk | Design effort required |
| Preserves all existing strengths | No "free" updates from ADK |
| Incremental, sprint-by-sprint adoption | |
| Can evolve independently | |

**Verdict: ADOPT.** This is the pragmatic path. Take the ideas, not the code.

### Strategy D: A2A Protocol Interop
**Implement A2A protocol support so Pistachio agents can communicate with ADK agents.**

| Pros | Cons |
|---|---|
| Cross-framework agent communication | A2A spec still evolving |
| Future-proofing for multi-agent ecosystems | Limited immediate value for CLI agent |
| Lightweight integration | |

**Verdict: DEFER.** Worth tracking but not immediate priority. Include as a late-stage sprint.

---

## 8. Recommended Strategy: Concept Adoption

Adopt these ADK concepts into Pistachio's existing architecture:

### 8.1 Event System (High Priority)
**ADK concept:** Every action produces a permanent, typed Event with metadata.
**Pistachio adaptation:** Introduce an `EventBus` that emits typed events for all agent actions. Events are persisted alongside session messages. Enables replay, debugging, analytics.

### 8.2 Multi-Agent Orchestration (High Priority)
**ADK concept:** Sequential, Parallel, Loop, Custom agent patterns.
**Pistachio adaptation:** Extend the existing subagent model with orchestration primitives. Agents share session state. The current `task_agent` becomes one pattern (fire-and-forget), with new patterns for pipeline, fan-out, and iterative refinement.

### 8.3 Scoped State (Medium Priority)
**ADK concept:** session/user/app/temp state scopes with event-sourced updates.
**Pistachio adaptation:** Introduce a `StateManager` with scoped access. Session state per conversation, user state across sessions (stored in SQLite), app state global, temp state per invocation. All updates flow through events.

### 8.4 Evaluation Framework (Medium Priority)
**ADK concept:** Test files, eval sets, criteria-based scoring.
**Pistachio adaptation:** Build a `pistachio eval` command that runs test scenarios against the agent, evaluates tool trajectory and response quality. Leverage Vitest for infrastructure but add agent-specific assertions.

### 8.5 Artifact Management (Low Priority)
**ADK concept:** Versioned binary data with scoping.
**Pistachio adaptation:** Extend SnapshotManager to handle artifacts (not just undo/redo). Add artifact tracking to sessions.

### 8.6 A2A Protocol (Future)
**ADK concept:** Network-accessible agent communication.
**Pistachio adaptation:** Extend PistachioServer to expose A2A endpoints. Implement RemoteAgent tool for consuming external agents.

---

## 9. Migration Plan — Sprint Breakdown

### Overview

| Sprint | Name | Priority | Effort | Dependencies |
|---|---|---|---|---|
| 54 | Event System Foundation | High | Medium | None |
| 55 | Multi-Agent Orchestration Core | High | Large | Sprint 54 |
| 56 | Orchestration Patterns | High | Large | Sprint 55 |
| 57 | Scoped State Manager | Medium | Medium | Sprint 54 |
| 58 | Evaluation Framework | Medium | Large | Sprint 54, 57 |
| 59 | Artifact Management | Low | Small | Sprint 54, 57 |
| 60 | A2A Protocol Support | Future | Medium | Sprint 55 |

---

### Sprint 54: Event System Foundation

**Goal:** Introduce a typed event system that captures all agent actions as permanent, auditable records.

**ADK inspiration:** `Event` class with id, author, timestamp, content, actions, branch.

#### Deliverables

| # | Task | Files |
|---|---|---|
| 1 | Define `AgentEvent` types: `UserInput`, `AgentResponse`, `ToolRequest`, `ToolResult`, `StateChange`, `Error`, `Control` (transfer, escalate) | `src/types/events.ts` (new) |
| 2 | Implement `EventBus` — typed pub/sub with `emit()`, `on()`, `off()`, `once()`. Synchronous for critical-path events, async for observers | `src/core/event-bus.ts` (new) |
| 3 | Implement `EventStore` — append-only persistence alongside session messages. SQLite table: `events(id, session_id, type, author, timestamp, payload, invocation_id)` | `src/core/event-store.ts` (new), `src/core/session-store.ts` (modify) |
| 4 | Integrate EventBus into `AgentCoreV2` — emit events for: user message received, LLM call start/complete, tool call start/complete, error, turn complete | `src/core/agent.ts` (modify) |
| 5 | Integrate EventBus into `adaptTool()` — emit `ToolRequest` before execution, `ToolResult` after, with timing metadata | `src/tools/ai-sdk-adapter.ts` (modify) |
| 6 | Wire EventBus into `LLMStream` — emit events for retry attempts, loop detection triggers, compaction triggers | `src/core/llm-stream.ts` (modify) |
| 7 | Add `--events` flag to CLI that dumps event stream to stdout (JSON lines) for debugging | `src/cli.ts` (modify) |
| 8 | Tests: EventBus unit tests, EventStore persistence tests, integration test verifying event sequence for a full turn | New test files |

**Design constraints:**
- EventBus must not add latency to the critical path — observers are async
- Events are append-only — never mutated after creation
- Event IDs are ULIDs for sortability
- Backward compatible — existing code continues to work without subscribing to events

**Estimated test count:** ~30 new tests

---

### Sprint 55: Multi-Agent Orchestration Core

**Goal:** Replace the primitive `task_agent` subagent model with a proper orchestration framework that supports named agents, shared state, and delegation.

**ADK inspiration:** `BaseAgent`, `LlmAgent`, `sub_agents`, `transfer_to_agent`.

#### Deliverables

| # | Task | Files |
|---|---|---|
| 1 | Define `AgentDefinition` type: `{ name, model?, profile, instruction, tools?, description }`. Each agent is a named, configurable unit. | `src/types/agent.ts` (new) |
| 2 | Implement `AgentRegistry` — register/lookup agents by name. Built-in agents: `build`, `plan`, `explore`, `general` (from existing profiles). Custom agents loadable from `.agent/agents/` | `src/core/agent-registry.ts` (new) |
| 3 | Implement `OrchestratorContext` — shared context for multi-agent execution: session state, event bus, parent agent ref, invocation ID, cancellation token | `src/core/orchestrator-context.ts` (new) |
| 4 | Refactor `AgentCoreV2` to accept `AgentDefinition` and `OrchestratorContext`. The agent becomes a reusable unit that can be invoked by orchestrators | `src/core/agent.ts` (modify) |
| 5 | Implement `AgentTool` — wraps any registered agent as a tool callable by other agents (ADK's agent-as-tool pattern). Result flows back as tool output | `src/tools/agent-tool.ts` (new) |
| 6 | Migrate existing `task_agent` to use `AgentRegistry` + `AgentTool` internally. Preserve backward compatibility | `src/tools/task-agent.ts` (modify) |
| 7 | Add `transfer_to_agent` event type — an agent can signal delegation to another agent via event, similar to ADK's `EventActions.transfer_to_agent` | `src/types/events.ts` (modify) |
| 8 | Tests: AgentRegistry CRUD, AgentTool execution, transfer events, backward compat with existing task_agent | New test files |

**Design constraints:**
- Each agent instance gets its own set of adapted tools (with HITL, hooks, snapshots)
- Agent profiles continue to control tool access and safety policies
- Shared state must be thread-safe for future parallel execution
- Cancellation propagates from parent to child agents

**Estimated test count:** ~35 new tests

---

### Sprint 56: Orchestration Patterns

**Goal:** Implement ADK's three workflow agent patterns as reusable orchestration primitives.

**ADK inspiration:** `SequentialAgent`, `ParallelAgent`, `LoopAgent`.

#### Deliverables

| # | Task | Files |
|---|---|---|
| 1 | Implement `SequentialOrchestrator` — executes a list of agents in strict order. Each agent receives the shared `OrchestratorContext`. Output of agent N is available to agent N+1 via state. Early exit if any agent escalates | `src/core/orchestrators/sequential.ts` (new) |
| 2 | Implement `ParallelOrchestrator` — executes agents concurrently. Each agent writes to unique state keys. Waits for all to complete (or configurable: first-to-complete). Cancels remaining on error | `src/core/orchestrators/parallel.ts` (new) |
| 3 | Implement `LoopOrchestrator` — repeats a sequence of agents until: max iterations reached, an agent escalates, or a state condition evaluates to true. Tracks iteration count in state | `src/core/orchestrators/loop.ts` (new) |
| 4 | Implement `OrchestratorFactory` — creates orchestrators from declarative definitions (for `.agent/agents/` config files) | `src/core/orchestrators/factory.ts` (new) |
| 5 | Add orchestrator support to CLI — `pistachio orchestrate <name>` or declarative orchestration in `.agent/workflows/` | `src/cli.ts` (modify) |
| 6 | Implement Fan-Out/Gather pattern as a composite: `Sequential(input, Parallel(a, b, c), gather)` | Example in docs/tests |
| 7 | Event integration: orchestrators emit events for each phase (agent start, agent complete, iteration, error, escalation) | Modify orchestrator files |
| 8 | Tests: Sequential happy path + early exit, Parallel concurrency + error handling, Loop iteration + escalation + max iterations, Fan-Out/Gather composite | New test files |

**Design constraints:**
- Orchestrators are composable — any orchestrator can contain other orchestrators
- Parallel execution uses Node.js `Promise.all()` (not worker threads) — agents are I/O-bound, not CPU-bound
- State isolation for parallel agents: each gets a copy; writes merged after completion (conflict = last-write-wins with warning)
- All orchestrators respect agent profiles and HITL policies

**Estimated test count:** ~40 new tests

---

### Sprint 57: Scoped State Manager

**Goal:** Replace scattered state management (config store, session messages, file-based memory) with a unified, scoped state system.

**ADK inspiration:** session/user/app/temp state scopes with event-sourced updates.

#### Deliverables

| # | Task | Files |
|---|---|---|
| 1 | Define state scope types and `StateManager` interface: `get(key)`, `set(key, value)`, `delete(key)`, `getScope(scope)`, `subscribe(key, callback)` | `src/types/state.ts` (new) |
| 2 | Implement `StateManager` with 4 scopes: `session` (per conversation, in-memory + SQLite), `user` (cross-session, SQLite), `app` (global, config store), `temp` (per invocation, in-memory only) | `src/core/state-manager.ts` (new) |
| 3 | Add state table to SQLite: `state(scope, key, value, session_id?, updated_at)`. User and app scopes persist independently of sessions | `src/core/session-store.ts` (modify) |
| 4 | State changes produce events: every `set()` and `delete()` emits a `StateChange` event with delta. This enables replay and debugging | Integration with EventBus |
| 5 | Provide state access in tool context: tools receive `StateManager` scoped to current session + read-only access to user/app state. Temp scope is writable by tools | `src/tools/ai-sdk-adapter.ts` (modify) |
| 6 | Migrate existing state-like patterns to StateManager: `config.get()` for app-level settings, session metadata for session state, memory files for user preferences | Gradual migration across files |
| 7 | State interpolation in prompts: system prompt can reference `{state.user:name}` or `{state.session:intent}`, resolved at prompt build time (inspired by ADK's instruction interpolation) | `src/core/prompt-builder.ts` (modify) |
| 8 | Tests: CRUD per scope, persistence verification, event emission, scope isolation, state interpolation, concurrent access safety | New test files |

**Design constraints:**
- State values must be JSON-serializable (no functions, no circular refs)
- Key naming convention enforced: `scope:key` (e.g., `user:preferred_model`)
- State changes are atomic per scope — no partial updates
- Backward compatible: existing `config.get()/set()` continues to work, internally backed by app scope

**Estimated test count:** ~35 new tests

---

### Sprint 58: Evaluation Framework

**Goal:** Build a `pistachio eval` command that tests agent behavior against defined scenarios, scoring tool usage and response quality.

**ADK inspiration:** `.test.json` files, eval criteria, tool trajectory matching, user simulation.

#### Deliverables

| # | Task | Files |
|---|---|---|
| 1 | Define eval test format (`.eval.json`): `{ name, description, turns: [{ user_input, expected_tools?, expected_tool_args?, expected_response?, criteria? }] }` | `src/eval/types.ts` (new) |
| 2 | Implement `EvalRunner` — loads eval files, executes turns against the agent (using mock or real LLM), collects events | `src/eval/runner.ts` (new) |
| 3 | Implement scoring criteria: `tool_trajectory` (exact/in-order/any-order match of tool names), `tool_args_match` (JSON deep equality of tool arguments), `response_contains` (substring check), `response_similarity` (simple token overlap score) | `src/eval/criteria.ts` (new) |
| 4 | Implement `pistachio eval <path>` CLI command — runs eval files, outputs results as a formatted table (pass/fail per turn, scores, timing) | `src/cli.ts` (modify), `src/eval/cli.ts` (new) |
| 5 | Implement LLM-judged scoring (optional): uses a secondary LLM call to evaluate response quality against a rubric. Configurable model (defaults to cheap/fast model) | `src/eval/llm-judge.ts` (new) |
| 6 | Integrate with Vitest: `expect(evalResult).toPassEval()` custom matcher for CI pipelines | `src/eval/vitest-matcher.ts` (new) |
| 7 | Create example eval files for existing tools: file operations, search, shell commands, multi-step tasks | `.agent/evals/` (new directory) |
| 8 | Event-based eval: leverage EventStore to capture full event trace per eval run. Diff event traces between runs for regression detection | Integration with Sprint 54 |
| 9 | Tests: EvalRunner execution, scoring criteria accuracy, CLI output formatting | New test files |

**Design constraints:**
- Eval runs use the real agent pipeline (not mocked) by default, with a `--mock` flag for fast unit-test-style runs
- Scoring is pluggable — custom criteria can be registered
- LLM-judged scoring is opt-in (requires API key, costs tokens)
- Eval results stored in SQLite for historical comparison

**Estimated test count:** ~30 new tests

---

### Sprint 59: Artifact Management

**Goal:** Introduce versioned artifact tracking for binary data produced or consumed during agent sessions.

**ADK inspiration:** `ArtifactService` with versioning, scoping, and storage backends.

#### Deliverables

| # | Task | Files |
|---|---|---|
| 1 | Define `Artifact` type: `{ id, name, mime_type, version, session_id, scope, created_at, size_bytes, storage_path }` | `src/types/artifacts.ts` (new) |
| 2 | Implement `ArtifactStore` — SQLite-backed metadata store with file-system storage for data. Directory: `~/.config/pistachio/artifacts/` | `src/core/artifact-store.ts` (new) |
| 3 | Implement artifact operations: `save(name, data, mimeType)`, `load(name, version?)`, `list(sessionId?)`, `versions(name)` | Same as above |
| 4 | Integrate with SnapshotManager: snapshots of written files are automatically tracked as artifacts. Undo/redo operates on artifact versions | `src/snapshots/snapshot-manager.ts` (modify) |
| 5 | Add artifact-aware tools: `write_file` produces an artifact event, `read_file` can load from artifact store | Tool modifications |
| 6 | Event integration: artifact operations emit `ArtifactCreated`, `ArtifactAccessed` events | EventBus integration |
| 7 | Tests: CRUD, versioning, scope isolation, SnapshotManager integration | New test files |

**Design constraints:**
- Artifacts are immutable per version — new version created on update
- Storage cleanup: artifacts older than configurable retention (default 30 days) auto-purged
- Max artifact size: 10MB (code agent doesn't need large binary support)
- Backward compatible: existing SnapshotManager behavior unchanged

**Estimated test count:** ~20 new tests

---

### Sprint 60: A2A Protocol Support (Future)

**Goal:** Implement Agent-to-Agent protocol support so Pistachio can communicate with ADK agents and other A2A-compatible frameworks.

**ADK inspiration:** `A2AServer`, `RemoteA2aAgent`.

#### Deliverables

| # | Task | Files |
|---|---|---|
| 1 | Implement A2A server endpoint on PistachioServer — exposes agent capabilities and accepts A2A requests | `src/server/a2a.ts` (new) |
| 2 | Implement `RemoteAgent` tool — consumes external A2A agents as tools. Handles capability negotiation and protocol handshake | `src/tools/remote-agent.ts` (new) |
| 3 | Agent card publishing: expose agent name, description, capabilities, supported tools via A2A agent card endpoint | `src/server/a2a.ts` |
| 4 | Add A2A configuration to config store: registered remote agents, trust policies, timeout settings | `src/core/config.ts` (modify) |
| 5 | Event integration: A2A interactions emit events for observability | EventBus integration |
| 6 | Tests: A2A server endpoint, RemoteAgent tool, protocol compliance | New test files |

**Design constraints:**
- A2A is opt-in — disabled by default, enabled via config
- Trust policies: only communicate with explicitly registered agents
- Timeout and retry for remote agent calls
- Falls back gracefully if remote agent is unavailable

**Estimated test count:** ~20 new tests

---

## 10. Risk Assessment

### High Risk

| Risk | Mitigation |
|---|---|
| Event system adds latency | Async observers, synchronous emit only for critical-path events. Benchmark before/after |
| Multi-agent shared state race conditions | State isolation for parallel agents with merge-on-complete. Warn on conflicts |
| Evaluation framework false confidence | LLM behavior is non-deterministic. Use fuzzy matching, multiple runs, statistical thresholds |
| Sprint scope creep | Each sprint has clear deliverables table. Defer anything not in the table |

### Medium Risk

| Risk | Mitigation |
|---|---|
| SQLite schema migrations for events/state/artifacts | Use `better-sqlite3` migration pattern (version column in meta table). Test rollback |
| Agent registry complexity | Start simple (4 built-in profiles as agents). Custom agents in later iteration |
| Backward compatibility breaks | Every sprint explicitly lists backward-compat constraints. Existing tests must continue passing |

### Low Risk

| Risk | Mitigation |
|---|---|
| A2A protocol changes | Sprint 60 is explicitly deferred. Track spec evolution before implementing |
| ADK TS catches up and becomes viable | Strategy C is non-exclusive. If ADK TS matures, reconsider Strategy B in future |

---

## 11. Decision Log

| # | Decision | Reasoning |
|---|---|---|
| D1 | Reject full ADK migration (Strategy A) | ADK TS v0.3.0 is immature. Would lose Pistachio's safety layer, CLI UX, provider optimizations, token management. 6-12 month rewrite with high regression risk |
| D2 | Reject dual-runtime (Strategy B) | Maintenance burden of two code paths outweighs benefits. Feature disparity would confuse users |
| D3 | Adopt concept migration (Strategy C) | Cherry-picks ADK's best ideas without dependency risk. Incremental, sprint-by-sprint. Preserves all existing strengths |
| D4 | Defer A2A (Strategy D) | Valuable for multi-agent ecosystems but no immediate need for a CLI code agent. Track spec, implement when ecosystem matures |
| D5 | Event system first (Sprint 54) | Foundation for everything else. Orchestration, state, and evaluation all depend on events |
| D6 | Use ULID for event IDs | Sortable, unique, no coordination needed. Better than UUIDv4 for time-series data |
| D7 | Promise.all for parallel agents | Agents are I/O-bound (LLM calls, file ops). Worker threads add complexity without throughput benefit |
| D8 | State scoping uses key prefix convention | Simple, no schema change needed. `user:name` is readable and greppable. Consistent with ADK's approach |
| D9 | Eval framework uses real agent by default | Mock-based tests miss integration issues. Real agent tests are slower but catch more bugs. `--mock` flag for CI speed |

---

## Appendix: ADK TypeScript SDK Maturity Assessment

| Feature | Python SDK | TypeScript SDK (v0.1.5) | Gap |
|---|---|---|---|
| LlmAgent | Full | Full | None |
| SequentialAgent | Full | Full | None |
| ParallelAgent | Full | Full | None |
| LoopAgent | Full | Full | None |
| CustomAgent | Full | Full | None |
| FunctionTool | Full | Full (Zod schemas) | None |
| MCPToolset | Full | Partial | SSE transport gaps |
| ToolContext | Full | Full | None |
| SessionService | 3 backends | InMemory only | **Major gap** |
| MemoryService | 2 backends | InMemory only | **Major gap** |
| ArtifactService | 2 backends | InMemory only | **Major gap** |
| Evaluation | Full (CLI + Web) | Not available | **Critical gap** |
| A2A Protocol | Full | Partial | Server only |
| Bidi Streaming | Full | Not available | **Major gap** |
| Deployment (adk deploy) | Full | Not available | **Critical gap** |
| Plugins | Full | Partial | Missing built-ins |

**Conclusion:** The TypeScript SDK is significantly behind Python. This reinforces the decision to adopt concepts rather than the SDK itself.
