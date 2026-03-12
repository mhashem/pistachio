import { beforeEach, describe, expect, it } from 'vitest';
import { TodoStore, TodoWriteTool, TodoReadTool } from '../todo.js';

describe('TodoStore', () => {
  let store: TodoStore;
  beforeEach(() => {
    store = new TodoStore();
  });

  it('starts empty', () => {
    expect(store.list()).toHaveLength(0);
    expect(store.format()).toBe('(no tasks)');
  });

  it('adds items with auto-incrementing IDs', () => {
    const a = store.add('task A');
    const b = store.add('task B');
    expect(a.id).toBe(1);
    expect(b.id).toBe(2);
    expect(a.done).toBe(false);
  });

  it('marks an item complete', () => {
    const item = store.add('do something');
    expect(store.complete(item.id)).toBe(true);
    expect(store.list()[0].done).toBe(true);
  });

  it('returns false when completing a non-existent id', () => {
    expect(store.complete(99)).toBe(false);
  });

  it('removes an item by id', () => {
    const item = store.add('remove me');
    expect(store.remove(item.id)).toBe(true);
    expect(store.list()).toHaveLength(0);
  });

  it('returns false when removing a non-existent id', () => {
    expect(store.remove(99)).toBe(false);
  });

  it('clears all items and resets id counter', () => {
    store.add('task 1');
    store.add('task 2');
    store.clear();
    expect(store.list()).toHaveLength(0);
    expect(store.add('new').id).toBe(1);
  });

  it('formats pending items with ○ and done items with ✔', () => {
    store.add('pending');
    const done = store.add('done');
    store.complete(done.id);
    const fmt = store.format();
    expect(fmt).toContain('○ [1] pending');
    expect(fmt).toContain('✔ [2] done');
  });

  describe('reminderText', () => {
    it('returns null when empty', () => {
      expect(store.reminderText()).toBeNull();
    });

    it('returns null when all items are done', () => {
      const a = store.add('task A');
      store.complete(a.id);
      expect(store.reminderText()).toBeNull();
    });

    it('returns pending summary with done count', () => {
      store.add('task A');
      const b = store.add('task B');
      store.complete(b.id);
      store.add('task C');
      const text = store.reminderText();
      expect(text).toContain('1/3 done');
      expect(text).toContain('[1] task A');
      expect(text).toContain('[3] task C');
      expect(text).not.toContain('task B');
    });
  });
});

describe('TodoWriteTool', () => {
  let store: TodoStore;
  let tool: TodoWriteTool;
  beforeEach(() => {
    store = new TodoStore();
    tool = new TodoWriteTool(store);
  });

  it('is safe (no HITL required)', () => {
    expect(tool.isSafe).toBe(true);
  });

  it('add: creates a task and returns updated list', async () => {
    const result = await tool.execute({ operation: 'add', text: 'my task' });
    expect(result).toContain('Added task [1]: my task');
    expect(result).toContain('○ [1] my task');
  });

  it('add: returns error when text is missing', async () => {
    const result = await tool.execute({ operation: 'add' });
    expect(result).toContain('Error: text is required');
  });

  it('complete: marks a task done', async () => {
    await tool.execute({ operation: 'add', text: 'finish me' });
    const result = await tool.execute({ operation: 'complete', id: 1 });
    expect(result).toContain('Marked task [1] as done');
    expect(result).toContain('✔ [1]');
  });

  it('complete: returns error for unknown id', async () => {
    const result = await tool.execute({ operation: 'complete', id: 99 });
    expect(result).toContain('Error: task [99] not found');
  });

  it('complete: returns error when id is missing', async () => {
    const result = await tool.execute({ operation: 'complete' });
    expect(result).toContain('Error: id is required');
  });

  it('remove: deletes a task', async () => {
    await tool.execute({ operation: 'add', text: 'to remove' });
    const result = await tool.execute({ operation: 'remove', id: 1 });
    expect(result).toContain('Removed task [1]');
    expect(store.list()).toHaveLength(0);
  });

  it('remove: returns error for unknown id', async () => {
    const result = await tool.execute({ operation: 'remove', id: 5 });
    expect(result).toContain('Error: task [5] not found');
  });

  it('clear: empties the list', async () => {
    await tool.execute({ operation: 'add', text: 'a' });
    const result = await tool.execute({ operation: 'clear' });
    expect(result).toContain('cleared');
    expect(store.list()).toHaveLength(0);
  });
});

describe('TodoReadTool', () => {
  let store: TodoStore;
  let tool: TodoReadTool;
  beforeEach(() => {
    store = new TodoStore();
    tool = new TodoReadTool(store);
  });

  it('is safe', () => {
    expect(tool.isSafe).toBe(true);
  });

  it('returns (no tasks) when empty', async () => {
    expect(await tool.execute()).toBe('(no tasks)');
  });

  it('returns formatted list', async () => {
    store.add('alpha');
    store.add('beta');
    const result = await tool.execute();
    expect(result).toContain('alpha');
    expect(result).toContain('beta');
  });

  it('shares state with TodoWriteTool using same store', async () => {
    const writer = new TodoWriteTool(store);
    await writer.execute({ operation: 'add', text: 'shared' });
    expect(await tool.execute()).toContain('shared');
  });
});
