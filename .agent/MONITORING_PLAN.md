# Pistachio Monitoring & Observability Guide

> **Version**: 0.2.17 | **Created**: 2026-02-26 | **Status**: Recommendation document

This document audits all existing observability infrastructure in Pistachio, identifies gaps, and provides prioritized, actionable recommendations with implementation sketches for three areas:

1. **Agent Observability** — LLM calls, tool usage, token consumption, latency, errors
2. **Debugging & Tracing** — step-through traces, decision paths, reasoning chains
3. **Process Health** — crash detection, uptime, restart monitoring

---

## 1. Current State

### 1.1 Logging (Winston)

**File**: `src/core/logger.ts`

Winston file-only logger — all output goes to `.agent/logs/debug.log`, never stdout.

| Property | Value |
|----------|-------|
| Format | JSON (timestamp + errors with stack) |
| Level | `debug` (captures everything) |
| Max file size | 5 MB |
| Max files | 5 (rotation) |
| Session tagging | `setLoggerSession(sessionId)` injects `sessionId` into `defaultMeta` |
| Console output | None — all terminal output is the CLI's responsibility |

**What it logs today** (grep across codebase):
- Agent initialization (profile, maxSteps, sessionId, system prompt length)
- Per-turn metadata: user input length, message count, context window %
- LLM API requests: full request body (truncated messages, tool list, provider/model)
- LLM response metadata: finishReason, step count, response length, token counts
- Tool calls per step: tool name + argument summary (120 chars)
- Loop detection: repeated call warnings, output-diff progress detection
- Context pruning: dropped message counts
- Auto-compaction: before/after context %
- Hook execution: loaded count, blocking events, errors, timeouts
- Session store: initialization path, persistence warnings
- Retry logic: transient error retries with backoff timing
- Orchestration: pipeline stage transitions, agent start/complete/retry/error

**Limitations**:
- No structured trace IDs linking related log entries across turns/agents
- No per-tool latency measurement
- Log entries are flat JSON — no parent-child span hierarchy
- 5-file rotation means ~25 MB max history; long sessions lose early context

---

### 1.2 Token & Cost Tracking (Session Singleton)

**File**: `src/core/session.ts`

Module-level singleton tracking cumulative and per-call token usage with real-time cost estimation.

| Feature | Implementation |
|---------|----------------|
| Input/Output tokens | `totalInputTokens`, `totalOutputTokens` — cumulative |
| Last call snapshot | `lastInputTokens`, `lastOutputTokens` — most recent LLM call |
| Cost estimation | `estimateCost()` — USD via `PRICE_TABLE` (per-million-token) |
| Budget enforcement | `checkBudget()` — compares against `config.maxSessionCost` |
| Provider coverage | Anthropic (3 models), OpenAI (4), Google Gemini (10) |
| Fallback pricing | Per-provider defaults when model not in table |
| Session ID | `sess-${Date.now()}-${random}` — generated at module load |

**Called from**: `LLMStream.generate()`, `LLMStream.stream()`, `LLMStream.generateObject()` — all three methods call `session.recordUsage()` and `session.checkBudget()` after every LLM call.

**Limitations**:
- No per-turn breakdown (only cumulative + last-call)
- No per-agent cost tracking in multi-agent pipelines
- No time-series history — only current snapshot
- Budget enforcement is check-only (logs warning, sets flag) — doesn't abort mid-stream
- Ollama/local models return 0 tokens (no usage data from provider)

---

### 1.3 Step Tracking (StepLogEntry / StepLimitSummary)

**File**: `src/core/llm-stream.ts` (lines 39–54, 368–471)

The `makeStepHandler()` closure tracks every tool call within a turn, providing structured step logs.

```typescript
interface StepLogEntry {
  step: number;
  tool: string;
  argsSummary: string;    // JSON.stringify(args).slice(0, 120)
  resultSummary: string;  // result string.slice(0, 200)
  error?: boolean;        // true if result contains error/failed/not found
}

interface StepLimitSummary {
  stepCount: number;
  maxSteps: number;
  loopDetected: boolean;
  finishReason: string;
  stepLog: StepLogEntry[];
}
```

**Loop detection algorithm** (output-aware):
1. Track input signature (tool name + args) AND output signature (truncated results)
2. Only flag as loop when BOTH input AND output match for 3+ consecutive steps
3. If inputs match but outputs differ → progress detected, not a loop

**Triggered when**: `finishReason === 'length'` OR `stepCount >= maxSteps` OR `loopDetected === true`

**Delivered via**: `onMaxStepsReached` callback → fires with full `StepLimitSummary`

**Limitations**:
- Step log only captured when maxSteps is reached — not available for normal completions
- No wall-clock timing per step
- argsSummary truncated to 120 chars, resultSummary to 200 chars — may lose critical debug info

---

### 1.4 Agent Callbacks (AgentCoreV2)

**File**: `src/core/agent.ts` (lines 52–63)

Observable callback hooks on `AgentCoreV2`:

| Callback | Type | When it fires |
|----------|------|---------------|
| `onThought` | `(text: string) => void` | Currently unused (reserved for future CoT extraction) |
| `onReasoning` | `(chunk: string) => void` | Per-chunk for stream, once for generate — extended thinking models only |
| `onMaxStepsReached` | `(summary: StepLimitSummary) => void` | When agent exhausts maxSteps or loop detected |
| `onTokens` | `(input: number, output: number) => void` | After stream completes — final token counts |
| `onPipelineEvent` | `(event: PipelineEvent) => void` | Orchestration stage transitions |

**Wired in `cli.ts`**: The CLI creates mutable callback objects and passes them to `App.tsx`, which overrides via `useEffect` to bridge agent events to React state.

**Limitations**:
- `onThought` is defined but never populated
- No `onToolCall` / `onToolResult` callback — tool execution is invisible to the UI layer
- No `onError` callback for per-tool or per-turn error handling
- Callbacks are one-directional (fire-and-forget) — no acknowledgment or backpressure

---

### 1.5 Pipeline Events (Multi-Agent Orchestration)

**File**: `src/core/orchestration/types.ts` (lines 141–162)

The orchestration system emits structured events at each stage transition:

```typescript
type PipelineEventType =
  | 'triage-complete'
  | 'agent-start'      // agent role + iteration number
  | 'agent-complete'
  | 'agent-retry'
  | 'gate-pass'        // review gate approved
  | 'gate-fail'        // review gate rejected
  | 'state-update'     // shared state snapshot
  | 'pipeline-complete'
  | 'pipeline-error';

interface PipelineEvent {
  type: PipelineEventType;
  agentRole?: AgentRole;    // 'planner' | 'reviewer' | 'implementer' | 'verifier'
  iteration?: number;
  data?: unknown;
  timestamp: number;
}
```

**Emitted by**: `orchestrator.ts` via `emit()` helper function — fires `onEvent` handler at each stage.

**Consumed by**: `AgentCoreV2.onPipelineEvent` callback → updates `sharedState` on `state-update` events.

**Limitations**:
- Events are not persisted — lost when session ends
- No duration tracking between `agent-start` and `agent-complete`
- `data` field is `unknown` — no structured typing per event type
- No event correlation IDs linking parent pipeline to child agent calls

---

### 1.6 Hook System (Lifecycle Events)

**File**: `src/hooks/hook-runner.ts`, `src/hooks/types.ts`

Shell-based lifecycle hooks that execute external commands at key events.

| Event | Blocking | When |
|-------|----------|------|
| `PreToolUse` | Yes (exit 2) | Before any tool executes |
| `PostToolUse` | No | After tool succeeds |
| `PostToolUseFailure` | No | After tool errors |
| `PreBash` | Yes (exit 2) | Before shell commands |
| `PostBash` | No | After shell commands |
| `SessionStart` | No | When session begins |
| `SessionEnd` | No | When session terminates |
| `UserPromptSubmit` | Yes (exit 2) | Before processing user input |
| `PreCompact` | No | Before context compaction |
| `SubagentStart` | No | When subagent spawns |
| `SubagentStop` | No | When subagent finishes |
| `Stop` | No | Process shutdown |

**Payload** (JSON via stdin):
```typescript
interface HookStdinPayload {
  session_id: string;
  event: HookEventType;
  tool_name?: string;
  tool_input?: unknown;
  shell_command?: string;
  tool_output?: string;
  tool_error?: string;
  user_prompt?: string;
}
```

**Config locations**: `~/.config/pistachio/hooks.json` (global) + `.agent/hooks.json` (project)

**Observability potential**: Hooks can be used to build external observability by piping `PostToolUse` events to a logging service. The stdin payload already contains structured data about every tool execution.

**Limitations**:
- Shell-based (spawn overhead per hook, ~10-50ms)
- No built-in hook for LLM call start/end (only tool-level hooks)
- `PostToolUse` doesn't include execution duration
- Hook output is not captured in any structured log

---

### 1.7 Server Health (`/api/health`)

**File**: `src/server/routes.ts` (lines 45–54)

Minimal health check endpoint on the Hono REST API:

```json
{
  "ok": true,
  "data": {
    "status": "healthy",
    "sessions": 3,
    "timestamp": "2026-02-26T07:30:00.000Z"
  }
}
```

**What it reports**: Only `status: "healthy"`, active session count, and current time.

**Limitations**:
- No process uptime or memory usage
- No LLM provider connectivity check
- No response latency metrics
- No version information
- Always returns "healthy" — no degraded state detection
- No readiness vs liveness probe distinction

---

### 1.8 Session Persistence (SQLite)

**File**: `src/core/session-store.ts`

SQLite-backed session storage via `better-sqlite3` with WAL mode.

| Table | Purpose |
|-------|---------|
| `sessions` | id, title, agent_name, parent_id, status, created_at, updated_at |
| `messages` | id, session_id, role, content, tool_calls, tool_call_id, tool_name, created_at |

**Storage path**: `~/.config/pistachio/sessions.db`

**Key operations**: `create`, `get`, `list`, `addMessage`, `addMessages`, `replaceMessages`, `updateStatus`

**Observability value**: Messages are persisted after each turn — provides a complete conversation replay capability. Parent-child session relationships tracked via `parent_id`.

**Limitations**:
- No token usage or cost data stored per message/session
- No timing data (latency per turn) beyond `created_at` timestamps
- No tool execution metadata stored (only message content)
- No indexes optimized for analytics queries

---

### 1.9 Token Manager

**File**: `src/core/token-manager.ts`

Client-side token counting via `js-tiktoken` (`cl100k_base` encoding).

| Method | Purpose |
|--------|---------|
| `countTokens(text)` | Raw text → token count |
| `countMessagesTokens(messages)` | Array of messages → total tokens (with per-message overhead) |
| `pruneMessages(messages, maxTokens)` | Remove oldest messages to fit context window |

**Used for**: Context window management (pruning before LLM calls), compaction threshold detection.

**Limitations**:
- Uses `cl100k_base` encoding — not accurate for all providers (Gemini uses different tokenizer)
- No caching of token counts — recalculated on every call
- Not exposed to external monitoring

---

## 2. Gap Analysis

### 2.1 Agent Observability Gaps

| Gap | Impact | Current Workaround |
|-----|--------|--------------------|
| **No per-tool latency tracking** | Can't identify slow tools or detect performance regressions | None — wall-clock times not recorded |
| **No per-turn cost breakdown** | Can't attribute costs in multi-agent pipelines | Only cumulative + last-call available |
| **No LLM call latency** | Can't detect provider degradation or compare providers | Timestamps in Winston log (manual diff) |
| **No tool success/failure rates** | Can't identify unreliable tools | Manual log grep |
| **No context window utilization history** | Can't predict when compaction will be needed | Single snapshot via `getTokenUsagePct()` |
| **No structured metrics export** | Can't build dashboards or alerts | Flat JSON log files only |
| **No per-agent token attribution** | In multi-agent pipelines, can't tell which agent consumed most tokens | Session singleton is global |

### 2.2 Debugging & Tracing Gaps

| Gap | Impact | Current Workaround |
|-----|--------|--------------------|
| **No trace IDs** | Can't correlate log entries across turns, agents, or pipeline stages | Manual log reading with timestamps |
| **No reasoning capture for non-thinking models** | Only extended-thinking models produce reasoning; standard models are opaque | None |
| **No tool call chain visualization** | Can't see the decision tree that led to a particular action | Step log only available on maxSteps |
| **No structured trace file** | Log file mixes debug noise with actionable traces | Grep through debug.log |
| **No pipeline replay** | Can't reproduce a multi-agent pipeline execution | SQLite has messages but not pipeline state |
| **Step log only on failure** | `StepLogEntry[]` only collected via `onMaxStepsReached` — normal turns don't produce step logs | None |

### 2.3 Process Health Gaps

| Gap | Impact | Current Workaround |
|-----|--------|--------------------|
| **No process supervisor** | Crashes require manual restart | User restarts CLI manually |
| **No uptime tracking** | Can't tell how long the process has been running | None |
| **No memory monitoring** | Node.js heap can grow unbounded on long sessions | None — eventual OOM crash |
| **No LLM provider health check** | Can't detect provider outages proactively | Discover on first failed call |
| **Health endpoint too minimal** | Only reports "healthy" — no degraded state | None |
| **No crash reporting** | Uncaught exceptions lost unless Winston captures them | Winston `errors({ stack: true })` partial |
| **No graceful shutdown metrics** | Don't know if sessions were properly closed | Session status may remain "active" forever |

---

## 3. Recommendations (Prioritized)

### P0 — Quick Wins (< 1 hour each)

These require minimal code changes and deliver immediate value.

#### P0.1 — Always collect step logs (not just on maxSteps)

**File**: `src/core/llm-stream.ts`

Currently, `StepLogEntry[]` is only surfaced via `onMaxStepsReached`. Change to always surface step logs via a new `onStepLog` callback or include them in `StreamMeta`.

```typescript
// In StreamMeta, add:
export interface StreamMeta {
  // ... existing fields
  stepLog: StepLogEntry[];  // NEW: always populated
}
```

**Effort**: ~15 min | **Value**: Full tool call chains visible for every turn, not just failures.

#### P0.2 — Add wall-clock timing to step handler

**File**: `src/core/llm-stream.ts` (in `makeStepHandler`)

Add `startedAt` and `durationMs` to `StepLogEntry`:

```typescript
export interface StepLogEntry {
  step: number;
  tool: string;
  argsSummary: string;
  resultSummary: string;
  error?: boolean;
  durationMs?: number;  // NEW
}
```

Track `performance.now()` between `onStepFinish` calls. Since AI SDK fires `onStepFinish` after each step, the delta between consecutive calls approximates step duration.

**Effort**: ~15 min | **Value**: Identify slow tools immediately.

#### P0.3 — Enhanced `/api/health` endpoint

**File**: `src/server/routes.ts`

```typescript
app.get('/api/health', (c) => {
  const memUsage = process.memoryUsage();
  return c.json<ApiResponse>({
    ok: true,
    data: {
      status: 'healthy',
      version: VERSION,
      uptime: process.uptime(),
      sessions: ctx.sessionStore.list(0).length,
      memory: {
        heapUsedMB: Math.round(memUsage.heapUsed / 1048576),
        heapTotalMB: Math.round(memUsage.heapTotal / 1048576),
        rssMB: Math.round(memUsage.rss / 1048576),
      },
      timestamp: new Date().toISOString(),
    },
  });
});
```

**Effort**: ~10 min | **Value**: Process health visible at a glance. Enables external monitoring via curl/cron.

#### P0.4 — Log LLM call duration

**File**: `src/core/llm-stream.ts`

Wrap the `generateText()` / `streamText()` calls with `performance.now()` to log wall-clock duration:

```typescript
const t0 = performance.now();
const result = await withRetry(() => generateText({...}), providerId);
const durationMs = Math.round(performance.now() - t0);
logger.info(`[Turn ${input.turn}] LLM call completed in ${durationMs}ms`);
```

**Effort**: ~10 min | **Value**: Provider latency visible in logs. Critical for detecting degradation.

#### P0.5 — Add trace ID to all log entries within a turn

**File**: `src/core/llm-stream.ts`

Generate a `traceId` at the start of each `generate()` / `stream()` call and include it in all log entries:

```typescript
const traceId = `t${input.turn}-${Date.now().toString(36)}`;
logger.info({ traceId, msg: '...' });
```

**Effort**: ~20 min | **Value**: Correlate all log entries for a single LLM call.

---

### P1 — JSONL Structured Trace File

**New file**: `src/core/tracer.ts`

A lightweight JSONL trace file written alongside `debug.log` that captures only observability-relevant events in a machine-parseable format.

#### Design

```typescript
interface TraceEvent {
  traceId: string;       // Unique per turn/pipeline
  parentTraceId?: string; // Links sub-agent traces to parent
  sessionId: string;
  timestamp: number;      // Date.now()
  event: TraceEventType;
  data: Record<string, unknown>;
}

type TraceEventType =
  | 'llm.call.start'
  | 'llm.call.end'
  | 'tool.call.start'
  | 'tool.call.end'
  | 'agent.turn.start'
  | 'agent.turn.end'
  | 'pipeline.stage'
  | 'error'
  | 'budget.warning'
  | 'compaction';
```

#### Output format

One JSON object per line in `.agent/logs/trace.jsonl`:

```json
{"traceId":"t1-abc","sessionId":"sess-123","timestamp":1709000000,"event":"llm.call.start","data":{"provider":"gemini","model":"gemini-2.5-flash","turn":1,"messageCount":3,"toolCount":12}}
{"traceId":"t1-abc","sessionId":"sess-123","timestamp":1709003200,"event":"llm.call.end","data":{"durationMs":3200,"finishReason":"stop","inputTokens":1500,"outputTokens":300,"cost":0.0003}}
{"traceId":"t1-abc","sessionId":"sess-123","timestamp":1709003210,"event":"tool.call.end","data":{"tool":"read_file","durationMs":12,"success":true}}
```

#### Integration points

| Injection site | Event |
|----------------|-------|
| `LLMStream.generate()` start/end | `llm.call.start` / `llm.call.end` |
| `LLMStream.stream()` start/end | `llm.call.start` / `llm.call.end` |
| `makeStepHandler.onStepFinish()` | `tool.call.end` |
| `AgentCoreV2.chat()` start/end | `agent.turn.start` / `agent.turn.end` |
| `orchestrator.emit()` | `pipeline.stage` |
| `session.checkBudget()` on exceed | `budget.warning` |
| `AgentCoreV2.compact()` | `compaction` |

#### Implementation sketch

```typescript
// src/core/tracer.ts
import * as fs from 'fs';
import * as path from 'path';

const logDir = path.join(process.cwd(), '.agent', 'logs');
const traceFile = path.join(logDir, 'trace.jsonl');

let stream: fs.WriteStream | null = null;

function getStream(): fs.WriteStream {
  if (!stream) {
    if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
    stream = fs.createWriteStream(traceFile, { flags: 'a' });
  }
  return stream;
}

export function trace(event: TraceEventType, data: Record<string, unknown>, ctx?: {
  traceId?: string;
  parentTraceId?: string;
  sessionId?: string;
}): void {
  const entry = {
    traceId: ctx?.traceId ?? 'unknown',
    ...(ctx?.parentTraceId && { parentTraceId: ctx.parentTraceId }),
    sessionId: ctx?.sessionId ?? 'unknown',
    timestamp: Date.now(),
    event,
    data,
  };
  getStream().write(JSON.stringify(entry) + '\n');
}

export function closeTracer(): void {
  stream?.end();
  stream = null;
}
```

**Effort**: ~2-3 hours | **Value**: Machine-parseable trace file for post-hoc analysis, replay, and dashboard integration.

---

### P2 — OpenTelemetry Integration

Add optional OpenTelemetry (OTel) tracing to create proper distributed traces with parent-child span hierarchies.

#### Why OpenTelemetry

- Industry standard — integrates with Jaeger, Zipkin, Grafana Tempo, Datadog, Honeycomb
- Hierarchical spans model matches Pistachio's turn → step → tool call structure
- Automatic propagation across async boundaries
- Low overhead when disabled (no-op tracer)

#### Span hierarchy

```
Session (root span)
  └── Turn 1 (span)
       ├── LLM Call (span)
       │    ├── attributes: provider, model, inputTokens, outputTokens, cost
       │    └── status: OK / ERROR
       ├── Tool: read_file (span)
       │    ├── attributes: path, resultSize, durationMs
       │    └── status: OK
       └── Tool: write_file (span)
            ├── attributes: path, durationMs
            └── status: OK
  └── Turn 2 (span)
       └── Pipeline (span)
            ├── Triage (span)
            ├── Planner (span)
            │    └── LLM Call (span)
            ├── Implementer (span)
            │    ├── LLM Call (span)
            │    └── Tool: run_shell_command (span)
            └── Reviewer (span)
                 └── LLM Call (span)
```

#### Dependencies

```json
{
  "@opentelemetry/api": "^1.9",
  "@opentelemetry/sdk-trace-node": "^1.25",
  "@opentelemetry/exporter-trace-otlp-http": "^0.52",
  "@opentelemetry/resources": "^1.25"
}
```

#### Integration sketch

```typescript
// src/core/otel.ts
import { trace, SpanStatusCode, context, Span } from '@opentelemetry/api';

const tracer = trace.getTracer('pistachio', VERSION);

export function withSpan<T>(
  name: string,
  attributes: Record<string, string | number | boolean>,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  return tracer.startActiveSpan(name, { attributes }, async (span) => {
    try {
      const result = await fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (error) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: String(error) });
      throw error;
    } finally {
      span.end();
    }
  });
}
```

**Effort**: ~1-2 days | **Value**: Full distributed tracing. Enables Jaeger/Grafana visualization of agent execution.

---

### P3 — Process Health Monitoring

#### P3.1 — Process manager integration (pm2)

For production/server deployments, run Pistachio under pm2:

```bash
pm2 start dist/cli.js --name pistachio-agent \
  --max-memory-restart 512M \
  --restart-delay 3000 \
  --max-restarts 10
```

Benefits:
- Automatic restart on crash
- Memory limit enforcement
- Log management (`pm2 logs pistachio-agent`)
- Process monitoring (`pm2 monit`)
- Cluster mode for server API

#### P3.2 — Graceful shutdown handler

**File**: `src/cli.ts` (or new `src/core/shutdown.ts`)

```typescript
async function gracefulShutdown(signal: string): void {
  logger.info(`Received ${signal} — starting graceful shutdown`);

  // 1. Update all active sessions to 'idle'
  for (const session of sessionStore.list(100)) {
    if (session.status === 'active') {
      sessionStore.updateStatus(session.id, 'idle');
    }
  }

  // 2. Flush trace file
  closeTracer();

  // 3. Close SQLite
  sessionStore.close();

  // 4. Log final metrics
  logger.info({
    event: 'shutdown',
    uptime: process.uptime(),
    totalTokens: session.totalInputTokens + session.totalOutputTokens,
    estimatedCost: session.estimateCost(),
  });

  process.exit(0);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
```

#### P3.3 — Memory watchdog

Add periodic memory monitoring that logs warnings when heap usage exceeds thresholds:

```typescript
setInterval(() => {
  const { heapUsed, heapTotal } = process.memoryUsage();
  const pct = heapUsed / heapTotal;
  if (pct > 0.85) {
    logger.warn(`High memory usage: ${Math.round(heapUsed / 1048576)}MB / ${Math.round(heapTotal / 1048576)}MB (${(pct * 100).toFixed(1)}%)`);
  }
}, 60_000); // Check every minute
```

**Effort**: ~1 day total for P3 | **Value**: Production reliability for long-running server deployments.

---

### P4 — External Dashboard Integration

#### P4.1 — Langfuse (AI-specific observability)

[Langfuse](https://langfuse.com/) is purpose-built for LLM application observability.

**Integration approach**: Use the Langfuse JS SDK to create traces at the `LLMStream` layer.

```typescript
import { Langfuse } from 'langfuse';

const langfuse = new Langfuse({
  publicKey: process.env.LANGFUSE_PUBLIC_KEY,
  secretKey: process.env.LANGFUSE_SECRET_KEY,
});

// In LLMStream.generate():
const trace = langfuse.trace({ name: 'agent-turn', sessionId: session.id });
const generation = trace.generation({
  name: 'llm-call',
  model: modelId,
  input: messages,
  modelParameters: llmOptions,
});
// ... after completion:
generation.end({
  output: result.text,
  usage: { inputTokens, outputTokens },
});
```

**Pros**: Purpose-built for LLM apps, automatic cost tracking, prompt versioning, user feedback integration, hosted dashboard.

**Cons**: External dependency, network overhead per call, requires API keys, adds latency.

#### P4.2 — Jaeger (distributed tracing)

Best suited when combined with P2 (OpenTelemetry). Run Jaeger locally:

```bash
docker run -d --name jaeger \
  -p 16686:16686 \    # UI
  -p 4318:4318 \      # OTLP HTTP
  jaegertracing/all-in-one:latest
```

Configure OTel exporter to send to Jaeger:

```typescript
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';

const exporter = new OTLPTraceExporter({
  url: 'http://localhost:4318/v1/traces',
});
```

**Pros**: Full distributed trace visualization, service dependency maps, latency histograms.

**Cons**: Requires Docker, OTel integration prerequisite, overkill for single-user CLI.

#### P4.3 — Grafana + Prometheus (dashboards and alerts)

For metrics dashboards, expose a `/metrics` endpoint in Prometheus format:

```typescript
// src/server/metrics.ts
app.get('/api/metrics', (c) => {
  return c.text(`
# HELP pistachio_llm_calls_total Total LLM API calls
# TYPE pistachio_llm_calls_total counter
pistachio_llm_calls_total{provider="${session.currentProviderId}",model="${session.currentModelId}"} ${llmCallCount}

# HELP pistachio_tokens_total Total tokens consumed
# TYPE pistachio_tokens_total counter
pistachio_tokens_total{direction="input"} ${session.totalInputTokens}
pistachio_tokens_total{direction="output"} ${session.totalOutputTokens}

# HELP pistachio_session_cost_usd Estimated session cost
# TYPE pistachio_session_cost_usd gauge
pistachio_session_cost_usd ${session.estimateCost()}

# HELP pistachio_active_sessions Active session count
# TYPE pistachio_active_sessions gauge
pistachio_active_sessions ${activeSessions}

# HELP pistachio_memory_heap_bytes Heap memory usage
# TYPE pistachio_memory_heap_bytes gauge
pistachio_memory_heap_bytes ${process.memoryUsage().heapUsed}
  `);
});
```

**Pros**: Industry standard, alerting via Grafana, historical data retention.

**Cons**: Infrastructure overhead (Prometheus + Grafana), only useful for server mode.

---

## 4. Implementation Sketches

### 4.1 JSONL Trace File (`src/core/tracer.ts`)

See P1 section above for the complete implementation sketch. Key design decisions:

1. **Append-only JSONL** — no rotation needed for trace files; they're meant for post-hoc analysis
2. **Fire-and-forget writes** — `WriteStream.write()` is non-blocking, won't slow agent execution
3. **Trace ID propagation** — pass `traceId` through `CallInput` so all nested operations share the same trace
4. **Optional** — controlled via config flag `config.get('tracing')`, default off

### 4.2 OpenTelemetry Spans

See P2 section above. Key integration points:

1. **`AgentCoreV2.chat()`** — root span per turn
2. **`LLMStream.generate()` / `.stream()`** — child span per LLM call
3. **`makeStepHandler.onStepFinish()`** — child span per tool execution
4. **`orchestrator.orchestrate()`** — root span for pipeline, child spans per stage

### 4.3 Reasoning Capture

For models without extended thinking, capture the implicit reasoning from tool call patterns:

```typescript
// After each turn, build a reasoning trace from the step log
function buildReasoningTrace(stepLog: StepLogEntry[]): string {
  return stepLog.map(entry =>
    `Step ${entry.step}: Called ${entry.tool}(${entry.argsSummary}) → ${entry.resultSummary}${entry.error ? ' [ERROR]' : ''}`
  ).join('\n');
}
```

This provides a tool-call-chain trace that shows the agent's decision path even without explicit reasoning output.

### 4.4 Enhanced Health Endpoint

See P0.3 for the implementation. Additional fields to consider:

```typescript
{
  // ... basic fields
  llm: {
    provider: session.currentProviderId,
    model: session.currentModelId,
    totalCalls: llmCallCount,
    totalTokens: session.totalInputTokens + session.totalOutputTokens,
    estimatedCost: session.estimateCost(),
  },
  agent: {
    activeProfile: agent?.profile?.name ?? 'none',
    turnCount: agent?.turnCount ?? 0,
    lastTurnInterrupted: agent?.wasLastTurnInterrupted() ?? false,
  }
}
```

### 4.5 Per-Tool Latency Tracking

**File**: `src/tools/ai-sdk-adapter.ts`

Wrap the tool `execute` function to measure wall-clock time:

```typescript
function wrapWithTiming(tool: Tool, tracer?: Tracer): Tool {
  const originalExecute = tool.execute;
  return {
    ...tool,
    execute: async (args: any, context: any) => {
      const start = performance.now();
      try {
        const result = await originalExecute(args, context);
        const durationMs = Math.round(performance.now() - start);
        tracer?.trace('tool.call.end', {
          tool: tool.name,
          durationMs,
          success: true,
        });
        return result;
      } catch (error) {
        const durationMs = Math.round(performance.now() - start);
        tracer?.trace('tool.call.end', {
          tool: tool.name,
          durationMs,
          success: false,
          error: String(error),
        });
        throw error;
      }
    },
  };
}
```

---

## 5. External Tools Evaluation

| Tool | Type | Best For | Effort | Cost |
|------|------|----------|--------|------|
| **Langfuse** | AI observability platform | LLM cost tracking, prompt evaluation, user feedback | Medium (SDK integration) | Free tier available, paid for volume |
| **Jaeger** | Distributed tracing | Visualizing multi-agent pipeline spans | High (requires OTel + Docker) | Free (self-hosted) |
| **pm2** | Process manager | Auto-restart, memory limits, log management | Low (`npm install pm2`) | Free |
| **Grafana + Prometheus** | Metrics dashboard | Historical metrics, alerting, SLOs | High (infrastructure) | Free (self-hosted) |
| **Pino** | Structured logger | Replace Winston with faster, lower-overhead JSON logging | Medium (migration) | Free |
| **systemd** | Process manager (Linux) | Service management on Linux servers | Low (unit file) | Free |
| **Better Stack** | Log management | Hosted log search, alerts | Low (HTTP log transport) | Free tier available |

### Recommendation

For Pistachio's current scale (single-user CLI + optional server):

1. **Start with**: P0 quick wins + P1 JSONL tracer (built-in, no dependencies)
2. **If running server mode**: Add pm2 + enhanced health endpoint
3. **If debugging multi-agent pipelines**: Add Langfuse (purpose-built for LLM apps)
4. **If enterprise deployment**: Add OpenTelemetry + Jaeger for full distributed tracing

---

## 6. Configuration Additions

### New config fields for `src/core/config.ts`

```typescript
// Add to ConfigSchema:
interface ConfigSchema {
  // ... existing fields

  /** Enable JSONL trace file output (.agent/logs/trace.jsonl). Default: false. */
  tracing: boolean;

  /** OpenTelemetry OTLP endpoint for span export. Empty = disabled. */
  otelEndpoint: string;

  /** Langfuse configuration for AI observability. */
  langfuse?: {
    publicKey: string;
    secretKey: string;
    baseUrl?: string;  // Self-hosted Langfuse
  };

  /** Memory warning threshold (fraction of heap total). Default: 0.85. */
  memoryWarnThreshold: number;
}
```

```typescript
// Add to schema object:
tracing: {
  type: 'boolean',
  default: false,
},
otelEndpoint: {
  type: 'string',
  default: '',
},
langfuse: {
  type: 'object',
  properties: {
    publicKey: { type: 'string' },
    secretKey: { type: 'string' },
    baseUrl: { type: 'string' },
  },
},
memoryWarnThreshold: {
  type: 'number',
  default: 0.85,
},
```

### Environment variable overrides

| Variable | Purpose |
|----------|---------|
| `PISTACHIO_TRACING=1` | Enable JSONL trace file |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | OpenTelemetry endpoint (standard env var) |
| `LANGFUSE_PUBLIC_KEY` | Langfuse public key |
| `LANGFUSE_SECRET_KEY` | Langfuse secret key |

---

## Summary: Implementation Roadmap

| Priority | Item | Effort | Dependencies |
|----------|------|--------|--------------|
| **P0.1** | Always collect step logs | 15 min | None |
| **P0.2** | Wall-clock timing in step handler | 15 min | None |
| **P0.3** | Enhanced `/api/health` | 10 min | None |
| **P0.4** | Log LLM call duration | 10 min | None |
| **P0.5** | Trace IDs in log entries | 20 min | None |
| **P1** | JSONL structured trace file | 2-3 hrs | P0.5 (trace IDs) |
| **P2** | OpenTelemetry integration | 1-2 days | P1 (trace design) |
| **P3** | Process health (pm2, shutdown, watchdog) | 1 day | None |
| **P4** | External dashboards (Langfuse/Jaeger) | 2-3 days | P2 (OTel) for Jaeger |

**Recommended starting point**: P0.1 → P0.4 → P0.5 → P1. This gives you structured traces with timing data in under a day, with no external dependencies.
