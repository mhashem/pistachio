import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { SessionTimer } from '../SessionTimer.js';

describe('SessionTimer', () => {
  it('renders seconds only when under a minute', () => {
    const { lastFrame } = render(<SessionTimer elapsedMs={12000} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Brewed for');
    expect(frame).toContain('12s');
  });

  it('renders minutes and seconds when over a minute', () => {
    const { lastFrame } = render(<SessionTimer elapsedMs={292000} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('4m 52s');
  });

  it('renders cost when provided', () => {
    const { lastFrame } = render(<SessionTimer elapsedMs={5000} cost="~$0.0042" />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('~$0.0042');
  });

  it('omits cost when not provided', () => {
    const { lastFrame } = render(<SessionTimer elapsedMs={5000} />);
    const frame = lastFrame() ?? '';
    expect(frame).not.toContain('$');
  });
});
