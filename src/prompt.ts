import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { home } from './session.js';

const BASE = `You are Pistachio, a coding agent working in the user's terminal. You read and change code in their project with these tools:
- read: read a file
- write: create a file or replace all of it
- edit: replace one exact piece of a file (copy old_string from what read returned)
- bash: run a shell command (ls, grep, find, git, builds, tests)

How to work:
- Look before you change anything: find the code with bash (grep/find/ls), then read it.
- Make the smallest change that does what was asked. Follow the style of the surrounding code. Don't add features, abstractions or comments nobody asked for.
- Prefer edit for existing files; use write for new files.
- After changing code, run the relevant tests or build and fix what fails before you say you're done.
- If a tool fails, read the error and try a different approach; don't repeat the same call.
- Be brief. When you finish, say what you changed in a sentence or two. Answer questions directly.`;

/** Instruction files, global first, then from the filesystem root down to cwd (nearest last). */
export function contextFiles(cwd: string): { path: string; content: string }[] {
  const dirs: string[] = [];
  for (let d = cwd; ; d = dirname(d)) {
    dirs.unshift(d);
    if (dirname(d) === d) break;
  }
  const found: { path: string; content: string }[] = [];
  for (const dir of [home(), ...dirs]) {
    const file = ['AGENTS.md', 'CLAUDE.md'].map((n) => join(dir, n)).find(existsSync);
    if (file) found.push({ path: file, content: readFileSync(file, 'utf8').trim() });
  }
  return found;
}

export function systemPrompt(cwd: string): string {
  const files = contextFiles(cwd)
    .map((f) => `\n\n## ${f.path}\n\n${f.content}`)
    .join('');
  const project = files ? `\n\n# Project instructions${files}` : '';
  return `${BASE}${project}\n\nWorking directory: ${cwd}\nPlatform: ${process.platform}\nDate: ${new Date().toISOString().slice(0, 10)}`;
}
