/**
 * SnapshotManager — captures file state before destructive tool operations.
 * Enables /undo to revert and /redo to re-apply file changes per conversation turn.
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { logger } from '../core/logger.js';
import type { Snapshot, SnapshotEntry, GitCheckpoint } from './types.js';

const execFileAsync = promisify(execFile);

const DEFAULT_MAX_SNAPSHOTS = 50;

export class SnapshotManager {
  private workspaceRoot: string;
  private maxSnapshots: number;

  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];

  /** Current turn's snapshot being built up via capture() calls. */
  private currentSnapshot: Snapshot | null = null;

  /** Tracks which paths have been captured in the current turn (dedup). */
  private currentTurnPaths: Set<string> = new Set();

  private turnCounter = 0;

  /** Git checkpoints captured before destructive operations. */
  private checkpoints: GitCheckpoint[] = [];
  private static readonly MAX_CHECKPOINTS = 20;

  constructor(workspaceRoot: string, maxSnapshots: number = DEFAULT_MAX_SNAPSHOTS) {
    this.workspaceRoot = workspaceRoot;
    this.maxSnapshots = maxSnapshots;
  }

  /** Start a new conversation turn. Finalizes previous turn's snapshot if any. */
  startTurn(): void {
    this.finalizeCurrent();
    this.turnCounter++;
    this.currentSnapshot = null;
    this.currentTurnPaths.clear();
  }

  /**
   * Capture the current state of a file before it's modified.
   * Deduplicates per-path-per-turn (first capture wins — that's the original state).
   */
  async capture(filePath: string): Promise<void> {
    const relative = filePath;
    const absolute = path.resolve(this.workspaceRoot, filePath);

    // Deduplicate: only capture first time per path per turn
    if (this.currentTurnPaths.has(relative)) return;
    this.currentTurnPaths.add(relative);

    // Read current content (null if file doesn't exist)
    let content: string | null;
    try {
      content = await fs.readFile(absolute, 'utf-8');
    } catch {
      content = null; // file doesn't exist yet — will be created by agent
    }

    // Initialize current snapshot if needed
    if (!this.currentSnapshot) {
      this.currentSnapshot = {
        id: `snap-${Date.now()}-${this.turnCounter}`,
        turnIndex: this.turnCounter,
        entries: [],
        timestamp: Date.now(),
      };
    }

    this.currentSnapshot.entries.push({ path: relative, content });

    // New changes invalidate redo stack (standard editor behavior)
    if (this.redoStack.length > 0) {
      this.redoStack = [];
    }

    logger.debug(
      `Snapshot captured: ${relative} (${content === null ? 'new file' : content.length + ' chars'})`,
    );
  }

  /**
   * Undo: revert all file changes from the last turn.
   * Saves current state to redo stack before reverting.
   */
  async undo(): Promise<{ reverted: string[]; turnIndex: number } | null> {
    this.finalizeCurrent();

    if (this.undoStack.length === 0) return null;

    const snapshot = this.undoStack.pop()!;
    const reverted: string[] = [];

    // Save current state of these files for redo
    const redoEntries: SnapshotEntry[] = [];
    for (const entry of snapshot.entries) {
      const absolute = path.resolve(this.workspaceRoot, entry.path);
      let currentContent: string | null;
      try {
        currentContent = await fs.readFile(absolute, 'utf-8');
      } catch {
        currentContent = null;
      }
      redoEntries.push({ path: entry.path, content: currentContent });
    }

    // Push redo snapshot (current state before undo)
    this.redoStack.push({
      id: `redo-${Date.now()}`,
      turnIndex: snapshot.turnIndex,
      entries: redoEntries,
      timestamp: Date.now(),
    });

    // Restore files to their captured state
    for (const entry of snapshot.entries) {
      const absolute = path.resolve(this.workspaceRoot, entry.path);
      try {
        if (entry.content === null) {
          // File didn't exist before — delete it
          try {
            await fs.access(absolute);
            await fs.unlink(absolute);
          } catch {
            // File already doesn't exist, nothing to do
          }
        } else {
          // Restore original content
          await fs.mkdir(path.dirname(absolute), { recursive: true });
          await fs.writeFile(absolute, entry.content, 'utf-8');
        }
        reverted.push(entry.path);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(`Failed to undo ${entry.path}: ${msg}`);
      }
    }

    logger.info(`Undo: reverted ${reverted.length} files from turn ${snapshot.turnIndex}`);
    return { reverted, turnIndex: snapshot.turnIndex };
  }

  /**
   * Redo: re-apply previously undone changes.
   */
  async redo(): Promise<{ restored: string[]; turnIndex: number } | null> {
    if (this.redoStack.length === 0) return null;

    const redoSnapshot = this.redoStack.pop()!;
    const restored: string[] = [];

    // Save current state for undo (so user can undo the redo)
    const undoEntries: SnapshotEntry[] = [];
    for (const entry of redoSnapshot.entries) {
      const absolute = path.resolve(this.workspaceRoot, entry.path);
      let currentContent: string | null;
      try {
        currentContent = await fs.readFile(absolute, 'utf-8');
      } catch {
        currentContent = null;
      }
      undoEntries.push({ path: entry.path, content: currentContent });
    }

    this.undoStack.push({
      id: `snap-${Date.now()}`,
      turnIndex: redoSnapshot.turnIndex,
      entries: undoEntries,
      timestamp: Date.now(),
    });

    // Restore the redo state
    for (const entry of redoSnapshot.entries) {
      const absolute = path.resolve(this.workspaceRoot, entry.path);
      try {
        if (entry.content === null) {
          try {
            await fs.access(absolute);
            await fs.unlink(absolute);
          } catch {
            // already gone
          }
        } else {
          await fs.mkdir(path.dirname(absolute), { recursive: true });
          await fs.writeFile(absolute, entry.content, 'utf-8');
        }
        restored.push(entry.path);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(`Failed to redo ${entry.path}: ${msg}`);
      }
    }

    logger.info(`Redo: restored ${restored.length} files from turn ${redoSnapshot.turnIndex}`);
    return { restored, turnIndex: redoSnapshot.turnIndex };
  }

  /**
   * Returns a read-only view of the undo stack for the /rewind checkpoint picker.
   * Each entry includes id, turnIndex, timestamp, and the paths of affected files.
   * If there's a current in-progress snapshot, it is included at the end.
   */
  getUndoStack(): ReadonlyArray<{
    id: string;
    turnIndex: number;
    timestamp: number;
    paths: string[];
  }> {
    const stack = this.undoStack.map((s) => ({
      id: s.id,
      turnIndex: s.turnIndex,
      timestamp: s.timestamp,
      paths: s.entries.map((e) => e.path),
    }));
    // Include current in-progress snapshot if it has entries
    if (this.currentSnapshot && this.currentSnapshot.entries.length > 0) {
      stack.push({
        id: this.currentSnapshot.id,
        turnIndex: this.currentSnapshot.turnIndex,
        timestamp: this.currentSnapshot.timestamp,
        paths: this.currentSnapshot.entries.map((e) => e.path),
      });
    }
    return stack;
  }

  canUndo(): boolean {
    return (
      this.undoStack.length > 0 ||
      (this.currentSnapshot !== null && this.currentSnapshot.entries.length > 0)
    );
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /**
   * Capture a git checkpoint via `git stash create` — creates a commit object
   * without modifying the working tree or polluting the stash list.
   * Returns the SHA or null if nothing to stash (clean tree).
   */
  async captureGitCheckpoint(): Promise<string | null> {
    try {
      const { stdout } = await execFileAsync('git', ['stash', 'create'], {
        cwd: this.workspaceRoot,
      });
      const sha = stdout.trim();
      if (!sha) return null; // clean working tree — nothing to checkpoint

      const checkpoint: GitCheckpoint = {
        sha,
        timestamp: Date.now(),
        turnIndex: this.turnCounter,
      };
      this.checkpoints.push(checkpoint);

      // Cap at MAX_CHECKPOINTS
      while (this.checkpoints.length > SnapshotManager.MAX_CHECKPOINTS) {
        this.checkpoints.shift();
      }

      logger.info(`Git checkpoint captured: ${sha.slice(0, 8)} (turn ${this.turnCounter})`);
      return sha;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`Git checkpoint failed: ${msg}`);
      return null;
    }
  }

  /** Returns a readonly view of all captured git checkpoints. */
  getCheckpoints(): ReadonlyArray<GitCheckpoint> {
    return this.checkpoints;
  }

  /**
   * Restore workspace to a git checkpoint by SHA.
   * Uses `git checkout <sha> -- .` to restore all files.
   */
  async restoreCheckpoint(sha: string): Promise<boolean> {
    try {
      await execFileAsync('git', ['checkout', sha, '--', '.'], {
        cwd: this.workspaceRoot,
      });
      logger.info(`Restored git checkpoint: ${sha.slice(0, 8)}`);
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(`Failed to restore checkpoint ${sha.slice(0, 8)}: ${msg}`);
      return false;
    }
  }

  /** Finalize the current turn's snapshot and push to undo stack. */
  private finalizeCurrent(): void {
    if (this.currentSnapshot && this.currentSnapshot.entries.length > 0) {
      this.undoStack.push(this.currentSnapshot);

      // Clear redo stack when new changes are made (standard editor behavior)
      this.redoStack = [];

      // Evict oldest if over limit
      while (this.undoStack.length > this.maxSnapshots) {
        this.undoStack.shift();
      }
    }
    this.currentSnapshot = null;
    this.currentTurnPaths.clear();
  }

  // ─── T2-6: Snapshot Persistence ───────────────────────────────────────

  /**
   * Persist the undo stack to a SessionStore.
   */
  persist(
    store: import('../core/session-store.js').SessionStore,
    sessionId: string,
  ): void {
    const snapshots = this.undoStack.map(s => ({
      id: s.id,
      turnIndex: s.turnIndex,
      entries: s.entries.map(e => ({ path: e.path, content: e.content })),
      timestamp: s.timestamp,
    }));
    store.persistSnapshots(sessionId, snapshots);
  }

  /**
   * Restore the undo stack from a SessionStore.
   */
  restore(
    store: import('../core/session-store.js').SessionStore,
    sessionId: string,
  ): void {
    const restored = store.restoreSnapshots(sessionId);
    this.undoStack = restored.map(r => ({
      id: r.id,
      turnIndex: r.turnIndex,
      entries: r.entries,
      timestamp: r.timestamp,
    }));
  }
}
