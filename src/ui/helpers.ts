/**
 * Pure helper functions extracted from cli.ts.
 * No terminal I/O — all rendering is handled by Ink components.
 */

import * as path from 'path';
import * as fsPromises from 'fs/promises';
import { logger } from '../core/logger.js';

// ---------------------------------------------------------------------------
// Version (re-exported from src/version.ts — reads package.json)
// ---------------------------------------------------------------------------
import { VERSION } from '../version.js';
export { VERSION };

// ---------------------------------------------------------------------------
// @file and @url mention expansion
// ---------------------------------------------------------------------------

const URL_MENTION_RE = /@(https?:\/\/[^\s]+)/g;
const FILE_MENTION_RE = /@([\w./\-]+)/g;
const MAX_MENTION_INLINE = 50_000;

/** Fetch a URL and return its text content (truncated). */
const fetchUrl = async (url: string): Promise<string> => {
  const mod = url.startsWith('https') ? await import('node:https') : await import('node:http');
  return new Promise((resolve, reject) => {
    const req = mod.get(
      url,
      { headers: { 'User-Agent': `pistachio/${VERSION}` }, timeout: 15_000 },
      (res: any) => {
        if ((res.statusCode === 301 || res.statusCode === 302) && res.headers.location) {
          res.resume();
          return fetchUrl(res.headers.location).then(resolve).catch(reject);
        }
        if (res.statusCode >= 400) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode} — ${url}`));
        }
        res.setEncoding('utf8');
        let body = '';
        res.on('data', (c: string) => {
          body += c;
          if (body.length >= MAX_MENTION_INLINE) {
            req.destroy();
            resolve(
              body.slice(0, MAX_MENTION_INLINE) +
                `\n\n[Truncated at ${MAX_MENTION_INLINE.toLocaleString()} chars]`,
            );
          }
        });
        res.on('end', () => resolve(body));
        res.on('error', reject);
      },
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`Timeout — ${url}`));
    });
    req.on('error', reject);
  });
};

/**
 * Expands all @mentions in a user message before sending to the LLM.
 */
export const expandMentions = async (
  input: string,
): Promise<{ expanded: string; loaded: string[] }> => {
  const root = process.cwd();
  let expanded = input;
  const loaded: string[] = [];

  for (const match of [...input.matchAll(URL_MENTION_RE)]) {
    const url = match[1];
    try {
      const content = await fetchUrl(url);
      const block = `Content of <${url}>:\n\`\`\`\n${content}\n\`\`\``;
      expanded = expanded.replace(match[0], block);
      const wasTruncated = content.includes('[Truncated at');
      loaded.push(url + (wasTruncated ? ' (truncated)' : ''));
    } catch {
      // unreachable URL — leave as-is
    }
  }

  for (const match of [...input.matchAll(FILE_MENTION_RE)]) {
    const rawPath = match[1];
    if (rawPath.startsWith('http')) continue;

    const resolved = path.resolve(rawPath);
    const relative = path.relative(root, resolved);

    if (relative.startsWith('..') || path.isAbsolute(relative)) continue;

    try {
      let content = await fsPromises.readFile(resolved, 'utf-8');
      const wasTruncated = content.length > MAX_MENTION_INLINE;
      if (wasTruncated) content = content.slice(0, MAX_MENTION_INLINE) + '\n[...truncated]';

      const ext = path.extname(rawPath).slice(1);
      const block = `\`${relative}\`:\n\`\`\`${ext}\n${content}\n\`\`\``;
      expanded = expanded.replace(match[0], block);
      loaded.push(relative + (wasTruncated ? ' (truncated)' : ''));
    } catch {
      // file not found — leave as-is
    }
  }

  return { expanded, loaded };
};

// ---------------------------------------------------------------------------
// Error classification
// ---------------------------------------------------------------------------

export const isAuthError = (error: unknown): boolean => {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('api key') ||
    msg.includes('api_key_invalid') ||
    msg.includes('unauthorized') ||
    msg.includes('unauthenticated') ||
    msg.includes('authentication') ||
    msg.includes('permission_denied') ||
    msg.includes('invalid_api_key') ||
    msg.includes('failed to authenticate')
  );
};

/**
 * Logs an error to the debug log file. UI rendering is handled by ErrorDisplay component.
 */
export const logError = (error: unknown, context: string): void => {
  const msg = error instanceof Error ? error.message : String(error);
  logger.error(`${context}: ${msg}`, {
    stack: error instanceof Error ? error.stack : undefined,
  });
};

/**
 * Truncates an error message for display (160 chars max).
 */
export const formatErrorMessage = (error: unknown): string => {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.length > 160 ? msg.slice(0, 160) + '\u2026' : msg;
};

// ---------------------------------------------------------------------------
// History types (shared between components)
// ---------------------------------------------------------------------------

export type HistoryEntry = {
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
};

export interface ToolStatusEntry {
  id?: string;
  name: string;
  args?: any;
  status: 'running' | 'success' | 'error';
  errorMessage?: string;
  output?: string; // captured tool result text for display in ToolCallBlock
  command?: string; // shell command (convenience field for run_shell_command)
  addedLines?: number; // for edit/write tools
  removedLines?: number; // for edit tools
  durationMs?: number; // turn duration for this specific tool call
  rationale?: string; // extracted reasoning for why the tool was called
}

/**
 * Callback interface for tool status reporting.
 * Wired from cli.ts (tool wrapper) → App.tsx (React state).
 */
export interface ToolStatusFns {
  onStart: (id: string, name: string, args?: any, rationale?: string) => void;
  onEnd: (
    id: string,
    name: string,
    success: boolean,
    errorMessage?: string,
    output?: string,
    extra?: Record<string, any>,
  ) => void;
  /** Populated by the tool wrapper when a test command fails; cleared on next successful test. */
  lastTestFailure?: string;
}

/**
 * Callback interface for HITL (human-in-the-loop) confirmation.
 * Wired from cli.ts (hitlConfirm) → App.tsx (HitlConfirm component).
 */
export interface HitlFns {
  request: (toolName: string, message?: string, diffPreview?: string) => Promise<boolean>;
}

/**
 * Callback interface for agent-initiated clarification prompts.
 * Wired from cli.ts (clarificationRequest) → App.tsx (ClarificationPrompt component).
 */
export interface ClarificationFns {
  request: (question: string) => Promise<string>;
}

/**
 * Phase 4: Callback interface for pause/resume functionality.
 * Wired from cli.ts → App.tsx (PauseMenu component).
 */
export interface PauseFns {
  pause: () => void;
  resume: () => Promise<string[]>;
  cancel: () => void;
  isPaused: () => boolean;
}
