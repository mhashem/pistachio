import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { BadgeChip } from '../BadgeChip.js';

describe('BadgeChip', () => {
  it('renders default variant with brackets', () => {
    const { lastFrame } = render(<BadgeChip label="INFO" />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('[INFO]');
  });

  it('renders run variant with label', () => {
    const { lastFrame } = render(<BadgeChip label="TEST" variant="run" />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('TEST');
  });

  it('renders resume variant with label', () => {
    const { lastFrame } = render(<BadgeChip label="RESUME" variant="resume" />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('RESUME');
  });
});
