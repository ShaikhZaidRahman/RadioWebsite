import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, int, oneOf } from "@/lib/http";
import { localDate, validYmd } from "@/lib/dates";

export const dynamic = "force-dynamic";
const MAX_DATES = 400;

/**
 * Random announcements: quiet dates (nothing automatic all day) and event days (only the listed clips may be chosen).
 * Dates are calendar dates in the random-announcement time zone. Read: random:view. Change: random:manage. Every change is audited.
 */
export async function GET() {
  return handle(async () => {
    const g = await guard("random:view");
    if (!g.ok) return g.res;
    const tz = (await storage.getRandomSettings()).timezone;
    return NextResponse.json({ timezone: tz, today: localDate(Date.now(), tz), quiet: await storage.listQuietDates(), events: await storage.listEventDays() });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("random:manage", { mutating: true });
    if (!g.ok) return g.res;
    const body = await readJson(req);
    const kind = oneOf(body.kind, "kind", ["quiet", "event"] as const);
    if (!validYmd(body.date)) throw new HttpError(400, "date must be a real calendar date like 2026-12-25");
    const date = body.date;
    const tz = (await storage.getRandomSettings()).timezone;
    if (date < localDate(Date.now(), tz)) throw new HttpError(400, `${date} is in the past (station time zone ${tz})`);
    const count = (await storage.listQuietDates()).length + (await storage.listEventDays()).length;
    if (count >= MAX_DATES) throw new HttpError(400, `At most ${MAX_DATES} quiet dates and event days. Remove old ones first.`);
    if (kind === "quiet") {
      const note = typeof body.note === "string" ? body.note.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 120) : "";
      await storage.addQuietDate(date, note, g.user.displayName);
      await storage.addLog({ operator: g.user.displayName, action: "random_quiet_date", status: "added", detail: `${date} (${tz}) is a quiet date: no automatic announcements${note ? ` | ${note}` : ""}` });
    } else {
      if (!Array.isArray(body.announcementIds) || body.announcementIds.length > 50) throw new HttpError(400, "announcementIds must be a list of at most 50 clip ids");
      const ids = [...new Set(body.announcementIds.map((v: unknown) => int(v, "announcementId")))] as number[];
      const titles: string[] = [];
      for (const id of ids) {
        const a = await storage.getAnnouncement(id);
        if (!a || a.status !== "active") throw new HttpError(400, `Clip #${id} is not an active announcement`);
        titles.push(`#${id} '${a.title}'`);
      }
      await storage.setEventDay(date, ids, g.user.displayName);
      await storage.addLog({ operator: g.user.displayName, action: "random_event_day", status: ids.length ? "set" : "removed",
        detail: ids.length ? `${date} (${tz}) is an event day: random announcements may only choose ${titles.join(", ")} (they must still be ticked for random play, in an enabled category and not expired)` : `${date}: event day removed` });
    }
    return NextResponse.json({ timezone: tz, quiet: await storage.listQuietDates(), events: await storage.listEventDays() }, { status: 201 });
  });
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const g = await guard("random:manage", { mutating: true });
    if (!g.ok) return g.res;
    const q = new URL(req.url).searchParams;
    const kind = oneOf(q.get("kind"), "kind", ["quiet", "event"] as const);
    const date = q.get("date");
    if (!validYmd(date)) throw new HttpError(400, "date must be a real calendar date like 2026-12-25");
    const done = kind === "quiet" ? await storage.removeQuietDate(date) : await storage.removeEventDay(date);
    if (!done) throw new HttpError(404, `No ${kind === "quiet" ? "quiet date" : "event day"} on ${date}`);
    await storage.addLog({ operator: g.user.displayName, action: kind === "quiet" ? "random_quiet_date" : "random_event_day", status: "removed", detail: `${date}: ${kind === "quiet" ? "quiet date" : "event day"} removed` });
    return NextResponse.json({ ok: true });
  });
}
