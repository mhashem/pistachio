/**
 * Error types the agent acts on:
 *   - ContextOverflowError for pre-call payload size checks
 *   - BudgetExceededError for session cost limit enforcement
 */

export class ContextOverflowError extends Error {
  constructor(
    public readonly estimatedTokens: number,
    public readonly availableTokens: number,
    public readonly modelId: string,
  ) {
    super(
      `Context overflow: estimated ${estimatedTokens.toLocaleString()} tokens exceeds ` +
        `available ${availableTokens.toLocaleString()} tokens for model ${modelId}`,
    );
    this.name = 'ContextOverflowError';
  }
}

export class BudgetExceededError extends Error {
  constructor(
    public readonly currentCost: number,
    public readonly budgetLimit: number,
  ) {
    super(`Session budget exceeded: $${currentCost.toFixed(4)} / $${budgetLimit.toFixed(4)}`);
    this.name = 'BudgetExceededError';
  }
}
