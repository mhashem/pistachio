/**
 * DoomLoopDetector — Cross-turn loop detection with escalating interventions.
 *
 * Tracks consecutive interrupted turns (step limit reached, loops detected)
 * and escalates through warning levels:
 *   Level 0: Normal (0-1 consecutive interrupted turns)
 *   Level 1: Warn (2 turns) — inject warning context
 *   Level 2: Strategy hint (3 turns) — suggest different approach
 *   Level 3: Ask user (4+ turns) — prompt user for guidance
 *
 * Reset on any successful (non-interrupted) turn.
 */

import { logger } from './logger.js';

export type EscalationLevel = 0 | 1 | 2 | 3;

export class DoomLoopDetector {
  private consecutiveInterrupted = 0;

  /**
   * Record the outcome of a turn.
   * @param interrupted - true if the turn was interrupted (step limit, loop, length)
   */
  recordTurn(interrupted: boolean): void {
    if (interrupted) {
      this.consecutiveInterrupted++;
      logger.info(
        `DoomLoopDetector: ${this.consecutiveInterrupted} consecutive interrupted turn(s)`,
      );
    } else {
      if (this.consecutiveInterrupted > 0) {
        logger.info('DoomLoopDetector: reset — successful turn completed');
      }
      this.consecutiveInterrupted = 0;
    }
  }

  /** Current escalation level based on consecutive interrupted turns. */
  getLevel(): EscalationLevel {
    if (this.consecutiveInterrupted >= 4) return 3;
    if (this.consecutiveInterrupted >= 3) return 2;
    if (this.consecutiveInterrupted >= 2) return 1;
    return 0;
  }

  /**
   * Returns context text to inject before the next turn, or empty string if none needed.
   * Only returns non-empty for escalation levels 1+.
   */
  getContextInjection(): string {
    const level = this.getLevel();
    switch (level) {
      case 1:
        return (
          '[SYSTEM WARNING] You have been interrupted for 2 consecutive turns. ' +
          'You may be stuck in a loop. Before your next action, carefully review ' +
          'what you have tried so far and consider a different approach.'
        );
      case 2:
        return (
          '[SYSTEM WARNING — STRATEGY CHANGE REQUIRED] You have been interrupted for 3 consecutive turns. ' +
          'Your current approach is not working. You MUST try a fundamentally different strategy. ' +
          'Options: (1) Break the task into smaller steps, (2) Ask the user for clarification, ' +
          '(3) Simplify your approach, (4) Skip the problematic part and move on.'
        );
      case 3:
        return (
          '[SYSTEM CRITICAL — DOOM LOOP DETECTED] You have been interrupted for 4+ consecutive turns. ' +
          'STOP attempting automated fixes. Instead: (1) Summarize what you have tried, ' +
          '(2) Explain what is blocking progress, (3) Ask the user for specific guidance. ' +
          'Do NOT make any more tool calls until the user responds.'
        );
      default:
        return '';
    }
  }

  /** Number of consecutive interrupted turns. Exposed for testing. */
  getConsecutiveCount(): number {
    return this.consecutiveInterrupted;
  }

  /** Reset the detector state. */
  reset(): void {
    this.consecutiveInterrupted = 0;
  }
}
