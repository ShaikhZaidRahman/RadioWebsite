import crypto from "crypto";
import os from "os";
import { advanceQueue } from "./adapters/announcement";
import { storage } from "./adapters/storage";
import { config } from "./config";
import { sweepRequestContacts } from "./retention";
import { runRandomAnnouncements } from "./random";

/** Background worker: the only thing that advances the queue and fires the schedule. Not tied to any page or session. */
export const WORKER_LEASE = "queue-worker";
export const workerId = `${os.hostname()}:${process.pid}:${crypto.randomBytes(3).toString("hex")}`;

let wasLeader = false;
let lastPrune = 0;
/** One worker pass. Returns false if another instance holds the lease (this one stands by). */
export async function workerTick(id = workerId): Promise<boolean> {
  const prev = await storage.leaseInfo(WORKER_LEASE);
  const renew = () => storage.acquireLease(WORKER_LEASE, id, config.worker.leaseMs, Date.now());
  if (!(await renew())) { wasLeader = false; return false; }
  if (!wasLeader && prev?.holder !== id) {
    // Audit trail of who is driving the queue, including takeovers after a crash.
    await storage.addLog({ operator: "Worker", action: "worker_start", status: "ok",
      detail: prev ? `Instance ${id} took over from ${prev.holder} (lease ${Date.now() > prev.expires_at ? "expired" : "released"})` : `Instance ${id} started` });
  }
  wasLeader = true;
  await advanceQueue(renew);
  // Random announcements (disabled by default). Leader only; after the queue pass so an item created here is picked up on the next tick.
  await runRandomAnnouncements();
  // Housekeeping, at most once a minute and only by the leader: old rate-limit rows.
  if (Date.now() - lastPrune > 60_000) { lastPrune = Date.now(); await storage.pruneRateHits(Date.now() - 24 * 3600_000); await storage.pruneSecurityRows(Date.now()); await sweepRequestContacts(true); }
  return true;
}

const g = globalThis as unknown as { __crWorker?: { stop: () => Promise<void> } };

/** Starts the loop once per process (guarded against dev hot-reload). Returns a stop function that releases the lease. */
export function startWorker(onError: (e: unknown) => void = (e) => console.error("[worker] tick failed:", e)) {
  if (g.__crWorker) return g.__crWorker.stop;
  let stopped = false, timer: NodeJS.Timeout | null = null, running: Promise<unknown> = Promise.resolve();
  const loop = () => {
    // setTimeout chain, not setInterval: ticks can never overlap, and a slow engine just slows the loop.
    running = workerTick().catch(onError).finally(() => { if (!stopped) timer = setTimeout(loop, config.worker.tickMs); });
  };
  loop();
  const stop = async () => {
    stopped = true; if (timer) clearTimeout(timer);
    await running;
    await storage.releaseLease(WORKER_LEASE, workerId); // lets another instance take over immediately
    delete g.__crWorker;
  };
  g.__crWorker = { stop };
  return stop;
}

/** For the station API / header: is anything actually advancing the queue? */
export async function workerStatus() {
  const info = await storage.leaseInfo(WORKER_LEASE);
  const running = !!info && Date.now() - info.beat_at < Math.max(10_000, config.worker.tickMs * 5) && info.expires_at > Date.now();
  return { mode: config.worker.mode, running, lastBeatAt: info ? new Date(info.beat_at).toISOString() : null };
}
