// Node-runtime only (imported from instrumentation.ts behind a NEXT_RUNTIME check so the Edge bundle never sees it).
import { config } from "./lib/config";
import { startWorker } from "./lib/worker";
import { assertProductionConfig } from "./lib/startup";

export async function startServer() {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  try {
    assertProductionConfig(); // throws "Refusing to start in production: ..." on unsafe config
    if (config.isProd && process.env.CR_ADMIN_TOOL !== "1") {
      // Open the database now: also runs the "demo password still in use" check and surfaces a bad DATABASE_URL at boot.
      const { getDb } = await import("./lib/db");
      await getDb();
    }
  } catch (e) {
    // Next 15 may log an instrumentation error and keep serving, so exit explicitly. Non-zero exit = the supervisor restarts / reports it.
    console.error(String((e as Error)?.message ?? e));
    process.exit(1);
  }
  if (config.worker.mode === "embedded") startWorker();
}
