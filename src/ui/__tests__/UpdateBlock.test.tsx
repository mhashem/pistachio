import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { UpdateBlock } from '../UpdateBlock.js';
import type { ToolStatusEntry } from '../helpers.js';

describe('UpdateBlock', () => {
  it('renders Update label with file path', () => {
    const entry: ToolStatusEntry = {
      name: 'edit_file',
      args: { path: 'src/app.ts' },
      status: 'success',
      output: 'Edit applied',
      addedLines: 5,
      removedLines: 2,
    };
    const { lastFrame } = render(<UpdateBlock toolStatus={entry} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Update');
    expect(frame).toContain('src/app.ts');
    expect(frame).toContain('Added 5 lines');
    expect(frame).toContain('removed 2 lines');
  });

  it('renders Write label for write_file', () => {
    const entry: ToolStatusEntry = {
      name: 'write_file',
      args: { path: 'new.ts' },
      status: 'success',
      output: 'Written',
    };
    const { lastFrame } = render(<UpdateBlock toolStatus={entry} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Write');
    expect(frame).toContain('new.ts');
  });

  it('shows error on failure', () => {
    const entry: ToolStatusEntry = {
      name: 'edit_file',
      args: { path: 'src/app.ts' },
      status: 'error',
      errorMessage: 'File not found',
    };
    const { lastFrame } = render(<UpdateBlock toolStatus={entry} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('File not found');
  });
});
