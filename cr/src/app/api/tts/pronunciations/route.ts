import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError } from "@/lib/http";
import { MAX_PRONUNCIATIONS, validatePronunciation } from "@/lib/pronounce";

export const dynamic = "force-dynamic";

/** Pronunciation dictionary: read by everyone who may use text-to-speech, changed by administrators. */
export async function GET() {
  return handle(async () => {
    const g = await guard("tts:preview");
    if (!g.ok) return g.res;
    return NextResponse.json({ entries: await storage.listPronunciations(), max: MAX_PRONUNCIATIONS });
  });
}

/** Adds an entry, or replaces the spoken form of an existing word. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("pronunciation:manage", { mutating: true });
    if (!g.ok) return g.res;
    const v = validatePronunciation(await readJson(req));
    const all = await storage.listPronunciations();
    const existing = all.find((e) => e.word === v.word);
    if (!existing && all.length >= MAX_PRONUNCIATIONS) throw new HttpError(400, `The dictionary holds at most ${MAX_PRONUNCIATIONS} entries`);
    const e = await storage.upsertPronunciation(v.word, v.spoken, g.user.displayName);
    await storage.addLog({ operator: g.user.displayName, action: existing ? "pronunciation_update" : "pronunciation_add", status: "success",
      detail: existing ? `'${v.word}': spoken form changed from '${existing.spoken}' to '${v.spoken}'` : `'${v.word}' will be spoken as '${v.spoken}'` });
    return NextResponse.json({ entry: e }, { status: existing ? 200 : 201 });
  });
}
