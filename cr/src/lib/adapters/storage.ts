import fs from "fs";
import path from "path";
import crypto from "crypto";
import { config } from "../config";
import { getDb, type Db, type SqlValue } from "../db";
import { CATEGORIES, CONTENT_FIELDS, CONTENT_KINDS } from "../types";
import type {
  AnnouncementRow, AnnouncementStatus, Destination, LogFilter, LogRow, Priority, QueueRow, QueueStatus, ScheduleRow, Role,
  ContentKind, ContentRow, RequestStatus, SongRequestRow, RandomSettings, RandomCategoryRule,
  AnnouncementFilter, DestinationPreset, PronunciationEntry, QuietDate, EventDay, EmergencySettings, EmergencyEvent, EmergencyState,
} from "../types";

export type QueuePatch = Partial<Pick<QueueRow, "status" | "result" | "started_at" | "finished_at" | "dispatched_at">>;
export interface UserRecord { id: number; username: string; display_name: string; role: Role; password_hash: string; can_force: number; can_mic: number }

export interface LockoutPolicy { threshold: number; baseMs: number; maxMs: number; resetAfterMs: number }

/** StorageAdapter: swap this implementation (e.g. Supabase/Postgres) without touching routes or UI. */
export interface StorageAdapter {
  findUserByUsername(username: string): Promise<UserRecord | undefined>;
  findUserById(id: number): Promise<UserRecord | undefined>;
  /** `f.q` matches title or description (case-insensitive, literal text: % and _ are not wildcards). */
  listAnnouncements(includeArchived: boolean, f?: AnnouncementFilter): Promise<AnnouncementRow[]>;
  getAnnouncement(id: number): Promise<AnnouncementRow | undefined>;
  createAnnouncement(a: Omit<AnnouncementRow, "id" | "created_at" | "random_enabled" | "expires_on"> & { expires_on?: string | null }): Promise<AnnouncementRow>;
  updateAnnouncement(id: number, patch: Partial<Pick<AnnouncementRow, "title" | "description" | "category" | "status" | "expires_on">>): Promise<void>;
  deleteAnnouncement(id: number): Promise<void>;
  listQueue(limit: number): Promise<QueueRow[]>;
  getQueueItem(id: number): Promise<QueueRow | undefined>;
  createQueueItem(q: Omit<QueueRow, "id" | "created_at" | "result" | "started_at" | "finished_at" | "dispatched_at">): Promise<QueueRow>;
  updateQueueItem(id: number, patch: QueuePatch): Promise<void>;
  /** Compare-and-set: applies the patch only if the item is still in `from`. Returns false if another process got there first. */
  transitionQueueItem(id: number, from: QueueStatus, patch: QueuePatch): Promise<boolean>;
  queueByStatus(status: QueueStatus): Promise<QueueRow[]>;
  nextPending(): Promise<QueueRow | undefined>;
  listSchedule(): Promise<ScheduleRow[]>;
  getSchedule(id: number): Promise<ScheduleRow | undefined>;
  createSchedule(s: Omit<ScheduleRow, "id" | "created_at" | "status">): Promise<ScheduleRow>;
  updateSchedule(id: number, status: ScheduleRow["status"]): Promise<void>;
  /** Atomically (one transaction): mark a still-'scheduled' entry 'queued' AND create its queue item. Undefined if it was already taken. */
  queueFromSchedule(scheduleId: number, item: Omit<QueueRow, "id" | "created_at" | "result" | "started_at" | "finished_at" | "dispatched_at">): Promise<QueueRow | undefined>;
  /** Compare-and-set 'scheduled' -> skipped/cancelled. */
  closeSchedule(id: number, status: "skipped" | "cancelled"): Promise<boolean>;
  /** Worker lease: true if `holder` now holds (or renewed) it; false if another holder's lease is still valid. */
  acquireLease(name: string, holder: string, ttlMs: number, nowMs: number): Promise<boolean>;
  releaseLease(name: string, holder: string): Promise<void>;
  leaseInfo(name: string): Promise<{ holder: string; beat_at: number; expires_at: number } | undefined>;
  dueSchedule(nowIso: string): Promise<ScheduleRow[]>;
  addLog(l: { operator: string; action: string; title?: string | null; destination?: Destination | null; priority?: Priority | null; status: string; detail?: string | null }): Promise<void>;
  listLogs(f: LogFilter): Promise<LogRow[]>;
  /** Same filters as listLogs, oldest first, up to `max` rows (CSV export). */
  listLogsForExport(f: LogFilter, max: number): Promise<LogRow[]>;
  // ---- destination presets, pronunciation dictionary, random dates (migration 010) ----
  listPresets(): Promise<DestinationPreset[]>;
  getPreset(id: number): Promise<DestinationPreset | undefined>;
  /** Throws PresetConflictError when the name is taken. */
  createPreset(name: string, destination: Destination, by: string): Promise<DestinationPreset>;
  updatePreset(id: number, name: string, destination: Destination): Promise<DestinationPreset | undefined>;
  deletePreset(id: number): Promise<boolean>;
  listPronunciations(): Promise<PronunciationEntry[]>;
  /** Insert or replace by word. */
  upsertPronunciation(word: string, spoken: string, by: string): Promise<PronunciationEntry>;
  deletePronunciation(id: number): Promise<PronunciationEntry | undefined>;
  listQuietDates(): Promise<QuietDate[]>;
  addQuietDate(date: string, note: string, by: string): Promise<void>;
  removeQuietDate(date: string): Promise<boolean>;
  isQuietDate(date: string): Promise<boolean>;
  listEventDays(): Promise<EventDay[]>;
  /** Replaces the clip list of one date. An empty list removes the event day. */
  setEventDay(date: string, announcementIds: number[], by: string): Promise<void>;
  removeEventDay(date: string): Promise<boolean>;
  /** Clip ids listed for that date; null when the date is not an event day. */
  eventDayClipIds(date: string): Promise<number[] | null>;
  logFacets(): Promise<{ operators: string[]; actions: string[]; statuses: string[] }>;
  countUsers(): Promise<number>;
  /** can_force defaults to true for administrators and false for everyone else. */
  createUser(u: { username: string; display_name: string; role: Role; password_hash: string; can_force?: boolean }): Promise<UserRecord>;
  listUsers(): Promise<UserRecord[]>;
  setUserCanForce(id: number, canForce: boolean): Promise<boolean>;
  setUserCanMic(id: number, canMic: boolean): Promise<boolean>;
  updateUserPassword(id: number, password_hash: string): Promise<void>;
  /** Database-backed sliding window shared by every process. True = allowed (and counted). */
  rateHit(bucket: string, max: number, windowMs: number, nowMs: number): Promise<boolean>;
  pruneRateHits(olderThanMs: number): Promise<void>;
  loginLock(subject: string, nowMs: number): Promise<{ failures: number; locked_until: number }>;
  /** Records a failed sign-in and returns the resulting lockout (epoch ms, 0 = not locked). */
  recordLoginFailure(subject: string, nowMs: number, policy: LockoutPolicy): Promise<{ failures: number; locked_until: number }>;
  clearLoginFailures(subject: string): Promise<void>;
  pruneSecurityRows(nowMs: number): Promise<void>;
  revokeSession(jti: string, expiresAtMs: number): Promise<void>;
  isSessionRevoked(jti: string): Promise<boolean>;
  createSongRequest(r: { song: string; artist: string; requester_name: string; message: string; contact: string }): Promise<SongRequestRow>;
  countSongRequests(status: RequestStatus): Promise<number>;
  listSongRequests(status: RequestStatus | undefined, limit: number): Promise<SongRequestRow[]>;
  getSongRequest(id: number): Promise<SongRequestRow | undefined>;
  /** Blanks contact and requester_name (personal data) of one request. True if there was anything to erase. */
  eraseSongRequestPersonalData(id: number): Promise<boolean>;
  /** Same for every request created before `olderThanIso`. Returns how many rows were changed. */
  purgeSongRequestPersonalData(olderThanIso: string): Promise<number>;
  /** Compare-and-set: moves the request only if it is still in `from`. False = someone else changed it first. */
  moderateSongRequest(id: number, from: RequestStatus, to: RequestStatus, by: string, note: string | null): Promise<boolean>;
  listContent(kind: ContentKind, publishedOnly: boolean): Promise<ContentRow[]>;
  getContent(kind: ContentKind, id: number): Promise<ContentRow | undefined>;
  /** Throws ContentConflictError when the slug already exists. */
  createContent(kind: ContentKind, v: Record<string, string>): Promise<ContentRow>;
  updateContent(kind: ContentKind, id: number, v: Record<string, string>): Promise<ContentRow | undefined>;
  deleteContent(kind: ContentKind, id: number): Promise<boolean>;
  // ---- emergency output (migration 011) ----
  getEmergencySettings(): Promise<EmergencySettings>;
  updateEmergencySettings(enabled: boolean, announcementId: number | null, by: string): Promise<void>;
  /** The active event, if any (at most one: starting is a single compare-and-set statement). */
  activeEmergencyEvent(): Promise<EmergencyEvent | undefined>;
  recentEmergencyEvents(limit: number): Promise<EmergencyEvent[]>;
  /** Creates an 'active' event only if none is active. Undefined when one already is. */
  startEmergencyEvent(e: { announcement_id: number; title: string; started_by: string; mode: "simulated" | "live" }): Promise<EmergencyEvent | undefined>;
  /** Compare-and-set active -> stopped/completed/lost. False if another process ended it first. */
  endEmergencyEvent(id: number, state: Exclude<EmergencyState, "active">, by: string | null, result: string): Promise<boolean>;
  // ---- random announcements (migration 007) ----
  getRandomSettings(): Promise<RandomSettings>;
  updateRandomSettings(patch: Partial<Omit<RandomSettings, "updated_at">>, by: string): Promise<void>;
  /** Compare-and-set the pending skip reason (so a reason is audited once, not on every worker tick). */
  setRandomSkipReason(reason: string | null): Promise<void>;
  listRandomCategories(): Promise<RandomCategoryRule[]>;
  setRandomCategory(category: string, enabled: boolean, destination: Destination): Promise<void>;
  setAnnouncementRandom(id: number, enabled: boolean): Promise<boolean>;
  /** Active clips that are ticked for random play AND whose category is enabled, with that category's destination. */
  randomCandidates(): Promise<{ announcement: AnnouncementRow; destination: Destination }[]>;
  /**
   * One transaction: claim the due slot (compare-and-set on next_due_at, only while still enabled and not paused),
   * create the queue item and write the audit line. Undefined if another process claimed it, or it was paused/disabled meanwhile.
   */
  queueFromRandom(expectedNextDue: number, claim: { nextDue: number; nowMs: number; announcementId: number }, item: Omit<QueueRow, "id" | "created_at" | "result" | "started_at" | "finished_at" | "dispatched_at">,
    audit: (q: QueueRow) => { action: string; detail: string }): Promise<QueueRow | undefined>;
  saveAudio(buf: Buffer, ext: string): string;
  audioPath(filename: string): string | null;
  deleteAudio(filename: string): void;
  saveTemp(buf: Buffer, ext: string): string;
  tempPath(id: string): string | null;
  removeTemp(id: string): void;
}

export class PresetConflictError extends Error { constructor(public name_: string) { super(`A preset named '${name_}' already exists`); } }
export class ContentConflictError extends Error { constructor(public slug: string) { super(`Slug '${slug}' is already used`); } }
const assertKind = (k: string) => { if (!(CONTENT_KINDS as string[]).includes(k)) throw new Error("bad content kind"); return k; };
const isUniqueViolation = (e: unknown) => { const x = e as { code?: string; message?: string }; return x?.code === "23505" || /UNIQUE constraint failed/i.test(x?.message ?? ""); };
const now = () => new Date().toISOString();
const SAFE_FILE = /^[a-f0-9-]{36}\.(mp3|wav|ogg)$/;

type NewQueue = Omit<QueueRow, "id" | "created_at" | "result" | "started_at" | "finished_at" | "dispatched_at">;
const setClause = (keys: string[]) => keys.map((k) => `${k} = ?`).join(", ");

/**
 * One implementation for both databases. The SQL is portable (`?` placeholders, ON CONFLICT upserts, UPDATE ... WHERE compare-and-set);
 * src/lib/db.ts supplies the SQLite or PostgreSQL driver. On Postgres the same statements give the same atomicity:
 * a concurrent `UPDATE ... WHERE status = 'pending'` blocks on the row lock, re-checks the WHERE, and updates 0 rows.
 */
class SqlStorage implements StorageAdapter {
  private get db() { return getDb(); }
  findUserByUsername(u: string) { return this.db.then((d) => d.get<UserRecord>("SELECT * FROM users WHERE username = ?", u)); }
  findUserById(id: number) { return this.db.then((d) => d.get<UserRecord>("SELECT * FROM users WHERE id = ?", id)); }
  async countUsers() { return Number((await (await this.db).get<{ n: number }>("SELECT COUNT(*) AS n FROM users"))!.n); }
  async createUser(u: { username: string; display_name: string; role: Role; password_hash: string; can_force?: boolean }) {
    const d = await this.db;
    const id = await d.insert("INSERT INTO users (username, display_name, role, password_hash, can_force, created_at) VALUES (?,?,?,?,?,?)", u.username, u.display_name, u.role, u.password_hash, (u.can_force ?? u.role === "admin") ? 1 : 0, now());
    return (await d.get<UserRecord>("SELECT * FROM users WHERE id = ?", id))!;
  }
  async listUsers() { return (await this.db).all<UserRecord>("SELECT * FROM users ORDER BY id"); }
  async setUserCanForce(id: number, canForce: boolean) { return (await (await this.db).run("UPDATE users SET can_force = ? WHERE id = ?", canForce ? 1 : 0, id)).changes === 1; }
  async setUserCanMic(id: number, canMic: boolean) { return (await (await this.db).run("UPDATE users SET can_mic = ? WHERE id = ?", canMic ? 1 : 0, id)).changes === 1; }
  async updateUserPassword(id: number, hash: string) { await (await this.db).run("UPDATE users SET password_hash = ? WHERE id = ?", hash, id); }

  async listAnnouncements(includeArchived: boolean, f: AnnouncementFilter = {}) {
    const where: string[] = []; const p: SqlValue[] = [];
    if (!includeArchived) where.push("status != 'archived'");
    if (f.status) { where.push("status = ?"); p.push(f.status); }
    if (f.category) { where.push("category = ?"); p.push(f.category); }
    if (f.q) { // LOWER() + ESCAPE so matching is case-insensitive and literal on both databases (PostgreSQL LIKE is case-sensitive, SQLite's only for ASCII)
      const like = `%${f.q.toLowerCase().replace(/[\\%_]/g, "\\$&")}%`;
      where.push("(LOWER(title) LIKE ? ESCAPE '\\' OR LOWER(description) LIKE ? ESCAPE '\\')"); p.push(like, like);
    }
    return (await this.db).all<AnnouncementRow>(`SELECT * FROM announcements ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC`, ...p);
  }
  async getAnnouncement(id: number) { return (await this.db).get<AnnouncementRow>("SELECT * FROM announcements WHERE id = ?", id); }
  async createAnnouncement(a: Omit<AnnouncementRow, "id" | "created_at" | "random_enabled" | "expires_on"> & { expires_on?: string | null }) {
    const d = await this.db;
    const id = await d.insert(`INSERT INTO announcements (title, description, category, filename, mime, size_bytes, duration_sec, status, source, created_by, created_at, expires_on)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, a.title, a.description, a.category, a.filename, a.mime, a.size_bytes, a.duration_sec, a.status, a.source, a.created_by, now(), a.expires_on ?? null);
    return (await this.getAnnouncement(id))!;
  }
  async updateAnnouncement(id: number, patch: Partial<Pick<AnnouncementRow, "title" | "description" | "category" | "status" | "expires_on">>) {
    const keys = Object.keys(patch) as (keyof typeof patch)[];
    if (!keys.length) return;
    await (await this.db).run(`UPDATE announcements SET ${setClause(keys)} WHERE id = ?`, ...keys.map((k) => patch[k] as SqlValue), id);
  }
  async deleteAnnouncement(id: number) { await (await this.db).run("DELETE FROM announcements WHERE id = ?", id); }

  async listQueue(limit: number) { return (await this.db).all<QueueRow>("SELECT * FROM queue ORDER BY id DESC LIMIT ?", limit); }
  async getQueueItem(id: number) { return (await this.db).get<QueueRow>("SELECT * FROM queue WHERE id = ?", id); }
  private async insertQueue(d: Db, q: NewQueue) {
    const id = await d.insert(`INSERT INTO queue (announcement_id, title, destination, priority, requested_by, created_at, status, duration_sec, mode)
      VALUES (?,?,?,?,?,?,?,?,?)`, q.announcement_id, q.title, q.destination, q.priority, q.requested_by, now(), q.status, q.duration_sec, q.mode);
    return (await d.get<QueueRow>("SELECT * FROM queue WHERE id = ?", id))!;
  }
  async createQueueItem(q: NewQueue) { return this.insertQueue(await this.db, q); }
  async updateQueueItem(id: number, patch: QueuePatch) {
    const keys = Object.keys(patch) as (keyof QueuePatch)[];
    if (!keys.length) return;
    await (await this.db).run(`UPDATE queue SET ${setClause(keys)} WHERE id = ?`, ...keys.map((k) => patch[k] as SqlValue), id);
  }
  async transitionQueueItem(id: number, from: QueueStatus, patch: QueuePatch) {
    const keys = Object.keys(patch) as (keyof QueuePatch)[];
    const r = await (await this.db).run(`UPDATE queue SET ${setClause(keys)} WHERE id = ? AND status = ?`, ...keys.map((k) => patch[k] as SqlValue), id, from);
    return r.changes === 1;
  }
  async queueByStatus(status: QueueStatus) { return (await this.db).all<QueueRow>("SELECT * FROM queue WHERE status = ? ORDER BY id", status); }
  async nextPending() {
    return (await this.db).get<QueueRow>("SELECT * FROM queue WHERE status = 'pending' ORDER BY CASE priority WHEN 'priority' THEN 0 ELSE 1 END, id LIMIT 1");
  }

  async listSchedule() { return (await this.db).all<ScheduleRow>("SELECT * FROM schedule ORDER BY run_at DESC LIMIT 100"); }
  async getSchedule(id: number) { return (await this.db).get<ScheduleRow>("SELECT * FROM schedule WHERE id = ?", id); }
  async createSchedule(s: Omit<ScheduleRow, "id" | "created_at" | "status">) {
    const d = await this.db;
    const id = await d.insert("INSERT INTO schedule (announcement_id, title, destination, priority, run_at, created_by, created_by_user_id, created_at, status) VALUES (?,?,?,?,?,?,?,?,'scheduled')",
      s.announcement_id, s.title, s.destination, s.priority, s.run_at, s.created_by, s.created_by_user_id ?? null, now());
    return (await this.getSchedule(id))!;
  }
  async updateSchedule(id: number, status: ScheduleRow["status"]) { await (await this.db).run("UPDATE schedule SET status = ? WHERE id = ?", status, id); }
  async queueFromSchedule(scheduleId: number, q: NewQueue) {
    return (await this.db).tx(async (t) => {
      const r = await t.run("UPDATE schedule SET status = 'queued' WHERE id = ? AND status = 'scheduled'", scheduleId);
      if (r.changes !== 1) return undefined;
      return this.insertQueue(t, q);
    });
  }
  async closeSchedule(id: number, status: "skipped" | "cancelled") {
    return (await (await this.db).run("UPDATE schedule SET status = ? WHERE id = ? AND status = 'scheduled'", status, id)).changes === 1;
  }
  async acquireLease(name: string, holder: string, ttlMs: number, nowMs: number) {
    // One atomic statement: take it if free, expired, or already ours. (Identical on SQLite and PostgreSQL.)
    const r = await (await this.db).run(`INSERT INTO worker_lease (name, holder, expires_at, beat_at) VALUES (?,?,?,?)
      ON CONFLICT(name) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at, beat_at = excluded.beat_at
      WHERE worker_lease.holder = excluded.holder OR worker_lease.expires_at < ?`, name, holder, nowMs + ttlMs, nowMs, nowMs);
    return r.changes === 1;
  }
  async releaseLease(name: string, holder: string) { await (await this.db).run("DELETE FROM worker_lease WHERE name = ? AND holder = ?", name, holder); }
  async leaseInfo(name: string) { return (await this.db).get<{ holder: string; beat_at: number; expires_at: number }>("SELECT holder, beat_at, expires_at FROM worker_lease WHERE name = ?", name); }
  async dueSchedule(nowIso: string) { return (await this.db).all<ScheduleRow>("SELECT * FROM schedule WHERE status = 'scheduled' AND run_at <= ? ORDER BY run_at", nowIso); }

  async addLog(l: { operator: string; action: string; title?: string | null; destination?: Destination | null; priority?: Priority | null; status: string; detail?: string | null }) {
    await (await this.db).run("INSERT INTO activity_log (ts, operator, action, announcement_title, destination, priority, status, detail) VALUES (?,?,?,?,?,?,?,?)",
      now(), l.operator, l.action, l.title ?? null, l.destination ?? null, l.priority ?? null, l.status, l.detail ?? null);
  }
  async listLogs(f: LogFilter) {
    const where: string[] = []; const p: SqlValue[] = [];
    if (f.from) { where.push("ts >= ?"); p.push(f.from); }
    if (f.to) { where.push("ts < ?"); p.push(f.to); }
    if (f.operator) { where.push("operator = ?"); p.push(f.operator); }
    if (f.action) { where.push("action = ?"); p.push(f.action); }
    if (f.status) { where.push("status = ?"); p.push(f.status); }
    return (await this.db).all<LogRow>(`SELECT * FROM activity_log ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT ?`, ...p, Math.min(f.limit ?? 200, 500));
  }
  async listLogsForExport(f: LogFilter, max: number) {
    const where: string[] = []; const p: SqlValue[] = [];
    if (f.from) { where.push("ts >= ?"); p.push(f.from); }
    if (f.to) { where.push("ts < ?"); p.push(f.to); }
    if (f.operator) { where.push("operator = ?"); p.push(f.operator); }
    if (f.action) { where.push("action = ?"); p.push(f.action); }
    if (f.status) { where.push("status = ?"); p.push(f.status); }
    // Newest rows first when cutting at `max` (so a truncated export keeps the recent history), returned oldest first.
    const rows = await (await this.db).all<LogRow>(`SELECT * FROM activity_log ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT ?`, ...p, max);
    return rows.reverse();
  }
  async listPresets() { return (await this.db).all<DestinationPreset>("SELECT * FROM destination_presets ORDER BY name"); }
  async getPreset(id: number) { return (await this.db).get<DestinationPreset>("SELECT * FROM destination_presets WHERE id = ?", id); }
  async createPreset(name: string, destination: Destination, by: string) {
    const d = await this.db;
    if (await d.get("SELECT id FROM destination_presets WHERE name = ?", name)) throw new PresetConflictError(name);
    try { const id = await d.insert("INSERT INTO destination_presets (name, destination, created_by, created_at) VALUES (?,?,?,?)", name, destination, by, now()); return (await this.getPreset(id))!; }
    catch (e) { if (isUniqueViolation(e)) throw new PresetConflictError(name); throw e; }
  }
  async updatePreset(id: number, name: string, destination: Destination) {
    const d = await this.db;
    if (await d.get("SELECT id FROM destination_presets WHERE name = ? AND id <> ?", name, id)) throw new PresetConflictError(name);
    try { const r = await d.run("UPDATE destination_presets SET name = ?, destination = ? WHERE id = ?", name, destination, id); return r.changes === 1 ? this.getPreset(id) : undefined; }
    catch (e) { if (isUniqueViolation(e)) throw new PresetConflictError(name); throw e; }
  }
  async deletePreset(id: number) { return (await (await this.db).run("DELETE FROM destination_presets WHERE id = ?", id)).changes === 1; }
  async listPronunciations() { return (await this.db).all<PronunciationEntry>("SELECT * FROM pronunciations ORDER BY word"); }
  async upsertPronunciation(word: string, spoken: string, by: string) {
    const d = await this.db;
    await d.run(`INSERT INTO pronunciations (word, spoken, created_by, created_at) VALUES (?,?,?,?)
      ON CONFLICT(word) DO UPDATE SET spoken = excluded.spoken, created_by = excluded.created_by`, word, spoken, by, now());
    return (await d.get<PronunciationEntry>("SELECT * FROM pronunciations WHERE word = ?", word))!;
  }
  async deletePronunciation(id: number) {
    const d = await this.db;
    const e = await d.get<PronunciationEntry>("SELECT * FROM pronunciations WHERE id = ?", id);
    if (!e) return undefined;
    await d.run("DELETE FROM pronunciations WHERE id = ?", id);
    return e;
  }
  async listQuietDates() { return (await this.db).all<QuietDate>("SELECT * FROM random_quiet_dates ORDER BY date"); }
  async addQuietDate(date: string, note: string, by: string) {
    await (await this.db).run(`INSERT INTO random_quiet_dates (date, note, created_by, created_at) VALUES (?,?,?,?)
      ON CONFLICT(date) DO UPDATE SET note = excluded.note, created_by = excluded.created_by`, date, note, by, now());
  }
  async removeQuietDate(date: string) { return (await (await this.db).run("DELETE FROM random_quiet_dates WHERE date = ?", date)).changes === 1; }
  async isQuietDate(date: string) { return !!(await (await this.db).get("SELECT date FROM random_quiet_dates WHERE date = ?", date)); }
  async listEventDays() {
    const rows = await (await this.db).all<{ date: string; id: number; title: string }>(
      "SELECT e.date AS date, a.id AS id, a.title AS title FROM random_event_days e JOIN announcements a ON a.id = e.announcement_id ORDER BY e.date, a.title, a.id");
    const out: EventDay[] = [];
    for (const r of rows) { const last = out[out.length - 1]; const clip = { id: Number(r.id), title: r.title }; if (last && last.date === r.date) last.clips.push(clip); else out.push({ date: r.date, clips: [clip] }); }
    return out;
  }
  async setEventDay(date: string, ids: number[], by: string) {
    await (await this.db).tx(async (t) => {
      await t.run("DELETE FROM random_event_days WHERE date = ?", date);
      for (const id of new Set(ids)) await t.run("INSERT INTO random_event_days (date, announcement_id, created_by, created_at) VALUES (?,?,?,?)", date, id, by, now());
    });
  }
  async removeEventDay(date: string) { return (await (await this.db).run("DELETE FROM random_event_days WHERE date = ?", date)).changes > 0; }
  async eventDayClipIds(date: string) {
    const rows = await (await this.db).all<{ announcement_id: number }>("SELECT announcement_id FROM random_event_days WHERE date = ?", date);
    return rows.length ? rows.map((r) => Number(r.announcement_id)) : null;
  }

  async logFacets() {
    const d = await this.db;
    const col = async (c: string) => (await d.all<Record<string, string>>(`SELECT DISTINCT ${c} AS v FROM activity_log ORDER BY v`)).map((r) => r.v);
    return { operators: await col("operator"), actions: await col("action"), statuses: await col("status") };
  }

  async rateHit(bucket: string, max: number, windowMs: number, nowMs: number) {
    return (await this.db).tx(async (t) => {
      // Postgres: one transaction-scoped lock per bucket so two processes cannot both read "9 of 10" and both insert.
      // SQLite: BEGIN IMMEDIATE already serializes writers across processes.
      if (t.dialect === "postgres") await t.get("SELECT pg_advisory_xact_lock(hashtext(?))", `rate:${bucket}`);
      await t.run("DELETE FROM rate_hits WHERE bucket = ? AND ts <= ?", bucket, nowMs - windowMs);
      const n = Number((await t.get<{ n: number }>("SELECT COUNT(*) AS n FROM rate_hits WHERE bucket = ?", bucket))!.n);
      if (n >= max) return false;
      await t.run("INSERT INTO rate_hits (bucket, ts) VALUES (?, ?)", bucket, nowMs);
      return true;
    });
  }
  async pruneRateHits(olderThanMs: number) { await (await this.db).run("DELETE FROM rate_hits WHERE ts <= ?", olderThanMs); }

  async loginLock(subject: string, nowMs: number) {
    const r = await (await this.db).get<{ failures: number; locked_until: number }>("SELECT failures, locked_until FROM login_failures WHERE subject = ?", subject);
    return r && r.locked_until > nowMs ? { failures: Number(r.failures), locked_until: Number(r.locked_until) } : { failures: Number(r?.failures ?? 0), locked_until: 0 };
  }
  async recordLoginFailure(subject: string, nowMs: number, pol: LockoutPolicy) {
    return (await this.db).tx(async (t) => {
      if (t.dialect === "postgres") await t.get("SELECT pg_advisory_xact_lock(hashtext(?))", `login:${subject}`);
      const cur = await t.get<{ failures: number; last_at: number }>("SELECT failures, last_at FROM login_failures WHERE subject = ?", subject);
      // Old failures are forgiven after a quiet period, so one typo a month does not accumulate.
      const failures = (cur && nowMs - Number(cur.last_at) < pol.resetAfterMs ? Number(cur.failures) : 0) + 1;
      // Exponential backoff after `threshold` consecutive failures: base, 2x base, 4x base ... capped at maxMs.
      const over = failures - pol.threshold;
      const locked_until = over >= 0 ? nowMs + Math.min(pol.baseMs * 2 ** over, pol.maxMs) : 0;
      await t.run(`INSERT INTO login_failures (subject, failures, locked_until, last_at) VALUES (?,?,?,?)
        ON CONFLICT(subject) DO UPDATE SET failures = excluded.failures, locked_until = excluded.locked_until, last_at = excluded.last_at`, subject, failures, locked_until, nowMs);
      return { failures, locked_until };
    });
  }
  async clearLoginFailures(subject: string) {
    const d = await this.db;
    await d.run("DELETE FROM login_failures WHERE subject = ?", subject);
    await d.run("DELETE FROM rate_hits WHERE bucket = ?", `login-attempt:${subject}`); // the per-account attempt slots
  }
  /** Anyone can create login_failures rows by guessing made-up usernames, so forgotten ones are removed. */
  async pruneSecurityRows(nowMs: number) {
    const d = await this.db;
    await d.run("DELETE FROM login_failures WHERE last_at < ? AND locked_until < ?", nowMs - 24 * 3600_000, nowMs);
    await d.run("DELETE FROM revoked_sessions WHERE expires_at < ?", nowMs);
  }
  async revokeSession(jti: string, expiresAtMs: number) { await (await this.db).run("INSERT INTO revoked_sessions (jti, expires_at) VALUES (?, ?) ON CONFLICT (jti) DO NOTHING", jti, expiresAtMs); }
  async isSessionRevoked(jti: string) { return !!(await (await this.db).get("SELECT jti FROM revoked_sessions WHERE jti = ?", jti)); }

  // ---- website contract (E) ----
  async createSongRequest(r: { song: string; artist: string; requester_name: string; message: string; contact: string }) {
    const d = await this.db;
    const id = await d.insert("INSERT INTO song_requests (song, artist, requester_name, message, contact, status, created_at) VALUES (?,?,?,?,?, 'pending', ?)", r.song, r.artist, r.requester_name, r.message, r.contact, now());
    return (await d.get<SongRequestRow>("SELECT * FROM song_requests WHERE id = ?", id))!;
  }
  async countSongRequests(status: RequestStatus) { return Number((await (await this.db).get<{ n: number }>("SELECT COUNT(*) AS n FROM song_requests WHERE status = ?", status))!.n); }
  async listSongRequests(status: RequestStatus | undefined, limit: number) {
    const d = await this.db;
    return status ? d.all<SongRequestRow>("SELECT * FROM song_requests WHERE status = ? ORDER BY id DESC LIMIT ?", status, limit)
                  : d.all<SongRequestRow>("SELECT * FROM song_requests ORDER BY id DESC LIMIT ?", limit);
  }
  async eraseSongRequestPersonalData(id: number) { return (await (await this.db).run("UPDATE song_requests SET contact = '', requester_name = '' WHERE id = ? AND (contact <> '' OR requester_name <> '')", id)).changes > 0; }
  async purgeSongRequestPersonalData(olderThanIso: string) { return (await (await this.db).run("UPDATE song_requests SET contact = '', requester_name = '' WHERE created_at < ? AND (contact <> '' OR requester_name <> '')", olderThanIso)).changes; }
  async getSongRequest(id: number) { return (await this.db).get<SongRequestRow>("SELECT * FROM song_requests WHERE id = ?", id); }
  async moderateSongRequest(id: number, from: RequestStatus, to: RequestStatus, by: string, note: string | null) {
    const r = await (await this.db).run("UPDATE song_requests SET status = ?, moderated_by = ?, moderated_at = ?, note = ? WHERE id = ? AND status = ?", to, by, now(), note, id, from);
    return r.changes > 0;
  }
  async listContent(kind: ContentKind, publishedOnly: boolean) {
    // `kind` is checked against CONTENT_KINDS by assertKind before it reaches SQL.
    return (await this.db).all<ContentRow>(`SELECT * FROM ${assertKind(kind)} ${publishedOnly ? "WHERE status = 'published'" : ""} ORDER BY slug`);
  }
  async getContent(kind: ContentKind, id: number) { return (await this.db).get<ContentRow>(`SELECT * FROM ${assertKind(kind)} WHERE id = ?`, id); }
  async createContent(kind: ContentKind, v: Record<string, string>) {
    const d = await this.db; assertKind(kind);
    const cols = ["slug", ...CONTENT_FIELDS[kind].map((f) => f.name), "status", "updated_at"];
    const vals = [v.slug, ...CONTENT_FIELDS[kind].map((f) => v[f.name] ?? ""), v.status ?? "published", now()];
    if (await d.get(`SELECT id FROM ${kind} WHERE slug = ?`, v.slug)) throw new ContentConflictError(v.slug);
    try {
      const id = await d.insert(`INSERT INTO ${kind} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(",")})`, ...vals);
      return (await this.getContent(kind, id))!;
    } catch (e) { if (isUniqueViolation(e)) throw new ContentConflictError(v.slug); throw e; }
  }
  async updateContent(kind: ContentKind, id: number, v: Record<string, string>) {
    const d = await this.db; assertKind(kind);
    const keys = Object.keys(v); // already restricted to slug/status/CONTENT_FIELDS by the route
    if (v.slug && (await d.get<{ id: number }>(`SELECT id FROM ${kind} WHERE slug = ? AND id <> ?`, v.slug, id))) throw new ContentConflictError(v.slug);
    try {
      const r = await d.run(`UPDATE ${kind} SET ${setClause([...keys, "updated_at"])} WHERE id = ?`, ...keys.map((k) => v[k]), now(), id);
      return r.changes > 0 ? this.getContent(kind, id) : undefined;
    } catch (e) { if (isUniqueViolation(e)) throw new ContentConflictError(v.slug); throw e; }
  }
  async deleteContent(kind: ContentKind, id: number) { return (await (await this.db).run(`DELETE FROM ${assertKind(kind)} WHERE id = ?`, id)).changes > 0; }

  // ---- emergency output ----
  private static mapEmergencyEvent(r: Record<string, unknown>): EmergencyEvent {
    return { id: Number(r.id), announcement_id: r.announcement_id == null ? null : Number(r.announcement_id), title: String(r.title), started_by: String(r.started_by), started_at: String(r.started_at),
      mode: r.mode as "simulated" | "live", state: r.state as EmergencyState, ended_at: (r.ended_at as string | null) ?? null, ended_by: (r.ended_by as string | null) ?? null, result: (r.result as string | null) ?? null };
  }
  async getEmergencySettings(): Promise<EmergencySettings> {
    const r = (await (await this.db).get<Record<string, unknown>>("SELECT s.*, a.title AS clip_title FROM emergency_settings s LEFT JOIN announcements a ON a.id = s.announcement_id WHERE s.id = 1"))!;
    return { enabled: Number(r.enabled) === 1, announcement_id: r.announcement_id == null ? null : Number(r.announcement_id), announcement_title: (r.clip_title as string | null) ?? null, updated_by: String(r.updated_by), updated_at: String(r.updated_at) };
  }
  async updateEmergencySettings(enabled: boolean, announcementId: number | null, by: string) {
    await (await this.db).run("UPDATE emergency_settings SET enabled = ?, announcement_id = ?, updated_by = ?, updated_at = ? WHERE id = 1", enabled ? 1 : 0, announcementId, by, now());
  }
  async activeEmergencyEvent() {
    const r = await (await this.db).get<Record<string, unknown>>("SELECT * FROM emergency_events WHERE state = 'active' ORDER BY id DESC LIMIT 1");
    return r ? SqlStorage.mapEmergencyEvent(r) : undefined;
  }
  async recentEmergencyEvents(limit: number) {
    return (await (await this.db).all<Record<string, unknown>>("SELECT * FROM emergency_events ORDER BY id DESC LIMIT ?", limit)).map(SqlStorage.mapEmergencyEvent);
  }
  async startEmergencyEvent(e: { announcement_id: number; title: string; started_by: string; mode: "simulated" | "live" }) {
    const d = await this.db;
    // One statement, so two operators pressing at once cannot create two active events.
    const r = await d.run(`INSERT INTO emergency_events (announcement_id, title, started_by, started_at, mode, state)
      SELECT ?, ?, ?, ?, ?, 'active' WHERE NOT EXISTS (SELECT 1 FROM emergency_events WHERE state = 'active')`, e.announcement_id, e.title, e.started_by, now(), e.mode);
    return r.changes === 1 ? this.activeEmergencyEvent() : undefined;
  }
  async endEmergencyEvent(id: number, state: Exclude<EmergencyState, "active">, by: string | null, result: string) {
    return (await (await this.db).run("UPDATE emergency_events SET state = ?, ended_at = ?, ended_by = ?, result = ? WHERE id = ? AND state = 'active'", state, now(), by, result, id)).changes === 1;
  }

  // ---- random announcements ----
  private static mapRandom(r: Record<string, unknown>): RandomSettings {
    return { enabled: Number(r.enabled) === 1, paused: Number(r.paused) === 1, timezone: String(r.timezone), allowed_from: String(r.allowed_from), allowed_to: String(r.allowed_to),
      min_gap_minutes: Number(r.min_gap_minutes), max_gap_minutes: Number(r.max_gap_minutes), allow_during_live_dj: Number(r.allow_during_live_dj) === 1,
      next_due_at: Number(r.next_due_at), last_trigger_at: Number(r.last_trigger_at), last_announcement_id: r.last_announcement_id == null ? null : Number(r.last_announcement_id),
      last_skip_reason: (r.last_skip_reason as string | null) ?? null, updated_by: String(r.updated_by), updated_at: String(r.updated_at) };
  }
  async getRandomSettings() { return SqlStorage.mapRandom((await (await this.db).get<Record<string, unknown>>("SELECT * FROM random_settings WHERE id = 1"))!); }
  async updateRandomSettings(patch: Partial<Omit<RandomSettings, "updated_at">>, by: string) {
    // Column names come from this fixed list, never from a request.
    const COLS = ["enabled", "paused", "timezone", "allowed_from", "allowed_to", "min_gap_minutes", "max_gap_minutes", "allow_during_live_dj", "next_due_at", "last_trigger_at", "last_announcement_id", "last_skip_reason", "updated_by"] as const;
    const row: Record<string, SqlValue> = {};
    for (const k of COLS) { const v = (patch as Record<string, unknown>)[k]; if (v !== undefined) row[k] = typeof v === "boolean" ? (v ? 1 : 0) : (v as SqlValue); }
    row.updated_by = by;
    const keys = [...Object.keys(row), "updated_at"];
    await (await this.db).run(`UPDATE random_settings SET ${setClause(keys)} WHERE id = 1`, ...Object.keys(row).map((k) => row[k]), now());
  }
  async setRandomSkipReason(reason: string | null) { await (await this.db).run("UPDATE random_settings SET last_skip_reason = ? WHERE id = 1", reason); }
  async listRandomCategories() {
    const rows = await (await this.db).all<{ category: string; enabled: number; destination: Destination }>("SELECT * FROM random_categories");
    const by = new Map(rows.map((r) => [r.category, r]));
    return CATEGORIES.map((c) => ({ category: c, enabled: Number(by.get(c)?.enabled ?? 0) === 1, destination: (by.get(c)?.destination ?? "WEB_ONLY") as Destination }));
  }
  async setRandomCategory(category: string, enabled: boolean, destination: Destination) {
    await (await this.db).run(`INSERT INTO random_categories (category, enabled, destination) VALUES (?,?,?)
      ON CONFLICT(category) DO UPDATE SET enabled = excluded.enabled, destination = excluded.destination`, category, enabled ? 1 : 0, destination);
  }
  async setAnnouncementRandom(id: number, enabled: boolean) { return (await (await this.db).run("UPDATE announcements SET random_enabled = ? WHERE id = ?", enabled ? 1 : 0, id)).changes === 1; }
  async randomCandidates() {
    const d = await this.db;
    const rules = new Map((await this.listRandomCategories()).filter((r) => r.enabled).map((r) => [r.category, r.destination]));
    // The emergency clip is never chosen by random announcements, even if someone ticked it before it was chosen.
    const clips = await d.all<AnnouncementRow>("SELECT * FROM announcements WHERE status = 'active' AND random_enabled = 1 AND id NOT IN (SELECT announcement_id FROM emergency_settings WHERE announcement_id IS NOT NULL) ORDER BY id");
    return clips.filter((a) => rules.has(a.category)).map((a) => ({ announcement: a, destination: rules.get(a.category)! }));
  }
  async queueFromRandom(expectedNextDue: number, claim: { nextDue: number; nowMs: number; announcementId: number }, item: NewQueue, audit: (q: QueueRow) => { action: string; detail: string }) {
    return (await this.db).tx(async (t) => {
      const r = await t.run(`UPDATE random_settings SET next_due_at = ?, last_trigger_at = ?, last_announcement_id = ?, last_skip_reason = NULL
        WHERE id = 1 AND enabled = 1 AND paused = 0 AND next_due_at = ?`, claim.nextDue, claim.nowMs, claim.announcementId, expectedNextDue);
      if (r.changes !== 1) return undefined;
      const q = await this.insertQueue(t, item);
      const a = audit(q);
      await t.run("INSERT INTO activity_log (ts, operator, action, announcement_title, destination, priority, status, detail) VALUES (?,?,?,?,?,?,?,?)",
        now(), "Random", a.action, q.title, q.destination, q.priority, "queued", a.detail);
      return q;
    });
  }

  saveAudio(buf: Buffer, ext: string) {
    const name = `${crypto.randomUUID()}.${ext}`;
    fs.mkdirSync(config.audioDir, { recursive: true });
    fs.writeFileSync(path.join(config.audioDir, name), buf);
    return name;
  }
  audioPath(filename: string) { return SAFE_FILE.test(filename) ? path.join(config.audioDir, filename) : null; }
  deleteAudio(filename: string) { const p = this.audioPath(filename); if (p) fs.rmSync(p, { force: true }); }
  saveTemp(buf: Buffer, ext: string) {
    fs.mkdirSync(config.tmpDir, { recursive: true });
    const id = crypto.randomUUID();
    fs.writeFileSync(path.join(config.tmpDir, `${id}.${ext}`), buf);
    return id;
  }
  tempPath(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) return null;
    const p = path.join(config.tmpDir, `${id}.wav`);
    return fs.existsSync(p) ? p : null;
  }
  removeTemp(id: string) { const p = this.tempPath(id); if (p) fs.rmSync(p, { force: true }); }
}

export const storage: StorageAdapter = new SqlStorage();
