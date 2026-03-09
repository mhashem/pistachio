import type { GraphState, NodeName } from './graph-types.js';
import type { OrchestratorConfig, PipelineEventHandler } from './types.js';
import { logger } from '../logger.js';
import { runTriageNode } from './nodes/triageNode.js';
import { runPlannerNode } from './nodes/plannerNode.js';
import { runReviewerNode } from './nodes/reviewerNode.js';
import { runExecutorNode } from './nodes/executorNode.js';
import { runCriticNode } from './nodes/criticNode.js';

export class PistachioWorkflow {
  private isPaused = false;
  private resumeResolver: ((msg?: string) => void) | null = null;
  private config: OrchestratorConfig;
  private onEvent?: PipelineEventHandler;

  constructor(config: OrchestratorConfig, onEvent?: PipelineEventHandler) {
    this.config = config;
    this.onEvent = onEvent;
  }

  /**
   * Main execution loop for the graph state machine.
   */
  async run(initialState: GraphState): Promise<GraphState> {
    let state = initialState;

    logger.info(`[WORKFLOW] Starting execution at node: ${state.currentNode}`);

    while (state.currentNode !== 'end') {
      // 1. Check for Pause/Abort signals
      this.config.signal?.throwIfAborted();
      await this.handleInterrupts();

      const nodeName = state.currentNode;

      // Emit state update before node execution
      if (this.onEvent) {
        this.onEvent({ type: 'state-update', data: state, timestamp: Date.now() });
      }

      // 2. Route to the correct Agent/Function
      try {
        state = await this.routeNode(state);
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        logger.error(`[WORKFLOW] Node ${nodeName} failed: ${msg}`);
        state.error = msg;
        state.currentNode = 'end';
        break;
      }

      // 3. Evaluate Next Node (The Edge logic)
      const nextNode = this.evaluateEdges(state);
      logger.debug(`[WORKFLOW] Edge evaluation: ${nodeName} -> ${nextNode}`);

      state.currentNode = nextNode;

      // 4. Checkpoint to SessionStore (Manual implementation filling the AI SDK gap)
      await this.checkpoint(state);
    }

    logger.info(`[WORKFLOW] Execution finished. Final state: ${state.error ? 'ERROR' : 'SUCCESS'}`);

    // Final state update
    if (this.onEvent) {
      this.onEvent({ type: 'state-update', data: state, timestamp: Date.now() });
      this.onEvent({
        type: 'pipeline-complete',
        data: { strategy: state.triage?.strategy },
        timestamp: Date.now(),
      });
    }

    return state;
  }

  public pause() {
    logger.info('[WORKFLOW] Pausing execution...');
    this.isPaused = true;
  }

  public resume(message?: string) {
    if (this.isPaused && this.resumeResolver) {
      logger.info('[WORKFLOW] Resuming execution...');
      this.isPaused = false;
      this.resumeResolver(message);
      this.resumeResolver = null;
    }
  }

  private async handleInterrupts() {
    if (this.isPaused) {
      return new Promise<string | undefined>((resolve) => {
        this.resumeResolver = resolve;
      }).then((msg) => {
        if (msg) {
          logger.info(`[WORKFLOW] Resumed with intervention: ${msg}`);
          // The state would be updated with this intervention message,
          // usually passed into the agent's context.
        }
      });
    }
  }

  private async routeNode(state: GraphState): Promise<GraphState> {
    switch (state.currentNode) {
      case 'triage':
        return await runTriageNode(state, this.config, this.onEvent);
      case 'planner':
        return await runPlannerNode(state, this.config, this.onEvent);
      case 'plan_reviewer':
        const planVerdict = await runReviewerNode(state, 'plan', this.config, this.onEvent);
        // Note: Full reflection handling will be in the Critic node or Edge logic
        return {
          ...state,
          history: [
            ...state.history,
            {
              node: 'plan_reviewer',
              timestamp: Date.now(),
              outputSummary: `Approved: ${planVerdict.approved}`,
            },
          ],
        };
      case 'executor':
        return await runExecutorNode(state, this.config, this.onEvent);
      case 'code_reviewer':
        const codeVerdict = await runReviewerNode(state, 'code', this.config, this.onEvent);
        return {
          ...state,
          history: [
            ...state.history,
            {
              node: 'code_reviewer',
              timestamp: Date.now(),
              outputSummary: `Approved: ${codeVerdict.approved}`,
            },
          ],
        };
      default:
        return state;
    }
  }

  private evaluateEdges(state: GraphState): NodeName {
    // This is the static/dynamic routing logic
    switch (state.currentNode) {
      case 'triage':
        return state.triage?.strategy === 'direct' ? 'executor' : 'planner';
      case 'planner':
        return 'plan_reviewer';
      case 'plan_reviewer':
        // If we had a replan request, we'd go back to planner. For now, linear.
        return 'executor';
      case 'executor':
        return 'critic';
      case 'critic':
        // Check if all steps are completed successfully
        const allCompleted = state.plan?.steps.every(
          (s: any) => state.stepResults.get(s.order)?.success,
        );

        // Basic cyclic routing: if failed, try executing again (max retries logic should be tracked in state)
        // For this skeleton, we will route to code_reviewer if successful, else we'd technically loop.
        // To prevent infinite loops in this iteration, we'll route to end on failure.
        if (allCompleted) {
          return 'code_reviewer';
        } else {
          logger.warn(
            '[WORKFLOW] Critic detected failures. Ending graph to prevent infinite loop for now.',
          );
          return 'end';
        }
      case 'code_reviewer':
        return 'end';
      default:
        return 'end';
    }
  }

  private async checkpoint(state: GraphState) {
    if (this.config.sessionStore && this.config.parentSessionId) {
      // Future: Serialize and save `state` to SQLite
    }
  }
}
