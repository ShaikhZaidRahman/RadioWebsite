import { storage } from "@/lib/adapters/storage";
import { guard, handle } from "@/lib/guard";
import { HttpError } from "@/lib/http";
import { parseLogFilter } from "@/lib/logfilter";
import { rateLimit } from "@/lib/rateLimit";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";
const MAX_ROWS = 20_000;

/**
 * Audit log as CSV. Same permission (logs:view) and same filters as the list. `limit` is ignored: the export is capped at MAX_ROWS (newest kept).
 * Every cell is formula-neutralised (src/lib/csv.ts). The export itself is audited after the rows were read, so it is not part of its own file.
 */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard("logs:view");
    if (!g.ok) return g.res;
    if (!(await rateLimit(`logexport:${g.user.id}`, 6, 60_000))) throw new HttpError(429, "Too many exports. Wait a moment.");
    const q = new URL(req.url).searchParams;
    const filter = parseLogFilter(q);
    const rows = await storage.listLogsForExport(filter, MAX_ROWS);
    const body = "﻿" + toCsv(["id", "time_utc", "operator", "action", "announcement", "destination", "priority", "status", "detail"],
      rows.map((l) => [l.id, l.ts, l.operator, l.action, l.announcement_title, l.destination, l.priority, l.status, l.detail]));
    const used = ["from", "to", "operator", "action", "status"].filter((k) => q.get(k)?.trim()).map((k) => `${k}=${q.get(k)!.trim().slice(0, 60)}`).join(", ");
    await storage.addLog({ operator: g.user.displayName, action: "log_export", status: "success",
      detail: `Exported ${rows.length} audit row(s) as CSV${used ? ` (filters: ${used})` : " (no filters)"}${rows.length >= MAX_ROWS ? `; cut at the newest ${MAX_ROWS}` : ""}` });
    const day = new Date().toISOString().slice(0, 10);
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="audit-log-${day}.csv"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  });
}
