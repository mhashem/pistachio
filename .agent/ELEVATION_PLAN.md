# Pistachio Elevation Plan — v0.7 → v0.9

> **Scope**: Sprints 21–29 · Based on OPENCODE_PATTERNS_ANALYSIS.md deep-dive + full codebase audit
> **Current state**: v0.1.25 · 315 tests · 24 suites · 19 core tools · strong foundations
> **Goal**: Bring Pistachio to production-grade parity with OpenCode's `llm.ts` architecture —
> then extend beyond it with native git tools, semantic code intelligence, and observability.

---

## Guiding Principles

1. **Feasibility first** — every sprint is self-contained and independently releasable.
2. **Don't break what works** — token management, snapshots, HITL, loop detection stay untouched.
3. **Additive, not invasive** — new modules are extracted from existing code; `AgentCoreV2` is never deleted, only thinned.
4. **Tests ship with features** — every sprint includes tests; no sprint is done without green CI.

---

## Tier 1 — LLM Architecture Elevation (Sprints 21–24)

> **Why first**: These four sprints close every `🔴 High` gap from OPENCODE_PATTERNS_ANALYSIS.md.
> Together they transform `AgentCoreV2` from a monolith into a composable pipeline.
> All downstream sprints (resilience, git tools, observability) benefit from this foundation.

---

### Sprint 21: LLM Stream Module + Parallel Init
**Version**: v0.1.26 · **Effort**: Medium (2–3 days) · **Risk**: Low (additive)

#### Problem
LLM call logic (`streamText`, `generateText`, loop detection, step counting) is embedded in `AgentCoreV2.chat()` and `AgentCoreV2.streamChat()`. This makes it impossible to:
- Add pre-call transformations (provider transforms, plugin hooks)
- Test LLM call logic independently of the agent state machine
- Reuse the call layer for compact/summarization without code duplication

#### Solution
Extract into a pure `LLMStream` namespace module — stateless, accepts typed input, returns typed output.

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/core/llm-stream.ts` | New namespace module |
| MODIFY | `src/core/agent.ts` | Delegate `streamText`/`generateText` to `LLMStream.stream()` |
| CREATE | `src/core/__tests__/llm-stream.test.ts` | Unit tests for the module |

#### Key Implementation

```typescript
// src/core/llm-stream.ts
export namespace LLMStream {

  export interface StreamInput {
    model: LanguageModel;
    system: string;
    messages: ModelMessage[];
    tools: ToolSet;
    options?: {
      maxSteps?: number;
      temperature?: number;
      topP?: number;
      topK?: number;
    };
    onStepFinish?: (step: StepResult) => void;
    onError?: (error: Error) => void;
  }

  export interface StreamOutput {
    text: string;
    finishReason: string;
    response: { messages: ModelMessage[] };
  }

  // Phase 1: Parallel initialization of dependencies
  async function resolveOptions(input: StreamInput): Promise<ResolvedOptions> {
    const [modelInfo, configDefaults] = await Promise.all([
      resolveModelInfo(input.model),   // model caps, provider id
      resolveConfigDefaults(),          // config store lookup
    ]);
    return { modelInfo, configDefaults };
  }

  export async function stream(input: StreamInput): Promise<StreamOutput> {
    const resolved = await resolveOptions(input);

    return generateText({
      model: input.model,
      system: input.system,
      messages: input.messages,
      tools: input.tools,
      maxSteps: input.options?.maxSteps ?? DEFAULT_MAX_STEPS,
      temperature: input.options?.temperature,
      onStepFinish: input.onStepFinish,
    });
  }

  export async function* streamIterator(input: StreamInput): AsyncIterable<string> {
    const resolved = await resolveOptions(input);

    const result = streamText({
      model: input.model,
      system: input.system,
      messages: input.messages,
      tools: input.tools,
      maxSteps: input.options?.maxSteps ?? DEFAULT_MAX_STEPS,
      temperature: input.options?.temperature,
      onStepFinish: input.onStepFinish,
      onError: input.onError,
    });

    for await (const chunk of result.textStream) {
      yield chunk;
    }
  }
}
```

#### AgentCoreV2 after refactor
```typescript
// agent.ts — delegates to LLMStream, keeps message management + token logic
async chat(userInput: string): Promise<string> {
  this.appendUserMessage(userInput);
  const messages = this.tokenManager.pruneMessages(this._messages, MAX_TOKENS);

  const result = await LLMStream.stream({
    model: this.model,
    system: this.systemPrompt,
    messages,
    tools: this.tools,
    options: { maxSteps: this.maxSteps },
    onStepFinish: (step) => this.handleStep(step),
  });

  this.persistMessages(result.response.messages);
  return result.text;
}
```

#### Tests
- `LLMStream.stream()` delegates to `generateText` with correct params
- Parallel init fires both resolvers concurrently
- `streamIterator` yields chunks and completes
- Loop detection still works via `onStepFinish` hook

---

### Sprint 22: Provider Transform Layer + Model Middleware
**Version**: v0.1.27 · **Effort**: Medium-High (3–4 days) · **Risk**: Low (additive middleware)

#### Problem
Every provider has quirks: Anthropic supports cache_control for 90% cost savings on repeated system prompts; Gemini has reasoning_effort; OpenAI has `store: false`; Ollama doesn't support certain message parts. Currently these are all handled by raw pass-through — no normalization, no caching, no per-provider defaults.

#### Solution
Build a `ProviderTransform` strategy namespace + wrap the language model with AI SDK middleware.

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/providers/transform.ts` | ProviderTransform namespace |
| MODIFY | `src/core/llm-stream.ts` | Wrap model with middleware |
| MODIFY | `src/providers/ai-sdk/index.ts` | Expose provider ID on returned model |
| CREATE | `src/providers/__tests__/transform.test.ts` | Tests |

#### Key Implementation

```typescript
// src/providers/transform.ts
export namespace ProviderTransform {

  export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'ollama' | 'unknown';

  // Provider-specific option defaults injected into every stream call
  export function options(providerId: ProviderId): Partial<LLMOptions> {
    switch (providerId) {
      case 'openai':    return { /* no store by default */ };
      case 'anthropic': return { temperature: 1 };         // Claude default
      case 'gemini':    return { temperature: 0.8 };
      case 'ollama':    return { temperature: 0.7 };
      default:          return {};
    }
  }

  // Max output tokens per provider (used for context window planning)
  export function maxOutputTokens(providerId: ProviderId, modelId: string): number {
    if (providerId === 'anthropic') return 8192;
    if (providerId === 'gemini' && modelId.includes('2.0')) return 8192;
    return 4096;
  }

  // Message normalization: strip provider-unsupported parts, inject Anthropic caching
  export function messages(
    prompt: ModelMessage[],
    providerId: ProviderId,
    systemPrompt: string
  ): { system: SystemContent; messages: ModelMessage[] } {

    if (providerId === 'anthropic') {
      return injectAnthropicCaching(prompt, systemPrompt);
    }

    return {
      system: systemPrompt,
      messages: prompt,
    };
  }

  // Anthropic: 2-part system prompt → cache_control on last block = cache hit
  // This saves ~90% of token cost for the system prompt on repeated turns.
  function injectAnthropicCaching(messages: ModelMessage[], system: string) {
    const parts = splitSystemForCaching(system);
    // The AI SDK anthropic provider accepts cache_control via providerOptions
    return {
      system: [
        { type: 'text', text: parts[0] },
        { type: 'text', text: parts[1] ?? '', providerOptions: {
            anthropic: { cacheControl: { type: 'ephemeral' } }
        }},
      ],
      messages,
    };
  }

  function splitSystemForCaching(system: string): [string, string] {
    // Split at ## Project Memory boundary (or at 50% if no landmark)
    const idx = system.indexOf('\n## Project Memory');
    if (idx > -1) return [system.slice(0, idx), system.slice(idx)];
    const mid = Math.floor(system.length / 2);
    return [system.slice(0, mid), system.slice(mid)];
  }
}
```

```typescript
// In LLMStream.stream() — wrap model with middleware
const wrappedModel = wrapLanguageModel({
  model: input.model,
  middleware: [{
    async transformParams(args) {
      if (args.type === 'stream' || args.type === 'generate') {
        const transformed = ProviderTransform.messages(
          args.params.prompt ?? [],
          resolvedProviderId,
          input.system,
        );
        args.params.prompt = transformed.messages;
        args.params.system = transformed.system as any;
      }
      return args.params;
    },
  }],
});
```

#### Tests
- `ProviderTransform.options('anthropic')` returns correct defaults
- `ProviderTransform.messages()` injects cache_control for Anthropic
- `ProviderTransform.messages()` passes through unchanged for non-Anthropic
- Middleware correctly intercepts and transforms params
- `maxOutputTokens()` returns correct values per provider

---

### Sprint 23: LLM-Level Hook System
**Version**: v0.1.28 · **Effort**: Medium (2–3 days) · **Risk**: Low

#### Problem
Pistachio's `HookRunner` fires on tool lifecycle events only. There are no hooks at the LLM call level. This means external plugins cannot:
- Inject project-specific guidance into the system prompt per turn
- Override temperature/topP for specific task types
- Add custom auth headers for enterprise proxies or observability services

#### Solution
A lightweight `LLMHooks` class with three trigger points, wired into `LLMStream` as a chain-of-responsibility.

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/hooks/llm-hooks.ts` | LLMHooks class |
| MODIFY | `src/core/llm-stream.ts` | Wire hooks before stream invocation |
| MODIFY | `src/cli.ts` | Create `LLMHooks` instance, pass to `LLMStream` |
| MODIFY | `src/core/agent.ts` | Pass `llmHooks` through to LLMStream |
| CREATE | `src/hooks/__tests__/llm-hooks.test.ts` | Tests |

#### Key Implementation

```typescript
// src/hooks/llm-hooks.ts

export interface SystemTransformHook {
  transform(system: string, context: LLMHookContext): Promise<string>;
}

export interface ParamsTransformHook {
  transform(params: LLMParams, context: LLMHookContext): Promise<LLMParams>;
}

export interface HeadersTransformHook {
  transform(headers: Record<string, string>, context: LLMHookContext): Promise<Record<string, string>>;
}

export interface LLMHookContext {
  providerId: string;
  modelId: string;
  turnIndex: number;
}

export class LLMHooks {
  private systemHooks: SystemTransformHook[] = [];
  private paramsHooks: ParamsTransformHook[] = [];
  private headersHooks: HeadersTransformHook[] = [];

  registerSystemHook(hook: SystemTransformHook): this {
    this.systemHooks.push(hook);
    return this;
  }

  registerParamsHook(hook: ParamsTransformHook): this {
    this.paramsHooks.push(hook);
    return this;
  }

  registerHeadersHook(hook: HeadersTransformHook): this {
    this.headersHooks.push(hook);
    return this;
  }

  async runSystem(system: string, ctx: LLMHookContext): Promise<string> {
    let result = system;
    for (const hook of this.systemHooks) {
      result = await hook.transform(result, ctx);
    }
    return result;
  }

  async runParams(params: LLMParams, ctx: LLMHookContext): Promise<LLMParams> {
    let result = { ...params };
    for (const hook of this.paramsHooks) {
      result = await hook.transform(result, ctx);
    }
    return result;
  }

  async runHeaders(
    headers: Record<string, string>,
    ctx: LLMHookContext
  ): Promise<Record<string, string>> {
    let result = { ...headers };
    for (const hook of this.headersHooks) {
      result = await hook.transform(result, ctx);
    }
    return result;
  }
}
```

```typescript
// In LLMStream.stream() — before streamText call:
const ctx: LLMHookContext = { providerId, modelId, turnIndex };
const system = input.hooks ? await input.hooks.runSystem(input.system, ctx) : input.system;
const params = input.hooks ? await input.hooks.runParams(baseParams, ctx) : baseParams;
const headers = input.hooks ? await input.hooks.runHeaders({}, ctx) : {};
```

#### Extension Example (for future `.agent/plugins/`)
```typescript
// A plugin that appends "Today is YYYY-MM-DD" to the system prompt
hooks.registerSystemHook({
  async transform(system) {
    return system + `\n\nToday's date: ${new Date().toISOString().slice(0, 10)}`;
  },
});
```

#### Tests
- System hooks are chained in registration order
- Each hook receives the mutated output from the previous hook
- Empty hook chains return input unchanged
- Params and headers hooks work independently
- Error in one hook does not prevent subsequent hooks from running

---

### Sprint 24: Layered Config Pipeline
**Version**: v0.1.29 · **Effort**: Medium (2 days) · **Risk**: Low

#### Problem
Configuration is a flat `Conf` key-value store. Adding per-model or per-provider option overrides requires code changes. Users cannot save a "precise" variant (temperature=0.1) or "creative" variant (temperature=1.2) for a model.

#### Solution
A `ConfigPipeline` module that merges 4 layers: base (provider defaults) → provider → model → user variant. Uses simple object spread instead of adding `remeda` as a dependency (keeping the bundle lean).

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/core/config-pipeline.ts` | ConfigPipeline class |
| MODIFY | `src/core/config.ts` | Add per-model and variant config entries |
| MODIFY | `src/core/llm-stream.ts` | Replace ad-hoc options with ConfigPipeline.resolve() |
| CREATE | `src/core/__tests__/config-pipeline.test.ts` | Tests |

#### Key Implementation

```typescript
// src/core/config-pipeline.ts
export interface LLMOptions {
  temperature?: number;
  topP?: number;
  topK?: number;
  maxOutputTokens?: number;
  [key: string]: unknown;
}

export interface ConfigLayers {
  base?: LLMOptions;           // ProviderTransform.options(providerId)
  model?: LLMOptions;          // Per-model overrides from config store
  agent?: LLMOptions;          // Per-agent overrides (from .agent/config.json if present)
  variant?: LLMOptions;        // Named user variant (--variant flag)
}

export class ConfigPipeline {
  /**
   * Merge 4 config layers in ascending priority order.
   * Later layers override earlier layers — no deep merge, simple spread.
   */
  static resolve(layers: ConfigLayers): LLMOptions {
    return {
      ...(layers.base ?? {}),
      ...(layers.model ?? {}),
      ...(layers.agent ?? {}),
      ...(layers.variant ?? {}),
    };
  }

  /** Load per-model overrides from config store. */
  static getModelOverrides(modelId: string): LLMOptions {
    const cfg = config.get(`modelOverrides.${sanitizeKey(modelId)}`) as LLMOptions | undefined;
    return cfg ?? {};
  }

  /** Load named variant options. */
  static getVariant(variantName: string): LLMOptions {
    const variants: Record<string, LLMOptions> = {
      precise:   { temperature: 0.1, topP: 0.9 },
      balanced:  { temperature: 0.7 },
      creative:  { temperature: 1.2, topP: 0.95 },
    };
    return variants[variantName] ?? {};
  }
}
```

```typescript
// In LLMStream.stream():
const options = ConfigPipeline.resolve({
  base:    ProviderTransform.options(providerId),
  model:   ConfigPipeline.getModelOverrides(input.modelId),
  agent:   input.agentOptions ?? {},
  variant: input.variant ? ConfigPipeline.getVariant(input.variant) : {},
});
```

#### CLI Addition
```bash
pistachio config set-model-option claude-sonnet-4-6 temperature 0.2
pistachio chat --variant precise
```

#### Tests
- Layer merging: later layers override earlier layers
- Empty layers are treated as `{}`
- `getVariant('precise')` returns temperature=0.1
- `getModelOverrides()` reads from config store correctly
- `ConfigPipeline.resolve()` with all four layers merges correctly

---

## Tier 2 — Resilience & Self-Healing (Sprint 25)

### Sprint 25: Tool Self-Healing + Retry/Backoff + Proxy Compat
**Version**: v0.7.4 · **Effort**: Medium (2–3 days) · **Risk**: Low

#### Problem
Three related resilience gaps:
1. If the LLM outputs `ReadFile` (PascalCase), the tool lookup fails — no repair
2. No retry on transient API errors (rate limits, 529, network drops)
3. LiteLLM/Anthropic proxy fails when tool history exists but no active tools are registered

#### Solution
Add `experimental_repairToolCall` in `LLMStream`, an exponential backoff wrapper around the LLM call, and LiteLLM proxy detection.

#### Files
| Action | File | Notes |
|--------|------|-------|
| MODIFY | `src/core/llm-stream.ts` | Add repair + retry + proxy detection |
| MODIFY | `src/tools/ai-sdk-adapter.ts` | Register `invalid` no-op handler tool |
| CREATE | `src/core/__tests__/llm-stream-resilience.test.ts` | Tests |

#### Key Implementation

```typescript
// In LLMStream — tool call repair
experimental_repairToolCall: async ({ toolCall, error, tools }) => {
  // Strategy 1: case normalization
  const lower = toolCall.toolName.toLowerCase();
  if (lower !== toolCall.toolName && tools[lower]) {
    logger.warn(`Tool name case mismatch: "${toolCall.toolName}" → "${lower}"`);
    return { ...toolCall, toolName: lower };
  }
  // Strategy 2: graceful degradation to 'invalid' handler
  logger.warn(`Unknown tool "${toolCall.toolName}": routing to invalid handler`);
  return {
    ...toolCall,
    toolName: 'invalid',
    input: JSON.stringify({ tool: toolCall.toolName, error: error.message }),
  };
},
```

```typescript
// The 'invalid' no-op tool — registered in adaptTools()
const invalidTool = tool({
  description: 'Handles unrecognised tool calls',
  parameters: z.object({ tool: z.string(), error: z.string() }),
  execute: async ({ tool: toolName, error }) =>
    `Error: tool "${toolName}" is not available. Reason: ${error}. ` +
    `Available tools: ${Object.keys(tools).join(', ')}`,
});
```

```typescript
// Exponential backoff for transient failures
async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 3,
): Promise<T> {
  let lastError: Error;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      if (!isRetryable(error)) throw error;
      lastError = error;
      const delay = Math.min(1000 * 2 ** attempt, 10_000);
      logger.warn(`LLM call failed (attempt ${attempt + 1}/${maxRetries}), retrying in ${delay}ms`);
      await sleep(delay);
    }
  }
  throw lastError!;
}

function isRetryable(error: any): boolean {
  const retryableStatus = [429, 500, 502, 503, 529];
  return retryableStatus.includes(error?.status) || error?.code === 'ECONNRESET';
}
```

```typescript
// LiteLLM proxy detection
function isLiteLLMProxy(providerId: string): boolean {
  return (
    providerId === 'litellm' ||
    process.env.LITELLM_PROXY === '1' ||
    config.get('provider') === 'litellm'
  );
}

// Inject _noop tool if proxy detected + no active tools + prior tool history exists
if (isLiteLLMProxy(providerId) && Object.keys(resolvedTools).length === 0 && hasToolCalls(input.messages)) {
  resolvedTools['_noop'] = tool({
    description: 'No-op tool for proxy compatibility',
    parameters: z.object({}),
    execute: async () => 'ok',
  });
}
```

#### Tests
- Repair: `ReadFile` → `read_file` when case mismatch exists
- Repair: routes to `invalid` handler when tool genuinely doesn't exist
- `invalid` tool returns helpful error with available tool list
- Retry: retries on 429, 503, 529, ECONNRESET; gives up after 3 attempts
- Retry: does not retry on 400, 401 (non-retryable)
- Proxy detection: injects `_noop` when `LITELLM_PROXY=1` and tool history exists

---

## Tier 3 — Agent Capability Expansion (Sprints 26–27)

### Sprint 26: Native Git Tools
**Version**: v0.8.0 · **Effort**: Medium (2–3 days) · **Risk**: Low

#### Problem
All git operations currently require `run_shell_command` with HITL confirmation, even for read-only operations like `git status`. This is slow, verbose, and wastes a HITL dialog on safe reads. The agent also has to compose git commands from memory, with no structured output.

#### Solution
Six purpose-built git tools: 4 safe (status, diff, log, show) + 2 HITL (commit, stash). Each returns structured, formatted output. Uses `child_process.execFile('git', ...)` to avoid shell injection.

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/tools/git.ts` | All 6 git tools |
| MODIFY | `src/cli.ts` | Register git tools |
| MODIFY | `src/core/prompt-builder.ts` | Add git tools to Tool Selection Guide |
| CREATE | `src/tools/__tests__/git.test.ts` | Tests |

#### Key Implementation

```typescript
// src/tools/git.ts

export class GitStatusTool implements Tool {
  name = 'git_status';
  description = 'Show working tree status (staged, unstaged, untracked files). Use before git_commit.';
  isSafe = true;
  parameters = { type: 'object', properties: {}, required: [] };

  async execute(): Promise<string> {
    return runGit(['status', '--short', '--branch']);
  }
}

export class GitDiffTool implements Tool {
  name = 'git_diff';
  description = 'Show diff of unstaged changes (default) or staged changes (with staged=true). Can scope to a file path.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      staged: { type: 'boolean', description: 'Show staged (--cached) diff instead of unstaged.' },
      path:   { type: 'string',  description: 'Limit diff to this file path.' },
    },
    required: [],
  };

  async execute({ staged, path }: { staged?: boolean; path?: string }): Promise<string> {
    const args = ['diff'];
    if (staged) args.push('--cached');
    if (path) args.push('--', path);
    return runGit(args);
  }
}

export class GitLogTool implements Tool {
  name = 'git_log';
  description = 'Show recent git commit history. Default: last 10 commits, one-line format.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      limit: { type: 'number', description: 'Number of commits to show (default 10, max 50).' },
      path:  { type: 'string', description: 'Limit log to a specific file path.' },
    },
    required: [],
  };

  async execute({ limit = 10, path }: { limit?: number; path?: string }): Promise<string> {
    const n = Math.min(limit, 50);
    const args = ['log', `--oneline`, `-${n}`];
    if (path) args.push('--', path);
    return runGit(args);
  }
}

export class GitShowTool implements Tool {
  name = 'git_show';
  description = 'Show the diff and message for a specific commit hash.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      ref: { type: 'string', description: 'Commit hash or ref (e.g. HEAD, abc1234).' },
    },
    required: ['ref'],
  };

  async execute({ ref }: { ref: string }): Promise<string> {
    // Validate ref to prevent injection: only alphanumeric + HEAD/~^.
    if (!/^[a-zA-Z0-9~^./\-_]{1,80}$/.test(ref)) {
      return 'Error: invalid ref format.';
    }
    return runGit(['show', '--stat', ref]);
  }
}

export class GitCommitTool implements Tool {
  name = 'git_commit';
  description = 'Stage all changes and create a commit. Requires HITL approval. Always run git_status first.';
  isSafe = false;  // HITL: user must approve every commit
  parameters = {
    type: 'object',
    properties: {
      message: { type: 'string', description: 'Commit message.' },
      add_all: { type: 'boolean', description: 'Stage all changes (git add -A) before committing.' },
    },
    required: ['message'],
  };

  async execute({ message, add_all = true }: { message: string; add_all?: boolean }): Promise<string> {
    if (add_all) await runGit(['add', '-A']);
    return runGit(['commit', '-m', message]);
  }
}

export class GitStashTool implements Tool {
  name = 'git_stash';
  description = 'Stash or pop working tree changes. Use pop=true to restore stashed changes.';
  isSafe = false;  // HITL: destructive-ish operation
  parameters = {
    type: 'object',
    properties: {
      pop:     { type: 'boolean', description: 'If true, run git stash pop instead of push.' },
      message: { type: 'string',  description: 'Stash message (for push only).' },
    },
    required: [],
  };

  async execute({ pop = false, message }: { pop?: boolean; message?: string }): Promise<string> {
    if (pop) return runGit(['stash', 'pop']);
    const args = ['stash', 'push'];
    if (message) args.push('-m', message);
    return runGit(args);
  }
}

// Shared helper — uses execFile to avoid shell injection
async function runGit(args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd: process.cwd(), timeout: 10_000 }, (err, stdout, stderr) => {
      if (err) resolve(`git error: ${stderr || err.message}`);
      else resolve(stdout.trim() || '(no output)');
    });
  });
}
```

#### Prompt Guide Addition
```
| Read git status / history | `git_status`, `git_diff`, `git_log`, `git_show` |
| Commit staged changes      | `git_commit` — always run git_status first |
| Stash working tree changes | `git_stash` |
```

#### Rule addition
```
- Prefer `git_status` over `run_shell_command git status` — structured output, no HITL.
- Use `git_diff` with `staged=true` after staging files to verify what will be committed.
- Never run `git push` or `git rebase` — ask the user to do these manually.
```

#### Tests
- `git_status` returns short format branch info
- `git_diff` correctly passes `--cached` for staged mode
- `git_log` caps limit at 50
- `git_show` rejects invalid refs (injection protection)
- `git_commit` has `isSafe = false`
- `git_stash` pops when `pop=true`

---

### Sprint 27: Semantic Code Intelligence (Tree-sitter)
**Version**: v0.8.1 · **Effort**: High (4–5 days) · **Risk**: Medium (WASM + grammars)

#### Problem
`web-tree-sitter` is already in `package.json` (v0.26.5) and the `CodebaseIndexer` uses it — but the agent cannot call it as a tool. To navigate complex codebases the agent currently uses `search_files` (grep) + `read_file` — which burns context window reading entire files to find a single symbol definition.

#### Solution
Expose the existing indexer as a callable tool. Add `get_symbol_definition` and `find_references` tools backed by the Tree-sitter regex parser.

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/tools/code-intel.ts` | GetSymbolDefinitionTool, FindReferencesTool |
| MODIFY | `src/core/context-manager.ts` | Expose loaded indexer for tool injection |
| MODIFY | `src/cli.ts` | Pass indexer to code-intel tools |
| MODIFY | `src/core/prompt-builder.ts` | Add to Tool Selection Guide |
| CREATE | `src/tools/__tests__/code-intel.test.ts` | Tests |

#### Key Implementation

```typescript
// src/tools/code-intel.ts

export class GetSymbolDefinitionTool implements Tool {
  name = 'get_symbol_definition';
  description =
    'Find where a function, class, interface, type, or variable is defined. ' +
    'Returns the file path, line number, and the definition block (up to 30 lines). ' +
    'Use this instead of search_files + read_file when you need a specific symbol.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      symbol: { type: 'string', description: 'Symbol name to look up (exact or partial match).' },
      kind:   {
        type: 'string',
        enum: ['function', 'class', 'interface', 'type', 'variable', 'any'],
        description: 'Narrow by declaration kind. Defaults to "any".',
      },
    },
    required: ['symbol'],
  };

  constructor(private workspaceRoot: string, private indexer: CodebaseIndexer) {}

  async execute({ symbol, kind = 'any' }: { symbol: string; kind?: string }): Promise<string> {
    const map = await this.indexer.getRepoMap({ maxEntries: 5000 });
    const matches = map.entries.filter((e) => {
      if (kind !== 'any' && e.kind !== kind) return false;
      return e.name === symbol || e.name.includes(symbol);
    });

    if (matches.length === 0) return `No definition found for "${symbol}".`;

    const results: string[] = [];
    for (const match of matches.slice(0, 5)) {
      const filePath = path.relative(this.workspaceRoot, match.filePath);
      const content = await readFileWindow(match.filePath, match.line, match.line + 30);
      results.push(`\`${filePath}\` line ${match.line}:\n\`\`\`\n${content}\n\`\`\``);
    }
    return results.join('\n\n---\n\n');
  }
}

export class FindReferencesTool implements Tool {
  name = 'find_references';
  description =
    'Find all usages of a symbol across the codebase. ' +
    'Returns file paths and line numbers. Less precise than LSP but works without a language server.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      symbol:      { type: 'string',  description: 'Symbol name to search for.' },
      whole_word:  { type: 'boolean', description: 'Match whole word only (default: true).' },
    },
    required: ['symbol'],
  };

  constructor(private workspaceRoot: string) {}

  async execute({ symbol, whole_word = true }: { symbol: string; whole_word?: boolean }): Promise<string> {
    // Delegates to the existing SearchFilesTool logic with a formatted pattern
    const pattern = whole_word ? `\\b${escapeRegex(symbol)}\\b` : symbol;
    // (reuses src/tools/search.ts internals via shared grep function)
    const results = await grepWorkspace(this.workspaceRoot, pattern, { maxResults: 50 });
    if (results.length === 0) return `No references found for "${symbol}".`;
    return results.map((r) => `${r.file}:${r.line}:  ${r.content.trim()}`).join('\n');
  }
}
```

#### Prompt Guide Addition
```
| Find where a symbol is defined | `get_symbol_definition` — faster than search_files + read_file |
| Find all usages of a symbol    | `find_references` — regex-backed cross-codebase search |
```

#### Tests
- `get_symbol_definition('AgentCoreV2')` finds the class definition
- Kind filtering works (`kind='class'` excludes functions)
- Returns up to 5 matches, each with file path and code block
- `find_references` returns correct file:line format
- Whole word matching prevents partial matches

---

## Tier 4 — Observability (Sprint 28)

### Sprint 28: Structured Telemetry + Session Cost Tracking
**Version**: v0.1.30 · **Effort**: Medium (2–3 days) · **Risk**: Low

#### Problem
- Winston logs are unstructured (file-only), not queryable by session/turn/tool
- No cost visibility — users don't know how many tokens/dollars each turn costs
- AI SDK has `experimental_telemetry` but it's not wired

#### Solution
Part A: Add session + turn metadata to every log line.
Part B: Track per-turn token cost and display in the StatusBar + timing footer.

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/core/session.ts` | Session ID + turn counter singleton |
| MODIFY | `src/core/logger.ts` | Inject session/turn tags into every log entry |
| MODIFY | `src/core/llm-stream.ts` | Capture usage metadata from StreamOutput |
| MODIFY | `src/core/agent.ts` | Expose `getLastTurnCost()` |
| MODIFY | `src/ui/App.tsx` | Show cost in timing footer |
| MODIFY | `src/ui/StatusBar.tsx` | Show cumulative session cost |
| CREATE | `src/core/__tests__/session.test.ts` | Tests |

#### Key Implementation

```typescript
// src/core/session.ts
export const session = {
  id: generateSessionId(),    // "s-" + timestamp + random
  turnIndex: 0,
  totalInputTokens: 0,
  totalOutputTokens: 0,

  nextTurn(): number { return ++this.turnIndex; },

  recordUsage(input: number, output: number): void {
    this.totalInputTokens += input;
    this.totalOutputTokens += output;
  },

  /** Rough cost estimate in USD. Prices are approximate. */
  estimateCost(providerId: string, modelId: string): number {
    const prices = PRICE_TABLE[providerId]?.[modelId] ?? PRICE_TABLE.default;
    return (
      (this.totalInputTokens / 1_000_000) * prices.input +
      (this.totalOutputTokens / 1_000_000) * prices.output
    );
  },
};

// Price table (approximate, 2026 rates — update as needed)
const PRICE_TABLE: Record<string, Record<string, { input: number; output: number }>> = {
  anthropic: {
    'claude-sonnet-4-6': { input: 3.0, output: 15.0 },
    'claude-haiku-4-5':  { input: 0.8, output: 4.0  },
  },
  openai: {
    'gpt-4o':    { input: 5.0, output: 15.0 },
    'gpt-4o-mini': { input: 0.15, output: 0.6 },
  },
  gemini: {
    'gemini-2.0-flash': { input: 0.1, output: 0.4 },
  },
  default: { '': { input: 0, output: 0 } },
};
```

```typescript
// In LLMStream — capture usage from StreamOutput
const usage = result.usage;
session.recordUsage(usage?.promptTokens ?? 0, usage?.completionTokens ?? 0);
```

```typescript
// In App.tsx timing footer — show per-turn cost
const turnCost = agent.getLastTurnCost();
const costStr = turnCost > 0 ? ` · ~$${turnCost.toFixed(4)}` : '';
// Rendered as: "◷ 3.2s · ~$0.0021"
```

#### Tests
- `session.id` is unique across two session instances
- `session.nextTurn()` increments monotonically
- `session.recordUsage()` accumulates correctly
- `session.estimateCost('anthropic', 'claude-sonnet-4-6')` uses correct price
- Unknown provider/model falls back to `default` (returns 0)

---

## Tier 5 — UI/UX Polish (Sprint 29)

### Sprint 29: In-Session Model Switching + /settings Menu + Compact Improvements
**Version**: v0.1.33 · **Effort**: High (3–4 days) · **Risk**: Medium (UI state changes)

#### Problem
- `config set provider/model` requires restarting the session — no mid-session switching
- `/settings` is mentioned in `/help` but not implemented
- `/compact` shows compaction % but doesn't show what was preserved
- Status bar shows only % context — no cost or turn counter

#### Solution
Implement `/settings` as a navigable Ink menu for model/provider/confirm-mode changes.
Add in-session model switch via `/model <name>` slash command.
Enrich the status bar and compact output.

#### Files
| Action | File | Notes |
|--------|------|-------|
| CREATE | `src/ui/SettingsMenu.tsx` | Full settings menu component |
| MODIFY | `src/ui/App.tsx` | Add `settings` AppPhase; wire /settings + /model commands |
| MODIFY | `src/ui/StatusBar.tsx` | Show turn counter + estimated cost |
| MODIFY | `src/core/slash-commands.ts` | Add `/model`, `/settings`, `/cost` slash commands |
| CREATE | `src/ui/__tests__/SettingsMenu.test.tsx` | Tests |

#### SettingsMenu Design
```
╭─────────────────────────────────────────────────────────────────╮
│  ⚙  settings                                                     │
│                                                                  │
│  Provider     [anthropic ▾]                                      │
│  Model        [claude-sonnet-4-6 ▾]                              │
│  Auto-confirm [off]                                              │
│  Theme        [dark]                                             │
│                                                                  │
│  ↑↓ navigate · Enter change · Esc close                          │
╰─────────────────────────────────────────────────────────────────╯
```

#### /model Slash Command
```
/model claude-haiku-4-5
→ Switches model mid-session without restart.
→ Reinitializes AgentCoreV2 with new model (history preserved).
→ Shows: "  ✔  Switched to claude-haiku-4-5"
```

#### Enriched Status Bar
```
Before:  claude-sonnet-4-6 · anthropic · 42% ctx · idle
After:   claude-sonnet-4-6 · anthropic · 42% ctx · turn 7 · ~$0.08 · idle
```

#### Compact Improvements
Show what was summarized and what the new history length is:
```
  ✔  Compaction complete. Context now 12% full.
     Summarized 47 messages → 2 (summary + system).
     Summary: "The user asked me to implement X, Y, Z..."
```

---

## Summary Table

| Sprint | Title | Version | Files | Key Gain | Risk |
|--------|-------|---------|-------|----------|------|
| 21 | LLM Stream Module | v0.1.26 | 3 | Testable LLM layer, parallel init | Low |
| 22 | Provider Transforms + Middleware | v0.1.27 | 4 | Anthropic caching, provider defaults | Low |
| 23 | LLM-Level Hooks | v0.1.28 | 5 | Plugin extensibility | Low |
| 24 | Config Pipeline (4-layer) | v0.1.29 | 4 | Per-model overrides, variants | Low |
| 25 | Self-Healing + Retry + Proxy | v0.7.4 | 3 | Resilience, tool repair | Low |
| 26 | Native Git Tools | v0.8.0 | 4 | 6 git tools, no HITL on reads | Low |
| 27 | Semantic Code Intelligence | v0.8.1 | 5 | Symbol definition, find_references | Medium |
| 28 | Telemetry + Cost Tracking | v0.1.30 | 6 | Session cost, structured logs | Low |
| 29 | Model Switching + /settings | v0.1.33 | 5 | In-session flexibility | Medium |

**Total estimated new tests**: ~90 (averaging ~10 per sprint)
**End state**: ~405 tests · 33 suites

---

## What Is NOT Planned (and Why)

| Item | Reason |
|------|--------|
| OpenTelemetry (`@opentelemetry/*`) | Heavy dependency (6+ packages); Sprint 28 covers 90% of the value with simple session tracking |
| `remeda` / `effect` / `neverthrow` | `remeda`'s `pipe` + `mergeDeep` is replaceable with `{...spread}` for the 4-layer config |
| Full LSP integration | Tree-sitter WASM is already present and sufficient for 80% of navigation needs; full LSP is a separate project |
| GraphQL client | No use case in core agent functionality |
| Database persistence | In-memory session model is correct for a CLI tool; `.agent/sessions/*.json` handles persistence |
| MCP server lifecycle (auto-restart) | Low signal/noise ratio; MCP failures are already non-fatal |
| Multi-pane UI | Ink single-pane is correct for a terminal tool; complexity not justified |

---

*Plan written: 2026-02-22 · Based on v0.1.25 codebase + OPENCODE_PATTERNS_ANALYSIS.md*
