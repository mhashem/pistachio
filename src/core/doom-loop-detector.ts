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

  // ── T2-4: Fuzzy Loop Detection ──────────────────────────────────────────────

  private toolCallWindow: { tool: string; argsHash: string }[] = [];
  private fuzzyScore = 0;
  private static readonly WINDOW_SIZE = 20;
  private static readonly SCORE_THRESHOLD = 3.0;

  /**
   * Record a tool call for fuzzy loop detection.
   * Call this after each tool execution in the agent core.
   */
  recordToolCall(tool: string, args: Record<string, unknown>): void {
    const argsHash = this.hashArgs(args);
    const entry = { tool, argsHash };

    this.toolCallWindow.push(entry);
    if (this.toolCallWindow.length > DoomLoopDetector.WINDOW_SIZE) {
      this.toolCallWindow.shift();
    }

    this.fuzzyScore = this.computeFuzzyScore();
    if (this.fuzzyScore >= DoomLoopDetector.SCORE_THRESHOLD) {
      logger.warn(
        `DoomLoopDetector: fuzzy loop score ${this.fuzzyScore.toFixed(1)} >= ${DoomLoopDetector.SCORE_THRESHOLD} — loop detected`,
      );
    }
  }

  /** Returns true when fuzzy loop detection threshold is exceeded. */
  isFuzzyLoopDetected(): boolean {
    return this.fuzzyScore >= DoomLoopDetector.SCORE_THRESHOLD;
  }

  /** Current fuzzy score. Exposed for testing. */
  getFuzzyScore(): number {
    return this.fuzzyScore;
  }

  private hashArgs(args: Record<string, unknown>): string {
    try {
      return JSON.stringify(args);
    } catch {
      return '';
    }
  }

  /**
   * Compute fuzzy loop score from the tool call window.
   * - Exact repeat (same tool + same args): 1.0
   * - Similar args (same tool, args similarity > 0.8): 0.8
   * - A→B→A→B alternating pattern: 0.6 per pattern occurrence
   */
  private computeFuzzyScore(): number {
    const w = this.toolCallWindow;
    if (w.length < 3) return 0;

    let score = 0;

    // Check last 10 entries for repeats
    const checkLen = Math.min(w.length, 10);
    for (let i = w.length - checkLen; i < w.length - 1; i++) {
      const a = w[i],
        b = w[i + 1];
      if (a.tool === b.tool && a.argsHash === b.argsHash) {
        score += 1.0; // Exact repeat
      } else if (a.tool === b.tool && this.argsSimilarity(a.argsHash, b.argsHash) > 0.8) {
        score += 0.8; // Similar args
      }
    }

    // Check for A→B→A→B alternating patterns in last 6
    if (w.length >= 4) {
      const tail = w.slice(-6);
      for (let i = 0; i <= tail.length - 4; i++) {
        if (
          tail[i].tool === tail[i + 2]?.tool &&
          tail[i + 1]?.tool === tail[i + 3]?.tool &&
          tail[i].tool !== tail[i + 1]?.tool
        ) {
          score += 0.6;
        }
      }
    }

    return score;
  }

  /**
   * Simple string similarity based on common character ratio.
   * Fast approximation of Levenshtein for hashed args comparison.
   */
  private argsSimilarity(a: string, b: string): number {
    if (a === b) return 1.0;
    if (!a || !b) return 0;
    const longer = a.length > b.length ? a : b;
    const shorter = a.length > b.length ? b : a;
    if (longer.length === 0) return 1.0;

    // Count matching characters at same positions
    let matches = 0;
    const checkLen = Math.min(shorter.length, 200); // Cap comparison length
    for (let i = 0; i < checkLen; i++) {
      if (shorter[i] === longer[i]) matches++;
    }
    return matches / Math.max(checkLen, 1);
  }

  // ── G2: System Reminders Beyond Doom Loops ──────────────────────────────────

  private consecutiveReads = 0;
  private todoNudgeCount = 0;
  private planApprovedNudged = false;
  private completionNudgeCount = 0;
  private static readonly MAX_TODO_NUDGES = 2;
  private static readonly MAX_COMPLETION_NUDGES = 2;
  private static readonly EXPLORATION_SPIRAL_THRESHOLD = 5;

  /**
   * Record a tool call for exploration spiral detection.
   * Tracks consecutive read-only tool calls.
   */
  recordToolType(toolName: string): void {
    const readTools = new Set([
      'read_file',
      'read_file_window',
      'search_files',
      'find_files',
      'list_directory',
      'get_file_info',
    ]);
    if (readTools.has(toolName)) {
      this.consecutiveReads++;
    } else {
      this.consecutiveReads = 0;
    }
  }

  /**
   * Returns a reminder about exploration spirals (5+ consecutive reads).
   */
  getExplorationReminder(): string {
    if (this.consecutiveReads >= DoomLoopDetector.EXPLORATION_SPIRAL_THRESHOLD) {
      this.consecutiveReads = 0; // Reset after firing
      return (
        '[SYSTEM REMINDER] You have read 5+ files consecutively without taking action. ' +
        'You likely have enough context. State your plan in 3-5 bullets, then begin implementation.'
      );
    }
    return '';
  }

  /**
   * Returns a reminder when the agent tries to stop with incomplete todos.
   * @param pendingTodos - Number of incomplete todo items
   * @param todoSummary - Brief description of pending items
   */
  getTodoCompletionReminder(pendingTodos: number, todoSummary: string): string {
    if (pendingTodos <= 0) return '';
    if (this.todoNudgeCount >= DoomLoopDetector.MAX_TODO_NUDGES) return '';
    this.todoNudgeCount++;
    return (
      `[SYSTEM REMINDER] You have ${pendingTodos} incomplete todo item(s): ${todoSummary}. ` +
      'Finish all outstanding work before reporting done.'
    );
  }

  /**
   * Returns a reminder when a plan was approved but no implementation started.
   */
  getPlanFollowThroughReminder(): string {
    if (this.planApprovedNudged) return '';
    this.planApprovedNudged = true;
    return (
      '[SYSTEM REMINDER] Plan was approved by the user. ' +
      'Begin implementation now — work through each step systematically.'
    );
  }

  /**
   * Returns a reminder when the agent produces an empty completion.
   */
  getEmptyCompletionReminder(): string {
    if (this.completionNudgeCount >= DoomLoopDetector.MAX_COMPLETION_NUDGES) return '';
    this.completionNudgeCount++;
    return (
      '[SYSTEM REMINDER] Your last response was empty or uninformative. ' +
      'Provide a clear summary of what was accomplished or what remains to be done.'
    );
  }

  /** Reset the detector state. */
  reset(): void {
    this.consecutiveInterrupted = 0;
    this.toolCallWindow = [];
    this.fuzzyScore = 0;
    this.consecutiveReads = 0;
    this.todoNudgeCount = 0;
    this.planApprovedNudged = false;
    this.completionNudgeCount = 0;
  }
}
