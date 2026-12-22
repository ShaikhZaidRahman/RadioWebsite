import path from "path";
import { parseDuck } from "./duck";

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};
export const DEFAULT_SESSION_SECRET = "dev-only-insecure-secret-change-me";
const isProd = process.env.NODE_ENV === "production";
const seedFlag = (process.env.SEED_DEMO_DATA || "").trim().toLowerCase();
const dataDir = path.resolve(process.env.DATA_DIR || "./data");
const dbUrl = (process.env.DATABASE_URL || "").trim();
// file: (or empty) = SQLite, postgres:// or postgresql:// = PostgreSQL. Anything else is a configuration error, not a silent fallback.
const dbKind: "sqlite" | "postgres" = /^postgres(ql)?:\/\//i.test(dbUrl) ? "postgres" : dbUrl === "" || dbUrl.startsWith("file:") ? "sqlite" : (() => {
  throw new Error(`DATABASE_URL must start with file: (SQLite) or postgres:// (PostgreSQL); got '${dbUrl.split(":")[0]}:...'`);
})();

export const config = {
  azura: {
    baseUrl: (process.env.AZURACAST_BASE_URL || "").trim().replace(/\/+$/, ""),
    stationId: (process.env.AZURACAST_STATION_ID || "").trim(),
    apiKey: (process.env.AZURACAST_API_KEY || "").trim(), // server-side only
  },
  dataDir,
  audioDir: path.join(dataDir, "audio"),
  tmpDir: path.join(dataDir, "tmp"),
  dbKind,
  databaseUrl: dbUrl,
  databaseFile: dbUrl.startsWith("file:") ? path.resolve(dbUrl.slice(5)) : path.join(dataDir, "control-room.db"),
  sessionSecret: process.env.SESSION_SECRET || DEFAULT_SESSION_SECRET,
  isProd,
  // Unset: demo data in development, NONE in production. Explicit "true" in production is refused at startup (src/lib/startup.ts).
  seedDemo: seedFlag === "" ? !isProd : !["false", "0", "no", "off"].includes(seedFlag),
  seedFlagRaw: seedFlag,
  maxUploadBytes: num(process.env.MAX_UPLOAD_MB, 10) * 1024 * 1024,
  ttsMaxChars: 500,
  announcementBackend: (process.env.ANNOUNCEMENT_BACKEND || "simulated").toLowerCase(),
  liquidsoap: {
    url: (process.env.LIQUIDSOAP_CONTROL_URL || "").trim().replace(/\/+$/, ""),
    token: (process.env.LIQUIDSOAP_CONTROL_TOKEN || "").trim(), // server-side only
    // Separate token for the emergency path (docs/EMERGENCY_OUTPUT.md). Unset or equal to the control token = the app cannot start an emergency broadcast.
    emergencyToken: (process.env.LIQUIDSOAP_EMERGENCY_TOKEN || "").trim(), // server-side only
  },
  worker: {
    // embedded (default): the Next server process runs the worker loop. external: run `npm run worker` (docker-compose does).
    // off: nothing advances the queue (the UI warns). Safe to run several: a database lease lets only one act.
    mode: ((process.env.WORKER_MODE || "embedded").toLowerCase() as "embedded" | "external" | "off"),
    tickMs: num(process.env.WORKER_TICK_MS, 1000),
    leaseMs: num(process.env.WORKER_LEASE_MS, 30_000),
    // A schedule entry found this much past its time (worker was down) is skipped and logged as missed, not fired late.
    scheduleMaxLateMs: num(process.env.WORKER_SCHEDULE_MAX_LATE_SEC, 300) * 1000,
    // A pending item older than this is failed as expired instead of being broadcast late.
    pendingMaxAgeMs: num(process.env.WORKER_PENDING_MAX_AGE_SEC, 300) * 1000,
  },
  // Website contract (docs/WEBSITE.md). Each endpoint family is DISABLED (404) when its token is unset. Server-side only, never NEXT_PUBLIC_.
  website: {
    requestsToken: (process.env.WEBSITE_REQUESTS_TOKEN || "").trim(), // may POST song requests
    readToken: (process.env.WEBSITE_READ_TOKEN || "").trim(),         // may read published content
    maxPendingRequests: num(process.env.WEBSITE_MAX_PENDING_REQUESTS, 200),
    // Song-request personal data (contact, requester name) is erased after this many days. 0 = keep until an operator erases it.
    contactRetentionDays: (() => { const v = process.env.REQUEST_CONTACT_RETENTION_DAYS; if (v === undefined || v.trim() === "") return 30; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : 30; })(),
  },
  // Music level and fade times while an announcement plays (src/lib/duck.ts). Invalid values fall back to the defaults.
  duck: parseDuck(process.env),
  ttsEngine: (process.env.TTS_ENGINE || "demo").toLowerCase(),
  piperBin: process.env.PIPER_BIN || "",
  piperModelDir: process.env.PIPER_MODEL_DIR || "",
};

export const azuraConfigured = () => Boolean(config.azura.baseUrl && config.azura.stationId);

/** Origin (scheme, host, port) of the configured AzuraCast for display: never credentials, path or key. null when unset or not http(s). */
export function azuraOrigin(): string | null {
  try { const u = new URL(config.azura.baseUrl); return /^https?:$/.test(u.protocol) ? u.origin : null; } catch { return null; }
}

/** Public website address for the footer link (PUBLIC_WEBSITE_URL). Empty unless it is a valid http(s) URL: nothing is invented. */
export function publicWebsiteUrl(): string {
  const raw = (process.env.PUBLIC_WEBSITE_URL || "").trim();
  try { const u = new URL(raw); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.toString() : ""; } catch { return ""; }
}

/** Removes anything secret-looking from a status reason before it is shown: credentials inside a URL, and the API key itself. */
export function safeReason(reason: string | null): string | null {
  if (!reason) return reason;
  let r = reason.replace(/\/\/[^\s/@]+@/g, "//");
  if (config.azura.apiKey) r = r.split(config.azura.apiKey).join("[hidden]");
  return r;
}
