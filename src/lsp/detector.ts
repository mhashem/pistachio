/**
 * S51 — Language server auto-detection.
 *
 * Detects project language from config files and resolves
 * the appropriate language server binary.
 */
import * as fs from 'fs/promises';
import * as path from 'path';
import { execSync } from 'child_process';

export interface LanguageServerConfig {
  /** Display name (e.g., "TypeScript"). */
  language: string;
  /** Command to start the server. */
  command: string;
  /** Command arguments (e.g., ["--stdio"]). */
  args: string[];
  /** Root URI for the workspace. */
  rootUri: string;
  /** File extensions this server handles. */
  extensions: string[];
  /** Initialization options to send to the server. */
  initOptions?: Record<string, unknown>;
}

interface DetectionRule {
  language: string;
  /** Config files that indicate this language. */
  configFiles: string[];
  /** Command to check if the language server binary exists. */
  command: string;
  args: string[];
  extensions: string[];
  initOptions?: Record<string, unknown>;
}

const DETECTION_RULES: DetectionRule[] = [
  {
    language: 'TypeScript',
    configFiles: ['tsconfig.json', 'tsconfig.build.json'],
    command: 'typescript-language-server',
    args: ['--stdio'],
    extensions: ['.ts', '.tsx', '.js', '.jsx'],
  },
  {
    language: 'Go',
    configFiles: ['go.mod'],
    command: 'gopls',
    args: ['serve'],
    extensions: ['.go'],
  },
  {
    language: 'Rust',
    configFiles: ['Cargo.toml'],
    command: 'rust-analyzer',
    args: [],
    extensions: ['.rs'],
  },
  {
    language: 'Python',
    configFiles: ['pyproject.toml', 'setup.py', 'requirements.txt', 'Pipfile'],
    command: 'pylsp',
    args: [],
    extensions: ['.py'],
  },
];

/**
 * Check if a command exists on the system PATH.
 */
function commandExists(cmd: string): boolean {
  try {
    execSync(`which ${cmd}`, { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Detect available language servers for a workspace.
 * Returns configs for all detected languages (not just the first).
 */
export async function detectLanguageServers(
  workspaceRoot: string,
): Promise<LanguageServerConfig[]> {
  const configs: LanguageServerConfig[] = [];

  for (const rule of DETECTION_RULES) {
    // Check if any config file exists
    let hasConfigFile = false;
    for (const configFile of rule.configFiles) {
      try {
        await fs.access(path.join(workspaceRoot, configFile));
        hasConfigFile = true;
        break;
      } catch {
        // File doesn't exist
      }
    }

    if (!hasConfigFile) continue;

    // Check if the language server binary is available
    if (!commandExists(rule.command)) continue;

    configs.push({
      language: rule.language,
      command: rule.command,
      args: rule.args,
      rootUri: `file://${workspaceRoot}`,
      extensions: rule.extensions,
      initOptions: rule.initOptions,
    });
  }

  return configs;
}

/**
 * Get the primary language server config for a workspace.
 * Returns the first detected server, or null if none found.
 */
export async function detectPrimaryLanguageServer(
  workspaceRoot: string,
): Promise<LanguageServerConfig | null> {
  const configs = await detectLanguageServers(workspaceRoot);
  return configs[0] ?? null;
}

/**
 * Get known detection rules (for testing).
 */
export function getDetectionRules(): readonly DetectionRule[] {
  return DETECTION_RULES;
}
