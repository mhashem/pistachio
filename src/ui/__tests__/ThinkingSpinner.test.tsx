import React from 'react';
import { render } from 'ink-testing-library';
import { Box, Text } from 'ink';
import { describe, expect, it } from 'vitest';
import { ThinkingSpinner } from '../ThinkingSpinner.js';

describe('ThinkingSpinner', () => {
  it('renders Thinking label with elapsed time', () => {
    const { lastFrame } = render(<ThinkingSpinner elapsedMs={31000} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Thinking');
    expect(frame).toContain('31s');
  });

  it('shows token metrics when provided', () => {
    const { lastFrame } = render(
      <ThinkingSpinner elapsedMs={5000} inputTokens={831} outputTokens={200} />,
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('831');
    expect(frame).toContain('200');
    expect(frame).toContain('tokens');
  });

  it('shows thinking duration when provided', () => {
    const { lastFrame } = render(
      <ThinkingSpinner elapsedMs={10000} thinkingDurationMs={3000} />,
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('thought for 3s');
  });

  it('renders children as nested content', () => {
    const { lastFrame } = render(
      <ThinkingSpinner elapsedMs={1000}>
        <Text>child content</Text>
      </ThinkingSpinner>,
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('child content');
  });

  it('renders the asterisk brew icon', () => {
    const { lastFrame } = render(<ThinkingSpinner elapsedMs={0} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('*');
  });
});
