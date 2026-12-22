import { config } from "../config";
import { HttpError } from "../http";

export interface ValidatedAudio { ext: "mp3" | "wav" | "ogg"; mime: string }

/** Validates by extension AND file signature (not by the client-supplied MIME type). */
export function validateAudioUpload(name: string, buf: Buffer): ValidatedAudio {
  if (buf.length === 0) throw new HttpError(400, "The file is empty");
  if (buf.length > config.maxUploadBytes) throw new HttpError(413, `File is too large (limit ${Math.round(config.maxUploadBytes / 1048576)} MB)`);
  const ext = name.toLowerCase().split(".").pop();
  const isWav = buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WAVE";
  const isOgg = buf.length > 4 && buf.toString("ascii", 0, 4) === "OggS";
  const isMp3 = buf.length > 3 && (buf.toString("ascii", 0, 3) === "ID3" || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0));
  if (ext === "wav" && isWav) return { ext: "wav", mime: "audio/wav" };
  if (ext === "ogg" && isOgg) return { ext: "ogg", mime: "audio/ogg" };
  if (ext === "mp3" && isMp3) return { ext: "mp3", mime: "audio/mpeg" };
  throw new HttpError(415, "Only valid .mp3, .wav or .ogg audio files are accepted");
}
