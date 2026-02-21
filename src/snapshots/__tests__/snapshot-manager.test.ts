import { describe, expect, it, vi, beforeEach } from 'vitest';
import { SnapshotManager } from '../snapshot-manager.js';

// Mock logger
vi.mock('../../core/logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

// Mock fs/promises
vi.mock('fs/promises', () => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  unlink: vi.fn(),
  mkdir: vi.fn(),
  access: vi.fn(),
}));

import * as fs from 'fs/promises';

const mockReadFile = vi.mocked(fs.readFile);
const mockWriteFile = vi.mocked(fs.writeFile);
const mockUnlink = vi.mocked(fs.unlink);
const mockMkdir = vi.mocked(fs.mkdir);
const mockAccess = vi.mocked(fs.access);

describe('SnapshotManager', () => {
  let mgr: SnapshotManager;

  beforeEach(() => {
    vi.clearAllMocks();
    mgr = new SnapshotManager('/workspace');
    mockWriteFile.mockResolvedValue(undefined);
    mockMkdir.mockResolvedValue(undefined);
    mockUnlink.mockResolvedValue(undefined);
  });

  // ---------------------------------------------------------------
  // capture()
  // ---------------------------------------------------------------
  describe('capture()', () => {
    it('reads file and stores content', async () => {
      mockReadFile.mockResolvedValue('original content');
      mgr.startTurn();
      await mgr.capture('src/main.ts');

      expect(mockReadFile).toHaveBeenCalledWith('/workspace/src/main.ts', 'utf-8');
      expect(mgr.canUndo()).toBe(true);
    });

    it('stores null for non-existent file', async () => {
      mockReadFile.mockRejectedValue(new Error('ENOENT'));
      mgr.startTurn();
      await mgr.capture('new-file.ts');

      expect(mgr.canUndo()).toBe(true);

      // Undo should delete the file (it didn't exist before)
      mockAccess.mockResolvedValue(undefined); // file now exists
      const result = await mgr.undo();
      expect(result).not.toBeNull();
      expect(mockUnlink).toHaveBeenCalledWith('/workspace/new-file.ts');
    });

    it('deduplicates per-path-per-turn (first capture wins)', async () => {
      mockReadFile.mockResolvedValueOnce('version 1').mockResolvedValueOnce('version 2');
      mgr.startTurn();
      await mgr.capture('src/main.ts');
      await mgr.capture('src/main.ts'); // second capture same turn

      // readFile should only be called once for this path in this turn
      expect(mockReadFile).toHaveBeenCalledTimes(1);
    });

    it('captures different files in same turn', async () => {
      mockReadFile.mockResolvedValueOnce('content A').mockResolvedValueOnce('content B');
      mgr.startTurn();
      await mgr.capture('src/a.ts');
      await mgr.capture('src/b.ts');

      expect(mockReadFile).toHaveBeenCalledTimes(2);
    });
  });

  // ---------------------------------------------------------------
  // startTurn()
  // ---------------------------------------------------------------
  describe('startTurn()', () => {
    it('groups captures into separate turns', async () => {
      mockReadFile.mockResolvedValue('content');

      mgr.startTurn();
      await mgr.capture('turn1.ts');

      mgr.startTurn();
      await mgr.capture('turn2.ts');

      // Undo should only revert turn 2
      const result = await mgr.undo();
      expect(result).not.toBeNull();
      expect(result!.reverted).toEqual(['turn2.ts']);

      // Second undo reverts turn 1
      const result2 = await mgr.undo();
      expect(result2).not.toBeNull();
      expect(result2!.reverted).toEqual(['turn1.ts']);
    });
  });

  // ---------------------------------------------------------------
  // undo()
  // ---------------------------------------------------------------
  describe('undo()', () => {
    it('restores files to captured state', async () => {
      mockReadFile.mockResolvedValue('original');
      mgr.startTurn();
      await mgr.capture('src/main.ts');

      // Now undo — should write the original content back
      // First read the current state for redo
      mockReadFile.mockResolvedValue('modified by agent');
      const result = await mgr.undo();

      expect(result).not.toBeNull();
      expect(result!.reverted).toEqual(['src/main.ts']);
      expect(mockWriteFile).toHaveBeenCalledWith('/workspace/src/main.ts', 'original', 'utf-8');
    });

    it('deletes files that were created (null content)', async () => {
      mockReadFile.mockRejectedValue(new Error('ENOENT'));
      mgr.startTurn();
      await mgr.capture('new-file.ts');

      // Undo — file didn't exist before, so delete it
      mockAccess.mockResolvedValue(undefined); // file exists now
      mockReadFile.mockResolvedValue('created content'); // read current for redo
      const result = await mgr.undo();

      expect(result).not.toBeNull();
      expect(mockUnlink).toHaveBeenCalledWith('/workspace/new-file.ts');
    });

    it('returns null when stack is empty', async () => {
      const result = await mgr.undo();
      expect(result).toBeNull();
    });

    it('moves snapshot to redo stack', async () => {
      mockReadFile.mockResolvedValue('original');
      mgr.startTurn();
      await mgr.capture('file.ts');

      mockReadFile.mockResolvedValue('modified');
      await mgr.undo();

      expect(mgr.canUndo()).toBe(false);
      expect(mgr.canRedo()).toBe(true);
    });
  });

  // ---------------------------------------------------------------
  // redo()
  // ---------------------------------------------------------------
  describe('redo()', () => {
    it('restores undone changes', async () => {
      mockReadFile.mockResolvedValue('original');
      mgr.startTurn();
      await mgr.capture('file.ts');

      // Undo
      mockReadFile.mockResolvedValue('modified');
      await mgr.undo();
      expect(mockWriteFile).toHaveBeenCalledWith('/workspace/file.ts', 'original', 'utf-8');

      // Redo — should restore the modified content
      mockWriteFile.mockClear();
      const result = await mgr.redo();
      expect(result).not.toBeNull();
      expect(result!.restored).toEqual(['file.ts']);
      expect(mockWriteFile).toHaveBeenCalledWith('/workspace/file.ts', 'modified', 'utf-8');
    });

    it('returns null when stack is empty', async () => {
      const result = await mgr.redo();
      expect(result).toBeNull();
    });

    it('clears redo stack on new turn with captures', async () => {
      mockReadFile.mockResolvedValue('original');
      mgr.startTurn();
      await mgr.capture('file.ts');

      mockReadFile.mockResolvedValue('modified');
      await mgr.undo();
      expect(mgr.canRedo()).toBe(true);

      // New turn with captures clears redo
      mgr.startTurn();
      mockReadFile.mockResolvedValue('new content');
      await mgr.capture('other.ts');

      expect(mgr.canRedo()).toBe(false);
    });
  });

  // ---------------------------------------------------------------
  // canUndo() / canRedo()
  // ---------------------------------------------------------------
  describe('canUndo() / canRedo()', () => {
    it('returns correct state', async () => {
      expect(mgr.canUndo()).toBe(false);
      expect(mgr.canRedo()).toBe(false);

      mockReadFile.mockResolvedValue('content');
      mgr.startTurn();
      await mgr.capture('file.ts');

      expect(mgr.canUndo()).toBe(true);
      expect(mgr.canRedo()).toBe(false);

      mockReadFile.mockResolvedValue('modified');
      await mgr.undo();

      expect(mgr.canUndo()).toBe(false);
      expect(mgr.canRedo()).toBe(true);
    });
  });

  // ---------------------------------------------------------------
  // Multiple turns
  // ---------------------------------------------------------------
  describe('multiple turns', () => {
    it('undo reverts most recent turn only', async () => {
      mockReadFile.mockResolvedValue('v1');
      mgr.startTurn();
      await mgr.capture('file.ts');

      mockReadFile.mockResolvedValue('v2');
      mgr.startTurn();
      await mgr.capture('file.ts');

      // Undo reverts turn 2 only (restores v2 snapshot)
      mockReadFile.mockResolvedValue('v3-current');
      const result = await mgr.undo();
      expect(result).not.toBeNull();
      expect(mockWriteFile).toHaveBeenCalledWith('/workspace/file.ts', 'v2', 'utf-8');
    });
  });

  // ---------------------------------------------------------------
  // Max stack size
  // ---------------------------------------------------------------
  describe('max stack size', () => {
    it('evicts oldest snapshots beyond limit', async () => {
      const smallMgr = new SnapshotManager('/workspace', 3);
      mockReadFile.mockResolvedValue('content');

      for (let i = 0; i < 5; i++) {
        smallMgr.startTurn();
        await smallMgr.capture(`file${i}.ts`);
      }

      // Should only be able to undo 3 times (max stack size)
      let undoCount = 0;
      while (smallMgr.canUndo()) {
        mockReadFile.mockResolvedValue('current');
        await smallMgr.undo();
        undoCount++;
      }
      expect(undoCount).toBe(3);
    });
  });

  // ---------------------------------------------------------------
  // Error handling
  // ---------------------------------------------------------------
  describe('error handling', () => {
    it('capture handles file read errors gracefully for new files', async () => {
      mockReadFile.mockRejectedValue(new Error('ENOENT'));
      mgr.startTurn();
      await mgr.capture('nonexistent.ts');
      // Should not throw, stores null content
      expect(mgr.canUndo()).toBe(true);
    });
  });
});
