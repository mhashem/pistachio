import React from 'react';
import { render } from 'ink-testing-library';
import { Box, Text } from 'ink';
import { describe, expect, it } from 'vitest';
import { ProgressStatus } from '../ProgressStatus.js';

describe('ProgressStatus', () => {
  it('renders status label with elapsed time', () => {
    const { lastFrame } = render(<ProgressStatus elapsedMs={31000} pipelineStage="Analyzing" />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Analyzing');
    expect(frame).toContain('31s');
  });

  it('shows token metrics when provided', () => {
    const { lastFrame } = render(
      <ProgressStatus elapsedMs={5000} outputTokens={2000} />,
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('2.0k tokens');
  });

  it('shows thinking duration when provided', () => {
    const { lastFrame } = render(
      <ProgressStatus elapsedMs={10000} thinkingDurationMs={3000} />,
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('thought for 3s');
  });

  it('renders children as nested content', () => {
    const { lastFrame } = render(
      <ProgressStatus elapsedMs={1000}>
        <Text>child content</Text>
      </ProgressStatus>,
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('child content');
  });

  it('shows rationale when provided', () => {
    const { lastFrame } = render(
      <ProgressStatus elapsedMs={1000} rationale="I need to check imports" />,
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('why: I need to check imports');
  });
});
