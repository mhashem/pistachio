import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { HierarchicalTaskGrid } from '../HierarchicalTaskGrid.js';
import type { StepExecutionResult, PlanStep } from '../../core/orchestration/types.js';

describe('HierarchicalTaskGrid', () => {
  const mockStep: PlanStep = {
    order: 1,
    description: 'Test task',
    files: ['test.ts'],
    outcome: 'success',
    dependencies: [],
  };

  const mockResults = new Map<number, StepExecutionResult>();
  mockResults.set(1, {
    step: mockStep,
    status: 'completed',
    implementationSummary: 'Done',
    verificationSummary: 'Verified',
    timestamp: Date.now(),
    success: true,
  });

  it('renders completed steps in success ribbon', () => {
    const { lastFrame } = render(
      <HierarchicalTaskGrid stepResults={mockResults} totalSteps={2} toolStatuses={[]} />
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Completed');
    expect(frame).toContain('1');
  });

  it('renders active steps with tree branches', () => {
    const activeResults = new Map(mockResults);
    activeResults.set(2, {
      step: { ...mockStep, order: 2, description: 'Running task' },
      status: 'running',
      implementationSummary: '',
      verificationSummary: '',
      timestamp: Date.now(),
      success: false,
    });

    const { lastFrame } = render(
      <HierarchicalTaskGrid stepResults={activeResults} totalSteps={2} toolStatuses={[]} />
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Step 2: Running task');
    expect(frame).toContain('target: test.ts');
  });

  it('shows pending count', () => {
    const { lastFrame } = render(
      <HierarchicalTaskGrid stepResults={new Map()} totalSteps={5} toolStatuses={[]} />
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('5 steps pending');
  });
});
