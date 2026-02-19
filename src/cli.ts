#!/usr/bin/env node
import {Command} from 'commander';
import inquirer from 'inquirer';
import chalk from 'chalk';
import ora, {type Ora} from 'ora';
import {AgentCore} from './core/agent.js';
import {ContextManager} from './core/context-manager.js';
import {GeminiProvider} from './providers/gemini.js';
import {OpenAIProvider} from './providers/openai.js';
import {MockProvider} from './providers/mock.js';
import {ListDirectoryTool, ReadFileTool, WriteFileTool} from './tools/file-system.js';
import {RunShellCommandTool} from './tools/shell.js';
import {type Tool} from './types/tools.js';
import {config} from './core/config.js';
import {logger} from './core/logger.js';
import * as dotenv from 'dotenv';
import TerminalRenderer from 'marked-terminal';
import {marked} from 'marked';
import gradient from 'gradient-string';
import figlet from 'figlet';
import figures from 'figures';
import * as readline from 'readline';

dotenv.config();

const VERSION = '1.4.0';
const PISTACHIO_COLORS = ['#44aa44', '#cc3333', '#88cc88'];

// ---------------------------------------------------------------------------
// Single global spinner — avoids concurrent ora instances fighting the TTY.
// Tool wrappers stop it before their own spinner, then restore it after.
// ---------------------------------------------------------------------------
class GlobalSpinner {
  private instance: Ora | null = null;

  start(text: string): void {
    if (this.instance) return; // already running
    this.instance = ora({text: chalk.dim(text), color: 'green'}).start();
  }

  update(text: string): void {
    if (this.instance) this.instance.text = chalk.dim(text);
  }

  stop(): void {
    if (!this.instance) return;
    this.instance.stop();
    this.instance = null;
  }

  get isRunning(): boolean {
    return this.instance !== null;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const printBanner = () => {
  const banner = figlet.textSync('PISTACHIO', {font: 'Slant', horizontalLayout: 'fitted'});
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

type HistoryEntry = {role: 'user' | 'assistant'; content: string; timestamp: Date};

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
// Main chat session
// ---------------------------------------------------------------------------
const startChat = async (options: {provider?: string}) => {
  try {
    printBanner();
    logger.info('Starting Pistachio session');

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
      const proxy =
        config.get('proxy') || process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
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
    } else if (providerName === 'mock') {
      provider = new MockProvider();
    } else {
      console.error(chalk.red(`${figures.cross} Unknown provider "${providerName}"`));
      process.exit(1);
    }

    // -------------------------------------------------------------------
    // Persistent readline — gives us arrow-key history and clean control
    // -------------------------------------------------------------------
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      historySize: 100,
      terminal: true,
    });

    // Prevent readline auto-exit on stdin EOF; we handle it ourselves.
    rl.on('close', () => {});

    /**
     * Displays the prompt and resolves when the user submits a line.
     * Returns null when stdin closes (EOF / pipe end).
     */
    const promptForInput = (): Promise<string | null> =>
      new Promise((resolve) => {
        process.stdout.write('\n' + getSeparator() + '\n');
        rl.setPrompt(chalk.green.bold('❯ '));
        rl.prompt();

        const onLine = (line: string) => {
          rl.removeListener('close', onClose);
          resolve(line);
        };
        const onClose = () => {
          rl.removeListener('line', onLine);
          resolve(null);
        };

        rl.once('line', onLine);
        rl.once('close', onClose);
      });

    // -------------------------------------------------------------------
    // Global spinner — shared across the session
    // -------------------------------------------------------------------
    const globalSpinner = new GlobalSpinner();

    // -------------------------------------------------------------------
    // Agent + tool registration
    // -------------------------------------------------------------------
    const agent = new AgentCore(
      provider,
      contextManager.getProjectContext(),
      contextManager.getSkills(),
      async (toolName, _args, message) => {
        // Pause readline so inquirer can safely own stdin
        rl.pause();
        try {
          const {confirmed} = await inquirer.prompt([
            {
              type: 'confirm',
              name: 'confirmed',
              message: chalk.yellow(
                `${figures.warning}  ${message ?? `Allow agent to run "${toolName}"?`}`,
              ),
              default: false,
            },
          ]);
          return confirmed as boolean;
        } finally {
          rl.resume();
        }
      },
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

    // -------------------------------------------------------------------
    // Session header
    // -------------------------------------------------------------------
    const cwd = process.cwd();
    const home = process.env.HOME ?? '';
    const displayCwd = cwd.startsWith(home) ? cwd.replace(home, '~') : cwd;

    console.log(chalk.dim(`  ${figures.info} Workspace: ${chalk.white(displayCwd)}`));
    console.log(chalk.dim(`  ${figures.info} Provider:  ${chalk.white(String(providerName))}`));
    console.log(chalk.dim(`  ${figures.info} /help for commands · Ctrl+C twice to exit\n`));
    logger.debug('Agent initialized and tools registered');

    // -------------------------------------------------------------------
    // State
    // -------------------------------------------------------------------
    let isAgentRunning = false;
    let ctrlCCount = 0;
    const conversationHistory: HistoryEntry[] = [];

    process.on('SIGINT', () => {
      if (isAgentRunning) {
        isAgentRunning = false;
        globalSpinner.stop();
        process.stdout.write('\n' + chalk.yellow(`${figures.warning} Cancelled.\n`));
        return;
      }
      ctrlCCount++;
      if (ctrlCCount >= 2) {
        process.stdout.write(chalk.dim(`\n${figures.tick} Goodbye!\n\n`));
        rl.close();
        process.exit(0);
      } else {
        process.stdout.write('\n' + chalk.dim('(Press Ctrl+C again to exit)\n'));
        rl.prompt();
      }
    });

    // -------------------------------------------------------------------
    // Main loop — iterative, never recursive
    // -------------------------------------------------------------------
    while (true) {
      ctrlCCount = 0;

      const input = await promptForInput();

      // stdin closed
      if (input === null) break;

      const trimmedInput = input.trim();
      if (!trimmedInput) continue;

      const lowerInput = trimmedInput.toLowerCase();

      // ---- Built-in commands ------------------------------------------
      if (lowerInput === 'exit' || lowerInput === 'quit') {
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
        console.log(`  ${chalk.green('/clear')}    Clear the terminal`);
        console.log(`  ${chalk.green('/help')}     Show this message`);
        console.log(`  ${chalk.green('/history')}  Show conversation history`);
        console.log(`  ${chalk.green('exit')}      Quit Pistachio\n`);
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
      conversationHistory.push({role: 'user', content: trimmedInput, timestamp: new Date()});

      const isStreaming = process.env.LLM_RESPONSE !== 'blocking';
      const startTime = Date.now();
      let fullResponse = '';
      let cancelled = false;

      process.stdout.write('\n');

      if (isStreaming) {
        globalSpinner.start('Thinking...');

        try {
          const stream = agent.streamChat(trimmedInput);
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
          const msg = error instanceof Error ? error.message : String(error);
          logger.error(`Chat error: ${msg}`);
          console.error(chalk.red(`\n${figures.cross} Error: ${msg}`));
        }
      } else {
        // Blocking mode: collect full response then render markdown
        globalSpinner.start('Thinking...');
        try {
          fullResponse = await agent.chat(trimmedInput);
          globalSpinner.stop();
          process.stdout.write(chalk.red.bold('✦ Pistachio') + '\n\n');
          const rendered = renderMarkdown(fullResponse);
          process.stdout.write(rendered);
          if (!rendered.endsWith('\n')) process.stdout.write('\n');
        } catch (error: unknown) {
          globalSpinner.stop();
          const msg = error instanceof Error ? error.message : String(error);
          logger.error(`Chat error: ${msg}`);
          console.error(chalk.red(`\n${figures.cross} Error: ${msg}`));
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

    rl.close();
    process.exit(0);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack : undefined;
    logger.error(`Global error: ${msg}`, {stack});
    console.error(chalk.red(`\n${figures.cross} Fatal error. Check .agent/logs/debug.log`));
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
