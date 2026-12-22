import { config } from "../config";
import { HttpError } from "../http";
import { can } from "../permissions";
import { isExpired } from "../dates";
import { storage } from "./storage";
import type { AnnouncementRow, Destination, Priority, QueueRow, SessionUser } from "../types";

/** Pluggable playout backend: "simulated" (default) or "liquidsoap". */
export interface AnnouncementBackend {
  name: string;
  simulated: boolean;
  /** Called when an item reaches the front of the queue. */
  dispatch(item: QueueRow, announcement: AnnouncementRow | undefined): Promise<{ accepted: boolean; message: string }>;
  /** Real playback progress from the engine. Absent: timer-based (simulator). */
  poll?(item: QueueRow): Promise<Progress>;
  /** Cheap, cached reachability check for the header banner. Absent for the simulator. */
  probe?(): Promise<{ reachable: boolean; message: string | null }>;
  /** Why this backend is in effect when it is not what ANNOUNCEMENT_BACKEND asked for. */
  note?: string;
  /** Separate emergency path to the PA (liquidsoap/cr-emergency.liq). Absent on the simulator. Never goes through the queue. */
  emergency?: EmergencyControl;
}
export interface EmergencyControl {
  /** False when the separate token is missing (or equals the control token): the app then cannot start an emergency broadcast. */
  configured(): boolean;
  start(eventId: number, filename: string): Promise<{ ok: boolean; message: string }>;
  stop(): Promise<{ ok: boolean; message: string }>;
  /** "idle" | "active" | "unreachable" (with the reason). Never guesses: unreachable is not idle. */
  status(): Promise<{ state: "idle" | "active" | "unreachable"; message: string }>;
}
/** "done" only when the engine confirmed playback finished; "lost" when it can no longer be confirmed. */
export type Progress = { state: "waiting" } | { state: "done" } | { state: "lost"; message: string };

/** How long the control service may be unreachable before a playing item is declared lost. */
export const UNREACHABLE_GRACE_MS = 15_000;

const simulated: AnnouncementBackend = {
  name: "simulated", simulated: true,
  async dispatch() { return { accepted: true, message: "Simulated playback started. Nothing is being broadcast." }; },
};
// Talks to liquidsoap/cr-routing.liq. See docs/LIQUIDSOAP.md.
let unreachableSince: number | null = null;
async function control(method: "GET" | "POST", route: string, params: Record<string, string>, emergency = false) {
  const { url } = config.liquidsoap;
  const token = emergency ? config.liquidsoap.emergencyToken : config.liquidsoap.token;
  if (!url || !token) throw new Error(emergency ? "LIQUIDSOAP_CONTROL_URL / LIQUIDSOAP_EMERGENCY_TOKEN not set" : "LIQUIDSOAP_CONTROL_URL / LIQUIDSOAP_CONTROL_TOKEN not set");
  let res: Response;
  try {
    res = await fetch(`${url}${route}?${new URLSearchParams(params)}`, {
      // Liquidsoap 2.4.5 closes the socket after each reply. Never reuse one: a POST written onto a closed socket fails with ECONNRESET and is not retried.
      method, headers: { [emergency ? "x-cr-emergency-token" : "x-cr-token"]: token, connection: "close" }, cache: "no-store", signal: AbortSignal.timeout(3000),
    });
  } catch (e) {
    unreachableSince ??= Date.now();
    const why = (e as Error).name === "TimeoutError" ? "timed out" : ((e as { cause?: { code?: string } }).cause?.code ?? (e as Error).message);
    throw new Error(`control service unreachable (${why})`);
  }
  unreachableSince = null;
  const text = (await res.text()).trim();
  if (!res.ok) throw new Error(res.status === 503 && emergency ? "the emergency path is switched off in Liquidsoap (CR_EMERGENCY_ENABLED is not 1, or its token is missing, too short or equal to the control token)"
    : res.status === 401 && emergency ? "Liquidsoap rejected the emergency token (HTTP 401): check LIQUIDSOAP_EMERGENCY_TOKEN against CR_EMERGENCY_TOKEN"
    : res.status === 401 ? "control service rejected the token (HTTP 401): check LIQUIDSOAP_CONTROL_TOKEN"
    : res.status === 429 ? "control service is locked after too many failed attempts (HTTP 429): it unlocks by itself after about 30 s; if it keeps happening check LIQUIDSOAP_CONTROL_TOKEN or who else is calling the port"
    : `HTTP ${res.status}: ${text}`);
  return text;
}
const emergencyControl: EmergencyControl = {
  configured: () => config.liquidsoap.emergencyToken.length >= 16 && config.liquidsoap.emergencyToken !== config.liquidsoap.token,
  async start(eventId, filename) {
    try { const t = await control("POST", "/emergency/start", { event: String(eventId), file: filename }, true); return { ok: true, message: `Liquidsoap: ${t}` }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  },
  async stop() {
    try { await control("POST", "/emergency/stop", {}, true); return { ok: true, message: "Liquidsoap: stopped" }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  },
  async status() {
    try { const t = await control("GET", "/emergency/status", {}, true); return t.startsWith("idle") ? { state: "idle", message: t } : { state: "active", message: t }; }
    catch (e) { return { state: "unreachable", message: (e as Error).message }; }
  },
};
let probeCache: { at: number; value: { reachable: boolean; message: string | null } } | null = null;
const liquidsoap: AnnouncementBackend = {
  name: "liquidsoap", simulated: false, emergency: emergencyControl,
  async dispatch(item, a) {
    if (!a || !storage.audioPath(a.filename)) return { accepted: false, message: "Audio file missing. Nothing was sent." };
    try {
      await control("POST", "/announce", { item: wireId(item), file: a.filename, dest: item.destination, priority: item.priority === "priority" ? "forced" : "normal",
        // Music ducking while a normal item plays (src/lib/duck.ts); the engine ignores values outside its ranges and keeps its own defaults.
        duck: String(config.duck.levelPercent), down: String(config.duck.fadeDownSec), up: String(config.duck.fadeUpSec) });
      return { accepted: true, message: "Sent to Liquidsoap, awaiting playback confirmation." };
    } catch (e) {
      return { accepted: false, message: `Not broadcast. Liquidsoap did not accept the item: ${(e as Error).message}` };
    }
  },
  async poll(item) {
    try {
      const [web, pa] = (await control("GET", "/status", { item: wireId(item) })).split(" ");
      const wanted = item.destination === "BOTH" ? [web, pa] : item.destination === "WEB_ONLY" ? [web] : [pa];
      if (wanted.includes("unknown")) return { state: "lost", message: "Liquidsoap has no record of this item (it probably restarted). It may or may not have played." };
      return wanted.every((s) => s === "completed") ? { state: "done" } : { state: "waiting" };
    } catch (e) {
      if (unreachableSince !== null && Date.now() - unreachableSince >= UNREACHABLE_GRACE_MS)
        return { state: "lost", message: `Lost contact with Liquidsoap: ${(e as Error).message}. It may or may not have played.` };
      return { state: "waiting" };
    }
  },
  async probe() {
    if (probeCache && Date.now() - probeCache.at < 10_000) return probeCache.value;
    let value: { reachable: boolean; message: string | null };
    try { await control("GET", "/status", { item: "0" }); value = { reachable: true, message: null }; }
    catch (e) { value = { reachable: false, message: (e as Error).message }; }
    probeCache = { at: Date.now(), value };
    return value;
  },
};
// Numeric and unique across database resets while Liquidsoap keeps running.
const wireId = (item: QueueRow) => `${Date.parse(item.created_at)}${item.id}`;

// Live mode needs the full control configuration. A half-configured backend counts as "no backend", so the UI says SIMULATED rather than claiming a broadcast path that cannot work.
export function chooseBackend(wanted: string, url: string, token: string): AnnouncementBackend {
  if (wanted !== "liquidsoap") return simulated;
  if (url && token) return liquidsoap;
  return { ...simulated, note: "ANNOUNCEMENT_BACKEND=liquidsoap but LIQUIDSOAP_CONTROL_URL / LIQUIDSOAP_CONTROL_TOKEN are not both set. Running simulated." };
}
export const backend: AnnouncementBackend = chooseBackend(config.announcementBackend, config.liquidsoap.url, config.liquidsoap.token);

export async function triggerAnnouncement(p: { announcementId: number; destination: Destination; priority: Priority; user: SessionUser; requestedBy?: string; presetName?: string }) {
  const a = await storage.getAnnouncement(p.announcementId);
  if (!a) throw new HttpError(404, "Announcement not found");
  if (a.status !== "active") throw new HttpError(409, "Only active announcements can be triggered");
  // Expired clips are refused for manual triggers (the refusal is audited). The date is read in the station time zone.
  const tz = (await storage.getRandomSettings()).timezone;
  if (isExpired(a.expires_on, Date.now(), tz)) {
    await storage.addLog({ operator: p.requestedBy ?? p.user.displayName, action: "trigger", title: a.title, destination: p.destination, priority: p.priority, status: "denied",
      detail: `Clip #${a.id} expired after ${a.expires_on} (${tz}); not queued` });
    throw new HttpError(409, `This announcement expired after ${a.expires_on} and cannot be played. Edit its expiry date in the audio library to use it again.`);
  }
  const item = await storage.createQueueItem({
    announcement_id: a.id, title: a.title, destination: p.destination, priority: p.priority,
    requested_by: p.requestedBy ?? p.user.displayName, status: "pending", duration_sec: a.duration_sec ?? 8,
    mode: backend.simulated ? "simulated" : "live",
  });
  await storage.addLog({ operator: p.requestedBy ?? p.user.displayName, action: "trigger", title: a.title, destination: p.destination, priority: p.priority, status: "queued",
    detail: (backend.simulated ? "Queued (simulated, no broadcast)" : `Queued for backend '${backend.name}'`)
      + (p.presetName ? ` | destination from preset '${p.presetName}'` : "")
      + (p.priority === "priority" ? ` | FORCED announcement, confirmed; permission announcement:force held by ${p.user.username}` : "") });
  return item;
}

export async function cancelQueueItem(id: number, user: SessionUser) {
  const item = await storage.getQueueItem(id);
  if (!item) throw new HttpError(404, "Queue item not found");
  if (item.status !== "pending") throw new HttpError(409, `Only pending items can be cancelled (this one is ${item.status})`);
  // Compare-and-set: if the worker claimed it a moment ago, the cancel loses and the operator is told so.
  const ok = await storage.transitionQueueItem(id, "pending", { status: "cancelled", result: `Cancelled by ${user.displayName} before playback.`, finished_at: new Date().toISOString() });
  if (!ok) throw new HttpError(409, "That item has just started playing and can no longer be cancelled");
  await storage.addLog({ operator: user.displayName, action: "cancel", title: item.title, destination: item.destination, priority: item.priority, status: "cancelled", detail: "Cancelled while pending" });
}

const mode = () => (backend.simulated ? "simulated" : "live") as "simulated" | "live";

async function processSchedule(nowMs: number) {
  const due = await storage.dueSchedule(new Date(nowMs).toISOString());
  const tzNow = due.length ? (await storage.getRandomSettings()).timezone : "UTC";
  for (const s of due) {
    const late = nowMs - Date.parse(s.run_at);
    const a = s.announcement_id ? await storage.getAnnouncement(s.announcement_id) : undefined;
    const skip = async (status: string, detail: string) => {
      // Only the process that wins the compare-and-set writes the audit line, so it is logged exactly once.
      if (!await storage.closeSchedule(s.id, "skipped")) return;
      await storage.addLog({ operator: "Scheduler", action: "scheduled_trigger", title: s.title, destination: s.destination, priority: s.priority, status, detail });
    };
    if (late > config.worker.scheduleMaxLateMs) { await skip("missed", `Due ${new Date(s.run_at).toISOString()} but found ${Math.round(late / 1000)} s late (worker was not running). Not fired, to avoid a stale announcement.`); continue; }
    if (!a || a.status !== "active") { await skip("skipped", "Announcement missing or not active"); continue; }
    if (isExpired(a.expires_on, nowMs, tzNow)) { await skip("expired", `Clip #${a.id} expired after ${a.expires_on} (${tzNow}); not fired`); continue; }
    // A forced entry is re-checked against its creator's CURRENT permission (entries made before migration 008 carry no user id and are not re-checked).
    if (s.priority === "priority" && s.created_by_user_id != null) {
      const u = await storage.findUserById(s.created_by_user_id);
      if (!u || !(Number(u.can_force) === 1 && can(u.role, "announcement:force"))) { await skip("denied", `Forced entry created by ${s.created_by} was not fired: that user no longer holds the forced-announcement permission`); continue; }
    }
    // One transaction: schedule row -> queued AND queue item created. Cannot double-fire or half-fire.
    const item = await storage.queueFromSchedule(s.id, { announcement_id: a.id, title: a.title, destination: s.destination, priority: s.priority,
      requested_by: `${s.created_by} (scheduled)`, status: "pending", duration_sec: a.duration_sec ?? 8, mode: mode() });
    if (item) await storage.addLog({ operator: "Scheduler", action: "scheduled_trigger", title: a.title, destination: s.destination, priority: s.priority, status: "queued", detail: "Schedule entry became due" });
  }
}

async function fail(item: QueueRow, message: string, from: QueueRow["status"] = "playing") {
  if (!await storage.transitionQueueItem(item.id, from, { status: "failed", finished_at: new Date().toISOString(), result: message })) return;
  await storage.addLog({ operator: "System", action: "dispatch", title: item.title, destination: item.destination, priority: item.priority, status: "failed", detail: message });
}

/** Sends a claimed ('playing', not yet acknowledged) item to the engine. Idempotent on the engine side (duplicate ids are ignored). */
async function dispatchClaimed(item: QueueRow) {
  const res = await backend.dispatch(item, item.announcement_id ? await storage.getAnnouncement(item.announcement_id) : undefined);
  if (res.accepted) {
    await storage.updateQueueItem(item.id, { dispatched_at: new Date().toISOString(), result: res.message });
    // The moment an item is actually handed to the engine is audited (a forced announcement's trail must show when it went out, not only who asked).
    await storage.addLog({ operator: "System", action: "dispatch", title: item.title, destination: item.destination, priority: item.priority, status: "sent",
      detail: backend.simulated ? "Simulated: nothing was sent to any engine" : `Sent to '${backend.name}': ${res.message}` });
  } else await fail(item, res.message);
}

let advancing = false;
/**
 * One pass of the queue/scheduler. Called by the background worker (src/lib/worker.ts), never by page polls.
 * Safe if two processes run it: every state change is a compare-and-set, and `stillLeader` (the worker lease) is rechecked before anything is sent.
 */
export async function advanceQueue(stillLeader: () => boolean | Promise<boolean> = () => true) {
  if (advancing) return;
  advancing = true;
  try {
    const nowMs = Date.now();
    await processSchedule(nowMs);

    // Pending items that waited too long (worker or engine was down) are expired rather than broadcast late.
    for (const p of await storage.queueByStatus("pending")) {
      if (nowMs - Date.parse(p.created_at) > config.worker.pendingMaxAgeMs)
        await fail(p, `Expired: waited ${Math.round((nowMs - Date.parse(p.created_at)) / 1000)} s without being sent (queue worker or engine was not running). Not broadcast.`, "pending");
    }

    for (const p of await storage.queueByStatus("playing")) {
      const age = nowMs - Date.parse(p.started_at ?? "");
      if (!p.dispatched_at) {
        // Reconcile a claim whose sender died before the engine acknowledged it.
        if (age > config.worker.pendingMaxAgeMs) await fail(p, "Claimed by a worker that stopped before the engine acknowledged it, and too old to send now. Not broadcast.");
        else if (await stillLeader()) { await storage.addLog({ operator: "System", action: "dispatch", title: p.title, destination: p.destination, priority: p.priority, status: "recovered", detail: "Re-sending an item whose earlier send was never acknowledged (engine ignores duplicates)" }); await dispatchClaimed(p); }
        continue;
      }
      const prog: Progress = backend.poll && p.mode === "live" ? await backend.poll(p) : age >= p.duration_sec * 1000 ? { state: "done" } : { state: "waiting" };
      if (prog.state === "lost") await fail(p, prog.message);
      else if (prog.state === "done") {
        const detail = p.mode === "simulated" ? "Simulated playback finished. Nothing was broadcast." : "Liquidsoap reported playback finished.";
        if (await storage.transitionQueueItem(p.id, "playing", { status: "completed", finished_at: new Date().toISOString(), result: detail }))
          await storage.addLog({ operator: "System", action: "dispatch", title: p.title, destination: p.destination, priority: p.priority, status: "completed", detail });
      } else if (p.mode === "live" && age >= (p.duration_sec * 2 + 60) * 1000) {
        await fail(p, "No completion confirmation from Liquidsoap. It may or may not have played.");
      }
    }

    const playing = await storage.queueByStatus("playing");
    const next = await storage.nextPending();
    // A forced item may interrupt a normal one on a live backend.
    const interrupt = !backend.simulated && next?.priority === "priority" && playing.every((p) => p.priority === "normal");
    if (next && (playing.length === 0 || interrupt) && (await stillLeader())) {
      // Claim BEFORE sending: if two processes race, exactly one wins. If we die after this line, the next worker reconciles (above).
      if (await storage.transitionQueueItem(next.id, "pending", { status: "playing", started_at: new Date().toISOString(), result: "Sending to the engine..." }))
        await dispatchClaimed({ ...next, status: "playing" });
    }
  } finally { advancing = false; }
}
