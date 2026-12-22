import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { config } from "@/lib/config";
import { guard, handle, readJson } from "@/lib/guard";
import { str } from "@/lib/http";
import { applyPronunciations } from "@/lib/pronounce";

export const dynamic = "force-dynamic";

/** Shows what the speech engine would be given after the dictionary is applied. No audio is made and nothing is stored or logged. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("tts:preview", { mutating: true });
    if (!g.ok) return g.res;
    const text = str((await readJson(req)).text, "Text", 1, config.ttsMaxChars);
    const r = applyPronunciations(text, await storage.listPronunciations());
    return NextResponse.json({ original: text, spoken: r.text, replaced: r.replaced });
  });
}
