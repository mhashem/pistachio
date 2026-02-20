import React from 'react';
import { render } from 'ink-testing-library';
import { describe, it, expect, vi } from 'vitest';
import { InputPrompt } from '../InputPrompt.js';

// Mock chalk to return plain strings for easier testing
vi.mock('chalk', () => ({
  default: {
    green: { bold: (s: string) => s },
    dim: (s: string) => s,
    white: (s: string) => s,
    bold: (s: string) => s,
    inverse: (s: string) => s,
  },
  green: { bold: (s: string) => s },
  dim: (s: string) => s,
  white: (s: string) => s,
  bold: (s: string) => s,
  inverse: (s: string) => s,
}));

// Mock figures
vi.mock('figures', () => ({
  default: {
    tick: '✔',
    cross: '✖',
  }
}));

describe('InputPrompt', () => {
  it('renders a simple prompt', () => {
    const { lastFrame } = render(<InputPrompt onSubmit={() => {}} />);
    expect(lastFrame()).toContain('❯');
  });

  it('handles text input', async () => {
    const { lastFrame, stdin } = render(<InputPrompt onSubmit={() => {}} />);
    stdin.write('hello');
    await new Promise(r => setTimeout(r, 50));
    expect(lastFrame()).toContain('❯ hello');
  });

  it('submits on Enter (\\n)', async () => {
    const onSubmit = vi.fn();
    const { stdin } = render(<InputPrompt onSubmit={onSubmit} />);
    stdin.write('hello\n');
    await new Promise(r => setTimeout(r, 100));
    expect(onSubmit).toHaveBeenCalledWith('hello');
  });

  it('shows slash command menu when typing /', async () => {
    const { lastFrame, stdin } = render(<InputPrompt onSubmit={() => {}} />);
    stdin.write('/');
    await new Promise(r => setTimeout(r, 50));
    expect(lastFrame()).toContain('/clear');
    expect(lastFrame()).toContain('/help');
  });

  it('filters slash command menu', async () => {
    const { lastFrame, stdin } = render(<InputPrompt onSubmit={() => {}} />);
    stdin.write('/cl');
    await new Promise(r => setTimeout(r, 50));
    expect(lastFrame()).toContain('/clear');
    expect(lastFrame()).not.toContain('/help');
  });

  it('submits from menu on Enter (\\n)', async () => {
    const onSubmit = vi.fn();
    const { stdin } = render(<InputPrompt onSubmit={onSubmit} />);
    stdin.write('/cl\n');
    await new Promise(r => setTimeout(r, 100));
    expect(onSubmit).toHaveBeenCalledWith('/clear');
  });

  it('dismisses menu on Escape', async () => {
    const { lastFrame, stdin } = render(<InputPrompt onSubmit={() => {}} />);
    stdin.write('/');
    await new Promise(r => setTimeout(r, 50));
    expect(lastFrame()).toContain('/clear');
    
    stdin.write('\u001b'); // Escape
    await new Promise(r => setTimeout(r, 100));
    expect(lastFrame()).not.toContain('/clear');
  });

  it('handles backspace', async () => {
    const { lastFrame, stdin } = render(<InputPrompt onSubmit={() => {}} />);
    stdin.write('abc');
    await new Promise(r => setTimeout(r, 50));
    stdin.write('\u007f'); // Backspace
    await new Promise(r => setTimeout(r, 50));
    expect(lastFrame()).toContain('❯ ab');
  });

  it('history navigation with up/down arrows', async () => {
    const onSubmit = vi.fn();
    const { stdin, lastFrame } = render(<InputPrompt onSubmit={onSubmit} />);
    
    // Submit first command
    stdin.write('first\n');
    await new Promise(r => setTimeout(r, 100));
    
    // Submit second command
    stdin.write('second\n');
    await new Promise(r => setTimeout(r, 100));

    // Up arrow once to get to 'second'
    stdin.write('\u001b[A'); // Up
    await new Promise(r => setTimeout(r, 100));
    expect(lastFrame()).toContain('❯ second');
    
    // Up arrow again to get to 'first'
    stdin.write('\u001b[A'); // Up
    await new Promise(r => setTimeout(r, 100));
    expect(lastFrame()).toContain('❯ first');

    // Down arrow once to get back to 'second'
    stdin.write('\u001b[B'); // Down
    await new Promise(r => setTimeout(r, 100));
    expect(lastFrame()).toContain('❯ second');
  });

  it('handles Ctrl+A and Ctrl+E (Home/End)', async () => {
    const { lastFrame, stdin } = render(<InputPrompt onSubmit={() => {}} />);
    stdin.write('world');
    await new Promise(r => setTimeout(r, 50));
    // Ctrl+A to move to start
    stdin.write('\u0001'); 
    await new Promise(r => setTimeout(r, 50));
    stdin.write('hello ');
    await new Promise(r => setTimeout(r, 50));
    expect(lastFrame()).toContain('❯ hello world');
  });
});
