import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { FileReadProgress } from '../FileReadProgress.js';

describe('FileReadProgress', () => {
  it('renders singular for 1 file', () => {
    const { lastFrame } = render(<FileReadProgress fileCount={1} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Reading 1 file');
    expect(frame).not.toContain('files');
  });

  it('renders plural for multiple files', () => {
    const { lastFrame } = render(<FileReadProgress fileCount={3} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Reading 3 files');
  });

  it('shows current file path when provided', () => {
    const { lastFrame } = render(
      <FileReadProgress fileCount={2} currentFile="src/ui/App.tsx" />,
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('src/ui/App.tsx');
    expect(frame).toContain('└');
  });

  it('shows green dot indicator', () => {
    const { lastFrame } = render(<FileReadProgress fileCount={1} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('●');
  });
});
