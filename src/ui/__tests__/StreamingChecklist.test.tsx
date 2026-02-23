import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { StreamingChecklist } from '../StreamingChecklist.js';

describe('StreamingChecklist', () => {
  it('renders nothing when items is empty', () => {
    const { lastFrame } = render(<StreamingChecklist items={[]} />);
    const frame = lastFrame() ?? '';
    expect(frame).toBe('');
  });

  it('renders tree connector on first item', () => {
    const { lastFrame } = render(
      <StreamingChecklist items={[{ text: 'Task one', status: 'pending' }]} />,
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('└');
    expect(frame).toContain('Task one');
  });

  it('renders pending icon for pending status', () => {
    const { lastFrame } = render(
      <StreamingChecklist items={[{ text: 'Pending task', status: 'pending' }]} />,
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('□');
  });

  it('renders done icon for done status', () => {
    const { lastFrame } = render(
      <StreamingChecklist items={[{ text: 'Done task', status: 'done' }]} />,
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('✓');
  });

  it('renders multiple items with correct icons', () => {
    const { lastFrame } = render(
      <StreamingChecklist
        items={[
          { text: 'First', status: 'done' },
          { text: 'Second', status: 'in_progress' },
          { text: 'Third', status: 'pending' },
        ]}
      />,
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('First');
    expect(frame).toContain('Second');
    expect(frame).toContain('Third');
    expect(frame).toContain('✓');
    expect(frame).toContain('■');
    expect(frame).toContain('□');
  });
});
