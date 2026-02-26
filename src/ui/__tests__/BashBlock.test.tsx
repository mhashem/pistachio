import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { BashBlock } from '../BashBlock.js';
import type { ToolStatusEntry } from '../helpers.js';

describe('BashBlock', () => {
  it('renders command name and short output', () => {
    const entry: ToolStatusEntry = {
      name: 'run_shell_command',
      args: { command: 'echo hello' },
      status: 'success',
      output: 'hello',
      command: 'echo hello',
    };
    const { lastFrame } = render(<BashBlock toolStatus={entry} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Bash');
    expect(frame).toContain('echo hello');
    expect(frame).toContain('hello');
  });

  it('truncates long output using head/tail strategy', () => {
    const lines = Array.from({ length: 15 }, (_, i) => `line ${i + 1}`).join('\n');
    const entry: ToolStatusEntry = {
      name: 'run_shell_command',
      args: { command: 'ls' },
      status: 'success',
      output: lines,
      command: 'ls',
    };
    const { lastFrame } = render(<BashBlock toolStatus={entry} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('line 1');
    expect(frame).toContain('7 lines omitted');
    expect(frame).toContain('line 15'); // Now visible in tail
  });

  it('shows TEST badge for test commands', () => {
    const entry: ToolStatusEntry = {
      name: 'run_shell_command',
      args: { command: 'npx vitest run' },
      status: 'success',
      output: 'Tests passed',
      command: 'npx vitest run',
    };
    const { lastFrame } = render(<BashBlock toolStatus={entry} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('TEST');
  });

  it('shows error message on failure', () => {
    const entry: ToolStatusEntry = {
      name: 'run_shell_command',
      args: { command: 'false' },
      status: 'error',
      errorMessage: 'Command failed with exit code 1',
      command: 'false',
    };
    const { lastFrame } = render(<BashBlock toolStatus={entry} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Command failed');
  });
});
