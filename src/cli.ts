#!/usr/bin/env node
import { Command } from 'commander';
import inquirer from 'inquirer';
import chalk from 'chalk';
import ora, { type Ora } from 'ora';
import { AgentCore } from './core/agent.js';
import { ContextManager } from './core/context-manager.js';
import { GeminiProvider } from './providers/gemini.js';
import { OpenAIProvider } from './providers/openai.js';
import { ClaudeProvider } from './providers/claude.js';
import { MockProvider } from './providers/mock.js';
import {
  ListDirectoryTool,
  ReadFileTool,
  WriteFileTool,
  PatchFileTool,
  CreateDirectoryTool,
  MoveFileTool,
  DeleteFileTool,
  GetFileInfoTool,
} from './tools/file-system.js';
import {SearchFilesTool, FindFilesTool} from './tools/search.js';
import { RunShellCommandTool } from './tools/shell.js';
import { WebFetchTool } from './tools/web.js';
import { type Tool } from './types/tools.js';
import { config } from './core/config.js';
import { logger } from './core/logger.js';
import * as dotenv from 'dotenv';
import TerminalRenderer from 'marked-terminal';
import { marked } from 'marked';
import gradient from 'gradient-string';
import figlet from 'figlet';
import figures from 'figures';
import * as readline from 'readline';
import * as fsPromises from 'fs/promises';
import * as path from 'path';
import {LineEditor} from './core/line-editor.js';
import {
  SLASH_COMMANDS,
  CMD_NAME_WIDTH,
  filterSlashCommands,
  shouldShowSlashMenu,
  type SlashCommand,
} from './core/slash-commands.js';

// Suppress dotenv's own console output; we surface env info in the session header.
const dotenvResult = dotenv.config({ quiet: true } as any);

const VERSION = '0.2.38';
const PISTACHIO_COLORS = ['#44aa44', '#cc3333', '#88cc88'];

// ---------------------------------------------------------------------------
// Single global spinner — avoids concurrent ora instances fighting the TTY.
// Tool wrappers stop it before their own spinner, then restore it after.
// ---------------------------------------------------------------------------
class GlobalSpinner {
  private instance: Ora | null = null;

  get isRunning(): boolean {
    return this.instance !== null;
  }

  start(text: string): void {
    if (this.instance) return; // already running
    this.instance = ora({ text: chalk.dim(text), color: 'green' }).start();
  }

  update(text: string): void {
    if (this.instance) this.instance.text = chalk.dim(text);
  }

  stop(): void {
    if (!this.instance) return;
    this.instance.stop();
    this.instance = null;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const printBanner = () => {
  const banner = figlet.textSync('PISTACHIO', { font: 'Slant', horizontalLayout: 'fitted' });
  console.log('\n' + gradient(PISTACHIO_COLORS).multiline(banner));
  console.log(chalk.dim(`  ${figures.info} Pistachio v${VERSION} · AI Code Agent\n`));
};

const getSeparator = () => chalk.dim('─'.repeat(process.stdout.columns || 80));

const renderMarkdown = (text: string): string => {
  try {
    return marked(text) as string;
  } catch {
    return text;
  }
};

type HistoryEntry = { role: 'user' | 'assistant'; content: string; timestamp: Date };

// ---------------------------------------------------------------------------
// @file and @url mention expansion
// ---------------------------------------------------------------------------

/** Matches @url (http/https) or @file/path patterns */
const URL_MENTION_RE = /@(https?:\/\/[^\s]+)/g;
const FILE_MENTION_RE = /@([\w./\-]+)/g;
const MAX_MENTION_INLINE = 50_000;

/** Fetch a URL and return its text content (truncated). */
const fetchUrl = (url: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const mod = url.startsWith('https') ? require('https') : require('http');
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

/**
 * Expands all @mentions in a user message before sending to the LLM:
 *   @https://...  → fetched URL content as a code block
 *   @path/to/file → file contents as a fenced code block (sandbox-checked)
 *
 * Unknown or inaccessible mentions are silently left as-is.
 * Returns the expanded string and a human-readable list of what was loaded.
 */
const expandMentions = async (input: string): Promise<{ expanded: string; loaded: string[] }> => {
  const root = process.cwd();
  let expanded = input;
  const loaded: string[] = [];

  // ---- URL mentions -------------------------------------------------------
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

  // ---- File mentions (skip anything already expanded as a URL) -------------
  // Re-run on the *original* input to avoid double-matching URL path segments
  for (const match of [...input.matchAll(FILE_MENTION_RE)]) {
    const rawPath = match[1];
    // Skip if this looks like it was part of a URL mention already handled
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
// Error classification and display
// ---------------------------------------------------------------------------

/**
 * Returns true when an error is caused by invalid / missing credentials
 * (HTTP 401/403, API key rejection, etc.).
 */
const isAuthError = (error: unknown): boolean => {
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
 * Logs the full error to the debug log, then prints a clean, human-readable
 * message to the terminal. Auth errors get an actionable fix hint; all
 * other errors are truncated at 160 chars with a pointer to the log file.
 */
const displayError = (error: unknown, context: string): void => {
  const msg = error instanceof Error ? error.message : String(error);
  logger.error(`${context}: ${msg}`, {
    stack: error instanceof Error ? error.stack : undefined,
  });

  if (isAuthError(error)) {
    process.stderr.write(
      '\n' +
        chalk.red.bold(`  ${figures.cross} Authentication failed`) +
        '\n' +
        chalk.dim('  Your API key was rejected by the provider.') +
        '\n' +
        chalk.dim('  Fix: ') +
        chalk.white('pistachio config set apiKey <your-key>') +
        '\n' +
        chalk.dim('  Full error in: ') +
        chalk.white('.agent/logs/debug.log') +
        '\n\n',
    );
  } else {
    const display = msg.length > 160 ? msg.slice(0, 160) + '…' : msg;
    process.stderr.write(
      '\n' +
        chalk.red(`  ${figures.cross} ${display}`) +
        '\n' +
        chalk.dim('  Details: .agent/logs/debug.log') +
        '\n\n',
    );
  }
};

// ---------------------------------------------------------------------------
// marked / terminal renderer setup
// ---------------------------------------------------------------------------
const program = new Command();

marked.setOptions({
  renderer: new TerminalRenderer({
    code: chalk.yellow,
    blockquote: chalk.gray.italic,
    firstHeading: chalk.green.bold,
    strong: chalk.red.bold,
  }) as any,
});

// ---------------------------------------------------------------------------
// First-run onboarding
// ---------------------------------------------------------------------------

const PROVIDERS = ['gemini', 'openai', 'claude', 'mock'] as const;
type ProviderName = (typeof PROVIDERS)[number];

const ENV_KEY_MAP: Record<string, string> = {
  gemini: 'GEMINI_API_KEY',
  openai: 'OPENAI_API_KEY',
  claude: 'ANTHROPIC_API_KEY',
};

/**
 * Returns true when the active provider requires an API key and none is
 * found in config or the environment.
 */
const needsOnboarding = (): boolean => {
  const provider = String(config.get('provider'));
  if (provider === 'mock') return false;
  if (config.get('apiKey')) return false;
  const envKey = ENV_KEY_MAP[provider];
  return !(envKey && process.env[envKey]);
};

/**
 * Interactive first-run setup wizard. Runs before the chat session when
 * no API key is configured.
 */
const runOnboarding = async (): Promise<void> => {
  console.log(chalk.bold('\n  Welcome to Pistachio!\n'));
  console.log(chalk.dim("  Let's get you set up before we start.\n"));

  const { provider } = await inquirer.prompt<{ provider: ProviderName }>([
    {
      type: 'list',
      name: 'provider',
      message: 'Choose your LLM provider:',
      choices: [
        { name: 'Gemini  (Google AI)', value: 'gemini' },
        { name: 'OpenAI  (GPT-4o)', value: 'openai' },
        { name: 'Claude  (Anthropic)', value: 'claude' },
        { name: 'Mock    (no key — for testing)', value: 'mock' },
      ],
    },
  ]);

  config.set('provider', provider);

  if (provider !== 'mock') {
    const envHint = ENV_KEY_MAP[provider] ?? 'API_KEY';
    const { apiKey } = await inquirer.prompt<{ apiKey: string }>([
      {
        type: 'password',
        name: 'apiKey',
        message: `Enter your ${provider} API key (or set $${envHint}):`,
        mask: '•',
        validate: (v: string) => v.trim().length > 0 || 'API key cannot be empty.',
      },
    ]);
    config.set('apiKey', apiKey.trim());
  }

  console.log(chalk.green(`\n  ${figures.tick} Configuration saved. Starting session...\n`));
};

// ---------------------------------------------------------------------------
// Main chat session
// ---------------------------------------------------------------------------
const startChat = async (options: { provider?: string }) => {
  try {
    printBanner();
    logger.info('Starting Pistachio session');

    if (needsOnboarding()) await runOnboarding();

    const contextManager = new ContextManager();
    await contextManager.loadContext(process.cwd());

    const providerName = options.provider ?? config.get('provider');
    let provider;

    if (providerName === 'gemini') {
      const apiKey = config.get('apiKey') || process.env.GEMINI_API_KEY;
      if (!apiKey) {
        console.error(chalk.red(`${figures.cross} GEMINI_API_KEY is not set.`));
        console.log(chalk.dim('  Run: pistachio config set apiKey <your-key>'));
        process.exit(1);
      }
      const model = process.env.GEMINI_MODEL ?? config.get('model') ?? 'gemini-1.5-pro';
      const host = process.env.GEMINI_HOST;
      const allowInsecureTLS =
        config.get('allowInsecureTLS') || process.env.ALLOW_INSECURE_TLS === 'true';
      const proxy = config.get('proxy') || process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
      logger.debug(
        `GeminiProvider: model=${model} host=${host ?? 'default'} insecureTLS=${allowInsecureTLS} proxy=${proxy ? 'set' : 'none'}`,
      );
      provider = new GeminiProvider(apiKey, model, host, allowInsecureTLS, proxy);
    } else if (providerName === 'openai') {
      const apiKey = config.get('apiKey') || process.env.OPENAI_API_KEY;
      if (!apiKey) {
        console.error(chalk.red(`${figures.cross} OPENAI_API_KEY is not set.`));
        console.log(chalk.dim('  Run: pistachio config set apiKey <your-key>'));
        process.exit(1);
      }
      provider = new OpenAIProvider(apiKey, config.get('model') ?? 'gpt-4o');
    } else if (providerName === 'claude') {
      const apiKey = config.get('apiKey') || process.env.ANTHROPIC_API_KEY;
      if (!apiKey) {
        console.error(chalk.red(`${figures.cross} ANTHROPIC_API_KEY is not set.`));
        console.log(chalk.dim('  Run: pistachio config set apiKey <your-key>'));
        process.exit(1);
      }
      provider = new ClaudeProvider(apiKey, config.get('model') ?? 'claude-opus-4-6');
    } else if (providerName === 'mock') {
      provider = new MockProvider();
    } else {
      console.error(chalk.red(`${figures.cross} Unknown provider "${providerName}"`));
      process.exit(1);
    }

    // -------------------------------------------------------------------
    // Raw-mode input — LineEditor replaces readline.createInterface.
    // Fixes BUG-010 (Delete key) and BUG-011 (right arrow) which were caused
    // by readline's cursor tracker being confused by ANSI colour codes in
    // rl.setPrompt(). Also enables Shift+Enter for multi-line input.
    // -------------------------------------------------------------------

    // Enable keypress event decoding on stdin (idempotent).
    readline.emitKeypressEvents(process.stdin);

    // Guarantee the terminal is restored on any exit path.
    process.on('exit', () => {
      if (process.stdin.isTTY) {
        try {
          process.stdin.setRawMode(false);
        } catch {
          /* ignore — tty may already be gone */
        }
      }
    });

    // Persistent input history (survives across collectInput calls).
    const inputHistory: string[] = [];

    // Visual constants — raw ANSI-free widths for cursor math.
    const PROMPT_STR = chalk.green.bold('❯ ');
    const CONT_STR = chalk.dim('  ');
    const PROMPT_VW = 2; // visual width of '❯ '
    const CONT_VW = 2;   // visual width of '  '

    /**
     * Collect one logical user message using raw mode + LineEditor.
     *
     * • Arrow keys, Delete, and Backspace track cursor position correctly.
     * • Shift+Enter inserts a newline into the buffer (multi-line message).
     * • Up / Down navigates the session input history.
     * • Alt+Left / Alt+Right jump by word.
     * • Ctrl+A/E → Home/End; Ctrl+U/K → delete to start/end; Ctrl+W → delete word.
     */
    const collectInput = (): Promise<string | null> => {
      // Non-TTY fallback (pipes, CI).
      if (!process.stdin.isTTY) {
        return new Promise((resolve) => {
          const tmp = readline.createInterface({input: process.stdin});
          process.stdout.write('\n' + getSeparator() + '\n' + PROMPT_STR);
          tmp.once('line', (line) => {
            tmp.close();
            resolve(line);
          });
          tmp.once('close', () => resolve(null));
        });
      }

      return new Promise((resolve) => {
        const editor = new LineEditor();
        let drawnRows = 0;
        let prevCursorRow = 0; // row within drawn area where the last redraw placed the cursor
        let histIdx = -1;
        let savedDraft = '';

        // ---- Slash-command menu state -----------------------------------
        let menuActive = false;
        let menuItems: SlashCommand[] = [];
        let menuSelectedIdx = 0;

        /** Recompute menu visibility and filtered items after any buffer change. */
        const syncMenu = (): void => {
          if (shouldShowSlashMenu(editor.text, editor.lineCount)) {
            menuActive = true;
            menuItems = filterSlashCommands(SLASH_COMMANDS, editor.text);
            menuSelectedIdx = Math.min(menuSelectedIdx, Math.max(0, menuItems.length - 1));
          } else {
            menuActive = false;
            menuItems = [];
            menuSelectedIdx = 0;
          }
        };

        process.stdin.setRawMode(true);

        // ---- Rendering --------------------------------------------------

        const redraw = (): void => {
          const editorLines = editor.text.split('\n');
          const {row: cursorRow, col: cursorCol} = editor.getCursor();

          // Clear previously drawn area (input rows + any menu rows).
          // The terminal cursor is at prevCursorRow within the drawn area,
          // NOT at the bottom — so we move up by prevCursorRow (not drawnRows-1)
          // to reach row 0 before erasing downward.
          if (drawnRows > 0) {
            if (prevCursorRow > 0) readline.moveCursor(process.stdout, 0, -prevCursorRow);
            readline.cursorTo(process.stdout, 0);
            for (let i = 0; i < drawnRows; i++) {
              readline.clearLine(process.stdout, 0);
              if (i < drawnRows - 1) readline.moveCursor(process.stdout, 0, 1);
            }
            if (drawnRows > 1) readline.moveCursor(process.stdout, 0, -(drawnRows - 1));
            readline.cursorTo(process.stdout, 0);
          }

          // Draw input lines
          for (let i = 0; i < editorLines.length; i++) {
            if (i > 0) process.stdout.write('\n');
            process.stdout.write((i === 0 ? PROMPT_STR : CONT_STR) + editorLines[i]);
          }

          // Draw slash-command menu below the input
          let menuRowCount = 0;
          if (menuActive) {
            if (menuItems.length === 0) {
              process.stdout.write('\n' + chalk.dim('  No matching commands'));
              menuRowCount = 1;
            } else {
              for (let i = 0; i < menuItems.length; i++) {
                const item = menuItems[i];
                const selected = i === menuSelectedIdx;
                const selector = selected ? chalk.green.bold('❯') : chalk.dim(' ');
                const nameStr = (selected ? chalk.green.bold : chalk.white)(
                  item.name.padEnd(CMD_NAME_WIDTH + 2),
                );
                const descStr = chalk.dim(item.description);
                process.stdout.write('\n  ' + selector + ' ' + nameStr + descStr);
              }
              menuRowCount = menuItems.length;
            }
          }

          drawnRows = editorLines.length + menuRowCount;

          // Return cursor to the editor row (above the menu rows) and save position.
          const rowsToMoveUp = drawnRows - 1 - cursorRow;
          if (rowsToMoveUp > 0) readline.moveCursor(process.stdout, 0, -rowsToMoveUp);
          const prefixVW = cursorRow === 0 ? PROMPT_VW : CONT_VW;
          readline.cursorTo(process.stdout, prefixVW + cursorCol);
          prevCursorRow = cursorRow; // record where the cursor now sits in the drawn area
        };

        // ---- Lifecycle --------------------------------------------------

        const cleanup = (): void => {
          process.stdin.removeListener('keypress', onKeypress);
          if (process.stdin.isTTY) process.stdin.setRawMode(false);
        };

        const submit = (text: string): void => {
          if (text.trim()) {
            inputHistory.push(text);
            if (inputHistory.length > 100) inputHistory.shift();
          }

          // Erase the entire drawn area (input line + any menu rows) so command
          // output starts on a clean line with no leftover menu content.
          if (drawnRows > 0) {
            if (prevCursorRow > 0) readline.moveCursor(process.stdout, 0, -prevCursorRow);
            readline.cursorTo(process.stdout, 0);
            for (let i = 0; i < drawnRows; i++) {
              readline.clearLine(process.stdout, 0);
              if (i < drawnRows - 1) readline.moveCursor(process.stdout, 0, 1);
            }
            if (drawnRows > 1) readline.moveCursor(process.stdout, 0, -(drawnRows - 1));
            readline.cursorTo(process.stdout, 0);
          }

          cleanup();
          process.stdout.write('\n');
          resolve(text);
        };

        // ---- Keypress handler -------------------------------------------

        const onKeypress = (_str: string | undefined, key: readline.Key): void => {
          if (!key) return;

          // ── Ctrl+C ──────────────────────────────────────────────────────
          if (key.ctrl && key.name === 'c') {
            if (menuActive) {
              // First Ctrl+C: dismiss menu, leave typed text
              menuActive = false;
              redraw();
            } else if (editor.text !== '') {
              editor.reset();
              histIdx = -1;
              syncMenu();
              redraw();
            } else {
              cleanup();
              process.stdout.write(chalk.dim(`\n${figures.tick} Goodbye!\n\n`));
              process.exit(0);
            }
            return;
          }

          // ── Ctrl+D ──────────────────────────────────────────────────────
          if (key.ctrl && key.name === 'd') {
            if (editor.text === '') {
              cleanup();
              process.stdout.write('\n');
              resolve(null);
            }
            return;
          }

          // ── Escape: dismiss menu ─────────────────────────────────────────
          if (key.name === 'escape') {
            if (menuActive) {
              menuActive = false;
              redraw();
            }
            return;
          }

          // ── Enter / Shift+Enter ─────────────────────────────────────────
          if (key.name === 'return' || key.name === 'enter') {
            if (key.shift) {
              menuActive = false;
              editor.newline();
              syncMenu();
              redraw();
            } else if (menuActive && menuItems.length > 0) {
              // Select the highlighted command
              submit(menuItems[menuSelectedIdx].name);
            } else {
              menuActive = false;
              submit(editor.text);
            }
            return;
          }

          // ── Tab: select from menu ────────────────────────────────────────
          if (key.name === 'tab') {
            if (menuActive && menuItems.length > 0) {
              submit(menuItems[menuSelectedIdx].name);
            }
            return;
          }

          // ── Backspace ────────────────────────────────────────────────────
          if (key.name === 'backspace') {
            editor.backspace();
            syncMenu();
            redraw();
            return;
          }

          // ── Delete (forward) ─────────────────────────────────────────────
          if (key.name === 'delete') {
            editor.deleteForward();
            syncMenu();
            redraw();
            return;
          }

          // ── Arrow Left / Right ───────────────────────────────────────────
          if (key.name === 'left') {
            key.meta ? editor.moveWordLeft() : editor.moveLeft();
            redraw();
            return;
          }

          if (key.name === 'right') {
            key.meta ? editor.moveWordRight() : editor.moveRight();
            redraw();
            return;
          }

          // ── Arrow Up / Down ──────────────────────────────────────────────
          if (key.name === 'up') {
            if (menuActive && menuItems.length > 0) {
              // Navigate menu upward (wraps)
              menuSelectedIdx = (menuSelectedIdx - 1 + menuItems.length) % menuItems.length;
              redraw();
            } else if (editor.lineCount > 1) {
              editor.moveUp();
              redraw();
            } else {
              // History navigation
              if (histIdx === -1) savedDraft = editor.text;
              if (histIdx < inputHistory.length - 1) {
                histIdx++;
                editor.setContent(inputHistory[inputHistory.length - 1 - histIdx]);
                syncMenu();
                redraw();
              }
            }
            return;
          }

          if (key.name === 'down') {
            if (menuActive && menuItems.length > 0) {
              // Navigate menu downward (wraps)
              menuSelectedIdx = (menuSelectedIdx + 1) % menuItems.length;
              redraw();
            } else if (editor.lineCount > 1) {
              editor.moveDown();
              redraw();
            } else if (histIdx >= 0) {
              histIdx--;
              editor.setContent(
                histIdx < 0 ? savedDraft : inputHistory[inputHistory.length - 1 - histIdx],
              );
              syncMenu();
              redraw();
            }
            return;
          }

          // ── Home / End ───────────────────────────────────────────────────
          if (key.name === 'home' || (key.ctrl && key.name === 'a')) {
            editor.moveToLineStart();
            redraw();
            return;
          }

          if (key.name === 'end' || (key.ctrl && key.name === 'e')) {
            editor.moveToLineEnd();
            redraw();
            return;
          }

          // ── Ctrl shortcuts ───────────────────────────────────────────────
          if (key.ctrl && key.name === 'u') { editor.deleteToLineStart(); syncMenu(); redraw(); return; }
          if (key.ctrl && key.name === 'k') { editor.deleteToLineEnd();   syncMenu(); redraw(); return; }
          if (key.ctrl && key.name === 'w') { editor.moveWordLeft(); editor.deleteToLineEnd(); syncMenu(); redraw(); return; }

          // ── Printable characters ─────────────────────────────────────────
          if (_str && _str.length > 0 && !key.ctrl && !key.meta) {
            for (const ch of _str) {
              if (ch.charCodeAt(0) >= 32) editor.insert(ch);
            }
            syncMenu();
            redraw();
          }
        };

        // ---- Initial draw -----------------------------------------------
        process.stdout.write('\n' + getSeparator() + '\n');
        drawnRows = 0;
        redraw();

        process.stdin.on('keypress', onKeypress);
      });
    };

    // -------------------------------------------------------------------
    // Global spinner — shared across the session
    // -------------------------------------------------------------------
    const globalSpinner = new GlobalSpinner();

    // -------------------------------------------------------------------
    // In-session settings helper
    // -------------------------------------------------------------------

    /**
     * Interactive /settings menu. Raw mode is always OFF when this runs
     * (collectInput has already returned), so inquirer owns stdin cleanly.
     */
    const runSettings = async (): Promise<void> => {
      try {
        const currentProvider = String(config.get('provider'));
        const currentModel = String(config.get('model'));
        const currentAutoConfirm = Boolean(config.get('autoConfirmTools'));

        console.log('\n' + chalk.bold('Current settings:'));
        console.log(`  ${chalk.dim('Provider:')}     ${chalk.white(currentProvider)}`);
        console.log(`  ${chalk.dim('Model:')}        ${chalk.white(currentModel)}`);
        console.log(
          `  ${chalk.dim('Auto-confirm:')} ${currentAutoConfirm ? chalk.green('on') : chalk.red('off')}`,
        );
        console.log();

        const { field } = await inquirer.prompt<{ field: string }>([
          {
            type: 'list',
            name: 'field',
            message: 'What would you like to change?',
            choices: [
              { name: 'Provider', value: 'provider' },
              { name: 'Model', value: 'model' },
              { name: 'Auto-confirm tools', value: 'autoConfirm' },
              { name: 'Done — close settings', value: 'close' },
            ],
          },
        ]);

        if (field === 'close') return;

        if (field === 'provider') {
          const { value } = await inquirer.prompt<{ value: string }>([
            {
              type: 'list',
              name: 'value',
              message: 'Choose provider:',
              choices: [...PROVIDERS],
              default: currentProvider,
            },
          ]);
          config.set('provider', value);
          console.log(chalk.green(`\n  ${figures.tick} Provider → "${value}"`));
          console.log(chalk.dim('  Restart the session to connect with the new provider.\n'));
        } else if (field === 'model') {
          const { value } = await inquirer.prompt<{ value: string }>([
            {
              type: 'input',
              name: 'value',
              message: 'Enter model name:',
              default: currentModel,
            },
          ]);
          config.set('model', value.trim());
          console.log(chalk.green(`\n  ${figures.tick} Model → "${value.trim()}"`));
          console.log(chalk.dim('  Restart the session to use the new model.\n'));
        } else if (field === 'autoConfirm') {
          const { value } = await inquirer.prompt<{ value: boolean }>([
            {
              type: 'confirm',
              name: 'value',
              message: 'Auto-confirm all tool calls (skip HITL prompts)?',
              default: currentAutoConfirm,
            },
          ]);
          config.set('autoConfirmTools', value);
          console.log(chalk.green(`\n  ${figures.tick} Auto-confirm → ${value ? 'on' : 'off'}\n`));
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(chalk.red(`\n  ${figures.cross} Settings error: ${msg}\n`));
      }
    };

    // -------------------------------------------------------------------
    // Agent + tool registration
    // -------------------------------------------------------------------
    /**
     * HITL confirmation — single keypress (y/n/Enter), raw mode.
     *
     * Raw mode is enabled just for this prompt, then disabled immediately.
     * No readline interface involved; no stdin conflict possible.
     * Pressing 'y' confirms instantly; 'n', Enter, or Esc denies.
     */
    const hitlConfirm = (toolName: string, message?: string): Promise<boolean> => {
      globalSpinner.stop();
      process.stdout.write(
        '\n' +
          chalk.yellow(`  ${figures.warning}  ${message ?? `Allow agent to run "${toolName}"?`}`) +
          chalk.dim('  [y/N] '),
      );

      if (!process.stdin.isTTY) {
        process.stdout.write('n\n');
        return Promise.resolve(false);
      }

      return new Promise<boolean>((resolve) => {
        process.stdin.setRawMode(true);

        const onKey = (_str: string | undefined, key: readline.Key) => {
          if (!key) return;
          const name = key.name?.toLowerCase() ?? '';

          if (name === 'y') {
            done(true, 'y');
          } else if (name === 'n' || name === 'return' || name === 'enter' || name === 'escape') {
            done(false, 'n');
          } else if (key.ctrl && name === 'c') {
            done(false, '');
          }
        };

        const done = (result: boolean, echo: string): void => {
          process.stdin.removeListener('keypress', onKey);
          process.stdin.setRawMode(false);
          process.stdout.write(echo + '\n');
          resolve(result);
        };

        process.stdin.on('keypress', onKey);
      });
    };

    const agent = new AgentCore(
      provider,
      contextManager.getProjectContext(),
      contextManager.getSkills(),
      (toolName, _args, message) => hitlConfirm(toolName, message),
    );

    /**
     * Wraps a tool's execute() with a spinner that plays nicely with
     * the global spinner: it pauses the global one while the tool runs.
     */
    const registerToolWithFeedback = (tool: Tool) => {
      const originalExecute = tool.execute.bind(tool);
      tool.execute = async (args: any) => {
        const wasRunning = globalSpinner.isRunning;
        globalSpinner.stop();

        const toolSpinner = ora({
          text: chalk.dim(`  ${tool.name}`),
          color: 'green',
          indent: 2,
        }).start();
        try {
          const result = await originalExecute(args);
          toolSpinner.stopAndPersist({
            symbol: chalk.green(figures.tick),
            text: chalk.dim(tool.name),
          });
          if (wasRunning) globalSpinner.start('Thinking...');
          return result;
        } catch (error: unknown) {
          const msg = error instanceof Error ? error.message : String(error);
          toolSpinner.stopAndPersist({
            symbol: chalk.red(figures.cross),
            text: chalk.red(`${tool.name}: ${msg}`),
          });
          if (wasRunning) globalSpinner.start('Thinking...');
          throw error;
        }
      };
      agent.registerTool(tool);
    };

    registerToolWithFeedback(new ReadFileTool());
    registerToolWithFeedback(new WriteFileTool());
    registerToolWithFeedback(new ListDirectoryTool());
    registerToolWithFeedback(new RunShellCommandTool());
    registerToolWithFeedback(new WebFetchTool());
    // --- New actuation tools ---
    registerToolWithFeedback(new SearchFilesTool());
    registerToolWithFeedback(new FindFilesTool());
    registerToolWithFeedback(new PatchFileTool());
    registerToolWithFeedback(new GetFileInfoTool());
    registerToolWithFeedback(new CreateDirectoryTool());
    registerToolWithFeedback(new MoveFileTool());
    registerToolWithFeedback(new DeleteFileTool());

    // -------------------------------------------------------------------
    // Session header
    // -------------------------------------------------------------------
    const cwd = process.cwd();
    const home = process.env.HOME ?? '';
    const displayCwd = cwd.startsWith(home) ? cwd.replace(home, '~') : cwd;

    console.log(chalk.dim(`  ${figures.info} Workspace: ${chalk.white(displayCwd)}`));
    console.log(chalk.dim(`  ${figures.info} Provider:  ${chalk.white(String(providerName))}`));

    const envVarCount = dotenvResult.parsed ? Object.keys(dotenvResult.parsed).length : 0;
    if (envVarCount > 0) {
      console.log(
        chalk.dim(
          `  ${figures.info} Env:       ${chalk.white(`.env`)} ${chalk.dim(`(${envVarCount} var${envVarCount !== 1 ? 's' : ''} loaded)`)}`,
        ),
      );
    }

    console.log(chalk.dim(`  ${figures.info} /help for commands · Ctrl+C to exit\n`));
    logger.debug('Agent initialized and tools registered');

    // -------------------------------------------------------------------
    // State
    // -------------------------------------------------------------------
    let isAgentRunning = false;
    let ctrlCDuringRun = 0; // counts Ctrl+C presses while agent is running
    const conversationHistory: HistoryEntry[] = [];

    process.on('SIGINT', () => {
      if (isAgentRunning) {
        ctrlCDuringRun++;
        if (ctrlCDuringRun >= 2) {
          isAgentRunning = false;
          globalSpinner.stop();
          process.stdout.write('\n' + chalk.yellow(`${figures.warning} Cancelled.\n`));
        } else {
          process.stdout.write('\n' + chalk.dim('(Ctrl+C again to cancel)\n'));
        }
        return;
      }
      // Idle: single Ctrl+C exits immediately
      process.stdout.write(chalk.dim(`\n${figures.tick} Goodbye!\n\n`));
      process.exit(0);
    });

    // -------------------------------------------------------------------
    // Main loop — iterative, never recursive
    // -------------------------------------------------------------------
    while (true) {
      const input = await collectInput();

      // stdin closed
      if (input === null) break;

      const trimmedInput = input.trim();
      if (!trimmedInput) continue;

      const lowerInput = trimmedInput.toLowerCase();

      // ---- Built-in commands ------------------------------------------
      if (lowerInput === 'exit' || lowerInput === 'quit' || lowerInput === '/exit' || lowerInput === '/quit') {
        process.stdout.write(chalk.dim(`\n${figures.tick} Goodbye!\n\n`));
        break;
      }

      if (lowerInput === '/clear') {
        process.stdout.write('\x1Bc');
        printBanner();
        continue;
      }

      if (lowerInput === '/help') {
        console.log('\n' + chalk.bold('Commands:'));
        console.log(`  ${chalk.green('/clear')}     Clear the terminal`);
        console.log(`  ${chalk.green('/help')}      Show this message`);
        console.log(`  ${chalk.green('/history')}   Show conversation history`);
        console.log(`  ${chalk.green('/export')}    Save session to .agent/sessions/`);
        console.log(`  ${chalk.green('/resume')}    Load a previously exported session`);
        console.log(`  ${chalk.green('/settings')}  Change provider, model, or preferences`);
        console.log(`  ${chalk.green('exit')}       Quit Pistachio`);
        console.log(chalk.dim('\n  Tip: Shift+Enter for a new line · Enter to submit'));
        console.log(chalk.dim("  Tip: @path/to/file inlines a file · @https://... inlines a URL\n"));
        continue;
      }

      if (lowerInput === '/export') {
        if (conversationHistory.length === 0) {
          console.log(chalk.dim('\n  Nothing to export yet.\n'));
        } else {
          const sessionsDir = path.join(process.cwd(), '.agent', 'sessions');
          await fsPromises.mkdir(sessionsDir, { recursive: true });

          const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
          const base = path.join(sessionsDir, `session-${ts}`);

          const cwd = process.cwd();
          const home = process.env.HOME ?? '';
          const displayCwd = cwd.startsWith(home) ? cwd.replace(home, '~') : cwd;

          // --- Markdown (human-readable) ---
          let md = `# Pistachio Session\n\n`;
          md += `| | |\n|---|---|\n`;
          md += `| **Date** | ${new Date().toLocaleString()} |\n`;
          md += `| **Provider** | ${String(providerName)} |\n`;
          md += `| **Workspace** | ${displayCwd} |\n`;
          md += `| **Turns** | ${conversationHistory.length} |\n\n---\n\n`;
          for (const entry of conversationHistory) {
            const time = entry.timestamp.toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            });
            const label = entry.role === 'user' ? `**You** · ${time}` : `**✦ Pistachio** · ${time}`;
            md += `### ${label}\n\n${entry.content}\n\n---\n\n`;
          }
          await fsPromises.writeFile(`${base}.md`, md, 'utf-8');

          // --- JSON sidecar (machine-readable, used by /resume) ---
          // Exclude system prompt — it is rebuilt on startup from the workspace.
          const resumePayload = {
            version: VERSION,
            provider: String(providerName),
            exportedAt: new Date().toISOString(),
            messages: agent.getMessages().filter((m) => m.role !== 'system'),
            conversationHistory: conversationHistory.map((e) => ({
              ...e,
              timestamp: e.timestamp.toISOString(),
            })),
          };
          await fsPromises.writeFile(
            `${base}.json`,
            JSON.stringify(resumePayload, null, 2),
            'utf-8',
          );

          const rel = path.relative(process.cwd(), `${base}.md`);
          console.log(chalk.green(`\n  ${figures.tick} Exported → ${chalk.white(rel)}`));
          console.log(
            chalk.dim(
              `             ${path.relative(process.cwd(), `${base}.json`)} (resume sidecar)\n`,
            ),
          );
        }
        continue;
      }

      if (lowerInput === '/resume') {
        const sessionsDir = path.join(process.cwd(), '.agent', 'sessions');
        let jsonFiles: string[] = [];
        try {
          const all = await fsPromises.readdir(sessionsDir);
          jsonFiles = all
            .filter((f) => f.endsWith('.json'))
            .sort()
            .reverse(); // newest first
        } catch {
          // directory doesn't exist yet
        }

        if (jsonFiles.length === 0) {
          console.log(chalk.dim('\n  No saved sessions found. Use /export to save one.\n'));
        } else {
          try {
            const { chosen } = await inquirer.prompt<{ chosen: string }>([
              {
                type: 'list',
                name: 'chosen',
                message: 'Choose a session to resume:',
                choices: jsonFiles.map((f) => ({
                  name: f
                    .replace('session-', '')
                    .replace('.json', '')
                    .replace(/T(\d+)-(\d+)-(\d+)$/, ' $1:$2:$3'),
                  value: f,
                })),
              },
            ]);

            const raw = await fsPromises.readFile(path.join(sessionsDir, chosen), 'utf-8');
            const payload = JSON.parse(raw) as {
              provider: string;
              messages: any[];
              conversationHistory: any[];
            };

            agent.loadHistory(payload.messages);
            conversationHistory.length = 0;
            for (const e of payload.conversationHistory) {
              conversationHistory.push({
                role: e.role,
                content: e.content,
                timestamp: new Date(e.timestamp),
              });
            }

            console.log(
              chalk.green(`\n  ${figures.tick} Session resumed`) +
                chalk.dim(
                  ` — ${conversationHistory.length} turns loaded from ${payload.provider}\n`,
                ),
            );
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error(chalk.red(`\n  ${figures.cross} Resume failed: ${msg}\n`));
          }
        }
        continue;
      }

      if (lowerInput === '/settings') {
        await runSettings();
        continue;
      }

      if (lowerInput === '/history') {
        if (conversationHistory.length === 0) {
          console.log(chalk.dim('\n  No history yet.\n'));
        } else {
          console.log('\n' + chalk.bold('Conversation history:'));
          for (const entry of conversationHistory.slice(-10)) {
            const time = entry.timestamp.toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            });
            const label =
              entry.role === 'user'
                ? chalk.green.bold(`  You [${time}]`)
                : chalk.red.bold(`  Pistachio [${time}]`);
            const preview = entry.content.replace(/\n/g, ' ').slice(0, 120);
            const ellipsis = entry.content.length > 120 ? chalk.dim('…') : '';
            console.log(`${label}: ${chalk.dim(preview)}${ellipsis}`);
          }
          console.log();
        }
        continue;
      }

      // ---- Process user message ---------------------------------------
      isAgentRunning = true;
      ctrlCDuringRun = 0;

      // Expand @file mentions before sending to the LLM
      const { expanded: expandedInput, loaded: loadedFiles } = await expandMentions(trimmedInput);
      if (loadedFiles.length > 0) {
        for (const f of loadedFiles) {
          process.stdout.write(chalk.dim(`  ↳ loaded: ${chalk.white(f)}\n`));
        }
      }

      conversationHistory.push({ role: 'user', content: trimmedInput, timestamp: new Date() });

      const isStreaming = process.env.LLM_RESPONSE !== 'blocking';
      const startTime = Date.now();
      let fullResponse = '';
      let cancelled = false;

      process.stdout.write('\n');

      if (isStreaming) {
        globalSpinner.start('Thinking...');

        try {
          const stream = agent.streamChat(expandedInput);
          let firstChunk = true;

          for await (const chunk of stream) {
            if (!isAgentRunning) {
              cancelled = true;
              break;
            }
            if (firstChunk) {
              globalSpinner.stop();
              process.stdout.write(chalk.red.bold('✦ Pistachio') + '\n\n');
              firstChunk = false;
            }
            fullResponse += chunk;
            process.stdout.write(chunk);
          }

          // Tool calls ran but no text was yielded
          if (firstChunk) globalSpinner.stop();

          if (!cancelled && fullResponse) {
            if (!fullResponse.endsWith('\n')) process.stdout.write('\n');
          }
        } catch (error: unknown) {
          globalSpinner.stop();
          displayError(error, 'Chat (stream)');
        }
      } else {
        // Blocking mode: collect full response then render markdown
        globalSpinner.start('Thinking...');
        try {
          fullResponse = await agent.chat(expandedInput);
          globalSpinner.stop();
          process.stdout.write(chalk.red.bold('✦ Pistachio') + '\n\n');
          const rendered = renderMarkdown(fullResponse);
          process.stdout.write(rendered);
          if (!rendered.endsWith('\n')) process.stdout.write('\n');
        } catch (error: unknown) {
          globalSpinner.stop();
          displayError(error, 'Chat (blocking)');
        }
      }

      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      if (!cancelled) {
        console.log(chalk.dim(`\n  Worked for ${elapsed}s`));
      }

      if (!cancelled && fullResponse) {
        conversationHistory.push({
          role: 'assistant',
          content: fullResponse,
          timestamp: new Date(),
        });
      }

      isAgentRunning = false;
    }

    process.exit(0);
  } catch (error: unknown) {
    displayError(error, 'Fatal startup error');
    process.exit(1);
  }
};

// ---------------------------------------------------------------------------
// CLI program definition
// ---------------------------------------------------------------------------
program.name('pistachio').description('AI Code Agent CLI').version(VERSION);

program
  .command('chat')
  .description('Start an interactive chat session')
  .option('-p, --provider <provider>', 'LLM provider (gemini, openai, mock)')
  .action(startChat);

const configCmd = program.command('config').description('Manage persistent configuration');

configCmd
  .command('set <key> <value>')
  .description('Set a configuration value')
  .action((key: string, value: string) => {
    try {
      config.set(key as any, value);
      console.log(chalk.green(`${figures.tick} Config "${key}" → "${value}"`));
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(chalk.red(`${figures.cross} ${msg}`));
    }
  });

configCmd
  .command('get [key]')
  .description('Get a configuration value (or all values)')
  .action((key?: string) => {
    if (key) {
      console.log(`${key}: ${config.get(key as any)}`);
    } else {
      console.log(JSON.stringify(config.store, null, 2));
    }
  });

// Default: show help
program.action(() => program.help());

program.parse(process.argv);
