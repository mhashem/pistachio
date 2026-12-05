#!/usr/bin/env node
import * as readline from 'node:readline/promises';
import { parseArgs } from 'node:util';
import chalk from 'chalk';
import Conf from 'conf';
import * as dotenv from 'dotenv';
import { Agent, errorText, type AgentEvent } from './agent.js';
import { systemPrompt } from './prompt.js';
import {
  contextWindow,
  createModel,
  DEFAULT_MODELS,
  providerOptions,
  type ModelConfig,
  type ProviderName,
} from './providers.js';
import { Session } from './session.js';
import { createTools, type Approve } from './tools.js';
import { VERSION } from './version.js';

dotenv.config({ quiet: true });

const HELP = `pistachio ${VERSION} — a small coding agent

Usage:
  pistachio                     interactive session
  pistachio -p "prompt"         run one prompt and print the answer (also reads piped stdin)
  pistachio config [get|set|unset] [key] [value]

Options:
  --provider <name>   claude | openai | gemini | ollama
  --model <id>        model id for the provider
  -c, --continue      continue the last session in this directory
  --yolo              run write/edit/bash without asking
  -h, --help          show this help
  -v, --version       show the version

In a session: /new  /compact  /exit.  Ctrl+C cancels the running turn; twice at the prompt exits.
Context files: ~/.pistachio/AGENTS.md and AGENTS.md or CLAUDE.md from / down to the working directory.`;

// Settings live where earlier versions kept them, so existing configs keep working.
const settings = new Conf<Record<string, any>>({ projectName: 'pistachio' });

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    print: { type: 'string', short: 'p' },
    provider: { type: 'string' },
    model: { type: 'string' },
    continue: { type: 'boolean', short: 'c' },
    yolo: { type: 'boolean' },
    'dangerously-skip-permissions': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
    version: { type: 'boolean', short: 'v' },
  },
});
if (positionals[0] === 'chat') positionals.shift(); // the old subcommand name

function modelConfig(): ModelConfig {
  const provider = (
    opts.provider ??
    process.env.PISTACHIO_PROVIDER ??
    settings.get('provider') ??
    'gemini'
  ).replace(/^anthropic$/, 'claude') as ProviderName;
  // A stored model belongs to the stored provider; --provider something-else uses that provider's default.
  const stored = provider === settings.get('provider') ? settings.get('model') : undefined;
  const envModel = { gemini: process.env.GEMINI_MODEL, ollama: process.env.OLLAMA_MODEL }[
    provider as string
  ];
  const envKey = { claude: process.env.ANTHROPIC_API_KEY, openai: process.env.OPENAI_API_KEY }[
    provider as string
  ];
  const oauth = settings.get('geminiOAuth2') ?? {};
  return {
    provider,
    model: opts.model ?? envModel ?? stored ?? DEFAULT_MODELS[provider],
    // The shared stored apiKey isn't used for Gemini: it would switch an OAuth2/Vertex setup to the Developer API.
    apiKey:
      provider === 'gemini'
        ? (process.env.GEMINI_API_KEY ?? settings.get('geminiApiKey'))
        : (envKey ?? settings.get('apiKey')),
    ollamaHost: process.env.OLLAMA_HOST ?? settings.get('ollamaHost'),
    gemini: {
      baseURL: process.env.GEMINI_BASE_URL ?? settings.get('geminiBaseURL'),
      project: process.env.GEMINI_PROJECT ?? settings.get('geminiProject'),
      location: process.env.GEMINI_LOCATION ?? settings.get('geminiLocation'),
      tokenUrl: process.env.GEMINI_OAUTH2_TOKEN_URL ?? oauth.tokenUrl,
      clientId: process.env.GEMINI_OAUTH2_CLIENT_ID ?? oauth.clientId,
      clientSecret: process.env.GEMINI_OAUTH2_CLIENT_SECRET ?? oauth.clientSecret,
    },
  };
}

function configCommand([action = 'list', key, ...rest]: string[]) {
  const value = rest.join(' ');
  if (action === 'set' && key)
    settings.set(key, /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value);
  else if (action === 'unset' && key) settings.delete(key);
  else if (action === 'get' && key) console.log(settings.get(key) ?? '');
  else {
    const { apiKey, geminiOAuth2, ...shown } = settings.store;
    console.log(
      JSON.stringify(
        { ...shown, apiKey: apiKey && '***', geminiOAuth2: geminiOAuth2 && '***' },
        null,
        2,
      ),
    );
    console.log(chalk.dim(settings.path));
  }
}

const APPROVED_TOOLS = ['write', 'edit', 'bash'];

// ── Rendering ────────────────────────────────────────────────────────────────

const preview = (s: string, n: number) =>
  s.split('\n').slice(0, n).join('\n') + (s.split('\n').length > n ? '\n…' : '');
const indent = (s: string) => s.replace(/^/gm, '  ');

function describeCall(name: string, a: any): string {
  if (name === 'bash') return `${chalk.bold('bash')} ${a.command}`;
  if (name === 'read') return `${chalk.bold('read')} ${a.path}${a.offset ? `:${a.offset}` : ''}`;
  if (name === 'edit') {
    const lines = (s: string, sign: string, color: (s: string) => string) =>
      preview(String(s ?? ''), 12)
        .split('\n')
        .map((l) => color(`${sign} ${l}`))
        .join('\n');
    return `${chalk.bold('edit')} ${a.path}\n${indent(lines(a.old_string, '-', chalk.red))}\n${indent(lines(a.new_string, '+', chalk.green))}`;
  }
  if (name === 'write')
    return `${chalk.bold('write')} ${a.path} ${chalk.dim(`(${String(a.content ?? '').split('\n').length} lines)`)}`;
  return `${chalk.bold(name)} ${JSON.stringify(a)}`;
}

/**
 * Interactive: everything to stdout. Print mode: the answer to stdout, everything else to stderr.
 * Calls to write/edit/bash are shown by `showCall` when they are approved, so the line comes
 * right before the question and in the order they run.
 */
function renderer(print: boolean) {
  const out = (s: string) => process.stdout.write(s);
  const info = (s: string) => (print ? process.stderr : process.stdout).write(s);
  let atLineStart = true;
  let inReasoning = false;
  const newline = () => {
    if (!atLineStart) info('\n');
    atLineStart = true;
  };
  const showCall = (name: string, args: any) => {
    newline();
    info(chalk.cyan('● ') + describeCall(name, args) + '\n');
  };
  const onEvent = (e: AgentEvent) => {
    if (e.type !== 'reasoning' && inReasoning) {
      inReasoning = false;
      newline();
    }
    switch (e.type) {
      case 'text':
        out(e.text);
        atLineStart = e.text.endsWith('\n');
        break;
      case 'reasoning':
        if (print) break;
        inReasoning = true;
        info(chalk.dim.italic(e.text));
        atLineStart = e.text.endsWith('\n');
        break;
      case 'tool-call':
        if (!APPROVED_TOOLS.includes(e.name)) showCall(e.name, e.args);
        break;
      case 'tool-result':
        if (e.isError) info(chalk.red(indent(preview(e.output, 6))) + '\n');
        else if (e.name === 'bash')
          info(chalk.dim(indent(preview(e.output.split('\n').slice(-6).join('\n'), 6))) + '\n');
        break;
      case 'compacted':
        newline();
        info(chalk.dim(`[compacted context: ~${e.before} → ~${e.after} tokens]\n`));
        break;
    }
  };
  return { onEvent, showCall };
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return '';
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data.trim();
}

async function main() {
  if (opts.help) return console.log(HELP);
  if (opts.version) return console.log(VERSION);
  if (positionals[0] === 'config') return configCommand(positionals.slice(1));

  const cfg = modelConfig();
  if ((cfg.provider === 'claude' || cfg.provider === 'openai') && !cfg.apiKey) {
    throw new Error(
      `No API key for ${cfg.provider}. Set ${cfg.provider === 'claude' ? 'ANTHROPIC_API_KEY' : 'OPENAI_API_KEY'} or run: pistachio config set apiKey <key>`,
    );
  }

  const cwd = process.cwd();
  const piped = opts.print === undefined && positionals.length === 0 ? await readStdin() : '';
  const printPrompt = [opts.print, positionals.join(' '), piped].filter(Boolean).join('\n\n');
  const print = printPrompt !== '';
  const yolo = Boolean(opts.yolo || opts['dangerously-skip-permissions']);

  const previous = opts.continue ? Session.latest(cwd) : undefined;
  const session = previous ?? Session.create(cwd);
  let rl: readline.Interface | undefined;
  const always = new Set<string>();

  const ui = renderer(print);
  const approve: Approve = async (name, args, signal) => {
    ui.showCall(name, args);
    const key = name === 'bash' ? `bash:${args.command}` : 'files';
    if (yolo || always.has(key)) return true;
    if (!rl) {
      process.stderr.write(
        chalk.yellow(
          `  Denied: nobody to ask. Pass --yolo to allow write/edit/bash in print mode.\n`,
        ),
      );
      return false;
    }
    const scope = name === 'bash' ? 'this command' : 'file changes';
    const question = chalk.yellow(`  Allow? [y]es / [n]o / [a]lways for ${scope} `);
    // Cancelling the turn cancels the question too, so the next input isn't taken as the answer.
    const answer = await rl
      .question(question, { signal: signal ?? new AbortController().signal })
      .catch(() => 'n');
    if (/^a/i.test(answer.trim())) always.add(key);
    return /^[ya]/i.test(answer.trim());
  };

  const agent = new Agent({
    model: createModel(cfg),
    system: systemPrompt(cwd),
    tools: createTools(cwd, approve),
    contextWindow: contextWindow(cfg.provider),
    providerOptions: providerOptions(cfg),
    session,
    messages: previous?.load(),
    maxSteps: Number(settings.get('maxSteps')) || 100,
  });

  if (print) {
    try {
      await agent.prompt(printPrompt, ui.onEvent);
    } finally {
      process.stderr.write(
        chalk.dim(`\ntokens: ${agent.usage.input} in, ${agent.usage.output} out\n`),
      );
    }
    process.stdout.write('\n');
    return;
  }

  console.log(
    chalk.bold('pistachio') +
      chalk.dim(
        ` ${VERSION} · ${cfg.provider}/${cfg.model} · ${yolo ? 'yolo' : 'asks before write/edit/bash'}`,
      ),
  );
  if (previous)
    console.log(chalk.dim(`Continuing ${previous.file} (${agent.messages.length} messages)`));
  console.log(
    chalk.dim('/new /compact /exit · Ctrl+C cancels · end a line with \\ for more lines\n'),
  );

  rl = readline.createInterface({ input: process.stdin, output: process.stdout, historySize: 200 });
  let running: AbortController | undefined;
  let lastSigint = 0;
  rl.on('SIGINT', () => {
    if (running) {
      running.abort();
      return;
    }
    if (Date.now() - lastSigint < 1500) process.exit(0);
    lastSigint = Date.now();
    process.stdout.write(chalk.dim('\n(Ctrl+C again to exit)\n'));
    rl!.write(null, { ctrl: true, name: 'u' });
    rl!.prompt();
  });
  rl.on('close', () => process.exit(0));

  for (;;) {
    // ponytail: multi-line input by trailing backslash; a real editor widget if pasting gets painful.
    let input = await rl.question(chalk.green('› '));
    while (input.endsWith('\\'))
      input = input.slice(0, -1) + '\n' + (await rl.question(chalk.green('… ')));
    input = input.trim();
    if (!input) continue;
    if (input === '/exit' || input === '/quit') break;
    if (input === '/new') {
      agent.clear();
      session.file = Session.create(cwd).file; // new file from here on
      console.log(chalk.dim('Started a new session.\n'));
      continue;
    }

    running = new AbortController();
    const started = Date.now();
    try {
      if (input === '/compact') await agent.compact(ui.onEvent, running.signal);
      else await agent.prompt(input, ui.onEvent, running.signal);
    } catch (e) {
      console.log(chalk.red(`\n${errorText(e)}`));
    }
    const cancelled = running.signal.aborted;
    running = undefined;
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    console.log(
      chalk.dim(
        `\n${cancelled ? 'cancelled · ' : ''}${secs}s · context ~${agent.contextTokens()} / ${contextWindow(cfg.provider)} tokens\n`,
      ),
    );
  }
  rl.close();
}

main().catch((e) => {
  console.error(chalk.red(errorText(e)));
  process.exit(1);
});
