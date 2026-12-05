/**
 * SessionStore — Ponytail Edition
 *
 * Lightweight, file-based persistence replacing 500 lines of SQLite boilerplate.
 * - Sessions metadata stored in a single sessions.json.
 * - Chat transcripts stored as append-only JSONL files in sessions/.
 */

import * as path from 'path';
import * as fs from 'fs';
import { logger } from './logger.js';
import * as os from 'os';

export interface SessionRecord {
  id: string;
  title: string;
  agent_name: string;
  parent_id: string | null;
  status: 'active' | 'idle' | 'completed';
  created_at: string;
  updated_at: string;
  message_count: number;
  /** Project directory the session ran in; absent on sessions saved before 3.6.3. */
  cwd?: string;
}

export interface LegacyMessage {
  role: string;
  content: string;
  tool_calls?: Array<{ id: string; name: string; arguments: any }>;
  tool_call_id?: string;
  name?: string;
}

export class SessionStore {
  private baseDir: string;
  private metadataPath: string;
  private transcriptsDir: string;
  private sessions: Map<string, SessionRecord> = new Map();

  constructor(dbPath?: string) {
    this.baseDir = dbPath ? path.dirname(dbPath) : path.join(os.homedir(), '.config', 'pistachio');
    this.metadataPath = path.join(this.baseDir, 'sessions.json');
    this.transcriptsDir = path.join(this.baseDir, 'transcripts');

    if (!fs.existsSync(this.transcriptsDir)) {
      fs.mkdirSync(this.transcriptsDir, { recursive: true });
    }
    this.loadMetadata();
  }

  static defaultDbPath(): string {
    return path.join(os.homedir(), '.config', 'pistachio', 'sessions.db');
  }

  private loadMetadata() {
    try {
      if (fs.existsSync(this.metadataPath)) {
        const data = JSON.parse(fs.readFileSync(this.metadataPath, 'utf-8'));
        this.sessions = new Map(Object.entries(data));
      }
    } catch (err) {
      logger.warn('Failed to load session metadata, starting fresh.');
    }
  }

  private saveMetadata() {
    try {
      const data = Object.fromEntries(this.sessions.entries());
      fs.writeFileSync(this.metadataPath, JSON.stringify(data, null, 2));
    } catch (err) {
      logger.error('Failed to save session metadata');
    }
  }

  private getTranscriptPath(sessionId: string) {
    return path.join(this.transcriptsDir, `${sessionId}.jsonl`);
  }

  create(options: { id: string; title?: string; agentName?: string; parentId?: string | null; status?: 'active'|'idle'|'completed' }): SessionRecord {
    const id = options.id;
    const now = new Date().toISOString();
    
    const record: SessionRecord = {
      id,
      title: options.title || 'New Session',
      agent_name: options.agentName || 'build',
      parent_id: options.parentId || null,
      status: options.status || 'active',
      created_at: now,
      updated_at: now,
      message_count: 0,
      cwd: process.cwd(),
    };
    
    this.sessions.set(id, record);
    this.saveMetadata();
    return record;
  }

  get(id: string): SessionRecord | undefined {
    return this.sessions.get(id);
  }

  list(limit = 20): SessionRecord[] {
    return Array.from(this.sessions.values())
      .filter(s => s.parent_id === null)
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
      .slice(0, limit);
  }

  /**
   * Most recent open session of this project other than `exceptId` (the one just started).
   * `-c` used to pick a session from any directory, or the just-started empty one.
   */
  getLatest(cwd = process.cwd(), exceptId?: string): SessionRecord | undefined {
    return Array.from(this.sessions.values())
      .filter(s => s.parent_id === null && s.status !== 'completed' && s.cwd === cwd && s.id !== exceptId)
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())[0];
  }

  updateStatus(id: string, status: SessionRecord['status']): void {
    const s = this.sessions.get(id);
    if (s) { s.status = status; s.updated_at = new Date().toISOString(); this.saveMetadata(); }
  }

  updateTitle(id: string, title: string): void {
    const s = this.sessions.get(id);
    if (s) { s.title = title; s.updated_at = new Date().toISOString(); this.saveMetadata(); }
  }

  touch(id: string): void {
    const s = this.sessions.get(id);
    if (s) { s.updated_at = new Date().toISOString(); this.saveMetadata(); }
  }

  delete(id: string): void {
    this.sessions.delete(id);
    this.saveMetadata();
    try { fs.unlinkSync(this.getTranscriptPath(id)); } catch (e) {}
  }

  addMessage(sessionId: string, message: LegacyMessage): void {
    this.addMessages(sessionId, [message]);
  }

  addMessages(sessionId: string, messages: LegacyMessage[]): void {
    if (messages.length === 0) return;
    const s = this.sessions.get(sessionId);
    if (s) {
      s.message_count += messages.length;
      s.updated_at = new Date().toISOString();
      this.saveMetadata();
    }
    const lines = messages.map(m => JSON.stringify(m)).join('\n') + '\n';
    fs.appendFileSync(this.getTranscriptPath(sessionId), lines);
  }

  getMessages(sessionId: string): LegacyMessage[] {
    try {
      const content = fs.readFileSync(this.getTranscriptPath(sessionId), 'utf-8');
      return content.split('\n').filter(Boolean).map(line => JSON.parse(line));
    } catch {
      return [];
    }
  }

  countMessages(sessionId: string): number {
    return this.sessions.get(sessionId)?.message_count ?? 0;
  }

  replaceMessages(sessionId: string, messages: LegacyMessage[]): void {
    const s = this.sessions.get(sessionId);
    if (s) {
      s.message_count = messages.length;
      s.updated_at = new Date().toISOString();
      this.saveMetadata();
    }
    const lines = messages.map(m => JSON.stringify(m)).join('\n') + '\n';
    fs.writeFileSync(this.getTranscriptPath(sessionId), lines);
  }

  static generateTitle(firstUserMessage: string): string {
    const text = firstUserMessage.replace(/[\r\n]+/g, ' ').trim();
    if (text.length <= 40) return text;
    return text.substring(0, 37) + '...';
  }

  cleanupOldSessions(maxAgeDays = 30): number {
    const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
    let deleted = 0;
    for (const [id, s] of this.sessions.entries()) {
      if (new Date(s.updated_at).getTime() < cutoff) {
        this.delete(id);
        deleted++;
      }
    }
    return deleted;
  }

  getStorageStats(): { sessionCount: number; messageCount: number; dbSizeBytes: number } {
    let messageCount = 0;
    for (const s of this.sessions.values()) messageCount += s.message_count;
    let size = 0;
    try { size += fs.statSync(this.metadataPath).size; } catch {}
    return { sessionCount: this.sessions.size, messageCount, dbSizeBytes: size };
  }

  persistSnapshots(sessionId: string, snapshots: any[]): void {}
  restoreSnapshots(sessionId: string): any[] { return []; }
  
  close(): void {}
}
