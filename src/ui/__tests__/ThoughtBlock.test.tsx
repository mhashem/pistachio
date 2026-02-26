import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { ThoughtBlock } from '../ThoughtBlock.js';

describe('ThoughtBlock', () => {
  describe('collapsed state (default)', () => {
    it('shows the thinking icon and a summary of the text', () => {
      const { lastFrame } = render(
        <ThoughtBlock text="I need to read the auth module first." isExpanded={false} />,
      );
      const frame = lastFrame() ?? '';
      expect(frame).toContain('✻');
      expect(frame).toContain('I need to read the auth module first.');
    });

    it('truncates long text to ~58 chars with ellipsis', () => {
      const long = 'A'.repeat(80);
      const { lastFrame } = render(<ThoughtBlock text={long} isExpanded={false} />);
      const frame = lastFrame() ?? '';
      expect(frame).toContain('…');
      expect(frame).not.toContain('A'.repeat(70));
    });

    it('shows token count in collapsed view', () => {
      const { lastFrame } = render(
        <ThoughtBlock text="Hello world" isExpanded={false} tokenCount={42} />,
      );
      expect(lastFrame()).toContain('42 tokens');
    });

    it('estimates token count from text length when not provided', () => {
      // 40 chars → ~10 tokens
      const text = 'A'.repeat(40);
      const { lastFrame } = render(<ThoughtBlock text={text} isExpanded={false} />);
      expect(lastFrame()).toContain('tokens');
    });

    it('formats large token counts as k notation', () => {
      const { lastFrame } = render(
        <ThoughtBlock text="x" isExpanded={false} tokenCount={2400} />,
      );
      expect(lastFrame()).toContain('2.4k tokens');
    });

    it('shows [T] toggle hint when not live', () => {
      const { lastFrame } = render(
        <ThoughtBlock text="thinking..." isExpanded={false} isLive={false} />,
      );
      expect(lastFrame()).toContain('[T to expand thoughts]');
    });

    it('omits [T] toggle hint when live', () => {
      const { lastFrame } = render(
        <ThoughtBlock text="thinking..." isExpanded={false} isLive={true} />,
      );
      // In collapsed live mode, [T] is not shown
      expect(lastFrame()).not.toContain('[T]');
    });

    it('shows streaming cursor ▌ when live', () => {
      const { lastFrame } = render(
        <ThoughtBlock text="analyzing" isExpanded={false} isLive={true} />,
      );
      expect(lastFrame()).toContain('▌');
    });
  });

  describe('expanded state', () => {
    it('shows the full text', () => {
      const fullText = 'First I will read the file.\nThen I will make the change.';
      const { lastFrame } = render(<ThoughtBlock text={fullText} isExpanded={true} />);
      const frame = lastFrame() ?? '';
      expect(frame).toContain('First I will read the file.');
      expect(frame).toContain('Then I will make the change.');
    });

    it('shows token count in expanded view', () => {
      const { lastFrame } = render(
        <ThoughtBlock text="Some reasoning text" isExpanded={true} tokenCount={100} />,
      );
      expect(lastFrame()).toContain('100 tokens');
    });

    it('shows collapse hint when not live', () => {
      const { lastFrame } = render(
        <ThoughtBlock text="reasoning" isExpanded={true} isLive={false} />,
      );
      expect(lastFrame()).toContain('press [T] to collapse');
    });

    it('shows streaming cursor ▌ in expanded live mode', () => {
      const { lastFrame } = render(
        <ThoughtBlock text="analyzing..." isExpanded={true} isLive={true} />,
      );
      expect(lastFrame()).toContain('▌');
    });
  });
});
