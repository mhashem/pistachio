# Pistachio Testing Standards

> Reference guide for all test conventions, patterns, and best practices.

## 1. File Organization

- Tests live in `__tests__/` directories colocated with source modules:
  - `src/core/__tests__/` for core module tests
  - `src/tools/__tests__/` for tool tests
  - `src/ui/__tests__/` for UI component tests
  - `src/__tests__/` for top-level integration/e2e tests
- Naming: `<module>.test.ts` (e.g., `agent.test.ts`, `session-store.test.ts`)
- **ESM imports**: Always use `.js` extensions in test imports (TypeScript `moduleResolution: NodeNext`)
  ```ts
  import { AgentCoreV2 } from '../agent.js';
  import { TokenManager } from '../token-manager.js';
  ```

## 2. Mock Patterns

### Logger (always mock)
Every test file that imports a module using `logger` must mock it:
```ts
vi.mock('../logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));
```
Depth-relative path varies: `../../core/logger.js` from tools, `../logger.js` from core.

### LLM Model (MockLanguageModelV3)
```ts
import { MockLanguageModelV3, simulateReadableStream } from 'ai/test';

const model = new MockLanguageModelV3({
  doGenerate: async () => ({
    content: [{ type: 'text', text: 'response' }],
    finishReason: { unified: 'stop', raw: undefined },
    usage: { inputTokens: 10, outputTokens: 5 },
    warnings: [],
  }),
}) as LanguageModel;
```

### Filesystem
- **Unit tests**: `vi.mock('fs')` or `vi.mock('fs/promises')`
- **Integration tests**: Real tmpDir with cleanup
  ```ts
  let tmpDir: string;
  beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pistachio-test-')); });
  afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });
  ```

### Session Singleton
```ts
vi.mock('../session.js', () => ({
  session: {
    recordUsage: vi.fn(),
    checkBudget: vi.fn(),
    getLastCallCost: vi.fn().mockReturnValue(0),
    estimateCost: vi.fn().mockReturnValue(0),
    lastInputTokens: 0,
    lastOutputTokens: 0,
  },
}));
```

### Model Registry
```ts
vi.mock('../model-registry.js', () => ({
  getModelCapabilities: vi.fn().mockReturnValue({
    contextWindow: 128_000,
    maxOutputTokens: 4096,
    inputPrice: 0,
    outputPrice: 0,
  }),
  selectCompactionModel: vi.fn(),
}));
```

### Telemetry Spans
```ts
vi.mock('../telemetry/spans.js', () => ({
  traceAgentTurn: vi.fn((_name, _turn, fn) => fn()),
  traceLLMCall: vi.fn((_method, _turn, fn) => fn()),
}));
```

### Orchestration Modules (triage, agent-factory)
```ts
vi.mock('../triage.js', () => ({ triageTask: vi.fn() }));
vi.mock('../agent-factory.js', () => ({ createPipelineAgent: vi.fn() }));
```

## 3. Factory Functions

### createTextModel
Cycles through text responses on successive `doGenerate` / `doStream` calls:
```ts
function createTextModel(responses: string[]): LanguageModel {
  let callIndex = 0;
  return new MockLanguageModelV3({
    doGenerate: async () => {
      const text = responses[callIndex++] || 'default response';
      return {
        content: [{ type: 'text', text }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: { inputTokens: 10, outputTokens: 5 },
        warnings: [],
      } as any;
    },
  }) as LanguageModel;
}
```

### createToolCallingModel
First call returns a tool-call, subsequent calls return text:
```ts
function createToolCallingModel(toolCallName, toolCallArgs, finalText): LanguageModel
```

### createMockTool
Pistachio Tool interface factory:
```ts
function createMockTool(overrides: Partial<Tool> = {}): Tool {
  return {
    name: 'test_tool',
    description: 'A test tool',
    isSafe: true,
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    execute: vi.fn().mockResolvedValue('tool result'),
    ...overrides,
  };
}
```

### makeMessage / makeToolCallGroup
For TokenManager and pruning tests:
```ts
function makeMessage(role: string, content: string, extra?: Partial<Message>): Message
function makeToolCallGroup(assistantContent: string, toolResult: string): Message[]
```

### makeConfig (Orchestrator)
```ts
function makeConfig(overrides?: Partial<OrchestratorConfig>): OrchestratorConfig {
  return { model: {} as LanguageModel, context: {}, skills: [], tools: {} as ToolSet, maxPipelineRetries: 0, ...overrides };
}
```

## 4. AI SDK v6 Specifics

| Concept | Correct (v6) | Wrong (v5) |
|---------|-------------|------------|
| Tool definition | `tool({ inputSchema: jsonSchema({...}) })` | `tool({ parameters: z.object({}) })` |
| Mock tool call args | `input: JSON.stringify(args)` | `args: args` |
| Stream text chunk | `{ type: 'text-delta', delta: text }` | `{ type: 'text-delta', textDelta: text }` |
| Step limiting | `stopWhen: stepCountIs(N)` | `maxSteps: N` |
| Model messages | `ModelMessage` | `CoreMessage` |
| Tool result output | `{ type: 'text', value: string }` | plain string |

## 5. Performance Tests

- Always add `{ timeout: 30_000 }` to prevent flaky vitest timeouts.
- Use `Date.now()` for timing; **never** use fake timers for performance tests.
- Include a warmup call before timing to eliminate JIT/module-load overhead:
  ```ts
  fn(); // warmup
  const start = Date.now();
  fn(); // measured
  expect(Date.now() - start).toBeLessThan(threshold);
  ```
- Set thresholds at 5-10x expected time to avoid CI flakiness.

## 6. Integration Tests

- Multi-step: setup -> execute -> verify pattern.
- Use real SQLite (tmpDir) for session/DB tests.
- Cleanup in `afterEach` (rm tmpDir, close DB, reset singletons).
- Mock the LLM, not the component under test.

## 7. Error Testing

- Async throws: `await expect(fn()).rejects.toThrow('message')`
- Retry with fake timers:
  ```ts
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  // Advance past backoff delay before asserting
  const promise = withRetry(fn);
  await vi.advanceTimersByTimeAsync(delay);
  await promise;
  ```
- Always restore real timers in `afterEach`.

## 8. Test Isolation

- `vi.clearAllMocks()` in `beforeEach` for mock-heavy suites.
- `_resetDepth()` for orchestration tests (resets the global depth counter).
- Close DB handles in `afterEach` to prevent SQLite lock warnings.
- Delete env vars in `afterEach`: `delete process.env.VAR_NAME`.

## 9. Real vs Mock Decision Matrix

| Component | Real | Mock | Reason |
|-----------|------|------|--------|
| LLM / Model | | X | Never call real APIs in tests |
| Logger | | X | Avoid noisy output, verify log calls if needed |
| child_process | | X | Don't run real shell commands |
| Session singleton | | X | Avoids state leaks between tests |
| Model registry | | X | Avoids requiring real model config |
| Telemetry spans | | X | Avoid OTel dependency, just verify calls |
| SQLite (SessionStore) | X | | Real DB in tmpDir for correctness |
| TokenManager | X | | Pure computation, no side effects |
| PauseGate | X | | Promise-based, no external deps |
| Reflexion memory | X | | Pure data structure, no side effects |
| FileChunker | X | | Pure computation |
| VectorStore | X | | Real SQLite in `:memory:` or tmpDir |

## 10. Test Categories

| Category | Location | Focus |
|----------|----------|-------|
| **Unit** | `<module>/__tests__/<module>.test.ts` | Single function/class isolation |
| **Performance** | `src/__tests__/performance.test.ts` | Timing regression guards |
| **Reasoning** | `src/core/__tests__/agent-reasoning.test.ts` | Orchestration decision verification |
| **Workflow** | `src/core/__tests__/workflow-integration.test.ts` | Multi-component integration flows |
| **Regression** | `src/core/__tests__/behavioral-regression.test.ts` | Edge cases and error recovery |
