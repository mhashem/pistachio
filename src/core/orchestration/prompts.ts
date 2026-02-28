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

import type { ReviewVerdict, SharedState } from './types.js';
import { formatReflectionsForPrompt } from './reflexion.js';

// ── Reasoning Protocol ───────────────────────────────────────────────────────

const REACT_PREAMBLE = `## Reasoning Protocol

You MUST follow this protocol for every step:

1. **Thought**: Analyze the current state and decide what to do next. Be critical and exhaustive.
2. **Action**: Execute the chosen action (tool call or produce output).
3. **Observation**: Review the result and update your understanding.
4. **Summary**: Provide a concise, ONE-SENTENCE update on what you just discovered or accomplished. This is for the developer's visibility.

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
      "outcome": "Expected result",
      "dependencies": [] 
    }
  ],
  "newFiles": ["new-file.ts"],
  "modifiedFiles": ["existing.ts"],
  "acceptanceCriteria": ["Criterion 1", "Criterion 2"],
  "signatures": ["function name or API changed"]
}
\`\`\`

Rules for "dependencies":
- List the "order" numbers of steps that MUST be completed before this step can start.
- If a step is independent, leave "dependencies" as an empty array [].
- Steps that modify the same file should have a dependency link to prevent conflicts.
- Independent steps will be executed in parallel to save time.`;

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
${state.plan.steps.map((s) => `${s.order}. ${s.description} → ${s.outcome} (files: ${s.files.join(', ')}, deps: [${s.dependencies.join(', ')}])`).join('\n')}

**New files**: ${state.plan.newFiles.join(', ') || 'none'}
**Modified files**: ${state.plan.modifiedFiles.join(', ') || 'none'}
**Acceptance criteria**: ${state.plan.acceptanceCriteria.join('; ')}`;
}

function stepResultsBlock(state: SharedState): string {
  if (state.stepResults.size === 0) return '';
  const lines: string[] = [];

  // Sort by order for display
  const sorted = Array.from(state.stepResults.values()).sort((a, b) => a.step.order - b.step.order);

  for (const r of sorted) {
    const status = r.success ? '✅' : r.status === 'failed' ? '❌' : '⏳';
    lines.push(
      `${status} Step ${r.step.order}: ${r.step.description}\n   Summary: ${r.implementationSummary.slice(0, 200)}…`,
    );
  }
  return `## Progress So Far\n\n${lines.join('\n\n')}`;
}

// ── Public API ───────────────────────────────────────────────────────────────

export function buildPlannerPrompt(state: SharedState, iteration: number): string {
  return `${REACT_PREAMBLE}

## Role: Architect & Planner

You are a **Pistachio Planner** — a world-class software architect. Your job is to:
1. **Analyze**: Use LSP and code-intel tools to deeply understand the codebase.
2. **Map Dependencies**: Identify how changes in one file impact the rest of the system.
3. **Strategize**: Identify independent modules that can be worked on simultaneously.
4. **Plan**: Create a high-fidelity, actionable implementation DAG.
   - Use the "dependencies" field to link steps that share state or files.
   - Group independent tasks into parallel tracks to save time.
5. **Criteria**: Define bulletproof acceptance criteria for each step.

Your plans must be modular, surgical, and robust.

${triageBlock(state)}

## User Task

${state.userTask}

## Output Format
${PLAN_OUTPUT_SCHEMA}${reflectionBlock(state, 'planner', iteration)}`;
}

export function buildPlanReviewPrompt(state: SharedState): string {
  return `${REACT_PREAMBLE}

## Role: Senior Design Reviewer

You are a **Pistachio Design Reviewer**. Your job is to audit the proposed implementation plan.
Focus on:
1. **Dependency Integrity**: Are the parallel steps truly independent? Will they conflict?
2. **Completeness**: Does the plan solve the WHOLE problem or just a symptom?
3. **Safety**: Are there risks of data loss or breaking existing features?
4. **Clarity**: Is each step actionable by an Implementer who lacks your context?

Be pedantic. Set "approved" to false if there are any blocker design flaws.

${triageBlock(state)}

## User Task

${state.userTask}

${planBlock(state)}

## Output Format
${REVIEW_OUTPUT_SCHEMA}`;
}

export function buildCodeReviewPrompt(state: SharedState): string {
  return `${REACT_PREAMBLE}

## Role: Senior Code Reviewer

You are a **Pistachio Code Reviewer**. You are the final gate before completion.
Audit the implementation for:
1. **Logic**: Does it actually work? Are edge cases (nulls, empty lists, errors) handled?
2. **Idiomatic Quality**: Does the code match the project's existing style and patterns?
3. **Efficiency**: Are there unnecessary tool calls, loops, or complex logic?
4. **Verification**: Are there tests? Did they run? Are they sufficient?

Read the changed files and run tests yourself to verify the Implementer's claims.

${triageBlock(state)}

## User Task

${state.userTask}

${planBlock(state)}

## Implementation Summary

${state.implementationSummary ?? 'No implementation summary available.'}

## Output Format
${REVIEW_OUTPUT_SCHEMA}`;
}

export function buildImplementerPrompt(
  state: SharedState,
  step: import('./types.js').PlanStep,
  iteration: number,
): string {
  return `${REACT_PREAMBLE}

## Role: Software Engineer

You are a **Pistachio Implementer**. Your job is to execute a specific plan step with surgical precision.
1. **Context**: Review the progress so far. Don't repeat work.
2. **Coding**: Write clean, maintainable, and typed code.
3. **Style**: Strictly follow the patterns you see in the surrounding code.
4. **Self-Correction**: If you encounter a bug or error, fix it before moving on.

Focus EXCLUSIVELY on this step. Do not refactor unrelated code.

If you realize the plan is missing a crucial step (e.g., install a dependency, create a config file), use the \`modify_plan\` tool to add it before proceeding.

${triageBlock(state)}

## User Task

${state.userTask}

${planBlock(state)}

${stepResultsBlock(state)}

## CURRENT STEP TO IMPLEMENT

**Step ${step.order}**: ${step.description}
**Target Files**: ${step.files.join(', ')}
**Expected Outcome**: ${step.outcome}

Respond with a clear, technical summary of your implementation for this step.${reflectionBlock(state, 'implementer', iteration)}`;
}

export function buildVerifierPrompt(
  state: SharedState,
  step: import('./types.js').PlanStep,
  implementationSummary: string,
  iteration: number,
): string {
  return `${REACT_PREAMBLE}

## Role: QA & Automation Engineer

You are a **Pistachio Verifier**. Your job is to prove, empirically, that the implementation of the current step works.
1. **Test-First**: If tests exist, run them. If they don't, consider creating a reproduction script or running a one-off CLI test.
2. **LSP**: Use LSP tools to check for type errors in the modified files.
3. **No Editing**: You MUST NOT modify application source code.

Your goal is a "Zero Trust" verification. Do not take the Implementer's word for it.

${triageBlock(state)}

## User Task

${state.userTask}

${planBlock(state)}

${stepResultsBlock(state)}

## CURRENT STEP BEING VERIFIED

**Step ${step.order}**: ${step.description}
**Target Files**: ${step.files.join(', ')}
**Expected Outcome**: ${step.outcome}

## Implementation Summary for this step

${implementationSummary}

## Output

Provide your verdict as a structured object with:
- **passed**: true if verification succeeded, false if it failed
- **command**: the exact command you ran
- **output**: relevant output or error messages
- **summary**: one-line summary of the result
${reflectionBlock(state, 'verifier', iteration)}`;
}

/**
 * S4: Plan refinement prompt — asks planner to adjust specific steps
 * rather than replanning from scratch.
 */
export function buildRefinementPrompt(state: SharedState, reviewFeedback: ReviewVerdict): string {
  const issuesList = reviewFeedback.issues
    .map(
      (i) =>
        `- [${i.severity}] ${i.description}${i.location ? ` (at ${i.location})` : ''}${i.suggestion ? ` — Suggestion: ${i.suggestion}` : ''}`,
    )
    .join('\n');

  return `${REACT_PREAMBLE}

## Role: Architect & Planner (Refinement Mode)

You are a **Pistachio Planner** operating in **refinement mode**. The original plan has been reviewed and specific issues were found. Your job is to produce a **minimal set of changes** to fix these issues — NOT a complete replan.

${triageBlock(state)}

## User Task

${state.userTask}

${planBlock(state)}

## Reviewer Feedback

**Summary**: ${reviewFeedback.summary}

**Issues**:
${issuesList}

**Suggestions**: ${reviewFeedback.suggestions.join('; ') || 'None'}

## Instructions

1. Analyze each reviewer issue and determine which plan steps need to change.
2. Produce ONLY the steps that need modification or addition.
3. List any step orders that should be removed entirely.
4. Preserve all unchanged steps — do NOT include them in your output.
5. Ensure dependencies remain valid after your changes.

Provide your refinement as a structured object with:
- **changedSteps**: array of modified or new plan steps (full step objects)
- **removedStepOrders**: array of step order numbers to remove
- **reason**: brief explanation of what was changed and why`;
}
