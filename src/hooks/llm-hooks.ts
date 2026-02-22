/**
 * LLMHooks — chain-of-responsibility for LLM call-level transforms.
 *
 * Three trigger points (fired in registration order, before each LLM call):
 *   1. system.transform  — modify the system prompt string
 *   2. params.transform  — modify LLM parameters (temperature, topP, etc.)
 *   3. headers.transform — inject custom HTTP headers (enterprise proxies, etc.)
 *
 * All hook types are optional.  An empty chain returns its input unchanged.
 * Hooks are chained: each hook receives the output of the previous hook.
 *
 * Usage (via cli.ts → AgentCoreV2 → LLMStream):
 *
 *   const hooks = new LLMHooks();
 *   hooks.registerSystemHook({
 *     async transform(system) {
 *       return system + `\n\nToday's date: ${new Date().toISOString().slice(0, 10)}`;
 *     },
 *   });
 */

// ── Types ──────────────────────────────────────────────────────────────────────

/** Context available to every hook at call time. */
export interface LLMHookContext {
  /** Provider identifier (e.g. 'anthropic', 'openai', 'gemini'). */
  providerId: string;
  /** Model identifier (e.g. 'claude-sonnet-4-6'). */
  modelId: string;
  /** Current turn number within the session (1-indexed). */
  turnIndex: number;
}

/** LLM call parameters exposed to hooks. */
export interface LLMParams {
  temperature?: number;
  topP?: number;
  topK?: number;
  maxOutputTokens?: number;
  [key: string]: unknown;
}

export interface SystemTransformHook {
  transform(system: string, context: LLMHookContext): Promise<string>;
}

export interface ParamsTransformHook {
  transform(params: LLMParams, context: LLMHookContext): Promise<LLMParams>;
}

export interface HeadersTransformHook {
  transform(
    headers: Record<string, string>,
    context: LLMHookContext,
  ): Promise<Record<string, string>>;
}

// ── LLMHooks class ─────────────────────────────────────────────────────────────

export class LLMHooks {
  private systemHooks: SystemTransformHook[] = [];
  private paramsHooks: ParamsTransformHook[] = [];
  private headersHooks: HeadersTransformHook[] = [];

  /** Register a system prompt transform hook. Returns `this` for chaining. */
  registerSystemHook(hook: SystemTransformHook): this {
    this.systemHooks.push(hook);
    return this;
  }

  /** Register a params transform hook. Returns `this` for chaining. */
  registerParamsHook(hook: ParamsTransformHook): this {
    this.paramsHooks.push(hook);
    return this;
  }

  /** Register a headers transform hook. Returns `this` for chaining. */
  registerHeadersHook(hook: HeadersTransformHook): this {
    this.headersHooks.push(hook);
    return this;
  }

  /**
   * Run all registered system hooks in order.
   * Returns the (possibly mutated) system prompt string.
   */
  async runSystem(system: string, ctx: LLMHookContext): Promise<string> {
    let result = system;
    for (const hook of this.systemHooks) {
      result = await hook.transform(result, ctx);
    }
    return result;
  }

  /**
   * Run all registered params hooks in order.
   * Returns the merged LLMParams after all transforms.
   */
  async runParams(params: LLMParams, ctx: LLMHookContext): Promise<LLMParams> {
    let result = { ...params };
    for (const hook of this.paramsHooks) {
      result = await hook.transform(result, ctx);
    }
    return result;
  }

  /**
   * Run all registered headers hooks in order.
   * Returns the merged headers map after all transforms.
   */
  async runHeaders(
    headers: Record<string, string>,
    ctx: LLMHookContext,
  ): Promise<Record<string, string>> {
    let result = { ...headers };
    for (const hook of this.headersHooks) {
      result = await hook.transform(result, ctx);
    }
    return result;
  }

  get hasSystemHooks(): boolean {
    return this.systemHooks.length > 0;
  }

  get hasParamsHooks(): boolean {
    return this.paramsHooks.length > 0;
  }

  get hasHeadersHooks(): boolean {
    return this.headersHooks.length > 0;
  }
}
