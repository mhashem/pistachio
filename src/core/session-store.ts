/**
 * SessionStore — S45: SQLite Session Persistence
 *
 * Replaces in-memory message arrays + JSON export/import with structured
 * SQLite-backed storage via better-sqlite3 (synchronous, no async overhead).
 *
 * Schema:
 *   sessions — one row per conversation session
 *   messages — one row per message (user, assistant, tool)
 *
 * The hot path (message reads during LLM calls) stays in memory via
 * AgentCoreV2's existing ModelMessage[] array. The SessionStore is written
 * to after each turn for persistence, and read from only on resume.
 */

import Database from 'better-sqlite3';
import * as path from 'path';
import * as fs from 'fs';
import { logger } from './logger.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SessionRecord {
  id: string;
  title: string;
  agent_name: string;
  parent_id: string | null;
  status: 'active' | 'idle' | 'completed';
  created_at: string;
  updated_at: string;
  message_count: number;
}

interface MessageRecord {
  id: number;
  session_id: string;
  role: string;
  content: string;
  tool_calls: string | null;
  tool_call_id: string | null;
  tool_name: string | null;
  created_at: string;
}

export interface LegacyMessage {
  role: string;
  content: string;
  tool_calls?: Array<{ id: string; name: string; arguments: any }>;
  tool_call_id?: string;
  name?: string;
}

// ---------------------------------------------------------------------------
// SessionStore
// ---------------------------------------------------------------------------

export class SessionStore {
  private db: Database.Database;
  private stmts!: {
    insertSession: Database.Statement;
    getSession: Database.Statement;
    listSessions: Database.Statement;
    updateSessionStatus: Database.Statement;
    updateSessionTitle: Database.Statement;
    touchSession: Database.Statement;
    deleteSession: Database.Statement;
    insertMessage: Database.Statement;
    getMessages: Database.Statement;
    countMessages: Database.Statement;
    getLatestSession: Database.Statement;
    deleteMessages: Database.Statement;
  };

  constructor(dbPath?: string) {
    const resolvedPath = dbPath ?? SessionStore.defaultDbPath();

    // Ensure directory exists
    const dir = path.dirname(resolvedPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    this.db = new Database(resolvedPath);

    // Enable WAL mode for better concurrent read performance
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');

    this.initSchema();
    this.prepareStatements();

    logger.info(`SessionStore initialized at ${resolvedPath}`);
  }

  /**
   * Default database path: ~/.config/pistachio/sessions.db
   */
  static defaultDbPath(): string {
    const home = process.env.HOME || process.env.USERPROFILE || '~';
    return path.join(home, '.config', 'pistachio', 'sessions.db');
  }

  // ─── Schema ──────────────────────────────────────────────────────────────

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id          TEXT PRIMARY KEY,
        title       TEXT NOT NULL DEFAULT 'New Session',
        agent_name  TEXT NOT NULL DEFAULT 'build',
        parent_id   TEXT,
        status      TEXT NOT NULL DEFAULT 'active',
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (parent_id) REFERENCES sessions(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id    TEXT NOT NULL,
        role          TEXT NOT NULL,
        content       TEXT NOT NULL DEFAULT '',
        tool_calls    TEXT,
        tool_call_id  TEXT,
        tool_name     TEXT,
        created_at    TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_session
        ON messages(session_id, id);

      CREATE INDEX IF NOT EXISTS idx_sessions_updated
        ON sessions(updated_at DESC);

      -- T2-6: Snapshot persistence table
      CREATE TABLE IF NOT EXISTS snapshots (
        id          TEXT PRIMARY KEY,
        session_id  TEXT NOT NULL,
        turn_index  INTEGER NOT NULL,
        entries     TEXT NOT NULL DEFAULT '[]',
        timestamp   INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_snapshots_session
        ON snapshots(session_id, turn_index);
    `);
  }

  private prepareStatements(): void {
    this.stmts = {
      insertSession: this.db.prepare(`
        INSERT INTO sessions (id, title, agent_name, parent_id, status)
        VALUES (@id, @title, @agent_name, @parent_id, @status)
      `),

      getSession: this.db.prepare(`
        SELECT s.*, COUNT(m.id) as message_count
        FROM sessions s
        LEFT JOIN messages m ON m.session_id = s.id
        WHERE s.id = ?
        GROUP BY s.id
      `),

      listSessions: this.db.prepare(`
        SELECT s.*, COUNT(m.id) as message_count
        FROM sessions s
        LEFT JOIN messages m ON m.session_id = s.id
        WHERE s.parent_id IS NULL
        GROUP BY s.id
        ORDER BY s.updated_at DESC
        LIMIT ?
      `),

      updateSessionStatus: this.db.prepare(`
        UPDATE sessions SET status = ?, updated_at = datetime('now') WHERE id = ?
      `),

      updateSessionTitle: this.db.prepare(`
        UPDATE sessions SET title = ?, updated_at = datetime('now') WHERE id = ?
      `),

      touchSession: this.db.prepare(`
        UPDATE sessions SET updated_at = datetime('now') WHERE id = ?
      `),

      deleteSession: this.db.prepare(`
        DELETE FROM sessions WHERE id = ?
      `),

      insertMessage: this.db.prepare(`
        INSERT INTO messages (session_id, role, content, tool_calls, tool_call_id, tool_name)
        VALUES (@session_id, @role, @content, @tool_calls, @tool_call_id, @tool_name)
      `),

      getMessages: this.db.prepare(`
        SELECT * FROM messages WHERE session_id = ? ORDER BY id ASC
      `),

      countMessages: this.db.prepare(`
        SELECT COUNT(*) as count FROM messages WHERE session_id = ?
      `),

      getLatestSession: this.db.prepare(`
        SELECT s.*, COUNT(m.id) as message_count
        FROM sessions s
        LEFT JOIN messages m ON m.session_id = s.id
        WHERE s.parent_id IS NULL AND s.status != 'completed'
        GROUP BY s.id
        ORDER BY s.updated_at DESC
        LIMIT 1
      `),

      deleteMessages: this.db.prepare(`
        DELETE FROM messages WHERE session_id = ?
      `),
    };
  }

  // ─── Session CRUD ────────────────────────────────────────────────────────

  create(options: {
    id: string;
    title?: string;
    agentName?: string;
    parentId?: string | null;
  }): SessionRecord {
    this.stmts.insertSession.run({
      id: options.id,
      title: options.title ?? 'New Session',
      agent_name: options.agentName ?? 'build',
      parent_id: options.parentId ?? null,
      status: 'active',
    });
    return this.get(options.id)!;
  }

  get(id: string): SessionRecord | undefined {
    return this.stmts.getSession.get(id) as SessionRecord | undefined;
  }

  list(limit = 20): SessionRecord[] {
    return this.stmts.listSessions.all(limit) as SessionRecord[];
  }

  getLatest(): SessionRecord | undefined {
    return this.stmts.getLatestSession.get() as SessionRecord | undefined;
  }

  updateStatus(id: string, status: SessionRecord['status']): void {
    if (!this.db.open) return;
    this.stmts.updateSessionStatus.run(status, id);
  }

  updateTitle(id: string, title: string): void {
    this.stmts.updateSessionTitle.run(title, id);
  }

  touch(id: string): void {
    this.stmts.touchSession.run(id);
  }

  delete(id: string): void {
    this.stmts.deleteSession.run(id);
  }

  // ─── Message CRUD ────────────────────────────────────────────────────────

  addMessage(sessionId: string, message: LegacyMessage): void {
    this.stmts.insertMessage.run({
      session_id: sessionId,
      role: message.role,
      content: message.content ?? '',
      tool_calls: message.tool_calls ? JSON.stringify(message.tool_calls) : null,
      tool_call_id: message.tool_call_id ?? null,
      tool_name: message.name ?? null,
    });
    this.stmts.touchSession.run(sessionId);
  }

  /**
   * Persist multiple messages in a single transaction (efficient for turn results).
   */
  addMessages(sessionId: string, messages: LegacyMessage[]): void {
    const insertMany = this.db.transaction((msgs: LegacyMessage[]) => {
      for (const msg of msgs) {
        this.stmts.insertMessage.run({
          session_id: sessionId,
          role: msg.role,
          content: msg.content ?? '',
          tool_calls: msg.tool_calls ? JSON.stringify(msg.tool_calls) : null,
          tool_call_id: msg.tool_call_id ?? null,
          tool_name: msg.name ?? null,
        });
      }
      this.stmts.touchSession.run(sessionId);
    });
    insertMany(messages);
  }

  getMessages(sessionId: string): LegacyMessage[] {
    const rows = this.stmts.getMessages.all(sessionId) as MessageRecord[];
    return rows.map((row) => {
      const msg: LegacyMessage = {
        role: row.role,
        content: row.content,
      };
      if (row.tool_calls) {
        try {
          msg.tool_calls = JSON.parse(row.tool_calls);
        } catch {
          // Malformed JSON — skip tool_calls
        }
      }
      if (row.tool_call_id) msg.tool_call_id = row.tool_call_id;
      if (row.tool_name) msg.name = row.tool_name;
      return msg;
    });
  }

  countMessages(sessionId: string): number {
    const row = this.stmts.countMessages.get(sessionId) as { count: number };
    return row.count;
  }

  /**
   * Replace all messages for a session (used after compaction).
   */
  replaceMessages(sessionId: string, messages: LegacyMessage[]): void {
    const replace = this.db.transaction(() => {
      this.stmts.deleteMessages.run(sessionId);
      for (const msg of messages) {
        this.stmts.insertMessage.run({
          session_id: sessionId,
          role: msg.role,
          content: msg.content ?? '',
          tool_calls: msg.tool_calls ? JSON.stringify(msg.tool_calls) : null,
          tool_call_id: msg.tool_call_id ?? null,
          tool_name: msg.name ?? null,
        });
      }
      this.stmts.touchSession.run(sessionId);
    });
    replace();
  }

  // ─── Utility ─────────────────────────────────────────────────────────────

  /**
   * Generate a short title from the first user message.
   * Truncates to 60 chars.
   */
  static generateTitle(firstUserMessage: string): string {
    const cleaned = firstUserMessage.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
    if (cleaned.length <= 60) return cleaned;
    return cleaned.slice(0, 57) + '...';
  }

  // ─── Cleanup & Stats (S7: P3.14) ───────────────────────────────────────

  /**
   * Delete completed sessions older than maxAgeDays.
   * Returns the number of sessions deleted.
   */
  cleanupOldSessions(maxAgeDays = 30): number {
    const stmt = this.db.prepare(`
      DELETE FROM sessions
      WHERE status = 'completed'
        AND updated_at < datetime('now', '-' || ? || ' days')
    `);
    const result = stmt.run(maxAgeDays);
    const deleted = result.changes;
    if (deleted > 0) {
      logger.info(`SessionStore: cleaned up ${deleted} sessions older than ${maxAgeDays} days`);
    }
    return deleted;
  }

  /**
   * Get storage statistics for the database.
   */
  getStorageStats(): { sessionCount: number; messageCount: number; dbSizeBytes: number } {
    const sessionRow = this.db.prepare('SELECT COUNT(*) as count FROM sessions').get() as {
      count: number;
    };
    const messageRow = this.db.prepare('SELECT COUNT(*) as count FROM messages').get() as {
      count: number;
    };

    let dbSizeBytes = 0;
    try {
      const dbPath = this.db.name;
      if (dbPath && dbPath !== ':memory:') {
        const stats = fs.statSync(dbPath);
        dbSizeBytes = stats.size;
      }
    } catch {
      // Can't stat — leave as 0
    }

    return {
      sessionCount: sessionRow.count,
      messageCount: messageRow.count,
      dbSizeBytes,
    };
  }

  // ─── T2-6: Snapshot Persistence ───────────────────────────────────────

  /**
   * Persist snapshot entries to SQLite. Prunes to max 20 per session.
   */
  persistSnapshots(
    sessionId: string,
    snapshots: Array<{
      id: string;
      turnIndex: number;
      entries: Array<{ path: string; content: string | null }>;
      timestamp: number;
    }>,
  ): void {
    try {
      const insert = this.db.prepare(
        'INSERT OR REPLACE INTO snapshots (id, session_id, turn_index, entries, timestamp) VALUES (?, ?, ?, ?, ?)',
      );
      const deleteOld = this.db.prepare(
        'DELETE FROM snapshots WHERE session_id = ? AND id NOT IN (SELECT id FROM snapshots WHERE session_id = ? ORDER BY timestamp DESC LIMIT 20)',
      );

      const tx = this.db.transaction(() => {
        for (const snap of snapshots) {
          insert.run(
            snap.id,
            sessionId,
            snap.turnIndex,
            JSON.stringify(snap.entries),
            snap.timestamp,
          );
        }
        deleteOld.run(sessionId, sessionId);
      });
      tx();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`Failed to persist snapshots: ${msg}`);
    }
  }

  /**
   * Restore snapshots from SQLite for a session.
   */
  restoreSnapshots(sessionId: string): Array<{
    id: string;
    turnIndex: number;
    entries: Array<{ path: string; content: string | null }>;
    timestamp: number;
  }> {
    try {
      const rows = this.db
        .prepare(
          'SELECT id, turn_index, entries, timestamp FROM snapshots WHERE session_id = ? ORDER BY timestamp ASC',
        )
        .all(sessionId) as any[];

      return rows.map((r: any) => ({
        id: r.id,
        turnIndex: r.turn_index,
        entries: JSON.parse(r.entries),
        timestamp: r.timestamp,
      }));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`Failed to restore snapshots: ${msg}`);
      return [];
    }
  }

  /**
   * Close the database connection. Call on process exit.
   */
  close(): void {
    try {
      this.db.close();
    } catch {
      // Already closed
    }
  }
}
