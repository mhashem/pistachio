import { spawn } from 'child_process';
import { logger } from '../core/logger.js';
import {
  buildSandboxArgs,
  DEFAULT_SANDBOX_CONFIG,
  type SandboxConfig,
} from '../sandbox/sandbox.js';

/**
 * Persistent shell session that maintains cwd between commands.
 * Commands execute in a child bash process. Working directory changes
 * via `cd` persist across calls.
 *
 * Supports two backends: OS-level sandbox (seatbelt/bwrap) or raw bash.
 */
export class ShellSession {
  private cwd: string;
  private sandboxConfig: SandboxConfig;

  constructor(initialCwd?: string, sandboxConfig?: SandboxConfig) {
    this.cwd = initialCwd ?? process.cwd();
    this.sandboxConfig = sandboxConfig ?? DEFAULT_SANDBOX_CONFIG;
  }

  getCwd(): string {
    return this.cwd;
  }

  /** exitCode is -1 on timeout and -2 when `abortSignal` fires. */
  async execute(
    command: string,
    timeoutMs: number = 30000,
    abortSignal?: AbortSignal,
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    return new Promise((resolve) => {
      if (abortSignal?.aborted) return resolve({ stdout: '', stderr: '', exitCode: -2 });

      // Append a cwd-capture suffix so we can track directory changes.
      // Use a unique marker to extract the final cwd from stdout.
      const marker = `__PISTACHIO_CWD_${Date.now()}__`;
      const wrappedCommand = `${command}\n__exit_code=$?\necho "${marker}$(pwd)"\nexit $__exit_code`;

      const { cmd, args, env } = buildSandboxArgs(this.sandboxConfig, this.cwd, wrappedCommand);
      // Own process group, so timeout/abort can kill everything the command started.
      const child = spawn(cmd, args, {
        cwd: this.cwd,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: true,
      });

      let stdout = '';
      let stderr = '';
      let resolved = false;

      const killGroup = () => {
        try {
          process.kill(-child.pid!, 'SIGTERM');
        } catch {
          // already gone
        }
      };
      const stop = (exitCode: number) => {
        if (resolved) return;
        resolved = true;
        clearTimeout(timer);
        killGroup();
        resolve({ stdout, stderr, exitCode });
      };
      const timer = setTimeout(() => stop(-1), timeoutMs);
      abortSignal?.addEventListener('abort', () => stop(-2), { once: true });
      process.once('exit', killGroup);

      child.stdout.on('data', (data: Buffer) => {
        stdout += data.toString();
      });
      child.stderr.on('data', (data: Buffer) => {
        stderr += data.toString();
      });
      child.stdin.end();

      child.on('close', (code: number | null) => {
        process.off('exit', killGroup);
        if (resolved) return;
        resolved = true;
        clearTimeout(timer);

        // Extract cwd from marker line
        const markerIdx = stdout.lastIndexOf(marker);
        if (markerIdx !== -1) {
          const cwdLine = stdout.slice(markerIdx + marker.length).trim();
          if (cwdLine) {
            this.cwd = cwdLine;
            logger.debug(`Shell cwd updated to: ${this.cwd}`);
          }
          stdout = stdout.slice(0, markerIdx);
        }

        resolve({ stdout, stderr, exitCode: code ?? 1 });
      });
    });
  }
}
