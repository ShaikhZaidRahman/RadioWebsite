// Runs once when the Next.js server starts (Next 15: stable, no experimental flag).
// 1. Production safety checks run here for EVERY WORKER_MODE, so unsafe configuration stops the process (non-zero exit)
//    instead of leaving a server up that answers every request with 500. `next build` is excluded (NEXT_PHASE).
// 2. In WORKER_MODE=embedded (default) it starts the queue worker inside this process.
//    With WORKER_MODE=external, run `npm run worker` instead (the docker-compose setup does).
export async function register() {
  // Keep this exact shape: Next removes the branch from the Edge bundle only for `=== "nodejs"` wrapping the import.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startServer } = await import("./instrumentation-node");
    await startServer();
  }
}
