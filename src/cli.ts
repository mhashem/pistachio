#!/usr/bin/env node
import {Command} from 'commander';
import inquirer from 'inquirer';
import chalk from 'chalk';
import ora from 'ora';
import {AgentCore} from './core/agent';
import {ContextManager} from './core/context-manager';
import {GeminiProvider} from './providers/gemini';
import {OpenAIProvider} from './providers/openai';
import {MockProvider} from './providers/mock';
import {ListDirectoryTool, ReadFileTool, WriteFileTool} from './tools/file-system';
import {RunShellCommandTool} from './tools/shell';
import {config} from './core/config';
import {logger} from './core/logger';
import * as dotenv from 'dotenv';
import TerminalRenderer from 'marked-terminal';
import {marked} from 'marked';
import gradient from 'gradient-string';
import figlet from 'figlet';
import figures from 'figures';
import * as readline from 'readline';
import * as path from 'path';

dotenv.config();

const PISTACHIO_COLORS = ['#44aa44', '#cc3333', '#88cc88']; // Pistachio Green and Red shades

const printBanner = () => {
  const banner = figlet.textSync('PISTACHIO', {
    font: 'Slant',
    horizontalLayout: 'fitted',
  });
  console.log('\n' + gradient(PISTACHIO_COLORS).multiline(banner));
  console.log(
    chalk.dim(
      `  ${figures.info} Pistachio - Professional AI Code Agent CLI v1.3.0\n`,
    ),
  );
};

const program = new Command();

// Configure marked with terminal renderer
marked.setOptions({
  renderer: new TerminalRenderer({
    code: chalk.yellow,
    blockquote: chalk.gray.italic,
    firstHeading: chalk.green.bold,
    strong: chalk.red.bold,
  }) as any,
});

const startChat = async (options: any) => {
  try {
    printBanner();
    logger.info('Starting Pistachio session');
    const contextManager = new ContextManager();
    await contextManager.loadContext(process.cwd());

    const providerName = options.provider || config.get('provider');
    let provider;

    if (providerName === 'gemini') {
      const apiKey = config.get('apiKey') || process.env.GEMINI_API_KEY;
      if (!apiKey) {
        console.error(chalk.red('Error: GEMINI_API_KEY is not set in config or environment.'));
        console.log(
          chalk.yellow('You can set it by running: pistachio config set apiKey <your-key>'),
        );
        process.exit(1);
      }
      const model = process.env.GEMINI_MODEL || config.get('model') || 'gemini-1.5-pro';
      const host = process.env.GEMINI_HOST;
      const allowInsecureTLS = config.get('allowInsecureTLS') || process.env.ALLOW_INSECURE_TLS === 'true';
      const proxy = config.get('proxy') || process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
      logger.debug(`Initializing GeminiProvider: model=${model}, host=${host ? host.substring(0, 30) + '...' : 'undefined'}, allowInsecureTLS=${allowInsecureTLS}, proxy=${proxy ? 'set' : 'undefined'}`);
      provider = new GeminiProvider(apiKey, model, host, allowInsecureTLS, proxy);
    } else if (providerName === 'openai') {
      const apiKey = config.get('apiKey') || process.env.OPENAI_API_KEY;
      if (!apiKey) {
        console.error(chalk.red('Error: OPENAI_API_KEY is not set in config or environment.'));
        console.log(
          chalk.yellow('You can set it by running: pistachio config set apiKey <your-key>'),
        );
        process.exit(1);
      }
      provider = new OpenAIProvider(apiKey, config.get('model') || 'gpt-4o');
    } else if (providerName === 'mock') {
      provider = new MockProvider();
    } else {
      console.error(chalk.red(`Error: Unknown provider "${providerName}"`));
      process.exit(1);
    }

    const agent = new AgentCore(
      provider,
      contextManager.getProjectContext(),
      contextManager.getSkills(),
      async (toolName, args, message) => {
        const {confirmed} = await inquirer.prompt([
          {
            type: 'confirm',
            name: 'confirmed',
            message: chalk.yellow(`⚠️  ${message || `Allow agent to run ${toolName}?`}`),
            default: false,
          },
        ]);
        return confirmed;
      },
    );

    // Register tools with wrapped execution for UI feedback (gemini-cli style)
    const registerToolWithFeedback = (tool: any) => {
      const originalExecute = tool.execute.bind(tool);
      tool.execute = async (args: any) => {
        const toolSpinner = ora({
          text: chalk.dim(`Running ${tool.name}...`),
          color: 'green',
        }).start();
        try {
          const result = await originalExecute(args);
          toolSpinner.stopAndPersist({
            symbol: chalk.green(figures.tick),
            text: chalk.dim(`Executed ${tool.name}`),
          });
          return result;
        } catch (error: any) {
          toolSpinner.stopAndPersist({
            symbol: chalk.red(figures.cross),
            text: chalk.red(`Failed ${tool.name}: ${error.message}`),
          });
          throw error;
        }
      };
      agent.registerTool(tool);
    };

    registerToolWithFeedback(new ReadFileTool());
    registerToolWithFeedback(new WriteFileTool());
    registerToolWithFeedback(new ListDirectoryTool());
    registerToolWithFeedback(new RunShellCommandTool());

    console.log(chalk.green(`  ${figures.tick} Ready.`) + chalk.dim(' Type "exit" to quit, or "/help" for commands.\n'));
    console.log(chalk.dim('Press Enter for new line, or use an empty line to submit.'));
    logger.debug('Agent initialized and tools registered');

    let isAgentRunning = false;
    let sigIntCount = 0;

    process.on('SIGINT', () => {
      if (isAgentRunning) {
        console.log(chalk.yellow(`\n${figures.warning} Cancelled.`));
        isAgentRunning = false;
        return;
      }
      
      sigIntCount++;
      if (sigIntCount >= 2) {
        console.log(chalk.cyan(`\n${figures.tick} Goodbye!`));
        process.exit(0);
      } else {
        console.log(chalk.dim('\n(Press Ctrl+C again to exit)'));
      }
    });

    const getMultilineInput = async (): Promise<string> => {
      const cwd = process.cwd();
      const home = process.env.HOME || '';
      const displayCwd = cwd.startsWith(home) ? cwd.replace(home, '~') : cwd;

      return new Promise((resolve) => {
        const getWidth = () => Math.min(process.stdout.columns || 80, 120) - 8;
        let width = getWidth();
        
        process.stdout.write('\n' + chalk.green.bold('You ') + chalk.dim('›') + '\n');
        process.stdout.write(chalk.dim('  ┌' + '─'.repeat(width + 2) + '┐\n'));

        const rl = readline.createInterface({
          input: process.stdin,
          output: process.stdout,
          prompt: chalk.dim('  │ ') + chalk.green('> '),
        });

        // Show CWD below the box
        process.stdout.write(chalk.dim('  └' + '─'.repeat(width + 2) + '┘\n'));
        process.stdout.write(chalk.dim(`    ${displayCwd}\n`));
        // Move cursor back up to the input line (2 lines up: CWD line + bottom border)
        readline.moveCursor(process.stdout, 0, -2);

        rl.prompt();

        rl.on('line', (line) => {
          // Clear the "textarea" box and CWD line
          readline.moveCursor(process.stdout, 0, -1); // Move to top of box (was at prompt line)
          readline.cursorTo(process.stdout, 0);
          readline.clearScreenDown(process.stdout);
          
          // Print persistent prompt
          process.stdout.write(chalk.green.bold('You ') + chalk.dim('› ') + line + '\n\n');
          
          rl.close();
          resolve(line);
        });

        // Handle resize
        const onResize = () => {
          width = getWidth();
          // Redrawing mid-input is complex with readline, 
          // but we've captured the intent of responsive width for the next turn.
        };
        process.stdout.on('resize', onResize);
      });
    };

    const chatLoop = async () => {
      sigIntCount = 0;
      const input = await getMultilineInput();

      if (!input || input.trim() === '') {
        await chatLoop();
        return;
      }

      const trimmedInput = input.trim().toLowerCase();

      if (trimmedInput === 'exit' || trimmedInput === 'quit') {
        console.log(chalk.cyan(`${figures.tick} Goodbye!\n`));
        return;
      }

      if (trimmedInput === '/clear') {
        process.stdout.write('\x1Bc'); // Clear terminal
        printBanner();
        await chatLoop();
        return;
      }

      if (trimmedInput === '/help') {
        console.log(chalk.cyan('\nAvailable Commands:'));
        console.log(`  ${chalk.bold('/clear')}   - Clear the terminal screen`);
        console.log(`  ${chalk.bold('/help')}    - Show this help message`);
        console.log(`  ${chalk.bold('exit')}     - Quit the session`);
        console.log(`  ${chalk.bold('quit')}     - Quit the session\n`);
        await chatLoop();
        return;
      }

      const spinner = ora({
        text: chalk.dim('Thinking...'),
        color: 'green'
      }).start();
      
      isAgentRunning = true;
      try {
        let fullResponse = '';
        spinner.stop();
        process.stdout.write(chalk.red.bold('Pistachio ') + chalk.dim('› '));

        const isStreaming = process.env.LLM_RESPONSE !== 'blocking';

        if (isStreaming) {
          const stream = agent.streamChat(input);
          for await (const chunk of stream) {
            if (!isAgentRunning) break;
            fullResponse += chunk;
            process.stdout.write(chunk);
          }
        } else {
          fullResponse = await agent.chat(input);
          process.stdout.write(fullResponse);
        }
        process.stdout.write('\n');
        isAgentRunning = false;

        if (fullResponse && (fullResponse.includes('\n') || fullResponse.includes('`') || fullResponse.includes('*'))) {
          // Add a subtle line after complex responses
          console.log(chalk.dim('\n  ' + '─'.repeat(20) + '\n'));
        } else {
          process.stdout.write('\n');
        }
      } catch (error: any) {
        if (spinner.isSpinning) spinner.stop();
        logger.error(`Chat error: ${error.message}`);
        console.error(chalk.red(`\n${figures.cross} Error: ${error.message}`));
      }

      await chatLoop();
    };

    await chatLoop();
  } catch (error: any) {
    logger.error(`Global error: ${error.message}`, {
      stack: error.stack,
      cause: error.cause,
    });
    console.error(chalk.red('A fatal error occurred. Check .agent/logs/debug.log for details.'));
    process.exit(1);
  }
};

program.name('pistachio').description('AI Code Agent CLI').version('1.0.0');

program
  .command('chat')
  .description('Start an interactive chat with the agent')
  .option('-p, --provider <provider>', 'LLM provider (gemini, mock)')
  .action(startChat);

const configCmd = program.command('config').description('Manage configuration');

configCmd
  .command('set <key> <value>')
  .description('Set a configuration value')
  .action((key, value) => {
    try {
      config.set(key as any, value);
      console.log(chalk.green(`Config ${key} set to ${value}`));
    } catch (error: any) {
      console.error(chalk.red(`Error setting config: ${error.message}`));
    }
  });

configCmd
  .command('get [key]')
  .description('Get a configuration value or all values')
  .action((key) => {
    if (key) {
      console.log(`${key}: ${config.get(key)}`);
    } else {
      console.log(JSON.stringify(config.store, null, 2));
    }
  });

program.action(() => {
  program.help();
});

program.parse(process.argv);
