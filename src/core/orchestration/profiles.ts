/**
 * Orchestration Profiles — Agent definitions for pipeline roles.
 *
 * REVIEWER_PROFILE is a new read-only + test-running profile for the expert reviewer.
 * Agent definitions combine a profile with orchestration role metadata.
 */

import type { AgentProfile, ToolAccess } from '../agent-profiles.js';
import { BUILD_PROFILE, PLAN_PROFILE } from '../agent-profiles.js';
import type { AgentDefinition } from './types.js';

// ── Reviewer Tool List ───────────────────────────────────────────────────────

const REVIEWER_TOOLS = [
  'read_file',
  'read_file_window',
  'list_directory',
  'search_files',
  'find_files',
  'get_file_info',
  'diff_files',
  'web_fetch',
  'git_status',
  'git_diff',
  'git_log',
  'git_show',
  'get_symbol_definition',
  'find_references',
  'run_shell_command',
];

// ── Reviewer Profile ─────────────────────────────────────────────────────────

export const REVIEWER_PROFILE: AgentProfile = {
  name: 'reviewer',
  description:
    'Expert reviewer agent. Can read the codebase, run tests/build/lint, ' +
    'but cannot modify source files.',
  persona:
    'You are **Pistachio Expert Reviewer**, a meticulous code reviewer. ' +
    'Your job is to evaluate plans and implementations for correctness, completeness, and quality. ' +
    'You CANNOT modify source code — only read, search, and run verification commands.',
  systemPromptExtension: `## Review Mode Constraints

1. MUST NOT edit, write, delete, or move any source files.
2. CAN read files, search code, list directories, and use git read commands.
3. CAN run shell commands for verification only (tests, build, lint, type-check).
4. MUST NOT run destructive shell commands (no git commit, no rm, no npm publish).
5. Focus on finding blockers and providing actionable suggestions.`,
  toolRules: REVIEWER_TOOLS.map((name) => ({ pattern: name, access: 'allow' as ToolAccess })),
  defaultToolAccess: 'deny',
  maxSteps: 15,
  canSpawnSubagents: false,
};

// ── Agent Definitions ────────────────────────────────────────────────────────

export const PLANNER_DEFINITION: AgentDefinition = {
  profile: PLAN_PROFILE,
  role: 'planner',
  maxRetries: 2,
};

export const REVIEWER_DEFINITION: AgentDefinition = {
  profile: REVIEWER_PROFILE,
  role: 'reviewer',
  maxRetries: 1,
};

export const IMPLEMENTER_DEFINITION: AgentDefinition = {
  profile: BUILD_PROFILE,
  role: 'implementer',
  maxRetries: 2,
};
