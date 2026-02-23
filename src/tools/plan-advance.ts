/**
 * S48 — plan_advance tool.
 *
 * Advances the current plan session to the next phase (1→2→3→4→5).
 * Provides phase-specific instructions for each transition.
 */

import type { Tool } from '../types/tools.js';
import { PLAN_PHASES, type PlanPhase, type PlanSessionRef } from '../core/plan-session.js';
import { logger } from '../core/logger.js';

export interface PlanAdvanceToolOptions {
  planSessionRef: PlanSessionRef;
}

export class PlanAdvanceTool implements Tool {
  name = 'plan_advance';
  description =
    'Advance the plan session to the next phase. ' +
    'Phases: 1 (Explore) → 2 (Design) → 3 (Synthesize) → 4 (Write) → 5 (Exit). ' +
    'Call this when you have completed the current phase objectives.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      notes: {
        type: 'string',
        description: 'Brief notes about what was accomplished in the current phase.',
      },
    },
    required: [],
  };

  private options: PlanAdvanceToolOptions;

  constructor(options: PlanAdvanceToolOptions) {
    this.options = options;
  }

  async execute({ notes }: { notes?: string }): Promise<string> {
    const session = this.options.planSessionRef.current;
    if (!session) {
      return 'Not currently in plan mode. Use plan_enter to start a plan first.';
    }

    if (session.phase >= 5) {
      return 'Already at Phase 5 (Exit). Call plan_exit to complete the plan.';
    }

    const prevPhase = session.phase;
    const nextPhase = (prevPhase + 1) as PlanPhase;
    session.phase = nextPhase;

    const prev = PLAN_PHASES[prevPhase];
    const next = PLAN_PHASES[nextPhase];

    logger.info(
      `PlanAdvanceTool: "${session.title}" phase ${prevPhase} (${prev.name}) → ${nextPhase} (${next.name})`,
    );

    const lines = [
      `Phase ${prevPhase} (${prev.name}) complete.${notes ? ` Notes: ${notes}` : ''}`,
      '',
      `Advancing to Phase ${nextPhase}: ${next.name}`,
      `→ ${next.description}`,
    ];

    if (nextPhase === 5) {
      lines.push(
        '',
        'This is the final phase. Review the plan file, then call plan_exit to present it.',
      );
    }

    return lines.join('\n');
  }
}
