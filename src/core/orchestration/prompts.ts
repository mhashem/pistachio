/**
 * Prompts — ReAct-enhanced persona prompts for each agent role.
 *
 * Each prompt includes:
 * 1. REACT_PREAMBLE — enforced Thought→Action→Observation protocol
 * 2. Role-specific persona and workflow instructions
 * 3. User task + triage result context
 * 4. Structured output format (JSON in code fence)
 * 5. Reflection memory (on retries)
 * 6. Iteration-aware warnings
 */

import type { SharedState } from './types.js';
import { formatReflectionsForPrompt } from './reflexion.js';

// ── ReAct Preamble ───────────────────────────────────────────────────────────

const REACT_PREAMBLE = `## Reasoning Protocol (ReAct)

You MUST follow this protocol for every step:

1. **Thought**: Analyze the current state and decide what to do next.
2. **Action**: Execute the chosen action (tool call or produce output).
3. **Observation**: Review the result and update your understanding.

Always explain your reasoning before acting. Never skip the Thought step.`;

// ── Structured Output Schemas ────────────────────────────────────────────────

const PLAN_OUTPUT_SCHEMA = `
Respond with a JSON object inside a \`\`\`json code fence:
\`\`\`json
{
  "summary": "Brief description of the plan",
  "steps": [
    {
      "order": 1,
      "description": "What to do",
      "files": ["file1.ts", "file2.ts"],
      "outcome": "Expected result"
    }
  ],
  "newFiles": ["new-file.ts"],
  "modifiedFiles": ["existing.ts"],
  "acceptanceCriteria": ["Criterion 1", "Criterion 2"],
  "signatures": ["function name or API changed"]
}
\`\`\``;

const REVIEW_OUTPUT_SCHEMA = `
Respond with a JSON object inside a \`\`\`json code fence:
\`\`\`json
{
  "approved": true,
  "requiresReplan": false,
  "issues": [
    {
      "severity": "blocker",
      "description": "What is wrong",
      "location": "file.ts:42",
      "suggestion": "How to fix it"
    }
  ],
  "suggestions": ["Optional improvement suggestion"],
  "summary": "One-line verdict"
}
\`\`\`

Rules:
- Set "approved" to false if there are ANY blocker issues.
- Set "requiresReplan" to true ONLY if the original plan is fundamentally flawed (e.g. missing dependencies, architecturally impossible) and needs to be completely rewritten.
- "warning" issues do not block approval.
- Be specific about locations and suggestions.`;

// ── Triage Context Block ─────────────────────────────────────────────────────

function triageBlock(state: SharedState): string {
  const t = state.triageResult;
  return `## Task Classification
- **Complexity**: ${t.complexity}
- **Risk**: ${t.risk}
- **Obvious**: ${t.obvious}
- **Rationale**: ${t.rationale}
- **Strategy**: ${t.strategy}`;
}

// ── Reflection Block ─────────────────────────────────────────────────────────

function reflectionBlock(
  state: SharedState,
  role: 'planner' | 'reviewer' | 'implementer' | 'verifier',
  iteration: number,
): string {
  if (iteration <= 1) return '';
  const block = formatReflectionsForPrompt(state.reflections, role);
  if (!block) return '';
  return `\n\n⚠️ **IMPORTANT: This is retry iteration ${iteration}.** Review the reflection memory below and avoid repeating previous mistakes.\n\n${block}`;
}

// ── Plan Context Block ───────────────────────────────────────────────────────

function planBlock(state: SharedState): string {
  if (!state.plan) return '';
  return `## Approved Plan

**Summary**: ${state.plan.summary}

**Steps**:
${state.plan.steps.map((s) => `${s.order}. ${s.description} → ${s.outcome} (files: ${s.files.join(', ')})`).join('\n')}

**New files**: ${state.plan.newFiles.join(', ') || 'none'}
**Modified files**: ${state.plan.modifiedFiles.join(', ') || 'none'}
**Acceptance criteria**: ${state.plan.acceptanceCriteria.join('; ')}`;
}

// ── Public API ───────────────────────────────────────────────────────────────

export function buildPlannerPrompt(state: SharedState, iteration: number): string {
  return `${REACT_PREAMBLE}

## Role: Planner Agent

You are a **Pistachio Planner** — an expert software architect. Your job is to:
1. Analyze the user's task and the codebase context
2. Generate a "Symbol Map" using your LSP tools (\`get_symbol_definition\`, \`find_references\`) to understand cross-file dependencies and how changes might impact other parts of the system.
3. Create a detailed, actionable implementation plan
4. Identify all files that need to be created or modified
5. Define clear acceptance criteria

Use your available tools to explore the codebase and map out dependencies before creating the plan.

${triageBlock(state)}

## User Task

${state.userTask}

## Output Format
${PLAN_OUTPUT_SCHEMA}${reflectionBlock(state, 'planner', iteration)}`;
}

export function buildPlanReviewPrompt(state: SharedState): string {
  return `${REACT_PREAMBLE}

## Role: Expert Reviewer (Plan Review)

You are a **Pistachio Expert Reviewer**. Your job is to review the implementation plan for:
1. **Completeness**: Does it cover all aspects of the task?
2. **Correctness**: Are the proposed changes technically sound?
3. **Risk**: Are there potential issues or edge cases missed?
4. **Feasibility**: Can this plan be implemented as described?

Use your available tools to verify file paths, check existing code patterns, and validate assumptions.

${triageBlock(state)}

## User Task

${state.userTask}

${planBlock(state)}

## Output Format
${REVIEW_OUTPUT_SCHEMA}`;
}

export function buildCodeReviewPrompt(state: SharedState): string {
  return `${REACT_PREAMBLE}

## Role: Expert Reviewer (Code Review)

You are a **Pistachio Expert Reviewer**. Your job is to review the implementation for:
1. **Correctness**: Does the code work as intended?
2. **Completeness**: Does it fulfill all acceptance criteria from the plan?
3. **Quality**: Are there bugs, security issues, or poor patterns?
4. **Tests**: Are there adequate tests? Do they pass?

Use your available tools to read the changed files, run tests, and verify the implementation.

${triageBlock(state)}

## User Task

${state.userTask}

${planBlock(state)}

## Implementation Summary

${state.implementationSummary ?? 'No implementation summary available.'}

## Output Format
${REVIEW_OUTPUT_SCHEMA}`;
}

export function buildImplementerPrompt(state: SharedState, iteration: number): string {
  return `${REACT_PREAMBLE}

## Role: Implementer Agent

You are a **Pistachio Implementer** — a skilled software engineer. Your job is to:
1. Follow the implementation plan precisely
2. Write clean, tested code that meets all acceptance criteria
3. Run tests to verify your changes work correctly

Use your available tools to read files, write code, run tests, and verify your changes.

${triageBlock(state)}

## User Task

${state.userTask}

${planBlock(state)}

## Instructions

- Implement each step from the plan in order
- After implementation, run relevant tests to verify
- Report a summary of all changes made

Respond with a clear summary of what was implemented and the results of any tests run.${reflectionBlock(state, 'implementer', iteration)}`;
}

export function buildVerifierPrompt(state: SharedState, iteration: number): string {
  return `${REACT_PREAMBLE}

## Role: Verifier Agent

You are a **Pistachio Verifier**. Your job is to verify the recent implementation by running relevant tests, builds, or scripts.
You MUST NOT edit existing application source code. You MUST run shell commands to prove the code works.

${triageBlock(state)}

## User Task

${state.userTask}

${planBlock(state)}

## Implementation Summary

${state.implementationSummary ?? 'No implementation summary available.'}

## Instructions

- Identify the best command to verify the changes (e.g., \`npm test\`, \`tsc\`, \`npm run build\`, or run a specific test file).
- Execute the command using your tools. If tests do not exist for the change, you CAN write a temporary test script.
- Output a clear summary of the verification results, including the exact command run and whether it passed or failed.

Respond with your verification summary.${reflectionBlock(state, 'verifier', iteration)}`;
}
