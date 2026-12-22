import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { SongRequestInput } from "./requestValidation";
export type RequestStatus = "pending" | "approved" | "rejected" | "completed";
export type StoredRequest = SongRequestInput & { id: string; status: RequestStatus; createdAt: string; demo: boolean };
export class ControlRoomError extends Error { constructor(public status: number) { super(`Control Room responded ${status}`); } }
const demoFile = () => path.join(process.env.DEMO_DATA_DIR || path.join(process.cwd(), "data"), "requests.json");

let queue: Promise<unknown> = Promise.resolve();
/** One read-modify-write at a time (within this process), so parallel requests cannot overwrite each other. */
function appendDemo(rec: StoredRequest): Promise<void> {
  const run = queue.then(async () => {
    const file = demoFile();
    let all: StoredRequest[] = [];
    // Only a missing file means "empty". A damaged one is an error: never replace it and lose what it holds.
    try { all = JSON.parse(await fs.readFile(file, "utf8")); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(`${file}.tmp`, JSON.stringify([...all, rec], null, 2));
    await fs.rename(`${file}.tmp`, file); // atomic: a crash cannot leave half a file
  });
  queue = run.catch(() => { /* the caller gets the error; the next write still runs */ });
  return run;
}

/** Adapter: forwards to the Control Room when CONTROL_ROOM_API_URL is set, otherwise stores locally as DEMO. Always status "pending". */
export async function submitSongRequest(v: SongRequestInput, clientId?: string): Promise<{ id: string; status: RequestStatus; demo: boolean }> {
  const base = process.env.CONTROL_ROOM_API_URL;
  if (base) {
    const res = await fetch(`${base.replace(/\/+$/, "")}/public/song-requests`, { method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json", ...(process.env.CONTROL_ROOM_API_KEY ? { Authorization: `Bearer ${process.env.CONTROL_ROOM_API_KEY}` } : {}) }, body: JSON.stringify({ ...v, ...(clientId ? { clientId } : {}) }) });
    if (!res.ok) throw new ControlRoomError(res.status);
    const d = await res.json(); return { id: String(d.id), status: "pending", demo: false };
  }
  const rec: StoredRequest = { ...v, id: crypto.randomUUID(), status: "pending", createdAt: new Date().toISOString(), demo: true };
  await appendDemo(rec);
  return { id: rec.id, status: rec.status, demo: true };
}
