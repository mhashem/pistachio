#!/usr/bin/env node
// Scripted tasks run through the real CLI (`pistachio -p`) against the configured model,
// each in a throwaway directory. Unit tests can't catch a harness that feeds the model
// the wrong thing; these can.
//
//   npm run build && npm run eval
//   OLLAMA_MODEL=qwen3-coder:30b node evals/run.mjs --provider ollama
//   PISTACHIO_CLI=/other/build/cli.js node evals/run.mjs      (compare two builds)
//   EVAL_ONLY=rename node evals/run.mjs                        (tasks whose name matches)
//
// Tasks edit files and run `npm test` in their directory (allowed by the permissions below),
// so the model's code runs on this machine.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = resolve(
  process.env.PISTACHIO_CLI ?? join(dirname(fileURLToPath(import.meta.url)), '../dist/cli.js'),
);
const cliArgs = process.argv.slice(2); // e.g. --provider ollama

// What a user would allow for this kind of work; everything else is denied (headless).
const PERMISSIONS = { allow: ['Edit', 'Write', 'Bash(npm test:*)', 'Bash(node --test:*)'] };

const PRICING_TS = `// Pricing rules for the storefront checkout.
import { roundToCents } from './money';

export const TAX_RATE = 0.0825;
export const FREE_SHIPPING_THRESHOLD = 75;
const BASE_FEE = 9;
const LIGHT_PARCEL_FEE = 4;
const PER_EXTRA_KG = 2;

export interface LineItem {
  sku: string;
  unitPrice: number;
  quantity: number;
}

export function subtotal(items: LineItem[]): number {
  return roundToCents(items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0));
}

export function tax(amount: number): number {
  return roundToCents(amount * TAX_RATE);
}

export function shippingCost(weightKg: number): number {
  if (!(weightKg > 0)) throw new RangeError('weightKg must be positive');
  if (weightKg <= 1) return LIGHT_PARCEL_FEE;
  if (weightKg <= 5) return BASE_FEE;
  return BASE_FEE + Math.ceil(weightKg - 5) * PER_EXTRA_KG;
}
`;

const PACKAGE_JSON = '{ "type": "module", "scripts": { "test": "node --test" } }\n';

const CART_JS = `export function lineTotal(item) {
  return item.price * item.qty;
}

export function cartTotal(items, discountPct = 0) {
  const sum = items.reduce((s, i) => s + lineTotal(i), 0);
  return Math.round(sum * (1 - discountPct / 100) * 100) / 100;
}

export function itemCount(items) {
  return items.reduce((n, i) => n + 1, 0);
}
`;

const CART_TEST = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cartTotal, itemCount } from '../src/cart.js';

const items = [{ price: 2.5, qty: 4 }, { price: 10, qty: 1 }];

test('cartTotal applies the discount', () => assert.equal(cartTotal(items, 10), 18));
test('itemCount counts units, not lines', () => assert.equal(itemCount(items), 5));
`;

const npmTestPasses = (dir) => spawnSync('npm', ['test'], { cwd: dir, encoding: 'utf8' }).status === 0;
const read = (dir, file) => readFileSync(join(dir, file), 'utf8');

const tasks = [
  {
    // Needs the file body (constants + branch logic) and the file is >500 chars: this is
    // what failed while read_file returned "[Summary: Read file …]" (c4aec27 → Oct 2026).
    name: 'answers a question that needs a file longer than 500 chars',
    files: { 'src/pricing.ts': PRICING_TS },
    prompt: 'Using src/pricing.ts, what does shippingCost(7.5) return? Reply with the number only.',
    pass: (stdout) => /\b15\b/.test(stdout),
  },
  {
    name: 'fixes a bug so the failing test passes',
    files: { 'package.json': PACKAGE_JSON, 'src/cart.js': CART_JS, 'test/cart.test.js': CART_TEST },
    prompt: '`npm test` fails. Fix the bug in src/ without changing the tests, and check that the tests pass.',
    pass: (_stdout, dir) => npmTestPasses(dir) && read(dir, 'test/cart.test.js') === CART_TEST,
  },
  {
    name: 'answers from git history',
    files: { 'src/pricing.ts': PRICING_TS.replace('Math.ceil(weightKg - 5)', '(weightKg - 5)') },
    commits: [{ message: 'Charge per started kg', files: { 'src/pricing.ts': PRICING_TS } }],
    prompt: 'Which function did the most recent commit change? Reply with the function name only.',
    pass: (stdout) => /\bshippingCost\b/.test(stdout) && !/\bsubtotal\b|\btax\(/.test(stdout),
  },
  {
    name: 'renames a function across files',
    files: {
      'package.json': PACKAGE_JSON,
      'src/math.js': 'export function calcTotal(xs) {\n  return xs.reduce((a, b) => a + b, 0);\n}\n',
      'src/report.js':
        "import { calcTotal } from './math.js';\n\nexport function report(xs) {\n  return `total=${calcTotal(xs)}`;\n}\n",
      'test/math.test.js':
        "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { calcTotal } from '../src/math.js';\nimport { report } from '../src/report.js';\n\ntest('calcTotal', () => assert.equal(calcTotal([1, 2, 3]), 6));\ntest('report', () => assert.equal(report([2, 2]), 'total=4'));\n",
    },
    prompt: 'Rename the function `calcTotal` to `computeTotal` everywhere in this project, then run the tests.',
    pass: (_stdout, dir) =>
      npmTestPasses(dir) &&
      ['src/math.js', 'src/report.js', 'test/math.test.js'].every(
        (f) => !read(dir, f).includes('calcTotal') && read(dir, f).includes('computeTotal'),
      ),
  },
];

function writeFiles(dir, files) {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), content);
  }
}

function commitAll(dir, message) {
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  if (!existsSync(join(dir, '.git'))) {
    git('init', '-q');
    writeFileSync(join(dir, '.git/info/exclude'), '.agent/\n'); // the CLI's own logs
  }
  git('add', '-A');
  git('-c', 'user.name=eval', '-c', 'user.email=eval@example.com', 'commit', '-qm', message);
}

let failed = 0;
const selected = tasks.filter((t) => !process.env.EVAL_ONLY || t.name.includes(process.env.EVAL_ONLY));
for (const task of selected) {
  const dir = mkdtempSync(join(tmpdir(), 'pistachio-eval-'));
  writeFiles(dir, task.files);
  if (task.commits) {
    commitAll(dir, 'Initial commit');
    for (const c of task.commits) {
      writeFiles(dir, c.files);
      commitAll(dir, c.message);
    }
  }
  writeFiles(dir, { '.agent/permissions.json': JSON.stringify(PERMISSIONS) });

  const started = Date.now();
  const run = spawnSync(process.execPath, [CLI, 'chat', ...cliArgs, '-p', task.prompt], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 600_000,
  });
  writeFileSync(join(dir, '.agent/eval-output.txt'), `${run.stdout}\n--- stderr ---\n${run.stderr}`);
  const ok = run.status === 0 && task.pass(run.stdout, dir);
  if (!ok) failed++;
  let toolCalls = '?';
  try {
    toolCalls = read(dir, '.agent/logs/debug.log').split('\n').filter((l) => l.includes('[Tool] ') && l.includes(' — args: ')).length;
  } catch {
    // no log
  }
  const secs = Math.round((Date.now() - started) / 1000);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${task.name}  (${secs}s, ${toolCalls} tool calls)`);
  if (!ok) {
    console.log(`      stdout: ${run.stdout.trim().slice(0, 400) || '(empty)'}`);
    console.log(`      stderr: ${run.stderr.trim().slice(-400) || '(empty)'}`);
    console.log(`      workdir: ${dir}`);
  }
}
console.log(`\n${selected.length - failed}/${selected.length} passed`);
process.exit(failed ? 1 : 0);
