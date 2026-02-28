/**
 * ModifyPlanTool — Allows the implementer agent to mutate the execution DAG mid-flight.
 *
 * Actions: add_step, remove_step, modify_step
 * Validates DAG consistency (no circular deps, no orphaned deps).
 * isSafe = false (requires HITL approval).
 */

import type { Tool } from '../types/tools.js';
import type { PlanStep, SharedState } from '../core/orchestration/types.js';
import { logger } from '../core/logger.js';

export class ModifyPlanTool implements Tool {
  name = 'modify_plan';
  description =
    'Modify the active execution plan mid-flight. Use this when you discover the plan ' +
    'is missing a crucial step (e.g., install a dependency, create a config file) or ' +
    'when a step needs adjustment. Actions: add_step, remove_step, modify_step.';
  isSafe = false;
  parameters = {
    type: 'object' as const,
    properties: {
      action: {
        type: 'string',
        enum: ['add_step', 'remove_step', 'modify_step'],
        description: 'The mutation action to perform',
      },
      step: {
        type: 'object',
        description: 'The step to add/modify. For remove_step, only "order" is required.',
        properties: {
          order: { type: 'number', description: 'Step order number' },
          description: { type: 'string' },
          files: { type: 'array', items: { type: 'string' } },
          outcome: { type: 'string' },
          dependencies: { type: 'array', items: { type: 'number' } },
        },
        required: ['order'],
      },
    },
    required: ['action', 'step'],
  };

  confirmMessage = (args: any) =>
    `${args.action} — step ${args.step?.order}: ${args.step?.description ?? '(remove)'}`;

  constructor(private stateRef: { current: SharedState | null }) {}

  async execute(args: {
    action: 'add_step' | 'remove_step' | 'modify_step';
    step: Partial<PlanStep> & { order: number };
  }): Promise<string> {
    const state = this.stateRef.current;
    if (!state?.plan) {
      return 'Error: No active plan to modify. Plan modification is only available during orchestrated pipeline execution.';
    }

    const { action, step } = args;
    const plan = state.plan;

    switch (action) {
      case 'add_step': {
        if (plan.steps.some((s) => s.order === step.order)) {
          return `Error: Step ${step.order} already exists. Use modify_step to change it, or pick a unique order number.`;
        }
        if (!step.description || !step.outcome) {
          return 'Error: add_step requires description and outcome fields.';
        }
        const newStep: PlanStep = {
          order: step.order,
          description: step.description,
          files: step.files ?? [],
          outcome: step.outcome,
          dependencies: step.dependencies ?? [],
        };

        // Validate dependencies exist
        const existingOrders = new Set(plan.steps.map((s) => s.order));
        for (const dep of newStep.dependencies) {
          if (!existingOrders.has(dep)) {
            return `Error: Dependency step ${dep} does not exist in the plan.`;
          }
        }

        // Check for circular dependencies
        if (this.hasCircularDeps([...plan.steps, newStep])) {
          return 'Error: Adding this step would create a circular dependency.';
        }

        plan.steps.push(newStep);
        logger.info(`[ModifyPlan] Added step ${step.order}: ${step.description}`);
        return `Step ${step.order} added to plan: "${step.description}"`;
      }

      case 'remove_step': {
        const idx = plan.steps.findIndex((s) => s.order === step.order);
        if (idx === -1) {
          return `Error: Step ${step.order} not found in plan.`;
        }

        // Check if other steps depend on this one
        const dependents = plan.steps.filter(
          (s) => s.dependencies.includes(step.order) && s.order !== step.order,
        );
        if (dependents.length > 0) {
          return `Error: Cannot remove step ${step.order} — steps ${dependents.map((s) => s.order).join(', ')} depend on it. Remove the dependencies first.`;
        }

        plan.steps.splice(idx, 1);
        logger.info(`[ModifyPlan] Removed step ${step.order}`);
        return `Step ${step.order} removed from plan.`;
      }

      case 'modify_step': {
        const existing = plan.steps.find((s) => s.order === step.order);
        if (!existing) {
          return `Error: Step ${step.order} not found in plan.`;
        }

        if (step.description) existing.description = step.description;
        if (step.files) existing.files = step.files;
        if (step.outcome) existing.outcome = step.outcome;
        if (step.dependencies !== undefined) {
          // Validate new dependencies
          const existingOrders = new Set(plan.steps.map((s) => s.order));
          for (const dep of step.dependencies) {
            if (!existingOrders.has(dep)) {
              return `Error: Dependency step ${dep} does not exist in the plan.`;
            }
          }
          existing.dependencies = step.dependencies;

          if (this.hasCircularDeps(plan.steps)) {
            return 'Error: This modification would create a circular dependency.';
          }
        }

        logger.info(`[ModifyPlan] Modified step ${step.order}`);
        return `Step ${step.order} updated in plan.`;
      }

      default:
        return `Error: Unknown action "${action}". Use add_step, remove_step, or modify_step.`;
    }
  }

  /**
   * Detect circular dependencies using DFS.
   */
  private hasCircularDeps(steps: PlanStep[]): boolean {
    const graph = new Map<number, number[]>();
    for (const s of steps) {
      graph.set(s.order, s.dependencies);
    }

    const visited = new Set<number>();
    const recursionStack = new Set<number>();

    const dfs = (node: number): boolean => {
      visited.add(node);
      recursionStack.add(node);

      for (const dep of graph.get(node) ?? []) {
        if (!visited.has(dep)) {
          if (dfs(dep)) return true;
        } else if (recursionStack.has(dep)) {
          return true;
        }
      }

      recursionStack.delete(node);
      return false;
    };

    for (const order of graph.keys()) {
      if (!visited.has(order)) {
        if (dfs(order)) return true;
      }
    }

    return false;
  }
}
