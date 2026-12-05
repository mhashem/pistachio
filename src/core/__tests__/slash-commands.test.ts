/**
 * Tests for slash-command menu logic.
 * Written RED before wiring the menu into collectInput.
 */

import { describe, expect, it } from 'vitest';
import {
  CMD_NAME_WIDTH,
  filterSlashCommands,
  shouldShowSlashMenu,
  SLASH_COMMANDS,
} from '../slash-commands.js';

describe('SLASH_COMMANDS registry', () => {
  it('contains at least the core commands including /compact', () => {
    const names = SLASH_COMMANDS.map((c) => c.name);
    expect(names).toContain('/clear');
    expect(names).toContain('/compact');
    expect(names).toContain('/help');
    expect(names).toContain('/history');
    expect(names).toContain('/settings');
    expect(names).toContain('/export');
    expect(names).not.toContain('/resume'); // never had a handler; `pistachio -c` resumes
  });

  it('every command has a non-empty description', () => {
    for (const cmd of SLASH_COMMANDS) {
      expect(cmd.description.length).toBeGreaterThan(0);
    }
  });

  it('CMD_NAME_WIDTH equals the length of the longest command name', () => {
    const max = Math.max(...SLASH_COMMANDS.map((c) => c.name.length));
    expect(CMD_NAME_WIDTH).toBe(max);
  });
});

describe('filterSlashCommands', () => {
  it('returns all commands when prefix is "/"', () => {
    const result = filterSlashCommands(SLASH_COMMANDS, '/');
    expect(result.length).toBe(SLASH_COMMANDS.length);
  });

  it('filters to commands starting with the prefix', () => {
    const result = filterSlashCommands(SLASH_COMMANDS, '/h');
    const names = result.map((c) => c.name);
    expect(names).toContain('/help');
    expect(names).toContain('/history');
    expect(names).not.toContain('/clear');
    expect(names).not.toContain('/settings');
  });

  it('returns a single match for an unambiguous prefix', () => {
    const result = filterSlashCommands(SLASH_COMMANDS, '/cl');
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('/clear');
  });

  it('returns empty array for a non-matching prefix', () => {
    expect(filterSlashCommands(SLASH_COMMANDS, '/xyz')).toHaveLength(0);
  });

  it('is case-insensitive', () => {
    const lower = filterSlashCommands(SLASH_COMMANDS, '/h');
    const upper = filterSlashCommands(SLASH_COMMANDS, '/H');
    expect(lower.map((c) => c.name)).toEqual(upper.map((c) => c.name));
  });

  it('matches an exact full command name', () => {
    const result = filterSlashCommands(SLASH_COMMANDS, '/settings');
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('/settings');
  });

  it('does not match on description or partial word', () => {
    // "/exp" matches "/export", not "/help" even though "help" contains "e"
    const result = filterSlashCommands(SLASH_COMMANDS, '/exp');
    expect(result.every((c) => c.name.startsWith('/exp'))).toBe(true);
  });

  it('works with a custom command list', () => {
    const custom = [
      { name: '/foo', description: 'Foo' },
      { name: '/bar', description: 'Bar' },
    ];
    expect(filterSlashCommands(custom, '/f')).toHaveLength(1);
    expect(filterSlashCommands(custom, '/f')[0].name).toBe('/foo');
  });
});

describe('shouldShowSlashMenu', () => {
  it('returns true for "/" (user just typed the trigger character)', () => {
    expect(shouldShowSlashMenu('/', 1)).toBe(true);
  });

  it('returns true for "/cl" (partially typed command)', () => {
    expect(shouldShowSlashMenu('/cl', 1)).toBe(true);
  });

  it('returns true for a full command name with no space', () => {
    expect(shouldShowSlashMenu('/clear', 1)).toBe(true);
  });

  it('returns false when the buffer contains a space (command was already typed)', () => {
    expect(shouldShowSlashMenu('/clear something', 1)).toBe(false);
  });

  it('returns false for an empty buffer', () => {
    expect(shouldShowSlashMenu('', 1)).toBe(false);
  });

  it('returns false for a regular message', () => {
    expect(shouldShowSlashMenu('hello world', 1)).toBe(false);
  });

  it('returns false when lineCount > 1 (multi-line input)', () => {
    expect(shouldShowSlashMenu('/clear', 2)).toBe(false);
  });

  it('returns false when text does not start with "/"', () => {
    expect(shouldShowSlashMenu('clear', 1)).toBe(false);
  });
});
