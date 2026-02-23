/**
 * Structured output formatter for common CLI tools.
 *
 * Applied to run_shell_command results before returning them to the model.
 * Highlights failures, suppresses noise, and keeps output scannable so
 * the model can self-correct without wading through 200 lines of raw text.
 */

export function parseShellOutput(
  command: string,
  stdout: string,
  stderr: string,
  exitCode: number,
): string {
  const cmd = command.trim();

  if (/\b(vitest|jest|mocha|tap)\b/.test(cmd) || /\bnpm (run )?test\b/.test(cmd)) {
    return formatTestOutput(stdout, stderr, exitCode);
  }

  if (/\btsc(\s|$)/.test(cmd) || /npx tsc/.test(cmd)) {
    return formatTypecheckOutput(stdout, stderr, exitCode);
  }

  if (/^git\s/.test(cmd)) {
    return formatGitOutput(stdout, stderr, exitCode);
  }

  if (/\b(eslint|prettier)\b/.test(cmd)) {
    return formatLintOutput(stdout, stderr, exitCode);
  }

  return formatRaw(stdout, stderr, exitCode);
}

// ── Formatters ────────────────────────────────────────────────────────────────

function formatTestOutput(stdout: string, stderr: string, exitCode: number): string {
  const full = stdout + stderr;
  const lines = full.split('\n');

  // Test counts (vitest / jest patterns)
  const passMatch = full.match(/(\d+)\s+(test[s]?\s+)?pass(?:ed)?/i);
  const failMatch = full.match(/(\d+)\s+(test[s]?\s+)?fail(?:ed)?/i);
  const skipMatch = full.match(/(\d+)\s+(test[s]?\s+)?skip(?:ped)?/i);

  if (exitCode === 0) {
    const parts = ['✔ Tests passed'];
    if (passMatch) parts[0] += ` (${passMatch[1]} passed`;
    if (skipMatch) parts[0] += `, ${skipMatch[1]} skipped`;
    if (passMatch || skipMatch) parts[0] += ')';
    return parts.join('\n');
  }

  // Failure path — show summary + tail
  const summary: string[] = ['✘ Tests FAILED'];
  if (failMatch) summary.push(`  Failed:  ${failMatch[1]}`);
  if (passMatch) summary.push(`  Passed:  ${passMatch[1]}`);
  if (skipMatch) summary.push(`  Skipped: ${skipMatch[1]}`);

  // Extract failure blocks (vitest / jest share similar patterns)
  const failureLines = lines.filter(
    (l) =>
      /^\s*(FAIL|✘|×|●|AssertionError|Error:|\d+\))/i.test(l) ||
      /expected.*received/i.test(l) ||
      /at .+\.test\./i.test(l),
  );

  if (failureLines.length > 0) {
    summary.push('');
    summary.push('Failure details:');
    failureLines.slice(0, 30).forEach((l) => summary.push(`  ${l.trim()}`));
    if (failureLines.length > 30) {
      summary.push(`  … (${failureLines.length - 30} more lines)`);
    }
  }

  // Always append the last 25 lines for full context
  const tail = lines
    .slice(-25)
    .filter((l) => l.trim())
    .join('\n');
  if (tail) {
    summary.push('');
    summary.push('--- Output (last 25 lines) ---');
    summary.push(tail);
  }

  return summary.join('\n');
}

function formatTypecheckOutput(stdout: string, stderr: string, exitCode: number): string {
  if (exitCode === 0) return '✔ Type check passed — no errors.';

  const full = (stdout + stderr).trim();
  const lines = full.split('\n');
  const errorLines = lines.filter((l) => /error TS\d+/i.test(l));

  const summary = [`✘ Type check failed — ${errorLines.length} error(s):`];
  errorLines.slice(0, 40).forEach((l) => summary.push(`  ${l.trim()}`));
  if (errorLines.length > 40) {
    summary.push(`  … (${errorLines.length - 40} more errors)`);
  }
  return summary.join('\n');
}

function formatGitOutput(stdout: string, stderr: string, exitCode: number): string {
  const parts: string[] = [];
  if (stdout.trim()) parts.push(stdout.trim());
  if (stderr.trim() && exitCode !== 0) parts.push(`error: ${stderr.trim()}`);
  return parts.join('\n') || '(no output)';
}

function formatLintOutput(stdout: string, stderr: string, exitCode: number): string {
  if (exitCode === 0) return '✔ Lint passed — no issues.';
  const full = (stdout + stderr).trim();
  const lines = full.split('\n');
  const errorLines = lines.filter((l) => /error|warning/i.test(l)).slice(0, 40);
  const summary = [`✘ Lint issues found:`];
  errorLines.forEach((l) => summary.push(`  ${l.trim()}`));
  return summary.join('\n');
}

function formatRaw(stdout: string, stderr: string, exitCode: number): string {
  const parts: string[] = [];
  if (stdout.trim()) parts.push(`stdout:\n${stdout.trim()}`);
  if (stderr.trim()) parts.push(`stderr:\n${stderr.trim()}`);
  if (exitCode !== 0) parts.push(`exit code: ${exitCode}`);
  return parts.join('\n') || '(no output)';
}
