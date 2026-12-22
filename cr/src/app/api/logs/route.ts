import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle } from "@/lib/guard";
import { parseLogFilter } from "@/lib/logfilter";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard("logs:view");
    if (!g.ok) return g.res;
    const filter = parseLogFilter(new URL(req.url).searchParams);
    return NextResponse.json({ logs: await storage.listLogs(filter), facets: await storage.logFacets() });
  });
}
