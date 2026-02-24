/**
 * Reflexion — Bounded reflection memory with FIFO eviction.
 *
 * Agents accumulate reflection entries from past attempts. On retry,
 * formatted reflection memory is injected into prompts for self-improvement.
 */

import type { AgentRole, Reflection, ReflectionMemory, ReviewVerdict } from './types.js';

const DEFAULT_MAX_ENTRIES = 10;

export function createReflectionMemory(maxEntries: number = DEFAULT_MAX_ENTRIES): ReflectionMemory {
  return { entries: [], maxEntries };
}

export function addReflection(memory: ReflectionMemory, reflection: Reflection): void {
  memory.entries.push(reflection);
  // FIFO eviction
  while (memory.entries.length > memory.maxEntries) {
    memory.entries.shift();
  }
}

export function reflectionFromReview(
  role: AgentRole,
  iteration: number,
  verdict: ReviewVerdict,
): Reflection {
  const failures = verdict.issues
    .filter((i) => i.severity === 'blocker')
    .map((i) => `${i.description}${i.location ? ` (${i.location})` : ''}`);

  const successes = verdict.approved ? ['Review passed'] : [];

  const lessons = [
    ...verdict.suggestions,
    ...verdict.issues.filter((i) => i.suggestion).map((i) => i.suggestion!),
  ];

  return {
    agentRole: role,
    iteration,
    timestamp: Date.now(),
    successes,
    failures,
    reviewerFeedback: verdict.summary,
    lessons,
  };
}

export function reflectionFromError(role: AgentRole, iteration: number, error: string): Reflection {
  return {
    agentRole: role,
    iteration,
    timestamp: Date.now(),
    successes: [],
    failures: [error],
    lessons: [`Avoid the error: ${error}`],
  };
}

export function getReflectionsFor(memory: ReflectionMemory, role: AgentRole): Reflection[] {
  return memory.entries.filter((r) => r.agentRole === role);
}

export function formatReflectionsForPrompt(memory: ReflectionMemory, role: AgentRole): string {
  const roleReflections = getReflectionsFor(memory, role);
  if (roleReflections.length === 0) return '';

  const sections = roleReflections.map((r) => {
    const parts: string[] = [];
    parts.push(`### Iteration ${r.iteration}`);

    if (r.failures.length > 0) {
      parts.push('**Failures:**');
      for (const f of r.failures) parts.push(`- ${f}`);
    }

    if (r.successes.length > 0) {
      parts.push('**Successes:**');
      for (const s of r.successes) parts.push(`- ${s}`);
    }

    if (r.reviewerFeedback) {
      parts.push(`**Reviewer feedback:** ${r.reviewerFeedback}`);
    }

    if (r.lessons.length > 0) {
      parts.push('**Lessons learned:**');
      for (const l of r.lessons) parts.push(`- ${l}`);
    }

    return parts.join('\n');
  });

  return `## Reflection Memory\n\n${sections.join('\n\n')}`;
}
