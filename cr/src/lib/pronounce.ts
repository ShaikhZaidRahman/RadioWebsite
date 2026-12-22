import { HttpError } from "./http";
import type { PronunciationEntry } from "./types";

export const MAX_PRONUNCIATIONS = 500;

/** Escapes a string for use inside a RegExp. */
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Replaces whole words (case-insensitive, Unicode aware, so Hindi words work too) with their spoken form.
 * One pass over the text with every word in one pattern, longest first: a replacement is never searched again,
 * so an entry cannot chain into another entry or loop.
 */
export function applyPronunciations(text: string, entries: Pick<PronunciationEntry, "word" | "spoken">[]): { text: string; replaced: { word: string; spoken: string; count: number }[] } {
  if (!entries.length) return { text, replaced: [] };
  const by = new Map(entries.map((e) => [e.word.toLowerCase(), e.spoken]));
  const words = [...by.keys()].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${words.map(esc).join("|")})(?![\\p{L}\\p{N}_])`, "giu");
  const counts = new Map<string, number>();
  const out = text.replace(re, (m) => { const k = m.toLowerCase(); counts.set(k, (counts.get(k) ?? 0) + 1); return by.get(k) ?? m; });
  return { text: out, replaced: [...counts].map(([word, count]) => ({ word, spoken: by.get(word)!, count })) };
}

/** Validates one dictionary entry (HttpError 400). The word is stored lower case. */
export function validatePronunciation(b: Record<string, unknown>): { word: string; spoken: string } {
  const one = (v: unknown, name: string, max: number) => {
    if (typeof v !== "string") throw new HttpError(400, `${name} is required`);
    const s = v.replace(/\s+/g, " ").trim();
    if (!s) throw new HttpError(400, `${name} is required`);
    if (s.length > max) throw new HttpError(400, `${name} must be at most ${max} characters`);
    if (/[\u0000-\u001f\u007f]/.test(s)) throw new HttpError(400, `${name} contains an invalid character`);
    return s;
  };
  const word = one(b.word, "word", 60).toLowerCase();
  const spoken = one(b.spoken, "spoken", 120);
  if (word === spoken.toLowerCase()) throw new HttpError(400, "spoken must differ from word");
  return { word, spoken };
}
