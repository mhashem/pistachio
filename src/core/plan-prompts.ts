/**
 * S48 — Plan mode prompts and synthetic message templates.
 *
 * Provides phase-specific instructions injected into the conversation
 * when plan mode is active. The LLM receives a synthetic system-level
 * message at each turn that reminds it of the current phase and constraints.
 */

import { PLAN_PHASES, type PlanPhase, type PlanSession } from './plan-session.js';

/**
 * Generate the plan file stub content.
 */
export function generatePlanFileStub(title: string): string {
  const date = new Date().toISOString().split('T')[0];
  return `# Plan: ${title}

> Created: ${date}
> Status: Draft

---

## Context
<!-- What problem are we solving? What is the current state? -->

## Analysis
<!-- Key findings from codebase exploration -->

## Approach
<!-- Chosen implementation approach and rationale -->

## Steps
<!-- Ordered implementation steps with file paths -->

1.

## Risks
<!-- Potential issues and mitigations -->

## Alternatives Considered
<!-- Other approaches that were evaluated and why they were rejected -->
`;
}

/**
 * Build the synthetic message injected at the start of each plan-mode turn.
 * Reminds the LLM of the current phase and available transitions.
 */
export function buildPlanSyntheticMessage(session: PlanSession): string {
  const phase = PLAN_PHASES[session.phase];
  const phaseList = Object.entries(PLAN_PHASES)
    .map(([num, info]) => {
      const marker = Number(num) === session.phase ? '►' : ' ';
      return `  ${marker} Phase ${num}: ${info.name} — ${info.description}`;
    })
    .join('\n');

  return `[PLAN MODE — Phase ${session.phase}/5: ${phase.name}]

You are working on plan: "${session.title}"
Plan file: ${session.filePath}

Current workflow phase:
${phaseList}

Phase ${session.phase} instructions:
${getPhaseInstructions(session.phase)}

To advance to the next phase, call the plan_advance tool.
When the plan is complete, call plan_exit to present it for approval.
Remember: you CANNOT modify source files — only read, explore, and write to the plan file.`;
}

/**
 * Phase-specific detailed instructions for the LLM.
 */
function getPhaseInstructions(phase: PlanPhase): string {
  switch (phase) {
    case 1:
      return (
        'EXPLORE: Read the relevant source files and understand the current codebase state.\n' +
        '- Use task_agent with subagent_type="explore" to map large areas in parallel.\n' +
        '- Identify key files, dependencies, and existing patterns.\n' +
        '- Take notes in the Context and Analysis sections of the plan file.'
      );
    case 2:
      return (
        'DESIGN: Draft your implementation approach.\n' +
        '- Based on your exploration findings, outline 1-3 possible approaches.\n' +
        '- For each approach, list the files to create/modify and the key changes.\n' +
        '- Write the Approach section of the plan file.'
      );
    case 3:
      return (
        'SYNTHESIZE: Evaluate trade-offs and select the best approach.\n' +
        '- Compare approaches on: complexity, risk, maintainability, and scope.\n' +
        '- Document the chosen approach and why alternatives were rejected.\n' +
        '- Write the Alternatives Considered section of the plan file.'
      );
    case 4:
      return (
        'WRITE: Finalize the plan with detailed implementation steps.\n' +
        '- Write the Steps section with specific file paths and changes.\n' +
        '- Include the Risks section with mitigations.\n' +
        '- Ensure the plan is complete enough for another agent to execute it.'
      );
    case 5:
      return (
        'EXIT: Present the plan for user approval.\n' +
        '- Summarize the key points of the plan.\n' +
        '- Call the plan_exit tool to transition back to build mode.\n' +
        '- The plan file will remain in .agent/plans/ for reference.'
      );
  }
}

/**
 * Instructions returned by plan_enter after creating the plan session.
 */
export function buildPlanEnterResponse(session: PlanSession): string {
  return `Plan session started: "${session.title}"
Plan file created: ${session.filePath}

You are now in Plan Mode with a 5-phase workflow:

  Phase 1: Explore — Map relevant code with explore sub-agents
  Phase 2: Design — Draft approach and identify options
  Phase 3: Synthesize — Weigh trade-offs and select approach
  Phase 4: Write — Persist structured plan to file
  Phase 5: Exit — Present plan for user approval

You are currently in Phase 1 (Explore). Begin by reading relevant files and using task_agent with subagent_type="explore" to map the codebase.

Available tools in plan mode: read_file, search_files, list_directory, web_fetch, task_agent, write_file (plan file only).
Use plan_advance to move to the next phase. Use plan_exit when the plan is complete.`;
}
