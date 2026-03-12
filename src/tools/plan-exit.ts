/**
 * S48 — plan_exit tool.
 *
 * Completes the current plan session. Reads the plan file, presents
 * a summary, and switches the session back to the build agent profile.
 */

import * as fs from 'fs/promises';
import type { Tool } from '../types/tools.js';
import type { AgentProfile } from '../core/agent-profiles.js';
import type { PlanSessionRef } from '../core/plan-session.js';
import { logger } from '../core/logger.js';

export interface PlanExitToolOptions {
  profileRef: { current: AgentProfile | undefined };
  planSessionRef: PlanSessionRef;
  buildProfile: AgentProfile;
}

export class PlanExitTool implements Tool {
  name = 'plan_exit';
  description =
    'Exit plan mode and return to build mode. ' +
    'Presents the completed plan to the user and switches back to the build agent profile. ' +
    'Call this when the plan is finalized in Phase 2.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      summary: {
        type: 'string',
        description:
          'Brief 1-3 sentence summary of the plan for the user. ' +
          'Include the key approach and number of steps.',
      },
    },
    required: ['summary'],
  };

  private options: PlanExitToolOptions;

  constructor(options: PlanExitToolOptions) {
    this.options = options;
  }

  async execute({ summary }: { summary: string }): Promise<string> {
    const session = this.options.planSessionRef.current;
    if (!session) {
      return 'Not currently in plan mode. Use plan_enter to start a plan first.';
    }

    // Read the plan file
    let planContent = '';
    try {
      planContent = await fs.readFile(session.filePath, 'utf-8');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`PlanExitTool: failed to read plan file: ${msg}`);
    }

    // Switch back to build mode
    this.options.profileRef.current = this.options.buildProfile;
    const completedSession = { ...session };
    this.options.planSessionRef.current = null;

    logger.info(
      `PlanExitTool: completed plan "${completedSession.title}" — switching to build mode`,
    );

    const lines = [
      `Plan complete: "${completedSession.title}"`,
      `Plan file: ${completedSession.filePath}`,
      '',
      `Summary: ${summary}`,
      '',
      'Switched back to build mode. You now have full tool access.',
      'Present this plan to the user and ask for approval. Do NOT begin implementation until the user explicitly approves.',
    ];

    if (planContent) {
      // Include a truncated preview
      const preview =
        planContent.length > 2000 ? planContent.slice(0, 2000) + '\n\n[...truncated]' : planContent;
      lines.push('', '--- Plan Content ---', preview);
    }

    return lines.join('\n');
  }
}
