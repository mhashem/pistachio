# Design Patterns Analysis: OpenCode `llm.ts` vs Pistachio `cli.ts`

> A comparative study of the design patterns and architectural decisions that make OpenCode's LLM streaming layer production-grade — and what Pistachio needs to reach parity.

---

## Table of Contents

1. [Executive Summary](#executive-summary)
2. [Architecture Overview](#architecture-overview)
3. [Design Patterns in OpenCode `llm.ts`](#design-patterns-in-opencode-llmts)
4. [Pistachio `cli.ts` Architecture](#pistachio-clits-architecture)
5. [Flowchart: OpenCode `LLM.stream()`](#flowchart-opencode-llmstream)
6. [Sequence Diagram: OpenCode Full Stream Lifecycle](#sequence-diagram-opencode-full-stream-lifecycle)
7. [Flowchart: Pistachio Chat Session](#flowchart-pistachio-chat-session)
8. [Sequence Diagram: Pistachio Agent Turn](#sequence-diagram-pistachio-agent-turn)
9. [Gap Analysis](#gap-analysis)
10. [Implementation Roadmap for Pistachio](#implementation-roadmap-for-pistachio)

---

## Executive Summary

OpenCode's `llm.ts` achieves production robustness through a **layered pipeline architecture** with 8 distinct design patterns working in concert. Pistachio's `cli.ts` + `agent.ts` follow a simpler **monolithic orchestrator** approach. The key gaps are: no plugin/hook-based extensibility at the LLM layer, no provider-specific message transformation, no middleware wrapping of the language model, and no multi-source configuration merging for model options.

---

## Architecture Overview

### OpenCode (`llm.ts`) — Pipeline + Strategy Pattern

```
StreamInput → [Parallel Init] → [System Prompt Assembly] → [Plugin Transform] 
  → [Options Pipeline] → [Plugin Params] → [Plugin Headers] → [Tool Resolution] 
  → [LiteLLM Compat] → [streamText()] → StreamOutput
```

- **Single responsibility**: `llm.ts` only handles the LLM call preparation & invocation
- **Delegates everything**: Provider details → `ProviderTransform`, tools → `PermissionNext`, prompts → `SystemPrompt`, extensibility → `Plugin`

### Pistachio (`cli.ts` + `agent.ts`) — Monolithic Orchestrator

```
CLI Parse → [Context Load] → [Model Create] → [Tool Register] → [Hook Setup] 
  → [Agent Create] → [Ink Render] → [chat()/streamChat() loop]
```

- **Mixed responsibilities**: `cli.ts` handles config, model creation, tool registration, UI wiring, and hook setup
- **Agent owns the loop**: `AgentCoreV2` manages messages, token counting, pruning, compaction, and LLM calls

---

## Design Patterns in OpenCode `llm.ts`

### 1. 🔀 Parallel Initialization (Promise.all)

```typescript
const [language, cfg, provider, auth] = await Promise.all([
  Provider.getLanguage(input.model),
  Config.get(),
  Provider.getProvider(input.model.providerID),
  Auth.get(input.model.providerID),
])
```

**Pattern**: Concurrent data fetching to minimize latency on every stream call.  
**Pistachio**: Sequential initialization in `cli.ts` — no parallel fetching.

### 2. 🧩 Plugin/Hook Chain (Chain of Responsibility)

Three plugin trigger points form an interceptor chain:

| Hook | Purpose | Mutable Output |
|------|---------|----------------|
| `experimental.chat.system.transform` | Modify system prompts | `{ system: string[] }` |
| `chat.params` | Modify temperature, topP, topK, options | `{ temperature, topP, topK, options }` |
| `chat.headers` | Inject custom HTTP headers | `{ headers: {} }` |

Each plugin receives input context and an output object it can mutate. Plugins are chained — every registered plugin gets a turn.

**Pistachio**: Has `HookRunner` for tool lifecycle only (PreToolUse/PostToolUse/PreBash/PostBash). No hooks at the LLM call level.

### 3. 🔧 Pipeline/Pipe Pattern (Configuration Assembly)

```typescript
const options = pipe(
  base,                          // Provider-specific defaults
  mergeDeep(input.model.options),  // Model-level overrides
  mergeDeep(input.agent.options),  // Agent-level overrides
  mergeDeep(variant),              // User variant overrides
)
```

Four layers of configuration merged in priority order using `remeda`'s `pipe` + `mergeDeep`. This is the **Decorator Pattern** applied to configuration.

**Pistachio**: Flat config from `Conf` store — no layered merging.

### 4. 🛡️ Strategy Pattern (Provider Transforms)

`ProviderTransform` acts as a strategy selector:

- `options()` / `smallOptions()` — provider-specific option defaults
- `message()` — provider-specific message normalization, caching injection, unsupported part removal
- `maxOutputTokens()` — provider-specific token limits
- `temperature()` / `topP()` / `topK()` — provider-specific sampling defaults
- `providerOptions()` — SDK namespace routing (e.g., gateway vs anthropic vs openai)

**Pistachio**: Simple `switch` in `createModel()` factory — no message transformation.

### 5. 🔌 Middleware Pattern (Model Wrapping)

```typescript
model: wrapLanguageModel({
  model: language,
  middleware: [{
    async transformParams(args) {
      if (args.type === "stream") {
        args.params.prompt = ProviderTransform.message(
          args.params.prompt, input.model, options
        )
      }
      return args.params
    },
  }],
})
```

The AI SDK model is wrapped with middleware that intercepts parameters before they reach the provider. This allows transparent message transformation.

**Pistachio**: Direct model usage — no middleware wrapping.

### 6. 🔄 Self-Healing Pattern (Tool Call Repair)

```typescript
async experimental_repairToolCall(failed) {
  const lower = failed.toolCall.toolName.toLowerCase()
  if (lower !== failed.toolCall.toolName && tools[lower]) {
    return { ...failed.toolCall, toolName: lower }
  }
  return {
    ...failed.toolCall,
    input: JSON.stringify({ tool: failed.toolCall.toolName, error: failed.error.message }),
    toolName: "invalid",
  }
}
```

Two repair strategies:
1. **Case normalization**: If the LLM outputs `ReadFile` but the tool is `readfile`, fix it
2. **Graceful degradation**: Route unknown tools to an `"invalid"` handler instead of crashing

**Pistachio**: No tool call repair — failures propagate to the user.

### 7. 🔗 Adapter/Compatibility Pattern (LiteLLM Proxy)

```typescript
if (isLiteLLMProxy && Object.keys(tools).length === 0 && hasToolCalls(input.messages)) {
  tools["_noop"] = tool({ /* dummy tool */ })
}
```

Detects LiteLLM/Anthropic proxy environments and injects a no-op tool to satisfy validation requirements. Detection is multi-signal (provider ID, API ID, explicit opt-in).

**Pistachio**: No proxy compatibility handling.

### 8. 🏗️ Namespace Module Pattern

`LLM` is a TypeScript namespace encapsulating:
- Public types (`StreamInput`, `StreamOutput`)
- Public constants (`OUTPUT_TOKEN_MAX`)
- Public function (`stream`)
- Private helpers (`resolveTools`, `hasToolCalls`)
- Private state (`log`)

This provides clean API boundaries without class instantiation overhead.

**Pistachio**: Class-based (`AgentCoreV2`) — heavier, mutable state.

---

## Flowchart: OpenCode `LLM.stream()`

```mermaid
flowchart TD
    A[StreamInput received] --> B[Initialize Logger with tags]
    B --> C{Parallel Fetch}
    C --> C1[Provider.getLanguage]
    C --> C2[Config.get]
    C --> C3[Provider.getProvider]
    C --> C4[Auth.get]
    
    C1 & C2 & C3 & C4 --> D{Is Codex OAuth?}
    
    D -->|Yes| E1[Skip SystemPrompt.provider]
    D -->|No| E2[Use agent.prompt OR SystemPrompt.provider]
    
    E1 & E2 --> F[Assemble system prompt array]
    F --> G[Plugin: experimental.chat.system.transform]
    G --> H{system.length > 2 AND header unchanged?}
    H -->|Yes| I[Rejoin for 2-part cache structure]
    H -->|No| J[Keep as-is]
    
    I & J --> K[Resolve model variant]
    K --> L{input.small?}
    L -->|Yes| M[ProviderTransform.smallOptions]
    L -->|No| N[ProviderTransform.options]
    
    M & N --> O["pipe(base, model.options, agent.options, variant)"]
    O --> P{Is Codex?}
    P -->|Yes| Q[Set options.instructions]
    P -->|No| R[Skip]
    
    Q & R --> S[Plugin: chat.params]
    S --> T[Plugin: chat.headers]
    T --> U[Resolve maxOutputTokens]
    U --> V[resolveTools — filter by permission + user prefs]
    
    V --> W{LiteLLM proxy + no tools + has tool history?}
    W -->|Yes| X[Inject _noop dummy tool]
    W -->|No| Y[Use resolved tools]
    
    X & Y --> Z[streamText with full config]
    Z --> AA[Return StreamOutput]
    
    style A fill:#e1f5fe
    style AA fill:#c8e6c9
    style G fill:#fff3e0
    style S fill:#fff3e0
    style T fill:#fff3e0
    style Z fill:#f3e5f5
```

---

## Sequence Diagram: OpenCode Full Stream Lifecycle

```mermaid
sequenceDiagram
    participant Caller
    participant LLM as LLM.stream()
    participant Provider as Provider Module
    participant Config as Config
    participant Auth as Auth
    participant Plugin as Plugin System
    participant PT as ProviderTransform
    participant Perm as PermissionNext
    participant SDK as AI SDK streamText()
    participant Model as LanguageModel

    Caller->>LLM: stream(StreamInput)
    
    Note over LLM: Phase 1 — Parallel Initialization
    par Fetch all dependencies
        LLM->>Provider: getLanguage(model)
        Provider-->>LLM: LanguageModel
        LLM->>Config: get()
        Config-->>LLM: AppConfig
        LLM->>Provider: getProvider(providerID)
        Provider-->>LLM: ProviderInfo
        LLM->>Auth: get(providerID)
        Auth-->>LLM: AuthInfo | null
    end
    
    Note over LLM: Phase 2 — System Prompt Assembly
    LLM->>LLM: Build system[] from agent.prompt / SystemPrompt.provider
    LLM->>LLM: Append input.system + user.system
    LLM->>Plugin: trigger("experimental.chat.system.transform", {system})
    Plugin-->>LLM: Mutated system[]
    LLM->>LLM: Optimize system[] for cache (2-part structure)
    
    Note over LLM: Phase 3 — Options Pipeline
    LLM->>PT: options() or smallOptions()
    PT-->>LLM: base options
    LLM->>LLM: pipe(base, model.options, agent.options, variant)
    
    Note over LLM: Phase 4 — Plugin Param/Header Injection
    LLM->>Plugin: trigger("chat.params", {temperature, topP, topK, options})
    Plugin-->>LLM: Mutated params
    LLM->>Plugin: trigger("chat.headers", {headers})
    Plugin-->>LLM: Mutated headers
    
    Note over LLM: Phase 5 — Tool Resolution
    LLM->>Perm: disabled(toolNames, agent.permission)
    Perm-->>LLM: Set of disabled tools
    LLM->>LLM: Filter tools by user prefs + permissions
    
    opt LiteLLM Proxy Detected
        LLM->>LLM: Inject _noop dummy tool
    end
    
    Note over LLM: Phase 6 — Stream Invocation
    LLM->>SDK: streamText({model: wrapLanguageModel(...), messages, tools, ...})
    
    SDK->>Model: transformParams middleware intercepts
    Model->>PT: ProviderTransform.message(prompt, model, options)
    PT-->>Model: Transformed messages
    Model-->>SDK: Stream started
    
    opt Tool Call Fails
        SDK->>LLM: experimental_repairToolCall(failed)
        alt Case mismatch
            LLM-->>SDK: Fixed toolName (lowercased)
        else Unknown tool
            LLM-->>SDK: Route to "invalid" handler
        end
    end
    
    opt Stream Error
        SDK->>LLM: onError(error)
        LLM->>LLM: Log error
    end
    
    SDK-->>Caller: StreamOutput (async iterable)
```

---

## Flowchart: Pistachio Chat Session

```mermaid
flowchart TD
    A[CLI: pistachio chat] --> B[Load .env via dotenv]
    B --> C[ContextManager.loadContext]
    C --> C1[Scan .agent/ directories]
    C --> C2[Build file tree]
    C --> C3[Generate repo map]
    C --> C4[Load git context]
    C --> C5[Load persistent memory]
    
    C1 & C2 & C3 & C4 & C5 --> D[Resolve provider + API key]
    D --> E{Provider valid?}
    E -->|No| F[Exit with error]
    E -->|Yes| G[createModel — factory switch]
    
    G --> H[Register core tools x19]
    H --> I[Load MCP tools from .mcp.json]
    I --> J[Wrap all tools with status callbacks]
    J --> K[Create SnapshotManager]
    K --> L[Create HookRunner]
    L --> M[Fire SessionStart hooks]
    M --> N[adaptTools — convert to AI SDK format]
    N --> O[Create AgentCoreV2]
    O --> P[Render Ink React App]
    
    P --> Q{User sends message}
    Q --> R[agent.chat or agent.streamChat]
    R --> S{Token usage >= 90%?}
    S -->|Yes| T[Auto-compact conversation]
    S -->|No| U[Skip compaction]
    T & U --> V[Prune messages for context window]
    V --> W[generateText / streamText with maxSteps]
    W --> X{Tool call in step?}
    X -->|Yes| Y[Execute tool via adapter]
    Y --> Y1[HITL check for unsafe tools]
    Y --> Y2[Pre-hooks: PreToolUse / PreBash]
    Y --> Y3[Snapshot capture for destructive tools]
    Y --> Y4[Execute tool]
    Y --> Y5[Post-hooks: PostToolUse / PostBash]
    Y --> Y6[Truncate output]
    X -->|No| Z[Stream/return response]
    
    W --> AA{Loop detected?}
    AA -->|Yes| BB[Warn: max steps reached]
    AA -->|No| CC[Return response to UI]
    
    style A fill:#e1f5fe
    style CC fill:#c8e6c9
    style F fill:#ffcdd2
```

---

## Sequence Diagram: Pistachio Agent Turn

```mermaid
sequenceDiagram
    participant User
    participant App as Ink App (React)
    participant Agent as AgentCoreV2
    participant TM as TokenManager
    participant SDK as AI SDK
    participant Adapter as AI SDK Adapter
    participant Tool as Tool Instance
    participant Hook as HookRunner
    participant Snap as SnapshotManager

    User->>App: Type message + Enter
    App->>Agent: streamChat(userInput)
    Agent->>Agent: Append user message to history
    
    Agent->>TM: getTokenUsagePct()
    TM-->>Agent: usage ratio
    
    opt usage >= 90%
        Agent->>SDK: generateText(summarize conversation)
        SDK-->>Agent: summary text
        Agent->>Agent: Replace history with summary stub
    end
    
    Agent->>TM: pruneMessages(messages, MAX_TOKENS)
    Note over TM: Group tool-call + tool-result as atomic units<br/>Fit from newest to oldest
    TM-->>Agent: pruned messages
    
    Agent->>SDK: streamText({model, system, messages, tools, maxSteps})
    
    loop Each Step (up to maxSteps)
        SDK->>Adapter: Execute tool call
        
        Adapter->>Adapter: Stop spinner
        
        opt Tool is unsafe
            Adapter->>App: HITL confirmation request
            App->>User: Show confirmation dialog
            User-->>App: Approve/Deny
            App-->>Adapter: boolean
        end
        
        opt PreToolUse hook exists
            Adapter->>Hook: runHooks("PreToolUse", context)
            Hook-->>Adapter: {blocked: bool, reason?}
        end
        
        opt Destructive tool (write/delete/move/edit)
            Adapter->>Snap: capture(filePath)
            Snap-->>Adapter: saved
        end
        
        Adapter->>Tool: execute(args)
        Tool-->>Adapter: result
        
        Adapter->>Adapter: Truncate output (20K chars max)
        Adapter->>Adapter: Resume spinner
        
        Note over Adapter: Fire PostToolUse hooks (fire-and-forget)
        Adapter-->>SDK: tool result
        
        SDK->>Agent: onStepFinish({toolCalls})
        Agent->>Agent: Check for loop (signature dedup)
    end
    
    SDK-->>Agent: Stream complete
    Agent->>Agent: Persist response messages
    
    opt finishReason === "length" OR loopDetected
        Agent->>App: onMaxStepsReached()
        App->>User: Show warning
    end
    
    Agent-->>App: Yield text chunks
    App->>User: Render streamed response
```

---

## Gap Analysis

| Capability | OpenCode `llm.ts` | Pistachio `cli.ts` + `agent.ts` | Gap Severity |
|---|---|---|---|
| **Parallel initialization** | `Promise.all` for 4 async deps | Sequential | 🟡 Medium |
| **Plugin system at LLM layer** | 3 hook points (system, params, headers) | None at LLM level | 🔴 High |
| **Provider-specific transforms** | Full `ProviderTransform` namespace (caching, normalization, unsupported parts) | None — raw messages passed through | 🔴 High |
| **Layered config merging** | 4-layer `pipe(base, model, agent, variant)` | Flat config store | 🔴 High |
| **Model middleware wrapping** | `wrapLanguageModel` with `transformParams` | Direct model usage | 🔴 High |
| **Tool call self-healing** | Case repair + invalid handler | No repair | 🟡 Medium |
| **Proxy compatibility** | LiteLLM detection + dummy tool injection | None | 🟡 Medium |
| **System prompt caching** | 2-part structure for Anthropic cache hits | None | 🟡 Medium |
| **Permission-based tool filtering** | `PermissionNext.disabled()` | HITL per-call only | 🟡 Medium |
| **Token management** | Delegated externally (not in `llm.ts`) | Built-in `TokenManager` with pruning + compaction | 🟢 Pistachio ahead |
| **Loop detection** | Not in `llm.ts` (handled upstream) | Signature-based dedup per turn | 🟢 Pistachio ahead |
| **Snapshot/undo** | Not in `llm.ts` (handled upstream) | `SnapshotManager` with undo/redo | 🟢 Pistachio ahead |
| **Telemetry** | `experimental_telemetry` with OpenTelemetry | Logger only | 🟡 Medium |

---

## Implementation Roadmap for Pistachio

### Phase 1: Core LLM Layer Extraction (High Priority)

**Goal**: Extract LLM call logic from `AgentCoreV2` into a dedicated `LLMStream` module.

```
pistachio/src/core/llm-stream.ts  ← NEW
```

**What to implement**:
1. **Namespace/module pattern** — stateless `LLMStream.stream(input)` function
2. **Parallel initialization** — fetch model config, provider info, and context concurrently
3. **Typed input/output** — explicit `StreamInput` / `StreamOutput` types

### Phase 2: Plugin Hook System at LLM Level (High Priority)

**Goal**: Allow plugins to modify system prompts, LLM parameters, and headers.

```
pistachio/src/hooks/llm-hooks.ts  ← NEW
```

**What to implement**:
1. `system.transform` hook — let plugins modify the system prompt before each call
2. `params.transform` hook — let plugins override temperature, topP, topK
3. `headers.transform` hook — let plugins inject custom HTTP headers
4. Chain-of-responsibility execution (iterate all registered hooks)

### Phase 3: Provider Transform Layer (High Priority)

**Goal**: Handle provider-specific message normalization, caching, and option defaults.

```
pistachio/src/providers/transform.ts  ← NEW
```

**What to implement**:
1. **Message normalization** — strip unsupported parts per provider
2. **Anthropic cache injection** — add `cache_control` to eligible messages
3. **Provider-specific options** — OpenAI `store: false`, Gemini reasoning effort, etc.
4. **Max output token resolution** per provider/model

### Phase 4: Model Middleware Wrapping (Medium Priority)

**Goal**: Intercept and transform messages at the AI SDK level before provider dispatch.

**What to implement**:
1. Use AI SDK's `wrapLanguageModel` to inject a `transformParams` middleware
2. Route messages through the new `ProviderTransform.message()` pipeline
3. Handle provider-specific key remapping (providerOptions namespaces)

### Phase 5: Configuration Pipeline (Medium Priority)

**Goal**: Replace flat config with layered merging.

**What to implement**:
1. Define 4 config layers: `base` → `provider defaults` → `model overrides` → `user variant`
2. Use `pipe` + `mergeDeep` (from `remeda` or similar) for deterministic merge order
3. Support per-model and per-agent option overrides

### Phase 6: Resilience Patterns (Medium Priority)

**Goal**: Self-healing tool calls and proxy compatibility.

**What to implement**:
1. **Tool call repair** — `experimental_repairToolCall` with case normalization + invalid handler
2. **LiteLLM proxy detection** — inject dummy tool when history has tool calls but no active tools
3. **Graceful error logging** — structured `onError` handler on stream

### Phase 7: Observability (Low Priority)

**Goal**: Production-grade telemetry.

**What to implement**:
1. `experimental_telemetry` integration with OpenTelemetry
2. Structured logging with session/request/agent tags
3. Per-stream metadata (userId, sessionId)

---

## Key Takeaways

| Principle | OpenCode Approach | Recommendation for Pistachio |
|---|---|---|
| **Separation of concerns** | `llm.ts` only prepares + invokes the stream | Extract LLM logic from `AgentCoreV2` |
| **Extensibility** | Plugin hooks at every decision point | Add hook system at LLM layer |
| **Provider abstraction** | `ProviderTransform` handles all provider quirks | Build equivalent transform layer |
| **Configuration composability** | 4-layer merge pipeline | Replace flat config with layered pipeline |
| **Fault tolerance** | Tool repair + proxy compat + graceful errors | Add self-healing patterns |
| **Performance** | Parallel init + cache-optimized prompts | Add `Promise.all` + prompt caching |

> **Bottom line**: Pistachio has strong foundations (token management, loop detection, snapshots, HITL) that OpenCode handles at different layers. The main gap is the **LLM call preparation pipeline** — the plugin system, provider transforms, and configuration layering that make OpenCode's `llm.ts` adaptable to any provider without code changes.

