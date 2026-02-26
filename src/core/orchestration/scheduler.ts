/**
 * Pipeline Scheduler — Executes a DAG of plan steps with concurrency control.
 *
 * It resolves dependencies between steps and executes independent branches
 * in parallel using a promise-based queue.
 */

import { logger } from '../logger.js';
import type {
  OrchestratorConfig,
  PipelineEventHandler,
  SharedState,
  StepExecutionResult,
  PlanStep,
  VerifierVerdict,
} from './types.js';

export interface SchedulerResult {
  success: boolean;
  stepResults: Map<number, StepExecutionResult>;
}

export class PipelineScheduler {
  private concurrencyLimit = 3;
  private running = new Set<number>();
  private completed = new Set<number>();
  private failed = new Set<number>();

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
   * Executes the provided plan steps, respecting dependencies.
   */
  async execute(
    steps: PlanStep[],
    runImplementer: (step: PlanStep) => Promise<string>,
    runVerifier: (step: PlanStep, implSummary: string) => Promise<VerifierVerdict>,
  ): Promise<SchedulerResult> {
    const totalSteps = steps.length;
    logger.info(
      `[SCHEDULER] Starting execution of ${totalSteps} steps (concurrency: ${this.concurrencyLimit})`,
    );

    while (this.completed.size + this.failed.size < totalSteps) {
      this.config.signal?.throwIfAborted();

      // 1. Identify ready steps (not started, all dependencies met)
      const readySteps = steps.filter((step) => {
        if (
          this.running.has(step.order) ||
          this.completed.has(step.order) ||
          this.failed.has(step.order)
        ) {
          return false;
        }
        // All dependencies must be in the 'completed' set
        return step.dependencies.every((depOrder) => this.completed.has(depOrder));
      });

      // 2. Handle stall (no steps ready but none running)
      if (readySteps.length === 0 && this.running.size === 0) {
        const remaining = steps.filter(
          (s) => !this.completed.has(s.order) && !this.failed.has(s.order),
        );
        const msg = `[SCHEDULER] Pipeline stalled! Remaining steps: ${remaining.map((s) => s.order).join(', ')}. Check for circular dependencies.`;
        logger.error(msg);
        return { success: false, stepResults: this.state.stepResults };
      }

      // 3. Launch ready steps up to concurrency limit
      const toLaunch = readySteps.slice(0, this.concurrencyLimit - this.running.size);

      const promises = toLaunch.map(async (step) => {
        this.running.add(step.order);

        // Initial pending state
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
            this.failed.add(step.order);
          }
        } catch (error: unknown) {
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

      // 5. If any step failed, we stop launching new branches (fail-fast)
      if (this.failed.size > 0) {
        logger.warn(`[SCHEDULER] Step failure detected. Stopping further execution.`);
        break;
      }
    }

    const success = this.failed.size === 0 && this.completed.size === totalSteps;
    return { success, stepResults: this.state.stepResults };
  }
}
