/**
 * Agent Profile System — S44
 *
 * An agent profile is a configuration (not code) that defines:
 *   - A system prompt personality/constraints
 *   - A permission ruleset (which tools are allowed/denied)
 *   - A preferred model override (optional)
 *
 * This enables multiple agent "types" (build, plan, explore, general)
 * to run on the same AgentCoreV2 engine with different behaviors.
 *
 * Profiles are registered in the AgentRegistry and looked up by name.
 */

export type ToolAccess = 'allow' | 'deny';

export interface ToolRule {
  /** Tool name or glob pattern (e.g. "read_file", "search_*"). */
  pattern: string;
  /** Whether to allow or deny this tool for this agent profile. */
  access: ToolAccess;
}

export interface AgentProfile {
  /** Unique identifier: "build", "plan", "explore", "general". */
  name: string;
  /** Human-readable description. */
  description: string;
  /**
   * Persona text prepended to the system prompt.
   * If undefined, the default Pistachio persona is used.
   */
  persona?: string;
  /**
   * Additional system prompt sections injected after the persona.
   * Use this for agent-specific behavioral constraints.
   */
  systemPromptExtension?: string;
  /**
   * Tool access rules. Evaluated top-to-bottom; first match wins.
   * If no rule matches, the tool is allowed (default-open for `build`).
   */
  toolRules: ToolRule[];
  /**
   * Default access when no toolRule matches.
   * `build` and `general` default to 'allow'; `plan` and `explore` to 'deny'.
   */
  defaultToolAccess: ToolAccess;
  /**
   * Maximum tool-call round-trips per turn.
   * Explore agents get fewer steps; build agents get more.
   */
  maxSteps?: number;
  /**
   * If true, this profile can spawn sub-agents via the task_agent tool.
   * Only primary agents (build) should have this.
   */
  canSpawnSubagents: boolean;
}

// ---------------------------------------------------------------------------
// Tool name matching (supports glob-like patterns)
// ---------------------------------------------------------------------------

function matchToolName(pattern: string, toolName: string): boolean {
  if (pattern === '*') return true;
  if (pattern === toolName) return true;

  // Simple glob: "search_*" matches "search_files"
  if (pattern.includes('*')) {
    const regex = new RegExp(
      '^' + pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$',
    );
    return regex.test(toolName);
  }

  return false;
}

/**
 * Evaluates whether a tool is allowed for a given agent profile.
 */
export function isToolAllowed(profile: AgentProfile, toolName: string): boolean {
  for (const rule of profile.toolRules) {
    if (matchToolName(rule.pattern, toolName)) {
      return rule.access === 'allow';
    }
  }
  return profile.defaultToolAccess === 'allow';
}

/**
 * Filters a tool list based on the agent profile's rules.
 * Returns only the tools the agent is allowed to use.
 */
export function filterToolsForProfile<T extends { name: string }>(
  profile: AgentProfile,
  tools: T[],
): T[] {
  return tools.filter((t) => isToolAllowed(profile, t.name));
}

// ---------------------------------------------------------------------------
// Built-in Agent Profiles
// ---------------------------------------------------------------------------

/** Read-only tools safe for plan and explore agents. */
const READ_ONLY_TOOLS = [
  'read_file',
  'read_file_window',
  'list_directory',
  'search_files',
  'find_files',
  'get_file_info',
  'diff_files',
  'web_fetch',
  'web_search',
  'todo_read',
  'memory_read',
  'git_status',
  'git_diff',
  'git_log',
  'git_show',
  'get_symbol_definition',
  'find_references',
];

export const BUILD_PROFILE: AgentProfile = {
  name: 'build',
  description:
    'Default agent — broad permissions to read, write, execute, and modify the codebase.',
  toolRules: [],
  defaultToolAccess: 'allow',
  maxSteps: 25,
  canSpawnSubagents: true,
};

export const PLAN_PROFILE: AgentProfile = {
  name: 'plan',
  description:
    'Safety-oriented planning agent. Can only read the codebase and write plan files. ' +
    'Cannot modify source code or run destructive commands.',
  persona:
    'You are **Pistachio Planner**, an AI agent focused on research and planning. ' +
    'You explore the codebase, analyze requirements, and produce detailed implementation plans. ' +
    'You CANNOT modify source code or run destructive commands.',
  systemPromptExtension: `
## Plan Mode — Read-Only Constraints

You are in PLAN MODE. These rules override all other instructions:

1. You MUST NOT edit, write, delete, or move any source files.
2. You MUST NOT run shell commands that modify state (no npm install, no git commit, no mkdir).
3. You CAN read files, search code, list directories, fetch web pages, and use git read commands.
4. You CAN write to plan files in \`.agent/plans/\` — this is the ONLY write you may perform.
5. You CAN use todo_write and memory_write for tracking purposes.
6. If the user asks you to edit code, remind them you are in plan mode and suggest exiting first.

### Planning Workflow
1. **Explore**: Read relevant files to understand the current state.
2. **Analyze**: Identify patterns, dependencies, and potential issues.
3. **Plan**: Write a structured plan with: Context, Approach, Steps, Risks.
4. **Report**: Summarize your findings and plan to the user.`,
  toolRules: [
    // Explicitly allow read-only tools
    ...READ_ONLY_TOOLS.map((name) => ({ pattern: name, access: 'allow' as ToolAccess })),
    // Allow tracking tools
    { pattern: 'todo_write', access: 'allow' },
    { pattern: 'memory_write', access: 'allow' },
    // Allow asking clarifications
    { pattern: 'ask_user_clarification', access: 'allow' },
    // Allow sub-agents for exploration
    { pattern: 'task_agent', access: 'allow' },
    // S48: Allow plan workflow tools
    { pattern: 'plan_enter', access: 'allow' },
    { pattern: 'plan_exit', access: 'allow' },
    { pattern: 'plan_advance', access: 'allow' },
    // S48: Allow writing to plan files (write_file restricted to .agent/plans/ by plan mode logic)
    { pattern: 'write_file', access: 'allow' },
  ],
  defaultToolAccess: 'deny',
  maxSteps: 15,
  canSpawnSubagents: true,
};

export const EXPLORE_PROFILE: AgentProfile = {
  name: 'explore',
  description:
    'Fast, read-only agent optimized for codebase exploration and analysis. ' +
    'No write or execute permissions.',
  persona:
    'You are **Pistachio Explorer**, a focused read-only agent. ' +
    'Your job is to explore the codebase, find relevant files, and report findings. ' +
    'You cannot modify any files or run commands — only read and search.',
  systemPromptExtension: `
## Exploration Reasoning (SELF_ASK)

When exploring a new codebase or complex problem, you MUST use the **SELF_ASK** technique:
1. **Initial Question**: Start with the high-level exploration goal.
2. **Follow-up Questions**: Ask yourself smaller, specific questions needed to answer the goal.
3. **Incremental Tool Calls**: Call tools to answer each follow-up question.
4. **Intermediate Answers**: State what you learned from each tool call.
5. **Final Answer**: Synthesize all intermediate answers into a complete report.

This ensures you don't miss hidden dependencies or edge cases.`,
  toolRules: READ_ONLY_TOOLS.map((name) => ({ pattern: name, access: 'allow' as ToolAccess })),
  defaultToolAccess: 'deny',
  maxSteps: 10,
  canSpawnSubagents: false,
};

export const GENERAL_PROFILE: AgentProfile = {
  name: 'general',
  description:
    'General-purpose sub-agent for multi-step delegated tasks. ' +
    'Broad tool access but cannot spawn further sub-agents.',
  persona:
    'You are **Pistachio Subagent**, a focused AI agent executing a single delegated task. ' +
    'Complete the task autonomously using your available tools. ' +
    'When done, return a concise but complete result that the parent agent can act on.',
  toolRules: [
    // Deny recursive sub-agent spawning
    { pattern: 'task_agent', access: 'deny' },
  ],
  defaultToolAccess: 'allow',
  maxSteps: 10,
  canSpawnSubagents: false,
};

/** All built-in profiles, keyed by name. */
export const BUILT_IN_PROFILES: Record<string, AgentProfile> = {
  build: BUILD_PROFILE,
  plan: PLAN_PROFILE,
  explore: EXPLORE_PROFILE,
  general: GENERAL_PROFILE,
};
