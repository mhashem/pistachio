import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { jsonSchema, tool, type ToolSet } from 'ai';

const MAX_LINES = 2000;
const MAX_BYTES = 50_000;

/** Asked before write/edit/bash run; false means the user said no. */
export type Approve = (
  toolName: string,
  args: Record<string, any>,
  signal?: AbortSignal,
) => Promise<boolean>;

const SCHEMAS = {
  read: {
    description: `Read a text file. Output is capped at ${MAX_LINES} lines / ${MAX_BYTES / 1000}KB; use offset and limit for more.`,
    properties: {
      path: {
        type: 'string',
        description: 'File path, relative to the working directory or absolute',
      },
      offset: { type: 'number', description: 'First line to read, 1-based' },
      limit: { type: 'number', description: 'Maximum number of lines' },
    },
    required: ['path'],
  },
  write: {
    description: 'Create or overwrite a file with the given content. Creates parent directories.',
    properties: { path: { type: 'string' }, content: { type: 'string' } },
    required: ['path', 'content'],
  },
  edit: {
    description:
      'Replace old_string with new_string in a file. old_string must match exactly one place (copy it from the file, with enough surrounding lines to be unique).',
    properties: {
      path: { type: 'string' },
      old_string: { type: 'string' },
      new_string: { type: 'string' },
    },
    required: ['path', 'old_string', 'new_string'],
  },
  bash: {
    description:
      'Run a bash command in the working directory and return its output (stdout and stderr) and exit code. Use it for ls, grep, find, git, tests and builds.',
    properties: {
      command: { type: 'string' },
      timeout: {
        type: 'number',
        description: 'Milliseconds before the command is killed (default 120000, max 600000)',
      },
    },
    required: ['command'],
  },
} as const;

export function createTools(cwd: string, approve: Approve): ToolSet {
  const abs = (p: string) => resolve(cwd, p.replace(/^~(?=$|\/)/, homedir()));

  const impl: Record<keyof typeof SCHEMAS, (a: any, signal?: AbortSignal) => Promise<string>> = {
    async read({ path, offset = 1, limit }) {
      const lines = (await readFile(abs(path), 'utf8')).split('\n');
      const start = Math.max(1, offset);
      const out: string[] = [];
      let bytes = 0;
      for (let i = start - 1; i < lines.length && out.length < (limit ?? MAX_LINES); i++) {
        bytes += lines[i].length + 1;
        if (bytes > MAX_BYTES && out.length > 0) break;
        out.push(lines[i]);
      }
      const end = start + out.length - 1;
      const more =
        end < lines.length
          ? `\n\n[Lines ${start}-${end} of ${lines.length}. Use offset=${end + 1} to read more.]`
          : '';
      return out.join('\n') + more;
    },
    async write({ path, content }) {
      await mkdir(dirname(abs(path)), { recursive: true });
      await writeFile(abs(path), content);
      return `Wrote ${content.length} characters to ${path}`;
    },
    async edit({ path, old_string, new_string }) {
      const before = await readFile(abs(path), 'utf8');
      await writeFile(abs(path), replaceOnce(before, old_string, new_string, path));
      return `Edited ${path}`;
    },
    bash: ({ command, timeout = 120_000 }, signal) =>
      runBash(command, cwd, Math.min(Number(timeout) || 120_000, 600_000), signal),
  };

  // The AI SDK runs a step's tool calls concurrently; two edits to one file would race.
  // ponytail: one queue for all mutating tools; per-path locks if parallel writes ever matter.
  let queue: Promise<unknown> = Promise.resolve();
  const tools: ToolSet = {};
  for (const [name, schema] of Object.entries(SCHEMAS) as [
    keyof typeof SCHEMAS,
    (typeof SCHEMAS)[keyof typeof SCHEMAS],
  ][]) {
    tools[name] = tool({
      description: schema.description,
      inputSchema: jsonSchema({
        type: 'object',
        properties: schema.properties,
        required: [...schema.required],
      } as any),
      execute: async (rawArgs: unknown, { abortSignal }) => {
        const args = repairArgs(schema.properties, rawArgs);
        if (name === 'read') return impl.read(args);
        const run = queue.then(async () => {
          if (!(await approve(name, args, abortSignal)))
            throw new Error('The user denied this action. Ask them what to do instead.');
          return impl[name](args, abortSignal);
        });
        queue = run.catch(() => {});
        return run;
      },
    });
  }
  return tools;
}

/**
 * Replaces the one place old matches: verbatim, or else ignoring indentation and trailing
 * whitespace (re-indented to fit). No match, or more than one, throws.
 */
export function replaceOnce(
  content: string,
  old: string,
  replacement: string,
  path = 'the file',
): string {
  if (typeof old !== 'string' || typeof replacement !== 'string')
    throw new Error('Pass old_string and new_string as strings.');
  if (old === '') throw new Error('old_string is empty. Use write to create a file.');
  const ambiguous = new Error(
    `old_string matches more than one place in ${path}. Include more surrounding lines to make it unique.`,
  );

  const at = content.indexOf(old);
  if (at !== -1) {
    if (content.indexOf(old, at + 1) !== -1) throw ambiguous;
    return content.slice(0, at) + replacement + content.slice(at + old.length);
  }

  const norm = (s: string) =>
    s
      .split('\n')
      .map((l) => l.trim())
      .join('\n')
      .trim();
  const lines = content.split('\n');
  const oldLines = norm(old).split('\n');
  const target = oldLines.join('\n');
  let hit = -1;
  for (let i = 0; i + oldLines.length <= lines.length; i++) {
    if (norm(lines.slice(i, i + oldLines.length).join('\n')) !== target) continue;
    if (hit !== -1) throw ambiguous;
    hit = i;
  }
  if (hit === -1) {
    // Weak models re-send the same wrong text after re-reading; point at what the file has.
    const words = (l: string) => new Set(l.split(/\W+/).filter(Boolean));
    const want = words(oldLines[0]);
    const score = (l: string) => [...words(l)].filter((w) => want.has(w)).length;
    const best = lines.reduce((b, l, i) => (score(l) > score(lines[b]) ? i : b), 0);
    const hint = score(lines[best]) > 0 ? ` Closest line (${best + 1}):\n${lines[best]}` : '';
    throw new Error(`old_string not found in ${path}. Copy the text exactly from the file.${hint}`);
  }

  const indentOf = (l: string) => l.match(/^\s*/)![0];
  const from = indentOf(replacement.split('\n').find((l) => l.trim()) ?? '');
  const to = indentOf(lines[hit]);
  const reindented = replacement
    .replace(/^\n+|\n+$/g, '')
    .split('\n')
    .map((l) => (l.trim() && l.startsWith(from) ? to + l.slice(from.length) : l))
    .join('\n');
  lines.splice(hit, oldLines.length, reindented);
  return lines.join('\n');
}

/**
 * Local models often send numbers as strings or objects as JSON strings (with raw newlines).
 * Parse non-string-typed params back; leave anything that isn't JSON for the tool to reject.
 */
export function repairArgs(
  props: Record<string, { type?: string }>,
  args: unknown,
): Record<string, any> {
  const out = { ...((args && typeof args === 'object' ? args : {}) as Record<string, any>) };
  for (const [key, value] of Object.entries(out)) {
    const type = props[key]?.type;
    if (typeof value !== 'string' || !type || type === 'string') continue;
    try {
      out[key] = JSON.parse(
        value.replace(/[\n\r\t]/g, (c) => ({ '\n': '\\n', '\r': '\\r', '\t': '\\t' })[c]!),
      );
    } catch {
      // not JSON
    }
  }
  return out;
}

/** Runs in its own process group so timeout/abort kills everything the command started. */
export function runBash(
  command: string,
  cwd: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<string> {
  return new Promise((done) => {
    const child = spawn('bash', ['-c', command], {
      cwd,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let killedFor = '';
    const kill = (why: string) => {
      killedFor ||= why;
      try {
        process.kill(-child.pid!, 'SIGKILL');
      } catch {
        // already gone
      }
    };
    const timer = setTimeout(() => kill(`timed out after ${timeoutMs / 1000}s`), timeoutMs);
    const onAbort = () => kill('cancelled');
    signal?.addEventListener('abort', onAbort, { once: true });
    const onExit = () => kill('exit');
    process.once('exit', onExit);
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      process.off('exit', onExit);
      const status = killedFor ? `Command ${killedFor}` : `Exit code ${code}`;
      done(`${tail(output.trimEnd()) || '(no output)'}\n\n${status}`);
    });
    child.on('error', (e) => done(`Failed to run bash: ${e.message}`));
  });
}

/** Keeps the end of long output: that's where errors and test summaries are. */
function tail(text: string): string {
  let lines = text.split('\n');
  const total = lines.length;
  if (lines.length > MAX_LINES) lines = lines.slice(-MAX_LINES);
  let out = lines.join('\n');
  if (out.length > MAX_BYTES) out = out.slice(-MAX_BYTES);
  return out.length < text.length
    ? `[Output truncated: showing the end of ${total} lines]\n${out}`
    : out;
}
