/**
 * DockerRuntime — Ephemeral Docker container for sandboxed shell command execution.
 *
 * One container per session (lazy-created on first exec). Container reuse avoids
 * 1-2s startup per command and preserves cwd/env state between commands.
 *
 * Volume: {workspaceRoot}:/workspace (read-write bind mount)
 * Container name: pistachio-{sessionId}
 */

import { execFileSync, spawn } from 'child_process';
import { logger } from '../core/logger.js';

export interface DockerConfig {
  image: string;
  memoryLimit: string;
  cpuLimit: string;
  allowNetwork?: boolean;
}

const DEFAULT_DOCKER_CONFIG: DockerConfig = {
  image: 'node:20-slim',
  memoryLimit: '512m',
  cpuLimit: '1',
  allowNetwork: true,
};

export class DockerRuntime {
  private containerId: string | null = null;
  private containerName: string;
  private config: DockerConfig;
  private workspaceRoot: string;
  private cwd: string;

  constructor(sessionId: string, workspaceRoot: string, config?: Partial<DockerConfig>) {
    this.containerName = `pistachio-${sessionId}`;
    this.workspaceRoot = workspaceRoot;
    this.cwd = '/workspace';
    this.config = { ...DEFAULT_DOCKER_CONFIG, ...config };
  }

  /**
   * Check if Docker is available on this system.
   */
  static isAvailable(): boolean {
    try {
      execFileSync('docker', ['info'], { stdio: 'pipe', timeout: 5000 });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Lazily create and start the container on first use.
   */
  private async ensureContainer(): Promise<void> {
    if (this.containerId) return;

    const args = [
      'create',
      '--name',
      this.containerName,
      '--memory',
      this.config.memoryLimit,
      '--cpus',
      this.config.cpuLimit,
      '-v',
      `${this.workspaceRoot}:/workspace`,
      '-w',
      '/workspace',
    ];

    if (!this.config.allowNetwork) {
      args.push('--network', 'none');
    }

    args.push(this.config.image, 'tail', '-f', '/dev/null');

    const id = await this.dockerExec(['create', ...args.slice(1)]);
    this.containerId = id.trim();

    await this.dockerExec(['start', this.containerId]);
    logger.info(
      `[DockerRuntime] Container started: ${this.containerName} (${this.containerId.slice(0, 12)})`,
    );
  }

  /**
   * Execute a command inside the Docker container.
   */
  async exec(
    command: string,
    timeoutMs = 30000,
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    await this.ensureContainer();

    const marker = `__PISTACHIO_CWD_${Date.now()}__`;
    const wrappedCommand = `cd ${this.cwd} && ${command}\n__exit_code=$?\necho "${marker}$(pwd)"\nexit $__exit_code`;

    return new Promise((resolve) => {
      const child = spawn('docker', ['exec', this.containerId!, 'bash', '-c', wrappedCommand], {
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
          }
          stdout = stdout.slice(0, markerIdx);
        }

        resolve({ stdout, stderr, exitCode: code ?? 1 });
      });
    });
  }

  /**
   * Remove the container (called on process exit).
   */
  async cleanup(): Promise<void> {
    if (!this.containerId) return;
    try {
      execFileSync('docker', ['rm', '-f', this.containerId], { stdio: 'pipe', timeout: 5000 });
      logger.info(`[DockerRuntime] Container removed: ${this.containerName}`);
    } catch {
      // Best-effort cleanup
    }
    this.containerId = null;
  }

  /**
   * Cleanup orphan pistachio containers from previous sessions.
   */
  static cleanupOrphans(): void {
    try {
      const output = execFileSync(
        'docker',
        ['ps', '-a', '--filter', 'name=pistachio-', '--format', '{{.Names}}'],
        { stdio: 'pipe', timeout: 5000 },
      ).toString();

      for (const name of output.trim().split('\n').filter(Boolean)) {
        try {
          execFileSync('docker', ['rm', '-f', name], { stdio: 'pipe', timeout: 5000 });
          logger.info(`[DockerRuntime] Cleaned up orphan container: ${name}`);
        } catch {
          // Ignore individual cleanup failures
        }
      }
    } catch {
      // Docker not available or no orphans
    }
  }

  private dockerExec(args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';

      child.stdout.on('data', (data: Buffer) => {
        stdout += data.toString();
      });
      child.stderr.on('data', (data: Buffer) => {
        stderr += data.toString();
      });

      child.on('close', (code) => {
        if (code === 0) {
          resolve(stdout);
        } else {
          reject(new Error(`Docker command failed (exit ${code}): ${stderr}`));
        }
      });
    });
  }
}
