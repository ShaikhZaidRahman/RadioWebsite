import { NextResponse } from "next/server";
import { triggerAnnouncement } from "@/lib/adapters/announcement";
import { storage } from "@/lib/adapters/storage";
import { tts } from "@/lib/adapters/tts";
import { config } from "@/lib/config";
import { localDate } from "@/lib/dates";
import { assertMayForce } from "@/lib/forceGate";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, oneOf, str } from "@/lib/http";
import { resolveDestination } from "@/lib/presets";
import { applyPronunciations } from "@/lib/pronounce";
import { rateLimit } from "@/lib/rateLimit";
import { PRIORITIES } from "@/lib/types";
import { wavDurationSec } from "@/lib/wav";

export const dynamic = "force-dynamic";

/** What the quick-announcement form needs to describe itself honestly: the speech engine and the ducking settings. */
export async function GET() {
  return handle(async () => {
    const g = await guard("announcement:trigger");
    if (!g.ok) return g.res;
    const { available, engine, simulated, message, voices } = tts.status();
    const { levelPercent, fadeDownSec, fadeUpSec } = config.duck;
    return NextResponse.json({ tts: { available, engine, simulated, message, voices }, maxChars: config.ttsMaxChars, duck: { levelPercent, fadeDownSec, fadeUpSec }, liveEngine: config.announcementBackend === "liquidsoap" });
  });
}

/**
 * One click: text -> speech (the existing TTS path) -> a library announcement (source "tts", valid today only) -> a queue item for the chosen
 * destination. The music is lowered by the engine (cr-routing.liq) while the item plays; nothing here changes the queue or the worker.
 * Same permission as /api/queue (announcement:trigger), same forced-send rules, audited as "quick_announcement" (who, text, destination, when).
 */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("announcement:trigger", { mutating: true });
    if (!g.ok) return g.res;
    if (!(await rateLimit(`quick:${g.user.id}`, 6, 60_000))) throw new HttpError(429, "Too many announcements. Wait a moment before sending more.");
    const body = await readJson(req);
    const text = str(body.text, "Text", 3, config.ttsMaxChars);
    const { destination, preset } = await resolveDestination(body);
    const priority = oneOf(body.priority ?? "normal", "priority", PRIORITIES);
    await assertMayForce(g.user, { priority, destination, confirmed: body.confirmed, title: async () => `Quick: ${text.slice(0, 50)}` });
    const st = tts.status();
    if (!st.available) throw new HttpError(503, st.message ?? "Text-to-speech is not available");
    const voice = typeof body.voice === "string" && body.voice ? body.voice : st.voices[0]?.id ?? "";
    const applied = body.usePronunciations === false ? { text, replaced: [] } : applyPronunciations(text, await storage.listPronunciations());
    if (applied.text.length > config.ttsMaxChars * 3) throw new HttpError(400, "After the pronunciation dictionary is applied the text is too long");
    const r = await tts.synthesize(applied.text, voice);
    const filename = storage.saveAudio(r.audio, "wav");
    const tz = (await storage.getRandomSettings()).timezone;
    const a = await storage.createAnnouncement({ title: `Quick: ${text.replace(/\s+/g, " ").slice(0, 60)}`, description: text, category: "General", filename, mime: "audio/wav", size_bytes: r.audio.length,
      duration_sec: wavDurationSec(r.audio), status: "active", source: "tts", created_by: g.user.displayName, expires_on: localDate(Date.now(), tz) });
    await storage.addLog({ operator: g.user.displayName, action: "quick_announcement", title: a.title, destination, priority, status: "success",
      detail: `Text: "${text.replace(/\s+/g, " ").slice(0, 200)}" | ${r.simulated ? "demo tone, NOT speech" : "Piper speech"} | destination ${destination}${preset ? ` (preset '${preset.name}')` : ""}` });
    const item = await triggerAnnouncement({ announcementId: a.id, destination, priority, user: g.user, presetName: preset?.name });
    return NextResponse.json({ item: await storage.getQueueItem(item.id), announcement: { id: a.id, title: a.title }, simulatedSpeech: r.simulated }, { status: 201 });
  });
}
