import { NextResponse } from "next/server";
import { tts } from "@/lib/adapters/tts";
import { storage } from "@/lib/adapters/storage";
import { config } from "@/lib/config";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, str } from "@/lib/http";
import { rateLimit } from "@/lib/rateLimit";
import { applyPronunciations } from "@/lib/pronounce";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    const g = await guard("tts:preview");
    if (!g.ok) return g.res;
    return NextResponse.json({ status: tts.status(), maxChars: config.ttsMaxChars });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("tts:preview", { mutating: true });
    if (!g.ok) return g.res;
    if (!(await rateLimit(`tts:${g.user.id}`, 10, 60_000))) throw new HttpError(429, "Too many previews. Wait a moment.");
    const body = await readJson(req);
    const text = str(body.text, "Text", 3, config.ttsMaxChars);
    const voice = str(body.voice, "Voice", 1, 200);
    // The pronunciation dictionary is applied BEFORE synthesis (unless the caller turns it off for this preview).
    const useDict = body.usePronunciations !== false;
    const applied = useDict ? applyPronunciations(text, await storage.listPronunciations()) : { text, replaced: [] };
    if (applied.text.length > config.ttsMaxChars * 3) throw new HttpError(400, "After the pronunciation dictionary is applied the text is too long");
    const r = await tts.synthesize(applied.text, voice);
    const previewId = storage.saveTemp(r.audio, "wav");
    await storage.addLog({ operator: g.user.displayName, action: "tts_preview", title: text.slice(0, 60), status: "success", detail: (r.simulated ? "Demo tone preview (not speech)" : "Piper preview") + (applied.replaced.length ? `; dictionary applied: ${applied.replaced.map((x) => `${x.word}->${x.spoken} x${x.count}`).join(", ")}` : useDict ? "; dictionary: no entry matched" : "; dictionary switched off for this preview") });
    return NextResponse.json({ previewId, durationSec: r.durationSec, simulated: r.simulated, spokenText: applied.text, replaced: applied.replaced });
  });
}
