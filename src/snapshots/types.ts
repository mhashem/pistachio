/**
 * Snapshot system types — undo/redo for file modifications.
 */

/** A single file's state at the time of capture. */
export interface SnapshotEntry {
  path: string;           // relative to workspace root
  content: string | null; // null = file didn't exist (was created by agent)
}

/** A group of file snapshots from a single conversation turn. */
export interface Snapshot {
  id: string;              // unique ID (timestamp-based)
  turnIndex: number;       // which conversation turn this belongs to
  entries: SnapshotEntry[];
  timestamp: number;
}

/** A git checkpoint created via `git stash create` before destructive operations. */
export interface GitCheckpoint {
  sha: string;             // commit object SHA from git stash create
  timestamp: number;
  turnIndex: number;
}
