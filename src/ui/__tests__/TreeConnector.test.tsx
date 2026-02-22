import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { TreeConnector } from '../TreeConnector.js';
import { Text } from 'ink';

describe('TreeConnector', () => {
  it('renders └ connector with children', () => {
    const { lastFrame } = render(
      <TreeConnector><Text>hello world</Text></TreeConnector>,
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('└');
    expect(frame).toContain('hello world');
  });

  it('renders string children', () => {
    const { lastFrame } = render(
      <TreeConnector><Text>output line</Text></TreeConnector>,
    );
    expect(lastFrame()).toContain('output line');
  });
});
