import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ModelMessage } from 'ai';

export const home = () => process.env.PISTACHIO_HOME ?? join(homedir(), '.pistachio');

/** One JSONL file per session, one message per line, grouped by working directory. */
export class Session {
  constructor(public file: string) {}

  static dir(cwd: string): string {
    return join(home(), 'sessions', cwd.replace(/[\\/:]+/g, '-').replace(/^-/, ''));
  }

  static create(cwd: string): Session {
    mkdirSync(Session.dir(cwd), { recursive: true });
    return new Session(
      join(Session.dir(cwd), `${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`),
    );
  }

  /** The most recent session for this directory, if any. */
  static latest(cwd: string): Session | undefined {
    const dir = Session.dir(cwd);
    if (!existsSync(dir)) return undefined;
    const files = readdirSync(dir)
      .filter((f) => f.endsWith('.jsonl'))
      .sort();
    return files.length ? new Session(join(dir, files.at(-1)!)) : undefined;
  }

  load(): ModelMessage[] {
    if (!existsSync(this.file)) return [];
    let messages: ModelMessage[] = [];
    for (const line of readFileSync(this.file, 'utf8').split('\n')) {
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue; // empty, or a line cut short by a crash
      }
      if (entry.type === 'compaction') messages = [];
      else messages.push(entry);
    }
    return messages;
  }

  append(...messages: ModelMessage[]) {
    appendFileSync(this.file, messages.map((m) => JSON.stringify(m) + '\n').join(''));
  }

  /** Records a compaction: on load, everything before it is dropped. */
  compacted(messages: ModelMessage[]) {
    appendFileSync(this.file, JSON.stringify({ type: 'compaction' }) + '\n');
    this.append(...messages);
  }
}
