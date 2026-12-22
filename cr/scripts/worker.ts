// Standalone queue worker: `npm run worker`. Same code as the embedded worker; the database lease makes running several safe.
import "./load-env";
import { startWorker, workerId } from "../src/lib/worker";
import { config } from "../src/lib/config";
import { getDb } from "../src/lib/db";

async function main() {
  // Open the database before looping: unsafe production config or an unreachable database must end the process (non-zero),
  // so a supervisor sees the failure. The tick loop alone would only log and retry for ever.
  await getDb();
  console.log(`[worker] ${workerId} starting (tick ${config.worker.tickMs} ms, lease ${config.worker.leaseMs} ms, backend ${config.announcementBackend})`);
  const stop = startWorker();
  let closing = false;
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, async () => {
    if (closing) return; closing = true;
    console.log(`[worker] ${sig}: finishing current pass and releasing the lease`);
    await stop(); process.exit(0);
  });
}
main().catch((e) => { console.error("[worker] " + String((e as Error)?.message ?? e)); process.exit(1); });
