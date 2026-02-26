/**
 * LLMHooks — chain-of-responsibility for LLM call-level transforms.
 *
 * Trigger point (fired in registration order, before each LLM call):
 *   1. system.transform  — modify the system prompt string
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

export interface SystemTransformHook {
  transform(system: string, context: LLMHookContext): Promise<string>;
}

// ── LLMHooks class ─────────────────────────────────────────────────────────────

export class LLMHooks {
  private systemHooks: SystemTransformHook[] = [];

  /** Register a system prompt transform hook. Returns `this` for chaining. */
  registerSystemHook(hook: SystemTransformHook): this {
    this.systemHooks.push(hook);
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

  get hasSystemHooks(): boolean {
    return this.systemHooks.length > 0;
  }
}
