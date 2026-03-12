/**
 * Pipeline Scheduler — Executes a DAG of plan steps with concurrency control.
 *
 * Features:
 * - S6/P2.13: Partial success reporting (continue-and-report mode)
 * - S6/P3.16: Hierarchical sub-steps (recursive execution)
 * - S6/P3.17: Conditional/branching steps (if-step-passed/failed)
 * - S6/P3.18: Rollback on failure (via SnapshotManager)
 * - Original: DAG dependency resolution + parallel execution
 */

import { logger } from '../logger.js';
import type {
  OrchestratorConfig,
  PipelineEventHandler,
  PlanStep,
  SharedState,
  StepExecutionResult,
  VerifierVerdict,
} from './types.js';

// ── T1-3: Circular Dependency Detection ──────────────────────────────────────

export class PipelineStallError extends Error {
  public readonly remainingSteps: number[];

  constructor(remainingSteps: number[], message?: string) {
    super(
      message ?? `Pipeline stalled: circular dependency among steps [${remainingSteps.join(', ')}]`,
    );
    this.name = 'PipelineStallError';
    this.remainingSteps = remainingSteps;
  }
}

/**
 * Detect cycles in the step dependency DAG using 3-color DFS.
 * Throws PipelineStallError if a cycle is found.
 */
function detectCycles(steps: PlanStep[]): void {
  const WHITE = 0,
    GRAY = 1,
    BLACK = 2;
  const color = new Map<number, number>();
  const adj = new Map<number, number[]>();

  for (const step of steps) {
    color.set(step.order, WHITE);
    adj.set(step.order, step.dependencies);
  }

  function dfs(node: number): number[] | null {
    color.set(node, GRAY);
    for (const dep of adj.get(node) ?? []) {
      if (!color.has(dep)) continue; // dependency on unknown step — ignore
      if (color.get(dep) === GRAY) {
        return [dep, node]; // cycle found
      }
      if (color.get(dep) === WHITE) {
        const cycle = dfs(dep);
        if (cycle) return cycle;
      }
    }
    color.set(node, BLACK);
    return null;
  }

  for (const step of steps) {
    if (color.get(step.order) === WHITE) {
      const cycle = dfs(step.order);
      if (cycle) {
        throw new PipelineStallError(
          cycle,
          `Circular dependency detected among steps [${cycle.join(' → ')}]`,
        );
      }
    }
  }
}

export interface SchedulerResult {
  success: boolean;
  stepResults: Map<number, StepExecutionResult>;
  /** S6: Partial success statistics */
  completedSteps: number;
  totalSteps: number;
  failedSteps: number[];
  skippedSteps: number[];
  summary: string;
}

export class PipelineScheduler {
  private concurrencyLimit = 3;
  private running = new Set<number>();
  private completed = new Set<number>();
  private failed = new Set<number>();
  private skipped = new Set<number>();

  constructor(
    private config: OrchestratorConfig,
    private state: SharedState,
    private onEvent?: PipelineEventHandler,
    options: { concurrencyLimit?: number } = {},
  ) {
    if (options.concurrencyLimit) {
      this.concurrencyLimit = options.concurrencyLimit;
    }
  }

  private emitStateUpdate() {
    if (this.onEvent) {
      this.onEvent({
        type: 'state-update',
        timestamp: Date.now(),
        data: this.state,
      });
    }
  }

  /**
   * S6/P3.17: Check if a conditional step's referenced step has resolved.
   * Returns 'pending' if the referenced step hasn't finished yet,
   * 'run' if the condition is met, 'skip' if the condition is not met.
   */
  private evaluateCondition(step: PlanStep): 'run' | 'skip' | 'pending' {
    if (!step.condition) return 'run';

    const { type, stepOrder } = step.condition;
    const resolved =
      this.completed.has(stepOrder) || this.failed.has(stepOrder) || this.skipped.has(stepOrder);
    if (!resolved) return 'pending'; // Wait for the referenced step to finish

    if (type === 'if-step-passed') {
      return this.completed.has(stepOrder) ? 'run' : 'skip';
    }
    if (type === 'if-step-failed') {
      return this.failed.has(stepOrder) ? 'run' : 'skip';
    }
    return 'run';
  }

  /**
   * S6/P3.16: Flatten hierarchical steps into a linear list.
   * Sub-steps inherit the parent's order prefix (e.g., parent 1 → sub-steps 1.1, 1.2).
   * For execution, sub-steps are given synthetic order numbers.
   */
  private flattenSteps(steps: PlanStep[]): PlanStep[] {
    const result: PlanStep[] = [];
    for (const step of steps) {
      result.push(step);
      if (step.subSteps && step.subSteps.length > 0) {
        // Sub-steps depend on the parent step completing first
        const subSteps = step.subSteps.map((sub) => ({
          ...sub,
          dependencies: [...sub.dependencies, step.order],
        }));
        result.push(...this.flattenSteps(subSteps));
      }
    }
    return result;
  }

  /**
   * Executes the provided plan steps, respecting dependencies.
   *
   * S6/P2.13: In continue-and-report mode, failed steps don't stop the pipeline.
   * Steps that depend on failed steps are skipped (not failed).
   */
  async execute(
    steps: PlanStep[],
    runImplementer: (step: PlanStep) => Promise<string>,
    runVerifier: (step: PlanStep, implSummary: string) => Promise<VerifierVerdict>,
  ): Promise<SchedulerResult> {
    // S6/P3.16: Flatten sub-steps
    // Phase 3: Re-read steps from live plan on each iteration (supports dynamic plan adaptation)
    let allSteps = this.flattenSteps(steps);
    let totalSteps = allSteps.length;

    // T1-3: Pre-execution cycle detection
    detectCycles(allSteps);
    const failFast = !this.config.rollbackOnFailure; // In rollback mode, we continue

    logger.info(
      `[SCHEDULER] Starting execution of ${totalSteps} steps (concurrency: ${this.concurrencyLimit}, failFast: ${failFast})`,
    );

    while (this.completed.size + this.failed.size + this.skipped.size < totalSteps) {
      // Phase 3: Recompute from live plan steps (may have been mutated by modify_plan)
      if (this.state.plan) {
        allSteps = this.flattenSteps(this.state.plan.steps);
        totalSteps = allSteps.length;
      }
      this.config.signal?.throwIfAborted();

      // 1. Identify ready steps (not started, all dependencies met, conditions evaluated)
      const readySteps = allSteps.filter((step) => {
        if (
          this.running.has(step.order) ||
          this.completed.has(step.order) ||
          this.failed.has(step.order) ||
          this.skipped.has(step.order)
        ) {
          return false;
        }

        // Check if any dependency failed — skip this step
        const hasFailedDep = step.dependencies.some(
          (d) => this.failed.has(d) || this.skipped.has(d),
        );
        if (hasFailedDep) {
          this.skipped.add(step.order);
          this.state.stepResults.set(step.order, {
            step,
            status: 'skipped',
            implementationSummary: 'Skipped: dependency failed',
            verificationSummary: '',
            timestamp: Date.now(),
            success: false,
          });
          logger.info(`[SCHEDULER] Step ${step.order} skipped — dependency failed`);
          this.emitStateUpdate();
          return false;
        }

        // All dependencies must be in the 'completed' set
        if (!step.dependencies.every((depOrder) => this.completed.has(depOrder))) {
          return false;
        }

        // S6/P3.17: Evaluate conditional execution
        const condResult = this.evaluateCondition(step);
        if (condResult === 'pending') {
          return false; // Wait for the referenced step to finish
        }
        if (condResult === 'skip') {
          this.skipped.add(step.order);
          this.state.stepResults.set(step.order, {
            step,
            status: 'skipped',
            implementationSummary: `Skipped: condition ${step.condition!.type} on step ${step.condition!.stepOrder} not met`,
            verificationSummary: '',
            timestamp: Date.now(),
            success: false,
          });
          logger.info(
            `[SCHEDULER] Step ${step.order} skipped — condition ${step.condition!.type} on step ${step.condition!.stepOrder} not met`,
          );
          this.emitStateUpdate();
          return false;
        }

        return true;
      });

      // 2. Handle stall (no steps ready but none running)
      if (readySteps.length === 0 && this.running.size === 0) {
        const remaining = allSteps.filter(
          (s) =>
            !this.completed.has(s.order) && !this.failed.has(s.order) && !this.skipped.has(s.order),
        );
        if (remaining.length === 0) break; // All done

        // T1-3: Throw instead of silent return
        throw new PipelineStallError(
          remaining.map((s) => s.order),
          `Pipeline stalled: ${remaining.length} steps blocked — possible circular dependency among steps [${remaining.map((s) => s.order).join(', ')}]`,
        );
      }

      // 3. Launch ready steps up to concurrency limit
      const toLaunch = readySteps.slice(0, this.concurrencyLimit - this.running.size);

      const promises = toLaunch.map(async (step) => {
        this.running.add(step.order);

        // Initial running state
        this.state.stepResults.set(step.order, {
          step,
          status: 'running',
          implementationSummary: '',
          verificationSummary: '',
          timestamp: Date.now(),
          success: false,
        });
        this.emitStateUpdate();

        try {
          // I5: Capture snapshot before step execution for potential rollback
          if (this.config.snapshotManager && this.config.rollbackOnFailure) {
            for (const file of step.files) {
              await this.config.snapshotManager.capture(file);
            }
            logger.info(
              `[SCHEDULER] Snapshot captured for step ${step.order} files: ${step.files.join(', ')}`,
            );
          }

          // IMPLEMENT
          const implSummary = await runImplementer(step);

          // VERIFY
          const verifierVerdict = await runVerifier(step, implSummary);
          const success = verifierVerdict.passed;
          const verifierSummary = `[${success ? 'PASS' : 'FAIL'}] ${verifierVerdict.command}: ${verifierVerdict.summary}`;

          const result: StepExecutionResult = {
            step,
            status: success ? 'completed' : 'failed',
            implementationSummary: implSummary,
            verificationSummary: verifierSummary,
            timestamp: Date.now(),
            success,
          };

          this.state.stepResults.set(step.order, result);

          if (success) {
            this.completed.add(step.order);
          } else {
            // I5: Rollback on failure if configured
            if (this.config.snapshotManager && this.config.rollbackOnFailure) {
              this.config.snapshotManager.undo();
              logger.info(`[SCHEDULER] Rolled back step ${step.order} after verification failure`);
            }
            this.failed.add(step.order);
          }
        } catch (error: unknown) {
          // I5: Rollback on error if configured
          if (this.config.snapshotManager && this.config.rollbackOnFailure) {
            try {
              this.config.snapshotManager.undo();
              logger.info(`[SCHEDULER] Rolled back step ${step.order} after error`);
            } catch {
              // Rollback failed — log but continue
            }
          }
          const msg = error instanceof Error ? error.message : String(error);
          this.state.stepResults.set(step.order, {
            step,
            status: 'failed',
            implementationSummary: 'Error during step execution',
            verificationSummary: '',
            timestamp: Date.now(),
            success: false,
            error: msg,
          });
          this.failed.add(step.order);
        } finally {
          this.running.delete(step.order);
          this.emitStateUpdate();
        }
      });

      // 4. Wait for at least one step to finish before next loop iteration
      if (promises.length > 0) {
        await Promise.race(promises);
      } else if (this.running.size > 0) {
        // Just wait if we reached concurrency limit
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      // 5. Fail-fast mode: stop on first failure
      if (failFast && this.failed.size > 0) {
        logger.warn(`[SCHEDULER] Step failure detected (fail-fast). Stopping further execution.`);
        // Mark remaining steps as skipped
        for (const step of allSteps) {
          if (
            !this.completed.has(step.order) &&
            !this.failed.has(step.order) &&
            !this.skipped.has(step.order) &&
            !this.running.has(step.order)
          ) {
            this.skipped.add(step.order);
            this.state.stepResults.set(step.order, {
              step,
              status: 'skipped',
              implementationSummary: 'Skipped: earlier step failed (fail-fast)',
              verificationSummary: '',
              timestamp: Date.now(),
              success: false,
            });
          }
        }
        break;
      }
    }

    return this.buildResult(totalSteps);
  }

  /**
   * S6/P2.13: Build a detailed result with partial success info.
   */
  private buildResult(totalSteps: number): SchedulerResult {
    const failedSteps = Array.from(this.failed);
    const skippedSteps = Array.from(this.skipped);
    const success = this.failed.size === 0 && this.completed.size === totalSteps;

    const parts: string[] = [];
    parts.push(`${this.completed.size}/${totalSteps} steps completed`);
    if (failedSteps.length > 0) parts.push(`${failedSteps.length} failed`);
    if (skippedSteps.length > 0) parts.push(`${skippedSteps.length} skipped`);

    const summary = success
      ? `All ${totalSteps} steps completed successfully.`
      : parts.join(', ') + '.';

    logger.info(`[SCHEDULER] ${summary}`);

    return {
      success,
      stepResults: this.state.stepResults,
      completedSteps: this.completed.size,
      totalSteps,
      failedSteps,
      skippedSteps,
      summary,
    };
  }
}
