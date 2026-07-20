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

  async execute(
    command: string,
    timeoutMs: number = 30000,
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    return new Promise((resolve) => {
      // Append a cwd-capture suffix so we can track directory changes.
      // Use a unique marker to extract the final cwd from stdout.
      const marker = `__PISTACHIO_CWD_${Date.now()}__`;
      const wrappedCommand = `${command}\n__exit_code=$?\necho "${marker}$(pwd)"\nexit $__exit_code`;

      const { cmd, args, env } = buildSandboxArgs(this.sandboxConfig, this.cwd, wrappedCommand);
      const child = spawn(cmd, args, {
        cwd: this.cwd,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      let resolved = false;

      const timer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          child.kill('SIGTERM');
          resolve({ stdout, stderr, exitCode: -1 });
        }
      }, timeoutMs);

      child.stdout.on('data', (data: Buffer) => {
        stdout += data.toString();
      });
      child.stderr.on('data', (data: Buffer) => {
        stderr += data.toString();
      });
      child.stdin.end();

      child.on('close', (code: number | null) => {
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
