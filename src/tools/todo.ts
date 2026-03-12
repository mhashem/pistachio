import { Tool } from '../types/tools.js';

export interface TodoItem {
  id: number;
  text: string;
  done: boolean;
}

/**
 * In-memory todo list shared across tool instances for one agent session.
 * Passed by reference to both TodoWriteTool and TodoReadTool so they see
 * the same state.
 */
export class TodoStore {
  private items: TodoItem[] = [];
  private nextId = 1;

  add(text: string): TodoItem {
    const item: TodoItem = { id: this.nextId++, text, done: false };
    this.items.push(item);
    return item;
  }

  complete(id: number): boolean {
    const item = this.items.find((i) => i.id === id);
    if (!item) return false;
    item.done = true;
    return true;
  }

  remove(id: number): boolean {
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx === -1) return false;
    this.items.splice(idx, 1);
    return true;
  }

  clear(): void {
    this.items = [];
    this.nextId = 1;
  }

  list(): readonly TodoItem[] {
    return this.items;
  }

  format(): string {
    if (this.items.length === 0) return '(no tasks)';
    return this.items.map((i) => `${i.done ? '✔' : '○'} [${i.id}] ${i.text}`).join('\n');
  }

  reminderText(): string | null {
    const pending = this.items.filter((i) => !i.done);
    if (pending.length === 0) return null;
    const done = this.items.filter((i) => i.done).length;
    return `[Todo: ${done}/${this.items.length} done. Pending: ${pending.map((i) => `[${i.id}] ${i.text}`).join(', ')}]`;
  }
}

export class TodoWriteTool implements Tool {
  name = 'todo_write';
  description =
    'Manage your task todo list. Use this to track multi-step plans — add tasks at the start, ' +
    'mark them done as you complete each one, remove stale tasks, or clear the entire list. ' +
    'Reading with todo_read first is recommended before making changes.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      operation: {
        type: 'string',
        enum: ['add', 'complete', 'remove', 'clear'],
        description:
          'add: add a new task (requires text). ' +
          'complete: mark task done by id. ' +
          'remove: delete task by id. ' +
          'clear: remove all tasks.',
      },
      text: {
        type: 'string',
        description: 'Task description — required for the add operation.',
      },
      id: {
        type: 'number',
        description: 'Task ID — required for complete and remove operations.',
      },
    },
    required: ['operation'],
  };

  constructor(private store: TodoStore) {}

  async execute({
    operation,
    text,
    id,
  }: {
    operation: 'add' | 'complete' | 'remove' | 'clear';
    text?: string;
    id?: number;
  }): Promise<string> {
    switch (operation) {
      case 'add': {
        if (!text) return 'Error: text is required for the add operation.';
        const item = this.store.add(text);
        return `Added task [${item.id}]: ${item.text}\n\n${this.store.format()}`;
      }
      case 'complete': {
        if (id === undefined) return 'Error: id is required for the complete operation.';
        const ok = this.store.complete(id);
        if (!ok) return `Error: task [${id}] not found.`;
        return `Marked task [${id}] as done.\n\n${this.store.format()}`;
      }
      case 'remove': {
        if (id === undefined) return 'Error: id is required for the remove operation.';
        const ok = this.store.remove(id);
        if (!ok) return `Error: task [${id}] not found.`;
        return `Removed task [${id}].\n\n${this.store.format()}`;
      }
      case 'clear':
        this.store.clear();
        return 'Todo list cleared.';
      default:
        return `Error: unknown operation "${operation}".`;
    }
  }
}

export class TodoReadTool implements Tool {
  name = 'todo_read';
  description =
    'Read the current task todo list. Returns all tasks with their IDs and completion status. ' +
    'Call this at the start of a session to check for any outstanding tasks.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {},
    required: [],
  };

  constructor(private store: TodoStore) {}

  async execute(): Promise<string> {
    return this.store.format();
  }
}
