/**
 * OS-level sandboxing for shell commands.
 *
 * Supports macOS `sandbox-exec` (Seatbelt) and Linux `bwrap` (bubblewrap).
 * Opt-in via config.sandbox.enabled — both tools are not universally available.
 */

import { execFileSync } from 'child_process';
import * as path from 'path';

export interface SandboxConfig {
  enabled: boolean;
  allowNetwork: boolean;
  additionalReadPaths: string[];
  additionalWritePaths: string[];
  destructivePatterns: string[];
  /** Sandbox execution mode: 'auto' prefers OS-level, 'docker' forces Docker, 'none' disables. */
  type?: 'auto' | 'local' | 'docker' | 'none';
  /** Docker-specific configuration. */
  docker?: {
    image?: string;
    memoryLimit?: string;
    cpuLimit?: string;
  };
}

export const DEFAULT_SANDBOX_CONFIG: SandboxConfig = {
  enabled: false,
  allowNetwork: false,
  additionalReadPaths: [],
  additionalWritePaths: [],
  destructivePatterns: [],
};

/**
 * Environment variables that may contain secrets — stripped in sandbox mode.
 */
const SENSITIVE_ENV_VARS = new Set([
  'GITHUB_TOKEN',
  'GH_TOKEN',
  'GITLAB_TOKEN',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GEMINI_API_KEY',
  'NPM_TOKEN',
  'DOCKER_PASSWORD',
  'SLACK_TOKEN',
  'SLACK_BOT_TOKEN',
  'HUGGING_FACE_HUB_TOKEN',
  'HF_TOKEN',
  'AZURE_OPENAI_API_KEY',
  'GEMINI_OAUTH2_CLIENT_ID',
  'GEMINI_OAUTH2_CLIENT_SECRET',
]);

/**
 * Strip sensitive environment variables from an env object.
 * Returns a new object — does not mutate the input.
 */
export function sanitizeEnv(
  env: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const result = { ...env };
  for (const key of Object.keys(result)) {
    if (SENSITIVE_ENV_VARS.has(key)) {
      delete result[key];
    }
  }
  return result;
}

/**
 * Generate a macOS Seatbelt (SBPL) profile.
 *
 * Default: deny everything, then selectively allow:
 * - Read access: system libs, project root, additional paths
 * - Write access: project root, tmp, additional paths
 * - Process execution: allow
 * - Network: conditional on config
 */
export function buildSeatbeltProfile(config: SandboxConfig, workspaceRoot: string): string {
  const absWorkspace = path.resolve(workspaceRoot);
  const lines: string[] = [
    '(version 1)',
    '(deny default)',
    '',
    '; Allow process execution',
    '(allow process-exec)',
    '(allow process-fork)',
    '',
    '; Allow read access to system essentials',
    '(allow file-read*',
    '  (subpath "/usr")',
    '  (subpath "/bin")',
    '  (subpath "/sbin")',
    '  (subpath "/Library")',
    '  (subpath "/System")',
    '  (subpath "/private/var")',
    '  (subpath "/dev")',
    '  (subpath "/etc")',
    '  (subpath "/tmp")',
    '  (subpath "/private/tmp")',
    `  (subpath "/opt/homebrew")`,
    `  (subpath "/usr/local")`,
    ')',
    '',
    '; Allow read access to project root',
    `(allow file-read* (subpath "${absWorkspace}"))`,
    '',
    '; Allow write access to project root and tmp',
    `(allow file-write* (subpath "${absWorkspace}"))`,
    '(allow file-write* (subpath "/tmp"))',
    '(allow file-write* (subpath "/private/tmp"))',
    '(allow file-write* (subpath "/dev/null"))',
    '(allow file-write* (subpath "/dev/tty"))',
  ];

  // Additional read paths
  for (const p of config.additionalReadPaths) {
    const abs = path.resolve(p);
    lines.push(`(allow file-read* (subpath "${abs}"))`);
  }

  // Additional write paths
  for (const p of config.additionalWritePaths) {
    const abs = path.resolve(p);
    lines.push(`(allow file-write* (subpath "${abs}"))`);
  }

  // Network
  if (config.allowNetwork) {
    lines.push('');
    lines.push('; Allow network access');
    lines.push('(allow network*)');
  }

  // Allow sysctl (needed by Node.js)
  lines.push('');
  lines.push('; Allow sysctl and mach lookups (needed by Node.js)');
  lines.push('(allow sysctl-read)');
  lines.push('(allow mach-lookup)');
  lines.push('(allow ipc-posix-shm-read-data)');
  lines.push('(allow ipc-posix-shm-write-data)');

  return lines.join('\n');
}

/**
 * Generate bwrap (bubblewrap) arguments for Linux sandboxing.
 */
export function buildBwrapArgs(config: SandboxConfig, workspaceRoot: string): string[] {
  const absWorkspace = path.resolve(workspaceRoot);
  const args: string[] = [
    '--ro-bind',
    '/',
    '/', // Read-only root
    '--bind',
    absWorkspace,
    absWorkspace, // Read-write project
    '--bind',
    '/tmp',
    '/tmp', // Read-write tmp
    '--dev',
    '/dev', // Device access
    '--proc',
    '/proc', // Proc filesystem
  ];

  // Additional read paths
  for (const p of config.additionalReadPaths) {
    const abs = path.resolve(p);
    args.push('--ro-bind', abs, abs);
  }

  // Additional write paths
  for (const p of config.additionalWritePaths) {
    const abs = path.resolve(p);
    args.push('--bind', abs, abs);
  }

  // Network isolation
  if (!config.allowNetwork) {
    args.push('--unshare-net');
  }

  return args;
}

type SandboxPlatform = 'seatbelt' | 'bwrap' | null;

/**
 * Detect which sandboxing tool (if any) is available on this system.
 */
export function isSandboxAvailable(): SandboxPlatform {
  if (process.platform === 'darwin') {
    try {
      execFileSync('which', ['sandbox-exec'], { stdio: 'pipe' });
      return 'seatbelt';
    } catch {
      return null;
    }
  }

  if (process.platform === 'linux') {
    try {
      execFileSync('which', ['bwrap'], { stdio: 'pipe' });
      return 'bwrap';
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Build the spawn arguments for executing a command, optionally sandboxed.
 * Returns `{ cmd, args, env }` ready for `spawn(cmd, args, { env })`.
 */
export function buildSandboxArgs(
  config: SandboxConfig,
  cwd: string,
  command: string,
): { cmd: string; args: string[]; env: Record<string, string | undefined> } {
  const env = config.enabled ? sanitizeEnv({ ...process.env }) : { ...process.env };

  if (!config.enabled) {
    return { cmd: 'bash', args: ['-c', command], env };
  }

  const platform = isSandboxAvailable();

  if (platform === 'seatbelt') {
    const profile = buildSeatbeltProfile(config, cwd);
    return {
      cmd: 'sandbox-exec',
      args: ['-p', profile, 'bash', '-c', command],
      env,
    };
  }

  if (platform === 'bwrap') {
    const bwrapArgs = buildBwrapArgs(config, cwd);
    return {
      cmd: 'bwrap',
      args: [...bwrapArgs, 'bash', '-c', command],
      env,
    };
  }

  // No sandbox available — fall back to unsandboxed with a warning
  return { cmd: 'bash', args: ['-c', command], env };
}

export type SandboxBackend = 'seatbelt' | 'bwrap' | 'docker' | null;

/**
 * Resolve which sandbox backend to use based on config and system availability.
 */
export function resolveSandboxBackend(config: SandboxConfig): SandboxBackend {
  const type = config.type ?? 'auto';

  if (type === 'none' || !config.enabled) return null;

  if (type === 'docker') {
    // Dynamic import check — caller must verify Docker availability
    return 'docker';
  }

  if (type === 'local' || type === 'auto') {
    const platform = isSandboxAvailable();
    if (platform) return platform;

    // auto mode: fall back to Docker if OS sandbox unavailable
    if (type === 'auto') {
      return null; // Docker check must be done by caller with DockerRuntime.isAvailable()
    }
  }

  return null;
}
