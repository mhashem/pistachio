/**
 * S48 — Plan Session tracking.
 *
 * Tracks the active planning session: current phase, plan file path,
 * and phase metadata. Shared via mutable ref between tools and UI.
 */

export type PlanPhase = 1 | 2;

export interface PlanPhaseInfo {
  name: string;
  description: string;
}

export const PLAN_PHASES: Record<PlanPhase, PlanPhaseInfo> = {
  1: { name: 'Explore', description: 'Read relevant code, map dependencies' },
  2: { name: 'Plan', description: 'Draft implementation plan with steps and risks' },
};

export interface PlanSession {
  /** Unique ID: plan-{timestamp} */
  id: string;
  /** User-provided title for the plan */
  title: string;
  /** Absolute path to the plan Markdown file */
  filePath: string;
  /** Current phase (1–2) */
  phase: PlanPhase;
  /** When the plan session started */
  createdAt: Date;
  /** Whether the user has approved the plan */
  approved: boolean;
}

/** Mutable ref shared between tools and UI. */
export interface PlanSessionRef {
  current: PlanSession | null;
}

/**
 * Generate a plan ID from the current timestamp.
 */
export function generatePlanId(): string {
  return `plan-${Date.now()}`;
}

/**
 * Generate a filesystem-safe slug from a title.
 */
export function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

/**
 * Build the plan file path for a given plan ID and title.
 */
export function buildPlanFilePath(projectRoot: string, id: string, title: string): string {
  const slug = slugify(title);
  return `${projectRoot}/.agent/plans/${slug || id}.md`;
}
