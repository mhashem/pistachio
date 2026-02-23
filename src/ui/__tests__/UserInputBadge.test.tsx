import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { UserInputBadge } from '../UserInputBadge.js';

describe('UserInputBadge', () => {
  it('renders the user text', () => {
    const { lastFrame } = render(<UserInputBadge text="hello world" />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('hello world');
  });

  it('renders green dot prefix', () => {
    const { lastFrame } = render(<UserInputBadge text="test" />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('●');
  });
});
