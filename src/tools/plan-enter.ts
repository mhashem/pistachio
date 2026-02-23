/**
 * S48 — plan_enter tool.
 *
 * Transitions the session into plan mode with a structured 5-phase workflow.
 * Creates a plan file stub in .agent/plans/ and switches the active
 * agent profile to PLAN_PROFILE.
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import type { Tool } from '../types/tools.js';
import type { AgentProfile } from '../core/agent-profiles.js';
import {
  generatePlanId,
  buildPlanFilePath,
  type PlanSessionRef,
} from '../core/plan-session.js';
import { generatePlanFileStub, buildPlanEnterResponse } from '../core/plan-prompts.js';
import { logger } from '../core/logger.js';

export interface PlanEnterToolOptions {
  profileRef: { current: AgentProfile | undefined };
  planSessionRef: PlanSessionRef;
  planProfile: AgentProfile;
  projectRoot: string;
}

export class PlanEnterTool implements Tool {
  name = 'plan_enter';
  description =
    'Enter plan mode with a structured 5-phase workflow. ' +
    'Creates a plan file in .agent/plans/ and switches to read-only exploration mode. ' +
    'Use this when you need to design an implementation before coding.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      title: {
        type: 'string',
        description: 'Short title for the plan (e.g. "Add user authentication").',
      },
    },
    required: ['title'],
  };

  private options: PlanEnterToolOptions;

  constructor(options: PlanEnterToolOptions) {
    this.options = options;
  }

  async execute({ title }: { title: string }): Promise<string> {
    // Check if already in plan mode
    if (this.options.planSessionRef.current) {
      return `Already in plan mode: "${this.options.planSessionRef.current.title}". Use plan_exit to finish the current plan first.`;
    }

    const id = generatePlanId();
    const filePath = buildPlanFilePath(this.options.projectRoot, id, title);

    // Ensure .agent/plans/ directory exists
    const dir = path.dirname(filePath);
    try {
      await fs.mkdir(dir, { recursive: true });
    } catch {
      // Directory may already exist
    }

    // Write plan file stub
    try {
      await fs.writeFile(filePath, generatePlanFileStub(title), 'utf-8');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return `Error creating plan file: ${msg}`;
    }

    // Create plan session
    const session = {
      id,
      title,
      filePath,
      phase: 1 as const,
      createdAt: new Date(),
    };

    // Activate plan mode
    this.options.planSessionRef.current = session;
    this.options.profileRef.current = this.options.planProfile;

    logger.info(`PlanEnterTool: started plan "${title}" — ${filePath}`);

    return buildPlanEnterResponse(session);
  }
}
