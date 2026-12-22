"use client";
import { useState } from "react";
import { api, usePoll } from "@/lib/client";
import type { PronunciationEntry } from "@/lib/types";
import { useNotify } from "./NotificationSystem";
import { Spinner } from "./Spinner";

/** Pronunciation dictionary. Everyone with text-to-speech access sees it; only administrators change it. */
export function PronunciationDictionary({ canManage }: { canManage: boolean }) {
  const { data, reload } = usePoll<{ entries: PronunciationEntry[]; max: number }>("/api/tts/pronunciations", 60000);
  const notify = useNotify();
  const [word, setWord] = useState("");
  const [spoken, setSpoken] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); try { await fn(); notify("success", ok); reload(); } catch (e) { notify("error", e instanceof Error ? e.message : "Failed"); } finally { setBusy(false); } };
  return (
    <section className="panel" aria-label="Pronunciation dictionary">
      <div className="panel-h"><span>Pronunciation dictionary</span><span className="text-xs font-normal text-subtle">{data?.entries.length ?? 0} / {data?.max ?? 500}</span></div>
      <div className="space-y-3 p-4">
        <p className="text-xs text-subtle">Whole words are replaced before the text is spoken, ignoring capitals. Write the spoken form the way it should sound (for example &quot;Dr.&quot; → &quot;doctor&quot;). The announcement text you approve is not changed.</p>
        <ul className="divide-y divide-line text-sm">
          {data?.entries.length === 0 && <li className="py-2 text-muted">No entries yet.</li>}
          {data?.entries.map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-1.5"><span className="w-28 shrink-0 truncate font-mono text-on-surface sm:w-52">{e.word}</span><span className="text-subtle">→</span><span className="min-w-0 flex-1 truncate text-muted">{e.spoken}</span>
              {canManage && <button className="btn-ghost px-2 py-1 text-red-text" aria-label={`Remove ${e.word}`} onClick={() => run(() => api(`/api/tts/pronunciations/${e.id}`, { method: "DELETE" }), `Removed "${e.word}"`)}>Remove</button>}</li>))}
        </ul>
        {canManage && (
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <div><label htmlFor="pd-word" className="label">Word</label><input id="pd-word" className="input" value={word} maxLength={60} onChange={(e) => setWord(e.target.value)} /></div>
            <div><label htmlFor="pd-spoken" className="label">Spoken as</label><input id="pd-spoken" className="input" value={spoken} maxLength={120} onChange={(e) => setSpoken(e.target.value)} /></div>
            <div className="flex items-end"><button className="btn-primary" aria-busy={busy} disabled={busy || !word.trim() || !spoken.trim()}
              onClick={() => run(async () => { await api("/api/tts/pronunciations", { method: "POST", body: JSON.stringify({ word, spoken }) }); setWord(""); setSpoken(""); }, "Saved")}>{busy && <Spinner size={14} />}Add or replace</button></div>
          </div>)}
      </div>
    </section>
  );
}
