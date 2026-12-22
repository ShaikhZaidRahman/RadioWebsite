const RATE = 22050;
export interface Note { freq: number; ms: number }

/** Build a 16-bit mono PCM WAV from a list of notes (freq 0 = rest). */
export function toneSequence(notes: Note[]): Buffer {
  const total = notes.reduce((n, x) => n + Math.round((x.ms / 1000) * RATE), 0);
  const pcm = Buffer.alloc(total * 2);
  let pos = 0;
  for (const note of notes) {
    const len = Math.round((note.ms / 1000) * RATE);
    for (let i = 0; i < len; i++) {
      const edge = Math.min(1, i / 180, (len - i) / 400);
      const v = note.freq > 0 ? Math.sin((2 * Math.PI * note.freq * i) / RATE) * 0.35 * edge : 0;
      pcm.writeInt16LE(Math.round(v * 32767), (pos + i) * 2);
    }
    pos += len;
  }
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8); h.write("fmt ", 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export function wavDurationSec(buf: Buffer): number | null {
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return null;
  let off = 12, byteRate = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === "fmt " && off + 20 <= buf.length) byteRate = buf.readUInt32LE(off + 16); // a cut-off fmt chunk must not throw (it was a 500 on upload)
    if (id === "data") return byteRate ? Math.min(size, buf.length - off - 8) / byteRate : null;
    off += 8 + size + (size % 2);
  }
  return null;
}

const SCALE = [261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3];
/** Demo-only: maps text to a melody so different texts sound different. This is NOT speech. */
export function textToNotes(text: string): Note[] {
  const notes: Note[] = [{ freq: 523.3, ms: 160 }, { freq: 659.3, ms: 160 }, { freq: 0, ms: 120 }];
  let ms = 440;
  for (const ch of text) {
    if (ms > 20000) break;
    if (/\s/.test(ch)) { notes.push({ freq: 0, ms: 70 }); ms += 70; continue; }
    notes.push({ freq: SCALE[ch.charCodeAt(0) % SCALE.length], ms: 55 });
    ms += 55;
  }
  return notes;
}
export const CHIMES: Record<string, Note[]> = {
  a: [523, 659, 784, 659, 784, 1047].map((f) => ({ freq: f, ms: 450 })),
  b: [392, 392, 523, 0, 392, 523, 659].map((f) => ({ freq: f, ms: 400 })),
  c: [880, 0, 880, 0, 880, 0, 660, 0, 880].map((f) => ({ freq: f, ms: 300 })),
  d: [440, 554, 659, 880].map((f) => ({ freq: f, ms: 700 })),
  e: [330, 392, 494, 392, 330].map((f) => ({ freq: f, ms: 550 })),
};
