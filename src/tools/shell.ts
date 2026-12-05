import { exec } from 'child_process';
import { promisify } from 'util';
import { Tool } from '../types/tools.js';
import type { ShellSession } from './shell-session.js';

const execPromise = promisify(exec);

const DEFAULT_TIMEOUT_MS = 30_000;

/** Raw stdout/stderr plus the exit code — never rewritten, the model reads it as-is. */
function formatOutput(stdout: string, stderr: string, exitCode: number): string {
  const parts: string[] = [];
  if (stdout.trim()) parts.push(`stdout:\n${stdout.trim()}`);
  if (stderr.trim()) parts.push(`stderr:\n${stderr.trim()}`);
  if (exitCode !== 0) parts.push(`exit code: ${exitCode}`);
  return parts.join('\n') || '(no output)';
}

/**
 * G10: Patterns that indicate a long-running server process.
 * When detected, the tool suggests using a higher timeout or backgrounding.
 */
const SERVER_PATTERNS = [
  /\b(npm|yarn|pnpm|bun)\s+(start|dev|serve)\b/,
  /\bnpx\s+(next|vite|nuxt|remix)\b/,
  /\bnode\s+.*server/i,
  /\b(flask|uvicorn|gunicorn|django)\s+run/i,
  /\b(rails|ruby)\s+.*server/i,
  /\b(cargo\s+run|go\s+run)\b/,
  /\bdocker[\s-]compose\s+up\b/,
  /\b(nginx|httpd|apache)\b.*-[gk]/,
  /\bpython\s+-m\s+(http\.server|flask)/,
  /\b(nest|express|fastify|hono)\s+start/i,
  /\b(php\s+(-S|artisan\s+serve))\b/,
  /\btailwindcss\s+.*--watch\b/,
  /\bwebpack\s+(serve|dev)/i,
  /\btsc\s+--watch\b/,
  /\bnodemon\b/,
  /\bconcurrently\b/,
];

function isServerCommand(command: string): boolean {
  return SERVER_PATTERNS.some((pat) => pat.test(command));
}

export class RunShellCommandTool implements Tool {
  name = 'run_shell_command';
  description =
    'Execute a shell command in the workspace. ' +
    'Working directory persists between calls — cd changes carry over. ' +
    'Times out after timeout_ms milliseconds (default 30 s). ' +
    'Use a higher value for slow commands like npm install.';
  isSafe = false;
  parameters = {
    type: 'object',
    properties: {
      command: { type: 'string', description: 'The shell command to execute.' },
      timeout_ms: {
        type: 'number',
        description: 'Timeout in milliseconds (default 30000). Increase for slow commands.',
      },
    },
    required: ['command'],
  };

  private session?: ShellSession;

  constructor(session?: ShellSession) {
    this.session = session;
  }

  confirmMessage = (args: any) => `Agent wants to run shell command: "${args.command}"`;

  async execute(
    {
      command,
      timeout_ms = DEFAULT_TIMEOUT_MS,
    }: {
      command: string;
      timeout_ms?: number;
    },
    options?: { abortSignal?: AbortSignal },
  ): Promise<string> {
    // G10: Detect server commands and auto-increase timeout
    if (isServerCommand(command) && timeout_ms <= DEFAULT_TIMEOUT_MS) {
      timeout_ms = 120_000; // 2 minutes for server startup
    }

    if (this.session) {
      const { stdout, stderr, exitCode } = await this.session.execute(
        command,
        timeout_ms,
        options?.abortSignal,
      );
      if (exitCode === -1) {
        return `✘ Command timed out after ${timeout_ms}ms: ${command}`;
      }
      if (exitCode === -2) {
        return `✘ Command interrupted by the user: ${command}`;
      }
      return formatOutput(stdout, stderr, exitCode);
    }

    // Fallback: one-shot exec (for tests or when no session provided)
    try {
      const { stdout, stderr } = await execPromise(command, { timeout: timeout_ms });
      return formatOutput(stdout, stderr, 0);
    } catch (error: any) {
      if (error.killed) {
        return `✘ Command timed out after ${timeout_ms}ms: ${command}`;
      }
      return formatOutput(error.stdout ?? '', error.stderr ?? '', error.code ?? 1);
    }
  }
}
