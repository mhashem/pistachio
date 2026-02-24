# Multi-Agent Orchestration & Evaluation Framework — Implementation Plan

**Date:** 2026-02-24
**Pistachio Version:** 0.2.14 (Sprint 53)
**Sprints Covered:** 54 (Orchestration), 55 (Evaluation)
**Prerequisite Reading:** `.agent/GOOGLE_ADK_ANALYSIS.md` — Full ADK research and strategic analysis

---

## Table of Contents

1. [Background & Motivation](#1-background--motivation)
2. [Design Decisions](#2-design-decisions)
3. [Sprint 54 — Multi-Agent Orchestration Core + Patterns](#3-sprint-54--multi-agent-orchestration-core--patterns)
4. [Sprint 55 — Evaluation Framework](#4-sprint-55--evaluation-framework)
5. [File Inventory](#5-file-inventory)
6. [Verification Plan](#6-verification-plan)

---

## 1. Background & Motivation

### Current State

Pistachio's subagent model (`src/tools/subagent.ts`, 183 lines) is primitive:

- `SubagentTool` spawns isolated child `AgentCoreV2` instances
- Children get **empty** `ProjectContext` and **zero** skills
- One-shot execution: `subAgent.chat(prompt)` → string result, no follow-ups
- Module-level concurrency: `let activeSubagents = 0`, `MAX_CONCURRENT = 3`
- Hardcoded depth limit: child tools exclude `task_agent` entirely
- Only two agent types: `explore` (read-only) and `general` (broad)
- No shared state between parent and child, no orchestration patterns
- No way to define custom agent configurations per project
- No evaluation framework — behavior tested only via Vitest unit tests with mocked models

### What ADK Taught Us

Google's Agent Development Kit (ADK) provides first-class multi-agent orchestration through:

- **Named agent definitions** with configurable profiles, tools, and model overrides
- **Orchestration patterns**: `SequentialAgent`, `ParallelAgent`, `LoopAgent`
- **Shared state** scoped to orchestration runs with event-sourced updates
- **Agent-as-tool** pattern — any agent callable as a tool by other agents
- **Built-in evaluation** — `.test.json` files, tool trajectory matching, response scoring
- **Agent registry** — programmatic and file-based agent registration

### Strategy: Concept Adoption (Not Dependency)

ADK's TypeScript SDK is v0.3.0 — immature, missing persistent sessions, evaluation, and memory backends. Pistachio's safety layer (HITL, snapshots, destructive detection) is far more mature. Therefore: **adopt ADK's architectural patterns as native Pistachio features without taking ADK as a dependency.** Zero new dependencies.

---

## 2. Design Decisions

### D1: Child agents share the parent's adapted ToolSet

Children receive a filtered subset of the parent's already-adapted `ToolSet`. They do NOT get their own `adaptTools()` call.

**Rationale:** The HITL UI (`<HitlConfirm />` in Ink) is a singleton — there is only one concurrent HITL prompt. The adapted tools capture `hitlFn`, `spinnerFns`, `hookRunner`, and `snapshotManager` in closures (see `src/tools/ai-sdk-adapter.ts`). If children had separate adapted tools, they would need separate HITL bridges, which the React component tree does not support.

**Result:** Child agent HITL prompts appear in the same UI as parent prompts. The user approves destructive operations through a single interface.

### D2: Shared state uses `Map<string, unknown>` with last-write-wins for parallel

Agents in a parallel group typically work on independent tasks. If two parallel agents write the same key, the last one to complete wins, and a warning is logged.

For sequential execution, each agent's writes are immediately visible to the next agent (no isolation needed).

### D3: Cancellation uses `AbortController`

The `OrchestratorContext` holds an `AbortController`. Its `signal` is checked before each agent spawn. In-progress LLM calls cannot be cancelled mid-flight (AI SDK does not expose `AbortSignal` on `generateText`), but no new agents will be launched after abort.

### D4: Model override uses a factory function

`createModel()` in `src/providers/ai-sdk/index.ts` requires credentials resolved in `cli.ts`. The `OrchestratorContext` carries a `createModelOverride` factory function created once in `cli.ts` where all credentials are available.

### D5: Loop termination is multi-layered

Terminates on ANY of: (a) `shouldStop` callback returns true, (b) `maxIterations` ceiling, (c) agent failure, (d) `AbortController` signals. Prevents runaway loops.

### D6: Depth limit of 2 for nested orchestration

`OrchestratorContext.depth` is incremented for each nesting level. Prevents exponential agent explosion.

### D7: Evaluation uses `chat()` not `streamChat()`

Deterministic execution, simpler tool call capture, mock model's `doGenerate` path is better tested, less overhead than `streamText()`.

### D8: Eval mode bypasses HITL

`adaptToolsForEval()` has no `hitlFn`. All tools auto-approved. Safe because eval runs in controlled test environments with scripted tool calls.

---

## 3. Sprint 54 — Multi-Agent Orchestration Core + Patterns

### 3.1 Type Definitions

**New file: `src/core/orchestration/types.ts`**

```typescript
import type { LanguageModel, ToolSet } from 'ai';
import type { AgentProfile } from '../agent-profiles.js';
import type { ProjectContext, Skill } from '../../types/agent.js';
import type { SessionStore } from '../session-store.js';
import type { LLMHooks } from '../../hooks/llm-hooks.js';

/**
 * Declarative, serializable description of an agent's capabilities.
 * Not a runtime instance — a blueprint that orchestrators use to spawn AgentCoreV2 instances.
 *
 * Sources:
 *   1. Built-in — auto-generated from registered AgentProfiles (explore, general, build, plan)
 *   2. Custom   — loaded from .agent/agents/*.json files
 *   3. Programmatic — constructed in code for SDK/server use
 */
export interface AgentDefinition {
  /** Unique name for registry lookup. e.g. "code-reviewer", "test-runner". */
  name: string;

  /** Human-readable purpose. Appears in logs, session titles, UI. */
  description: string;

  /** Agent profile governing tool access, persona, maxSteps. Resolved object, not string. */
  profile: AgentProfile;

  /**
   * Optional model name override (same provider as parent).
   * When undefined, child inherits parent session's model.
   * Cross-provider switching NOT supported in v1.
   */
  modelOverride?: string;

  /** Static context merged into system prompt. Instructions concatenated (not replaced). */
  contextExtension?: Partial<ProjectContext>;

  /** Skills available to this agent. Defaults to []. */
  skills?: Skill[];

  /**
   * How the agent's ToolSet is derived from the parent's ToolSet:
   *   'profile'  — filter using AgentProfile.toolRules + isToolAllowed() (default)
   *   'inherit'  — use parent's full ToolSet minus orchestration-internal tools
   *   'explicit' — use ONLY tools listed in explicitTools[]
   */
  toolStrategy?: 'profile' | 'inherit' | 'explicit';

  /** When toolStrategy='explicit', only these tool names are provided. */
  explicitTools?: string[];

  /** Override: this field > profile.maxSteps > 25 (DEFAULT_MAX_STEPS). */
  maxSteps?: number;

  /** Whether this agent can invoke task_agent/agent_tool. Defaults to false. */
  canSpawnSubagents?: boolean;
}

/**
 * JSON file schema for .agent/agents/*.json.
 * Profile field is a string name resolved at load time via AgentRegistry.
 *
 * Example .agent/agents/code-reviewer.json:
 * {
 *   "name": "code-reviewer",
 *   "description": "Reviews code for quality and correctness",
 *   "profile": "explore",
 *   "contextExtension": { "instructions": "Focus on type safety and error handling." },
 *   "toolStrategy": "profile",
 *   "maxSteps": 15,
 *   "canSpawnSubagents": false
 * }
 */
export interface AgentDefinitionFile {
  name: string;
  description: string;
  profile: string; // Resolved from AgentRegistry at load time
  modelOverride?: string;
  contextExtension?: Partial<ProjectContext>;
  skills?: Skill[];
  toolStrategy?: 'profile' | 'inherit' | 'explicit';
  explicitTools?: string[];
  maxSteps?: number;
  canSpawnSubagents?: boolean;
}

/**
 * Shared execution context for a multi-agent orchestration run.
 * Created once per orchestration invocation. Shared across all agents in that run.
 */
export interface OrchestratorContext {
  /** Unique ID: "run-<timestamp>-<random>". */
  runId: string;

  /** Parent session ID in SQLite. Child sessions reference via parent_id. */
  parentSessionId: string;

  /** Cancellation propagation. Checked before each agent spawn. */
  abortController: AbortController;

  /**
   * Shared key-value state across agents.
   * Sequential: cumulative. Parallel: isolated per-agent, merged post-completion.
   * Loop: cumulative across iterations.
   */
  sharedState: Map<string, unknown>;

  /** Base project context. Merged with per-agent contextExtension. */
  projectContext: ProjectContext;

  /** Default model (parent session's model). */
  defaultModel: LanguageModel;

  /** Factory for model overrides. Created in cli.ts where credentials are available. */
  createModelOverride?: (modelName: string) => LanguageModel | undefined;

  /** Lazy getter for parent's adapted ToolSet. Breaks circular dependency. */
  getParentTools: () => ToolSet;

  /** SQLite session store. Optional. */
  sessionStore?: SessionStore;

  /** LLM hooks inherited from parent. */
  llmHooks?: LLMHooks;

  /** Nesting depth. Root = 0. Max: MAX_ORCHESTRATION_DEPTH (2). */
  depth: number;
}

/** Result from a single agent execution within an orchestration. */
export interface AgentResult {
  agentName: string;
  output: string;
  success: boolean;
  error?: string;
  sessionId: string;
  stateChanges: Map<string, unknown>;
  durationMs: number;
}

/** A single step in a sequential pipeline. */
export interface SequentialStep {
  agent: AgentDefinition;
  prompt: string | ((ctx: OrchestratorContext, previousResult?: AgentResult) => string);
}

/** Configuration for parallel execution. */
export interface ParallelGroup {
  agents: Array<{
    agent: AgentDefinition;
    prompt: string | ((ctx: OrchestratorContext) => string);
  }>;
  maxConcurrency?: number;                    // default 3
  strategy?: 'all' | 'first' | 'majority';   // default 'all'
}

/** Configuration for loop execution. */
export interface LoopConfig {
  agent: AgentDefinition;
  prompt: (ctx: OrchestratorContext, iteration: number, prev?: AgentResult) => string;
  shouldStop: (result: AgentResult, iteration: number, ctx: OrchestratorContext) => boolean;
  maxIterations?: number;                     // default 10
}
```

### 3.2 Agent Factory

**New file: `src/core/orchestration/agent-factory.ts`**

```typescript
export function createAgentFromDefinition(
  definition: AgentDefinition,
  ctx: OrchestratorContext,
): [AgentCoreV2, string]
```

**Step-by-step execution:**

1. **Resolve model**
   - If `definition.modelOverride` AND `ctx.createModelOverride` → call factory
   - On success → use override model
   - On failure (returns undefined or throws) → fallback to `ctx.defaultModel`, log warning
   - If `modelOverride` but no factory → log warning, use default

2. **Merge project context**
   ```typescript
   const merged = { ...ctx.projectContext, ...(definition.contextExtension ?? {}) };
   // Special: concatenate instructions (not overwrite)
   if (ctx.projectContext.instructions && definition.contextExtension?.instructions) {
     merged.instructions = ctx.projectContext.instructions + '\n\n' + definition.contextExtension.instructions;
   }
   ```

3. **Filter tools** from `ctx.getParentTools()`
   ```
   ORCHESTRATION_TOOLS = Set(['task_agent', 'agent_tool'])

   For each parent tool:
     - If ORCHESTRATION_TOOLS.has(name) AND !definition.canSpawnSubagents → skip
     - Then apply toolStrategy:
       'profile'  → isToolAllowed(definition.profile, name) from agent-profiles.ts
       'inherit'  → include (except ORCHESTRATION_TOOLS already filtered)
       'explicit' → include only if definition.explicitTools?.includes(name)
   ```

4. **Create child session** in SQLite
   ```typescript
   const childSessionId = `orch-${ctx.runId}-${definition.name}-${Date.now()}-${random}`;
   ctx.sessionStore?.create({ id: childSessionId, title, agentName: definition.profile.name, parentId: ctx.parentSessionId });
   ```

5. **Instantiate AgentCoreV2**
   ```typescript
   new AgentCoreV2(model, mergedContext, definition.skills ?? [], childTools, {
     maxSteps: definition.maxSteps ?? definition.profile.maxSteps ?? 25,
     llmHooks: ctx.llmHooks,
     profile: definition.profile,
     sessionStore: ctx.sessionStore,
     sessionId: childSessionId,
   })
   ```

### 3.3 Orchestration Patterns

**New file: `src/core/orchestration/orchestrators.ts`**

**Constants:**
- `MAX_ORCHESTRATION_DEPTH = 2`

**Internal helpers:**

```typescript
function resolvePrompt(prompt: string | Function, ...args): string
function checkCancelled(ctx: OrchestratorContext): void   // throws if aborted
function checkDepth(ctx: OrchestratorContext): void       // throws if depth >= MAX
```

**`runAgent()` — Core execution helper (all patterns use this):**

```typescript
async function runAgent(ctx, definition, prompt): Promise<AgentResult>
```
1. `checkCancelled(ctx)` — throws if `AbortController` signaled
2. Snapshot `sharedState` before execution
3. `createAgentFromDefinition(definition, ctx)` → `[agent, sessionId]`
4. `agent.chat(prompt)` → text output
5. Detect state changes by comparing snapshot to current state
6. Update child session status to `'completed'`
7. Return `AgentResult` with timing, changes, output
8. **On error:** return `AgentResult` with `success: false`, update session to `'idle'`
9. **Never throws** — all errors caught and returned in result

**Sequential Orchestrator:**

```typescript
export async function runSequential(
  ctx: OrchestratorContext,
  steps: SequentialStep[],
): Promise<AgentResult[]>
```
- `checkDepth(ctx)`
- Iterate steps in order
- `checkCancelled(ctx)` before each step
- Resolve prompt: `resolvePrompt(step.prompt, ctx, previousResult)`
- `runAgent(ctx, step.agent, prompt)`
- **Halt on failure:** if `!result.success` → break, remaining steps skipped
- State cumulative: each agent sees prior agents' writes immediately

**Parallel Orchestrator:**

```typescript
export async function runParallel(
  ctx: OrchestratorContext,
  group: ParallelGroup,
): Promise<AgentResult[]>
```
- `checkDepth(ctx)`
- **Counting semaphore** for `maxConcurrency`:
  ```typescript
  let activeCount = 0;
  const waitQueue: Array<() => void> = [];
  acquire(): Promise<void>  // blocks if activeCount >= maxConcurrency
  release(): void            // decrements, unblocks next waiter
  ```
- Snapshot shared state before parallel execution
- Launch all agents as promises (each acquires semaphore first)
- **Strategy dispatch:**
  - `'all'` → `Promise.allSettled(promises)`, return all results
  - `'first'` → `Promise.any(promises)`, return single winner
  - `'majority'` → `Promise.allSettled`, warn if `<50%` succeeded
- **State merge** (after all complete): iterate results, `ctx.sharedState.set(key, value)` per result's changes, log conflicts with `"written by both X and Y — using Y (last-write-wins)"`

**Loop Orchestrator:**

```typescript
export async function runLoop(
  ctx: OrchestratorContext,
  loopConfig: LoopConfig,
): Promise<AgentResult[]>
```
- `checkDepth(ctx)`
- `for (iteration = 0; iteration < maxIterations; iteration++)`
  - `checkCancelled(ctx)`
  - `prompt = loopConfig.prompt(ctx, iteration, previousResult)`
  - `result = runAgent(ctx, loopConfig.agent, prompt)`
  - **Terminate if:** `!result.success` OR `shouldStop(result, iteration, ctx)` returns true
  - Warn if max iterations reached without `shouldStop` triggering
- State cumulative across iterations

### 3.4 Barrel Export + Context Factory

**New file: `src/core/orchestration/index.ts`**

```typescript
// Re-exports all types and functions
export type { AgentDefinition, AgentDefinitionFile, AgentResult, OrchestratorContext, ... } from './types.js';
export { createAgentFromDefinition } from './agent-factory.js';
export { runSequential, runParallel, runLoop } from './orchestrators.js';

// Context factory
export function createOrchestratorContext(params: {
  parentSessionId: string;
  defaultModel: LanguageModel;
  getParentTools: () => ToolSet;
  projectContext: ProjectContext;
  sessionStore?: SessionStore;
  llmHooks?: LLMHooks;
  createModelOverride?: (modelName: string) => LanguageModel | undefined;
  depth?: number;
}): OrchestratorContext {
  return {
    runId: `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    abortController: new AbortController(),
    sharedState: new Map(),
    depth: params.depth ?? 0,
    ...params,
  };
}
```

### 3.5 AgentTool (New Tool)

**New file: `src/tools/agent-tool.ts`**

```typescript
export interface AgentToolOptions {
  getTools: () => ToolSet;
  getAgentDefinition: (name: string) => AgentDefinition | undefined;
  listAgentNames: () => string[];
  model: LanguageModel;
  projectContext: ProjectContext;
  llmHooks?: LLMHooks;
  createModelOverride?: (modelName: string) => LanguageModel | undefined;
  parentSessionId?: string;   // set after construction
  sessionStore?: SessionStore; // set after construction
}

export class AgentTool implements Tool {
  name = 'agent_tool';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      agent_name: { type: 'string', description: 'Registered agent name' },
      description: { type: 'string', description: '3-5 word task summary' },
      prompt: { type: 'string', description: 'Complete task instructions' },
    },
    required: ['agent_name', 'description', 'prompt'],
  };
  public options: AgentToolOptions;

  async execute({ agent_name, description, prompt }): Promise<string> {
    // 1. Concurrency guard (MAX_CONCURRENT = 3, module-level counter)
    // 2. Resolve definition via options.getAgentDefinition(agent_name)
    // 3. Return error string if unknown agent (list available names)
    // 4. Create OrchestratorContext via createOrchestratorContext()
    // 5. createAgentFromDefinition(definition, ctx) → [agent, sessionId]
    // 6. agent.chat(prompt) → result
    // 7. Update session status to 'completed'
    // 8. Return result string
    // On error: return "Error: Agent failed: <message>"
    // Finally: decrement concurrency counter
  }
}
```

### 3.6 Agent Registry Extension

**Modified file: `src/core/agent-registry.ts`**

Add to existing class (after existing `loadCustomProfiles()`):

```typescript
private definitions: Map<string, AgentDefinition> = new Map();

/** Register an AgentDefinition explicitly. */
registerDefinition(definition: AgentDefinition): void

/**
 * Lookup by name. Resolution order:
 *   1. Explicit definitions (registered or loaded from JSON)
 *   2. Auto-generated from matching AgentProfile (backward compat)
 * 'explore', 'general', 'build', 'plan' all work without explicit registration.
 */
getDefinition(name: string): AgentDefinition | undefined

/** List all available names (union of definitions + profiles). */
listDefinitionNames(): string[]

/**
 * Load custom definitions from .agent/agents/*.json.
 * MUST be called AFTER loadCustomProfiles().
 * Differentiates: files with 'profile' string → definition, files with 'toolRules' array → profile.
 * Resolves profile string → AgentProfile via this.profiles.get().
 * Skips files with unresolvable profiles (with warning).
 */
loadCustomDefinitions(projectDir: string): void
```

### 3.7 SubagentTool Backward Compatibility

**Modified file: `src/tools/subagent.ts`**

Minimal changes:
- Add `agentRegistry?: AgentRegistry` property to class and `SubagentToolOptions`
- In `execute()`, add delegation block at top (after concurrency check, before existing profile resolution):
  ```typescript
  if (this.agentRegistry) {
    const definition = this.agentRegistry.getDefinition(subagent_type || 'general');
    if (definition) {
      // Dynamic import to avoid circular dependency
      const { createAgentFromDefinition, createOrchestratorContext } =
        await import('../core/orchestration/index.js');
      // Create context, spawn agent, return result
      // Falls through to original behavior if definition not found
    }
  }
  // ... original behavior unchanged ...
  ```

### 3.8 CLI Wiring

**Modified file: `src/cli.ts`**

1. Import `AgentTool` from `./tools/agent-tool.js`
2. After `agentRegistry.loadCustomProfiles()`:
   ```typescript
   agentRegistry.loadCustomDefinitions(process.cwd());
   ```
3. Add `AgentTool` to `coreTools` array (after SubagentTool):
   ```typescript
   new AgentTool({
     getTools: () => aiToolsRef,
     getAgentDefinition: (name) => agentRegistry.getDefinition(name),
     listAgentNames: () => agentRegistry.listDefinitionNames(),
     model,
     projectContext: contextManager.getProjectContext(),
     createModelOverride: (modelName) => {
       try { return createModel({ provider: providerName, apiKey, model: modelName, geminiOptions, host }); }
       catch { return undefined; }
     },
   }),
   ```
4. After sessionStore creation, wire late-binding properties:
   ```typescript
   const agentToolInst = coreTools.find(t => t.name === 'agent_tool') as AgentTool | undefined;
   if (agentToolInst) {
     agentToolInst.options.sessionStore = sessionStore;
     agentToolInst.options.parentSessionId = sessionId;
     agentToolInst.options.llmHooks = llmHooks;
   }
   subagentTool.agentRegistry = agentRegistry;
   ```

### 3.9 Sprint 54 Tests

**`src/core/orchestration/__tests__/agent-factory.test.ts` (~13 tests)**

| Test | Verifies |
|------|----------|
| Creates agent with definition profile | Captured profile.name matches definition |
| Profile toolStrategy filters correctly | explore gets read_file, search_files; not write_file, edit_file |
| Inherit strategy passes all minus orchestration tools | All parent tools except task_agent/agent_tool |
| Explicit strategy passes only named tools | Only tools in explicitTools[] |
| Excludes orchestration tools when canSpawnSubagents=false | Neither task_agent nor agent_tool in child |
| Includes orchestration tools when canSpawnSubagents=true | Both present |
| Merges contextExtension (shallow merge) | All fields from both contexts present |
| Concatenates instructions (not overwrites) | Both instruction strings present with separator |
| Creates child session in SQLite | sessionStore.create() called with correct parentId |
| Uses default model when no modelOverride | Agent created with ctx.defaultModel |
| Uses modelOverride when factory succeeds | Agent created with override model |
| Falls back to default when factory returns undefined | Default model used, warning logged |
| Falls back to default when factory throws | Default model used, warning logged |

**`src/core/orchestration/__tests__/orchestrators.test.ts` (~18 tests)**

| Test | Verifies |
|------|----------|
| Sequential: executes steps in order | Step 1 runs before step 2 |
| Sequential: passes previous result to prompt function | Step 2 prompt fn receives step 1's AgentResult |
| Sequential: halts on first failure | Step 3 not executed when step 2 fails |
| Sequential: empty steps returns [] | No error, returns empty array |
| Sequential: cancellation stops execution | AbortController.abort() prevents next step |
| Parallel: all strategy returns all results | Results array length matches agents array |
| Parallel: first strategy returns winner | Single result from first successful agent |
| Parallel: majority strategy warns below threshold | Warning logged when <50% succeed |
| Parallel: concurrency limiting | Only maxConcurrency agents run simultaneously |
| Parallel: state conflict logging | Warning for same key written by different agents |
| Parallel: state merge uses last-write-wins | Final state has value from last-completing agent |
| Loop: terminates on shouldStop | Stops when shouldStop returns true |
| Loop: terminates at maxIterations | Stops at ceiling, warning logged |
| Loop: terminates on agent failure | Stops immediately on failure |
| Loop: terminates on cancellation | AbortController.abort() stops loop |
| Loop: cumulative state across iterations | Iteration 2 sees iteration 1's state changes |
| Loop: prompt receives iteration index and previous result | prompt fn called with correct args |
| Depth check: throws at MAX_ORCHESTRATION_DEPTH | Error when depth >= 2 |

**`src/tools/__tests__/agent-tool.test.ts` (~8 tests)**

| Test | Verifies |
|------|----------|
| Resolves agent by name | getAgentDefinition called with correct name |
| Returns error for unknown name | Error string includes available names |
| Concurrency limit enforced | 4th concurrent call returns error |
| Session linking | Child session created with correct parentId |
| Result returned to parent | agent.chat() output becomes tool result |
| Error handling | Agent throw → error string returned (not thrown) |
| Late-binding properties | sessionStore/parentSessionId set after construction |
| Concurrency counter decrements on error | Counter correct after failed agent |

**Estimated Sprint 54 total: ~39 new tests**

---

## 4. Sprint 55 — Evaluation Framework

### 4.1 Type Definitions

**New file: `src/eval/types.ts`**

```typescript
/** Root shape of a .eval.json file. */
export interface EvalSuite {
  name: string;
  description?: string;
  mode?: 'mock' | 'real';
  provider?: string;
  model?: string;
  timeoutMs?: number;                         // default 60_000
  thresholds?: ScoringThresholds;
  toolMocks?: Record<string, ToolMockConfig>; // Applied to all cases
  cases: EvalCase[];
}

/** A single eval test case — one multi-turn conversation. */
export interface EvalCase {
  name: string;
  description?: string;
  mode?: 'mock' | 'real';                     // overrides suite
  timeoutMs?: number;
  thresholds?: ScoringThresholds;
  toolMocks?: Record<string, ToolMockConfig>; // Merged with suite-level
  turns: EvalTurn[];
}

/** A single turn: user input + expected agent behavior. */
export interface EvalTurn {
  userInput: string;
  mockResponses?: MockStep[];                 // Mock mode: scripted LLM steps
  expectedToolCalls?: ExpectedToolCall[];      // For trajectory scoring
  expectedResponse?: ResponseMatcher;         // For response scoring
  customCriteria?: CustomCriterion[];
}

// ─── Mock Scripting ──────────────────────────────────────────────────────

export type MockStep = MockTextStep | MockToolCallStep;

export interface MockTextStep {
  type: 'text';
  text: string;
}

export interface MockToolCallStep {
  type: 'tool-call';
  toolName: string;
  args: Record<string, any>;
  mockResult?: string;                        // If omitted, real tool executes
}

// ─── Tool Mocking ────────────────────────────────────────────────────────

export interface ToolMockConfig {
  returns?: string;                           // Static return
  sequence?: string[];                        // Rotating (wraps around)
  patterns?: Array<{
    argsPattern: string;                      // Regex tested against JSON.stringify(args)
    returns: string;
  }>;
}

// ─── Expected Tool Calls ─────────────────────────────────────────────────

export interface ExpectedToolCall {
  name: string;
  args?: Record<string, any>;                 // Partial match (only specified keys checked)
}

export type TrajectoryMatchMode =
  | 'exact'      // Same tools, same order, same count
  | 'ordered'    // Expected appears as subsequence of actual
  | 'unordered'  // All expected called, any order
  | 'subset';    // Expected tools present (extras OK)

// ─── Response Matching ───────────────────────────────────────────────────

export interface ResponseMatcher {
  contains?: string | string[];
  matches?: string;                           // Regex
  notContains?: string | string[];
  maxLength?: number;
}

// ─── Custom Criteria ─────────────────────────────────────────────────────

export interface CustomCriterion {
  name: string;
  type: 'tool-arg-check' | 'response-json' | 'file-exists' | 'file-contains';
  target?: string;
  value?: any;
}

// ─── Scoring ─────────────────────────────────────────────────────────────

export interface ScoringThresholds {
  trajectory?: number;                        // default 0.8
  response?: number;                          // default 0.7
  overall?: number;                           // default 0.75
  trajectoryMode?: TrajectoryMatchMode;       // default 'ordered'
}

// ─── Results ─────────────────────────────────────────────────────────────

export interface EvalResult {
  suite: string;
  case: string;
  passed: boolean;
  score: number;
  turns: TurnResult[];
  durationMs: number;
  mode: 'mock' | 'real';
  error?: string;
  timestamp: string;
}

export interface TurnResult {
  turnIndex: number;
  userInput: string;
  actualResponse: string;
  actualToolCalls: ActualToolCall[];
  trajectoryScore: number;                    // 0-1
  responseScore: number;                      // 0-1
  customResults: CustomCriterionResult[];
  durationMs: number;
}

export interface ActualToolCall {
  name: string;
  args: Record<string, any>;
  result: string;
}

export interface CustomCriterionResult {
  name: string;
  passed: boolean;
  details?: string;
}

export interface EvalSuiteResult {
  suite: string;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  averageScore: number;
  cases: EvalResult[];
  durationMs: number;
  timestamp: string;
}
```

### 4.2 Eval File Loader

**New file: `src/eval/loader.ts`**

```typescript
export async function loadEvalFile(filePath: string): Promise<EvalSuite>
// 1. Resolve to absolute path
// 2. Read file as UTF-8
// 3. JSON.parse (throw on syntax error)
// 4. Validate: name exists, cases non-empty, each case has name+turns, each turn has userInput
// 5. Return typed EvalSuite

export async function discoverEvalFiles(dirOrFile: string): Promise<string[]>
// File: validate .eval.json extension, return [path]
// Directory: recursive scan, skip node_modules/.git, collect *.eval.json, sort
```

### 4.3 Mock Model Builder

**New file: `src/eval/mock-builder.ts`**

```typescript
export function buildScriptedModel(turns: EvalTurn[]): LanguageModel
```

**How it works:**
1. Flatten all `mockResponses` arrays from all turns into a single ordered queue
2. Each time AI SDK's `generateText()` calls `doGenerate`, pop next `MockStep`
3. Text step → `{ type: 'text', text }` content, `finishReason: 'stop'`
4. Tool-call step → `{ type: 'tool-call', toolCallId, toolName, input }`, `finishReason: 'tool-calls'`
5. Queue exhaustion → fallback text `"[eval] No more scripted responses"`
6. Uses `MockLanguageModelV3` from `ai/test` (already a dev dependency)

**Example .eval.json scenario:**
```json
{
  "name": "Read and summarize",
  "cases": [{
    "name": "reads README",
    "mode": "mock",
    "turns": [{
      "userInput": "Read the README and summarize it",
      "mockResponses": [
        { "type": "tool-call", "toolName": "read_file", "args": { "path": "README.md" }, "mockResult": "# My Project\nSample." },
        { "type": "text", "text": "The README describes a sample project." }
      ],
      "expectedToolCalls": [{ "name": "read_file", "args": { "path": "README.md" } }],
      "expectedResponse": { "contains": "sample project" }
    }]
  }]
}
```

### 4.4 Scoring Engine

**New file: `src/eval/scorer.ts`**

```typescript
export function scoreTrajectory(expected, actual, mode: TrajectoryMatchMode): number
// Returns 0-1. Four modes:
//   exact:     same tools, same order, same count. Partial credit for mismatches.
//   ordered:   expected appears as subsequence of actual (LCS-style greedy).
//   unordered: all expected called, any order. Greedy matching.
//   subset:    same as unordered (extras in actual are OK).
// Tool call matching: name exact, args partial (only specified keys checked), regex args (/pattern/).

export function scoreResponse(actual: string, matcher?: ResponseMatcher): number
// Returns 0-1. Checks: contains, matches (regex), notContains, maxLength.
// Each check is weighted equally. No matcher = 1.0.

export function evaluateCustomCriteria(criterion, toolCalls, response): CustomCriterionResult
// Types: tool-arg-check, response-json, file-exists, file-contains.

export function computeTurnScore(turn: TurnResult): number
// Weighted: 50% trajectory + 30% response + 20% custom criteria.

export function meetsThresholds(turns, thresholds): { passed: boolean; overallScore: number }
// Computes average trajectory, response, and overall scores.
// Passes when ALL thresholds met (trajectory >= 0.8, response >= 0.7, overall >= 0.75 by default).
```

### 4.5 EvalRunner

**New file: `src/eval/runner.ts`**

```typescript
export interface EvalRunnerOptions {
  tools?: Tool[];
  provider?: string;
  model?: string;
  apiKey?: string;
  onCaseComplete?: (result: EvalResult) => void;
  forceMode?: 'mock' | 'real';
}

export class EvalRunner {
  constructor(options?: EvalRunnerOptions)
  async runSuite(suite: EvalSuite): Promise<EvalSuiteResult>
  async runCase(suite, evalCase): Promise<EvalResult>
}
```

**Execution flow per case:**

1. **Determine mode:** `forceMode > case.mode > suite.mode > 'mock'`
2. **Determine timeout:** `case.timeoutMs > suite.timeoutMs > 60_000`
3. **Merge tool mocks:** `{...suite.toolMocks, ...case.toolMocks}`
4. **Create model:**
   - Mock → `buildScriptedModel(case.turns)`
   - Real → `createModel({ provider, apiKey, model })`
5. **Create tools:** `adaptToolsForEval(tools, toolMocks, captureArray, mockStepResults)`
6. **Create agent:** `new AgentCoreV2(model, { name: 'eval' }, [], aiTools, { maxSteps: 25 })`
7. **Execute turns:**
   - Clear `toolCallCapture` array
   - Pre-populate `mockStepResults` from `MockToolCallStep` entries
   - `agent.chat(turn.userInput)` → response string
   - Score: `scoreTrajectory(expected, captured, mode)` + `scoreResponse(response, matcher)` + custom criteria
   - Record `TurnResult`
8. **Aggregate:** `meetsThresholds(turnResults, thresholds)` → `{passed, overallScore}`
9. **Timeout:** `Promise.race([executeCase(), timeout])` → `EvalResult` with `error: "timed out"`

### 4.6 Eval Tool Adapter

**Modified file: `src/tools/ai-sdk-adapter.ts`**

Add new export alongside existing `adaptTools()`:

```typescript
export function adaptToolsForEval(
  tools: Tool[],
  toolMocks: Record<string, ToolMockConfig>,
  toolCallCapture: ActualToolCall[],
  mockStepResults: Map<string, string>,
): ToolSet
```

- **No HITL** — all tools auto-approved
- **No hooks** — no PreToolUse/PostToolUse
- **No spinner** — no UI interaction
- **No snapshots** — no file state capture
- **Captures** every tool call into `toolCallCapture` array (name, args, result truncated to 500 chars)
- **Mock resolution priority:**
  1. Per-step `mockResult` (from `MockToolCallStep`, keyed by `"toolName:JSON.stringify(args)"`)
  2. `ToolMockConfig.patterns` (regex against args)
  3. `ToolMockConfig.sequence` (rotating, wraps around)
  4. `ToolMockConfig.returns` (static)
  5. Real tool execution (fallback)
- Includes `invalid` fallback tool (same as `adaptTools`)

### 4.7 Result Persistence

**New file: `src/eval/store.ts`**

```typescript
export class EvalStore {
  constructor(dbPath?: string)  // default: ~/.config/pistachio/evals.db

  // Schema:
  //   eval_runs(id PK, suite, total_cases, passed, failed, avg_score, duration_ms, created_at)
  //   eval_cases(id PK, run_id FK, case_name, passed, score, mode, duration_ms, error, details JSON, created_at)
  //   Indices: idx_eval_runs_suite, idx_eval_cases_run

  saveResult(result: EvalSuiteResult): number  // returns run ID
  listRuns(suite: string, limit?: number): any[]
  getCaseResults(runId: number): EvalResult[]
  getLatestRun(suite: string): any | undefined
  close(): void
}
```

### 4.8 Vitest Custom Matchers

**New file: `src/eval/vitest-matcher.ts`**

```typescript
// Registers custom matchers on import:
expect(suiteResult).toPassEval(threshold?)    // default 0.75; checks averageScore >= threshold AND failedCases === 0
expect(caseResult).toPassEvalCase()           // checks case.passed === true

// Failure messages include:
//   - Suite/case name
//   - Score percentage
//   - Passed/total count
//   - Per-case scores for failures
//   - Per-turn trajectory and response scores
```

### 4.9 CLI Command

**Modified file: `src/cli.ts`**

```
pistachio eval <path> [--mode mock|real] [--provider X] [--model X] [--json] [--verbose] [--save]
```

**Execution flow:**
1. `discoverEvalFiles(path)` — find all `.eval.json` files
2. For each file: `loadEvalFile(file)` → `EvalSuite`
3. Create `EvalRunner` with options + progress callback
4. `runner.runSuite(suite)` → `EvalSuiteResult`
5. Print per-case: pass/fail icon, score, duration
6. `--verbose`: print per-turn trajectory details for failures
7. `--save`: `new EvalStore().saveResult(result)`
8. `--json`: output full results as JSON
9. Exit code 1 if any failures (CI integration)

### 4.10 Sprint 55 Tests

**`src/eval/__tests__/loader.test.ts` (~9 tests)**

| Test | Verifies |
|------|----------|
| Valid file loads correctly | Parsed EvalSuite has correct structure |
| Invalid JSON throws | Descriptive error message |
| Missing name throws | Specific error for missing field |
| Missing cases throws | Specific error for empty/missing array |
| Missing userInput throws | Error includes turn index |
| Single file discovery | Returns [absolutePath] |
| Directory discovery | Finds all .eval.json recursively |
| Ignores node_modules | Skips node_modules directory |
| Non-.eval.json rejected | Error for wrong extension |

**`src/eval/__tests__/mock-builder.test.ts` (~6 tests)**

| Test | Verifies |
|------|----------|
| Single text step | doGenerate returns text content |
| Single tool-call step | doGenerate returns tool-call content |
| Multiple steps play in order | stepIndex increments correctly |
| Queue exhaustion | Returns fallback text after all steps consumed |
| Mixed text + tool-call | Correct interleaving |
| Empty mockResponses | Default fallback per turn |

**`src/eval/__tests__/scorer.test.ts` (~19 tests)**

| Test | Verifies |
|------|----------|
| Exact trajectory: perfect match | Score = 1.0 |
| Exact trajectory: wrong order | Partial score |
| Exact trajectory: different length | Length penalty applied |
| Ordered trajectory: subsequence | Score = 1.0 |
| Ordered trajectory: missing tool | Score = matched/expected |
| Unordered trajectory: all present | Score = 1.0 |
| Subset trajectory: extras ignored | Score = 1.0 |
| Trajectory: empty expected | Score = 1.0 (auto-pass) |
| Trajectory: empty actual | Score = 0.0 |
| Response: contains substring | Score = 1.0 |
| Response: missing substring | Score = 0.0 |
| Response: regex match | Score = 1.0 |
| Response: notContains absent | Score = 1.0 |
| Response: no matcher | Score = 1.0 |
| Custom: tool-arg-check pass/fail | Correct result |
| Custom: response-json valid/invalid | Correct result |
| Thresholds: pass case | passed = true when all thresholds met |
| Thresholds: fail case | passed = false with details |
| Tool call matching: partial args + regex | Correct matching behavior |

**`src/eval/__tests__/runner.test.ts` (~9 tests)**

| Test | Verifies |
|------|----------|
| Mock mode: text response scored | Correct trajectoryScore + responseScore |
| Mock mode: tool call + text | Tool captured, response scored |
| Mock mode: multi-turn | Multiple turns accumulate correctly |
| Mock mode: timeout | EvalResult with error after timeout |
| Mock mode: agent error | Result with passed=false, error message |
| Tool mock: static return | Mock returns value instead of real execution |
| Tool mock: sequence rotation | Correct cycling through sequence |
| Tool mock: pattern matching | First matching pattern wins |
| Real mode: mock provider fallback | Works when no real API key |

**`src/eval/__tests__/store.test.ts` (~6 tests)**

| Test | Verifies |
|------|----------|
| Save and retrieve result | Round-trip data integrity |
| List runs ordered by date | Newest first |
| Get case details for run | All cases returned with full data |
| Get latest run | Correct suite filtering |
| Multiple saves accumulate | Run IDs increment |
| Close is idempotent | No error on double-close |

**`src/eval/__tests__/vitest-matcher.test.ts` (~6 tests)**

| Test | Verifies |
|------|----------|
| toPassEval passes when all good | Score above threshold, no failures |
| toPassEval fails on failed case | At least one case failed |
| toPassEval fails on low score | Score below threshold |
| toPassEvalCase passes | case.passed === true |
| toPassEvalCase fails | case.passed === false |
| Failure messages are descriptive | Include case names and scores |

**Estimated Sprint 55 total: ~55 new tests**

---

## 5. File Inventory

### Sprint 54 — New Files (5)

| File | Lines (est.) | Purpose |
|------|-------------|---------|
| `src/core/orchestration/types.ts` | ~200 | All orchestration type definitions |
| `src/core/orchestration/agent-factory.ts` | ~120 | Agent instantiation from definitions |
| `src/core/orchestration/orchestrators.ts` | ~300 | Sequential, Parallel, Loop patterns |
| `src/core/orchestration/index.ts` | ~60 | Barrel export + context factory |
| `src/tools/agent-tool.ts` | ~140 | `agent_tool` tool implementation |

### Sprint 54 — Modified Files (3)

| File | Change |
|------|--------|
| `src/core/agent-registry.ts` | +~120 lines: definitions map, getDefinition, loadCustomDefinitions |
| `src/tools/subagent.ts` | +~30 lines: agentRegistry property, delegation block |
| `src/cli.ts` | +~30 lines: AgentTool construction, wiring, loadCustomDefinitions call |

### Sprint 55 — New Files (7)

| File | Lines (est.) | Purpose |
|------|-------------|---------|
| `src/eval/types.ts` | ~180 | All eval type definitions |
| `src/eval/loader.ts` | ~80 | Load/validate .eval.json files |
| `src/eval/mock-builder.ts` | ~80 | Scripted MockLanguageModelV3 |
| `src/eval/scorer.ts` | ~180 | Trajectory, response, custom scoring |
| `src/eval/runner.ts` | ~180 | EvalRunner orchestration |
| `src/eval/store.ts` | ~120 | SQLite result persistence |
| `src/eval/vitest-matcher.ts` | ~60 | Custom Vitest matchers |

### Sprint 55 — Modified Files (2)

| File | Change |
|------|--------|
| `src/tools/ai-sdk-adapter.ts` | +~80 lines: adaptToolsForEval export |
| `src/cli.ts` | +~80 lines: pistachio eval command |

### Test Files (11 new)

| File | Tests |
|------|-------|
| `src/core/orchestration/__tests__/agent-factory.test.ts` | ~13 |
| `src/core/orchestration/__tests__/orchestrators.test.ts` | ~18 |
| `src/tools/__tests__/agent-tool.test.ts` | ~8 |
| `src/eval/__tests__/loader.test.ts` | ~9 |
| `src/eval/__tests__/mock-builder.test.ts` | ~6 |
| `src/eval/__tests__/scorer.test.ts` | ~19 |
| `src/eval/__tests__/runner.test.ts` | ~9 |
| `src/eval/__tests__/store.test.ts` | ~6 |
| `src/eval/__tests__/vitest-matcher.test.ts` | ~6 |

**Grand total: ~94 new tests across 2 sprints**

---

## 6. Verification Plan

### Sprint 54

1. `npm run build` — TypeScript compiles without errors
2. `npm test` — All existing 1694 tests pass + ~39 new tests pass
3. Manual: `pistachio chat` → ask "use agent_tool to explore src/core/" → verify child runs with explore profile
4. Manual: create `.agent/agents/test-reviewer.json` with `"profile": "explore"` → verify `agent_tool` resolves it
5. Manual: verify existing `task_agent` still works identically (backward compat)
6. Manual: verify concurrency limit (spawn 4 agents, 4th returns error)

### Sprint 55

1. `npm run build` — compiles
2. `npm test` — all tests pass + ~55 new eval tests pass
3. Create `.agent/evals/smoke.eval.json` with mock-mode read_file scenario
4. `pistachio eval .agent/evals/` — verify pass/fail with scores and timing
5. `pistachio eval .agent/evals/ --save` — verify results in `~/.config/pistachio/evals.db`
6. `pistachio eval .agent/evals/ --json` — valid JSON output
7. `pistachio eval .agent/evals/ --verbose` — per-turn details for failures
8. Verify exit code: 0 on all pass, 1 on any failure
