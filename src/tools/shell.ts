import { exec } from 'child_process';
import { promisify } from 'util';
import { Tool } from '../types/tools.js';
import { parseShellOutput } from './output-parser.js';
import type { ShellSession } from './shell-session.js';

const execPromise = promisify(exec);

const DEFAULT_TIMEOUT_MS = 30_000;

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

  async execute({
    command,
    timeout_ms = DEFAULT_TIMEOUT_MS,
  }: {
    command: string;
    timeout_ms?: number;
  }): Promise<string> {
    if (this.session) {
      const { stdout, stderr, exitCode } = await this.session.execute(command, timeout_ms);
      if (exitCode === -1) {
        return `✘ Command timed out after ${timeout_ms}ms: ${command}`;
      }
      return parseShellOutput(command, stdout, stderr, exitCode);
    }

    // Fallback: one-shot exec (for tests or when no session provided)
    try {
      const { stdout, stderr } = await execPromise(command, { timeout: timeout_ms });
      return parseShellOutput(command, stdout, stderr, 0);
    } catch (error: any) {
      if (error.killed) {
        return `✘ Command timed out after ${timeout_ms}ms: ${command}`;
      }
      return parseShellOutput(
        command,
        error.stdout ?? '',
        error.stderr ?? '',
        error.code ?? 1,
      );
    }
  }
}
