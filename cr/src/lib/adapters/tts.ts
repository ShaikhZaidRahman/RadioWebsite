import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { config } from "../config";
import { HttpError } from "../http";
import { textToNotes, toneSequence, wavDurationSec } from "../wav";

export interface TTSStatus { available: boolean; engine: "piper" | "demo" | "none"; simulated: boolean; message: string | null; voices: { id: string; label: string }[] }
export interface TTSResult { audio: Buffer; durationSec: number | null; simulated: boolean }
/** TTSAdapter: add another engine by implementing this interface. */
export interface TTSAdapter { status(): TTSStatus; synthesize(text: string, voice: string): Promise<TTSResult> }

const piperModels = () => {
  try { return fs.readdirSync(config.piperModelDir).filter((f) => f.endsWith(".onnx")); } catch { return []; }
};

const piper: TTSAdapter = {
  status() {
    if (!config.piperBin || !config.piperModelDir) return { available: false, engine: "piper", simulated: false, voices: [],
      message: "Piper is not configured. Set PIPER_BIN and PIPER_MODEL_DIR in .env (see README, 'Text-to-speech')." };
    const models = piperModels();
    if (!models.length) return { available: false, engine: "piper", simulated: false, voices: [], message: `No .onnx voice models found in ${config.piperModelDir}.` };
    return { available: true, engine: "piper", simulated: false, message: null, voices: models.map((m) => ({ id: m, label: m.replace(/\.onnx$/, "") })) };
  },
  async synthesize(text, voice) {
    const st = this.status();
    if (!st.available) throw new HttpError(503, st.message ?? "TTS unavailable");
    if (!st.voices.some((v) => v.id === voice)) throw new HttpError(400, "Unknown voice");
    const out = path.join(os.tmpdir(), `piper-${crypto.randomUUID()}.wav`);
    await new Promise<void>((resolve, reject) => {
      const proc = spawn(config.piperBin, ["--model", path.join(config.piperModelDir, voice), "--output_file", out], { stdio: ["pipe", "ignore", "pipe"] });
      let err = "";
      proc.stderr.on("data", (d) => (err += d));
      proc.on("error", (e) => reject(new HttpError(503, `Could not start Piper: ${e.message}`)));
      proc.on("close", (code) => (code === 0 ? resolve() : reject(new HttpError(500, `Piper failed (exit ${code}): ${err.slice(-200)}`))));
      proc.stdin.end(text);
    });
    const audio = fs.readFileSync(out);
    fs.rmSync(out, { force: true });
    return { audio, durationSec: wavDurationSec(audio), simulated: false };
  },
};

const demo: TTSAdapter = {
  status: () => ({ available: true, engine: "demo", simulated: true, voices: [{ id: "demo-tone", label: "Demo tone (not speech)" }],
    message: "Demo engine: output is a tone melody, not spoken words. Install Piper for real speech (see README)." }),
  async synthesize(text) {
    const audio = toneSequence(textToNotes(text));
    return { audio, durationSec: wavDurationSec(audio), simulated: true };
  },
};
const none: TTSAdapter = {
  status: () => ({ available: false, engine: "none", simulated: false, voices: [], message: "Text-to-speech is disabled (TTS_ENGINE=none)." }),
  async synthesize() { throw new HttpError(503, "Text-to-speech is disabled"); },
};

export const tts: TTSAdapter = config.ttsEngine === "piper" ? piper : config.ttsEngine === "none" ? none : demo;
