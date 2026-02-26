/**
 * Triage — Lightweight task complexity classification.
 *
 * Single `generateText()` call with structured output (Zod schema via `Output.object()`).
 * No tools, no agent loop. Classifies task → selects execution strategy.
 */

import type { LanguageModel } from 'ai';
import { generateText, Output } from 'ai';
import { z } from 'zod';
import type { ComplexityLevel, RiskLevel, ExecutionStrategy, TriageResult } from './types.js';
import { logger } from '../logger.js';

// ── Zod schema for structured output ─────────────────────────────────────────

const triageSchema = z.object({
  complexity: z.enum(['trivial', 'moderate', 'complex']),
  obvious: z.boolean(),
  risk: z.enum(['low', 'medium', 'high']),
  rationale: z.string(),
});

// ── Strategy selection matrix ────────────────────────────────────────────────

export function selectStrategy(
  complexity: ComplexityLevel,
  obvious: boolean,
  risk: RiskLevel,
): ExecutionStrategy {
  if (complexity === 'trivial' && obvious && risk === 'low') return 'direct';
  if (complexity === 'trivial' && obvious) return 'plan-implement-review';
  if (complexity === 'trivial' && !obvious) return 'plan-implement-review';
  if (complexity === 'moderate' && obvious) return 'plan-implement-review';
  if (complexity === 'moderate' && !obvious) return 'full-pipeline';
  // complex → always full-pipeline
  return 'full-pipeline';
}

// ── Triage system prompt ─────────────────────────────────────────────────────

const TRIAGE_SYSTEM = `You are a task complexity classifier. Given a software engineering task, analyze it and classify:

1. **complexity**: How complex is this task?
   - "trivial": Single-file change, typo fix, simple rename, add a log statement
   - "moderate": Multi-file change, new function/method, refactor within a module
   - "complex": New feature spanning multiple modules, architectural change, multi-step workflow

2. **obvious**: Is the implementation approach immediately clear with no ambiguity?
   - true: The task description leaves no room for interpretation
   - false: Multiple valid approaches exist, or requirements need clarification

3. **risk**: What is the risk of introducing bugs or breaking changes?
   - "low": Isolated change, no side effects, easily reversible
   - "medium": Touches shared code, moderate blast radius
   - "high": Architectural change, affects many consumers, hard to reverse

4. **rationale**: One sentence explaining your classification.

Respond with a JSON object matching the schema exactly.`;

// ── Public API ───────────────────────────────────────────────────────────────

export async function triageTask(
  model: LanguageModel,
  userTask: string,
  signal?: AbortSignal,
): Promise<TriageResult> {
  try {
    logger.info(
      `[TRIAGE] ✦ Analyzing task: "${userTask.slice(0, 100)}${userTask.length > 100 ? '...' : ''}"`,
    );
    const result = await generateText({
      model,
      system: TRIAGE_SYSTEM,
      messages: [{ role: 'user', content: userTask }],
      output: Output.object({ schema: triageSchema }),
      abortSignal: signal,
    });

    const obj = result.experimental_output;
    if (!obj) {
      logger.warn('[TRIAGE] ✦ Structured output was null, falling back to full-pipeline');
      return fallbackResult(userTask);
    }

    const strategy = selectStrategy(obj.complexity, obj.obvious, obj.risk);

    logger.info(
      `[TRIAGE] ✦ Classification: complexity=${obj.complexity}, risk=${obj.risk}, strategy=${strategy}`,
    );
    logger.info(`[TRIAGE] ✦ Rationale: ${obj.rationale}`);

    return {
      complexity: obj.complexity,
      obvious: obj.obvious,
      risk: obj.risk,
      rationale: obj.rationale,
      strategy,
    };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.warn(`Triage failed (${msg}), falling back to full-pipeline`);
    return fallbackResult(userTask);
  }
}

function fallbackResult(userTask: string): TriageResult {
  return {
    complexity: 'complex',
    obvious: false,
    risk: 'high',
    rationale: 'Triage failed — defaulting to safest strategy.',
    strategy: 'full-pipeline',
  };
}
