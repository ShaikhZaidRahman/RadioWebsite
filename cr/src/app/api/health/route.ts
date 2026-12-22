import { NextResponse } from "next/server";
import { workerStatus } from "@/lib/worker";

export const dynamic = "force-dynamic";

/**
 * Unauthenticated health check for Docker / monitoring. Reports only database reachability and the worker heartbeat.
 * 200 while the database answers ("degraded" if no worker is advancing the queue); 503 if it does not.
 * ?require=worker also answers 503 when there is no fresh worker heartbeat.
 */
export async function GET(req: Request) {
  const requireWorker = new URL(req.url).searchParams.get("require") === "worker";
  const headers = { "Cache-Control": "no-store" };
  let timer: NodeJS.Timeout | undefined;
  try {
    const worker = await Promise.race([workerStatus(), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("database timeout")), 3000); })]);
    return NextResponse.json({ status: worker.running ? "ok" : "degraded", database: "ok", worker }, { status: requireWorker && !worker.running ? 503 : 200, headers });
  } catch (e) {
    console.error("[health]", (e as Error).message); // details go to the server log, not to the caller
    return NextResponse.json({ status: "error", database: "unreachable" }, { status: 503, headers });
  } finally { clearTimeout(timer); }
}
