/**
 * S48 — plan_enter tool.
 *
 * Transitions the session into plan mode with a structured 2-phase workflow.
 * Creates a plan file stub in .agent/plans/ and switches the active
 * agent profile to PLAN_PROFILE.
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import type { Tool } from '../types/tools.js';
import type { AgentProfile } from '../core/agent-profiles.js';
import { generatePlanId, buildPlanFilePath, type PlanSessionRef } from '../core/plan-session.js';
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
    'Enter plan mode to explore the codebase and design an implementation before coding. ' +
    'Use this PROACTIVELY for non-trivial tasks — getting user sign-off on approach prevents wasted effort.\n\n' +
    'WHEN TO USE:\n' +
    '- New feature implementation (where should it go? what patterns to follow?)\n' +
    '- Multiple valid approaches exist (caching strategy, auth method, state management)\n' +
    '- Architectural decisions or changes affecting multiple modules\n' +
    '- Multi-file changes touching more than 2-3 files\n' +
    '- Unclear requirements — explore first, then present options\n' +
    '- Refactoring existing systems (map all call-sites before changing)\n\n' +
    'WHEN NOT TO USE:\n' +
    '- Single-line or few-line fixes (typos, obvious bugs, small tweaks)\n' +
    '- Adding a single function with clear requirements\n' +
    '- The user gave very specific, detailed instructions\n' +
    '- Pure research/exploration (use task_agent with subagent_type="explore" instead)';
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
      approved: false,
    };

    // Activate plan mode
    this.options.planSessionRef.current = session;
    this.options.profileRef.current = this.options.planProfile;

    logger.info(`PlanEnterTool: started plan "${title}" — ${filePath}`);

    return buildPlanEnterResponse(session);
  }
}
