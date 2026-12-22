import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { config } from "./config";
import { HttpError } from "./http";

const TYPES = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" } as const;
type Ext = keyof typeof TYPES;
const NAME = /^[0-9a-f]{32}\.(png|jpg|webp)$/;
const MAX_SIDE = 6000, MAX_PIXELS = 25_000_000;
export const maxImageBytes = () => (Number(process.env.MAX_IMAGE_MB) > 0 ? Number(process.env.MAX_IMAGE_MB) : 2) * 1024 * 1024;
const dir = () => path.join(config.dataDir, "images");

/** Type and pixel size read from the file's own bytes; null for anything that is not PNG, JPEG or WebP. */
export function sniff(b: Buffer): { ext: Ext; w: number; h: number } | null {
  if (b.length < 30) return null;
  if (b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return { ext: "png", w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP") {
    const t = b.subarray(12, 16).toString();
    if (t === "VP8X") return { ext: "webp", w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
    if (t === "VP8 ") return { ext: "webp", w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (t === "VP8L") { const n = b.readUInt32LE(21); return { ext: "webp", w: (n & 0x3fff) + 1, h: ((n >>> 14) & 0x3fff) + 1 }; }
    return null;
  }
  if (b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  for (let i = 2; i + 9 < b.length && b[i] === 0xff; ) {
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { ext: "jpg", h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

export async function saveImage(b: Buffer): Promise<string> {
  if (b.length > maxImageBytes()) throw new HttpError(413, "The picture is too large");
  const info = sniff(b);
  if (!info) throw new HttpError(415, "Upload a PNG, JPEG or WebP picture");
  if (!info.w || !info.h || info.w > MAX_SIDE || info.h > MAX_SIDE || info.w * info.h > MAX_PIXELS) throw new HttpError(400, "The picture's dimensions are too large");
  const name = `${crypto.randomBytes(16).toString("hex")}.${info.ext}`;
  await fs.mkdir(dir(), { recursive: true });
  await fs.writeFile(path.join(dir(), name), b, { flag: "wx", mode: 0o600 });
  return name;
}

export async function removeImage(name: unknown) {
  if (typeof name === "string" && NAME.test(name)) await fs.rm(path.join(dir(), name), { force: true });
}

export async function imageResponse(name: unknown): Promise<Response> {
  const none = new Response("Not found", { status: 404 });
  if (typeof name !== "string" || !NAME.test(name)) return none;
  const b = await fs.readFile(path.join(dir(), name)).catch(() => null);
  if (!b) return none;
  return new Response(new Uint8Array(b), { headers: { "Content-Type": TYPES[name.split(".")[1] as Ext], "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-cache" } });
}
