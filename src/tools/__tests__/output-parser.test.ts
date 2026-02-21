import { describe, expect, it } from 'vitest';
import { parseShellOutput } from '../output-parser.js';

describe('parseShellOutput', () => {
  describe('test output (vitest/jest)', () => {
    const cmd = 'npx vitest run';

    it('returns ✔ summary on success', () => {
      const out = parseShellOutput(cmd, '5 passed\n', '', 0);
      expect(out).toContain('✔ Tests passed');
      expect(out).toContain('5 passed');
    });

    it('includes skipped count when present', () => {
      const out = parseShellOutput(cmd, '4 passed, 1 skipped\n', '', 0);
      expect(out).toContain('1 skipped');
    });

    it('returns ✘ summary on failure', () => {
      const out = parseShellOutput(
        cmd,
        '2 failed\n1 passed\nError: expected 1 to equal 2\n',
        '',
        1,
      );
      expect(out).toContain('✘ Tests FAILED');
      expect(out).toContain('Failed:  2');
      expect(out).toContain('Passed:  1');
    });

    it('includes failure detail lines', () => {
      const out = parseShellOutput(cmd, 'FAIL src/foo.test.ts\n  ● foo\n', '', 1);
      expect(out).toContain('Failure details:');
      expect(out).toContain('FAIL');
    });

    it('includes last-25-line tail on failure', () => {
      const stdout = Array.from({ length: 30 }, (_, i) => `line${i}`).join('\n') + '\nfail here';
      const out = parseShellOutput(cmd, stdout, '', 1);
      expect(out).toContain('Output (last 25 lines)');
    });

    it('matches npm run test command', () => {
      const out = parseShellOutput('npm run test', '3 passed\n', '', 0);
      expect(out).toContain('✔ Tests passed');
    });
  });

  describe('typecheck output (tsc)', () => {
    const cmd = 'npx tsc --noEmit';

    it('returns ✔ on success', () => {
      const out = parseShellOutput(cmd, '', '', 0);
      expect(out).toBe('✔ Type check passed — no errors.');
    });

    it('returns ✘ with error count on failure', () => {
      const stderr =
        'src/foo.ts(10,5): error TS2322: Type string is not assignable to number\n' +
        'src/bar.ts(1,1): error TS2304: Cannot find name "x"\n';
      const out = parseShellOutput(cmd, '', stderr, 1);
      expect(out).toContain('✘ Type check failed');
      expect(out).toContain('2 error(s)');
      expect(out).toContain('TS2322');
      expect(out).toContain('TS2304');
    });

    it('matches bare tsc command', () => {
      const out = parseShellOutput('tsc', '', '', 0);
      expect(out).toBe('✔ Type check passed — no errors.');
    });
  });

  describe('git output', () => {
    const cmd = 'git status';

    it('passes stdout through', () => {
      const out = parseShellOutput(cmd, 'On branch main\n', '', 0);
      expect(out).toBe('On branch main');
    });

    it('includes error on non-zero exit', () => {
      const out = parseShellOutput(cmd, '', 'fatal: not a git repo', 128);
      expect(out).toContain('error: fatal: not a git repo');
    });

    it('returns (no output) for empty git output', () => {
      const out = parseShellOutput(cmd, '', '', 0);
      expect(out).toBe('(no output)');
    });
  });

  describe('lint output (eslint)', () => {
    const cmd = 'npx eslint src/';

    it('returns ✔ on success', () => {
      const out = parseShellOutput(cmd, '', '', 0);
      expect(out).toBe('✔ Lint passed — no issues.');
    });

    it('returns ✘ with error lines on failure', () => {
      const out = parseShellOutput(
        cmd,
        'src/foo.ts  1:5  error  no-unused-vars\nsrc/bar.ts  3:1  warning  no-console\n',
        '',
        1,
      );
      expect(out).toContain('✘ Lint issues found:');
      expect(out).toContain('error');
    });
  });

  describe('raw output (unknown command)', () => {
    it('includes stdout section', () => {
      const out = parseShellOutput('echo hello', 'hello\n', '', 0);
      expect(out).toContain('stdout:');
      expect(out).toContain('hello');
    });

    it('includes stderr and exit code on failure', () => {
      const out = parseShellOutput('bad-cmd', '', 'command not found', 127);
      expect(out).toContain('stderr:');
      expect(out).toContain('command not found');
      expect(out).toContain('exit code: 127');
    });

    it('returns (no output) for empty output', () => {
      const out = parseShellOutput('noop', '', '', 0);
      expect(out).toBe('(no output)');
    });
  });
});
