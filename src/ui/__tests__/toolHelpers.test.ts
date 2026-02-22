import { describe, expect, it } from 'vitest';
import { getToolCategory, isTestCommand, parseDiffSummary } from '../toolHelpers.js';

describe('getToolCategory', () => {
  it('classifies run_shell_command as bash', () => {
    expect(getToolCategory('run_shell_command')).toBe('bash');
  });

  it('classifies edit_file as edit', () => {
    expect(getToolCategory('edit_file')).toBe('edit');
  });

  it('classifies write_file as edit', () => {
    expect(getToolCategory('write_file')).toBe('edit');
  });

  it('classifies read_file as read', () => {
    expect(getToolCategory('read_file')).toBe('read');
  });

  it('classifies web_fetch as read', () => {
    expect(getToolCategory('web_fetch')).toBe('read');
  });

  it('classifies search_files as search', () => {
    expect(getToolCategory('search_files')).toBe('search');
  });

  it('classifies unknown tools as generic', () => {
    expect(getToolCategory('some_custom_tool')).toBe('generic');
  });

  it('classifies list_directory as generic', () => {
    expect(getToolCategory('list_directory')).toBe('generic');
  });
});

describe('isTestCommand', () => {
  it('detects vitest', () => {
    expect(isTestCommand('npx vitest run')).toBe(true);
  });

  it('detects jest', () => {
    expect(isTestCommand('npx jest --coverage')).toBe(true);
  });

  it('detects npm test', () => {
    expect(isTestCommand('npm test')).toBe(true);
  });

  it('does not match regular commands', () => {
    expect(isTestCommand('echo hello')).toBe(false);
  });

  it('detects cargo test', () => {
    expect(isTestCommand('cargo test')).toBe(true);
  });
});

describe('parseDiffSummary', () => {
  it('counts added and removed lines', () => {
    const diff = [
      '--- a/file.ts',
      '+++ b/file.ts',
      '@@ -1,3 +1,4 @@',
      ' context',
      '-old line',
      '+new line',
      '+extra line',
    ].join('\n');

    const result = parseDiffSummary(diff);
    expect(result.added).toBe(2);
    expect(result.removed).toBe(1);
  });

  it('returns zeros for no diff content', () => {
    const result = parseDiffSummary('just some text');
    expect(result.added).toBe(0);
    expect(result.removed).toBe(0);
  });
});
