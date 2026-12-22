"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, Check } from "lucide-react";
import { api, usePoll } from "@/lib/client";
import { can } from "@/lib/permissions";
import { CATEGORIES, type Role } from "@/lib/types";
import { useNotify } from "./NotificationSystem";
import { Spinner } from "./Spinner";

interface Status { status: { available: boolean; engine: string; simulated: boolean; message: string | null; voices: { id: string; label: string }[] }; maxChars: number }
interface Preview { previewId: string; durationSec: number | null; simulated: boolean; spokenText?: string; replaced?: { word: string; spoken: string; count: number }[] }
interface Spoken { spoken: string; replaced: { word: string; spoken: string; count: number }[] }

export function TTSPanel({ role }: { role: Role }) {
  const { data } = usePoll<Status>("/api/tts", 60000);
  const notify = useNotify();
  const [text, setText] = useState("");
  const [voice, setVoice] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("General");
  const [busy, setBusy] = useState(false);
  const [useDict, setUseDict] = useState(true);
  const [spoken, setSpoken] = useState<Spoken | null>(null);
  const [expires, setExpires] = useState("");
  const st = data?.status;
  const max = data?.maxChars ?? 500;
  useEffect(() => { if (st?.voices.length && !voice) setVoice(st.voices[0].id); }, [st, voice]);

  const generate = async () => {
    setBusy(true); setPreview(null);
    try { setPreview(await api<Preview>("/api/tts", { method: "POST", body: JSON.stringify({ text, voice, usePronunciations: useDict }) })); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Could not generate audio"); }
    finally { setBusy(false); }
  };
  const approve = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      await api(`/api/tts/${preview.previewId}`, { method: "POST", body: JSON.stringify({ title, category, text, expires_on: expires || null }) });
      notify("success", `"${title}" added to the library as an active announcement.`);
      setPreview(null); setText(""); setTitle("");
    } catch (e) { notify("error", e instanceof Error ? e.message : "Approval failed"); }
    finally { setBusy(false); }
  };
  const showSpoken = async () => {
    try { setSpoken(await api<Spoken>("/api/tts/pronunciations/preview", { method: "POST", body: JSON.stringify({ text }) })); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Could not preview the spoken text"); }
  };
  return (
    <section className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" aria-label="Text to speech">
      <div className="panel">
      <div className="panel-h"><span>Announcement script</span>{st && <span className="badge bg-surface-high text-muted">engine: {st.engine}</span>}</div>
      <div className="space-y-4 p-4">
        {st && !st.available && <div className="flex gap-2 rounded-lg border border-status-amber bg-amber-bg p-3 text-sm text-amber-text"><AlertTriangle size={16} className="mt-0.5 shrink-0" /><div><strong>Text-to-speech is not set up.</strong><br />{st.message}</div></div>}
        {st?.available && st.simulated && <div className="flex gap-2 rounded-lg border border-outline bg-secondary p-3 text-sm text-secondary-soft"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{st.message}</div>}
        <div>
          <label htmlFor="tts-text" className="label">Announcement text</label>
          <textarea id="tts-text" className="input" rows={5} maxLength={max} value={text} onChange={(e) => { setText(e.target.value); setPreview(null); setSpoken(null); }} disabled={!st?.available} />
          <div className={`mt-1 text-right text-xs ${text.length > max * 0.9 ? "text-amber-text" : "text-subtle"}`}>{text.length} / {max}</div>
        </div>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={useDict} onChange={(e) => { setUseDict(e.target.checked); setPreview(null); }} />Apply the pronunciation dictionary</label>
            <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={showSpoken} disabled={!text.trim()}>Show spoken text</button>
          </div>
          {spoken && <div className="rounded-lg border border-line bg-surface-mid p-2 text-xs" data-testid="spoken-text"><div className="text-subtle">The speech engine will receive{useDict ? "" : " (dictionary switched off: the text is used as written)"}:</div><div className="mt-1 whitespace-pre-wrap text-on-surface">{useDict ? spoken.spoken : text}</div>
            {useDict && <div className="mt-1 text-subtle">{spoken.replaced.length ? spoken.replaced.map((r) => `${r.word} → ${r.spoken} (×${r.count})`).join(", ") : "No dictionary entry matched."}</div>}</div>}
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <div><label htmlFor="tts-voice" className="label">Voice</label>
            <select id="tts-voice" className="input" value={voice} onChange={(e) => setVoice(e.target.value)} disabled={!st?.available}>{st?.voices.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select></div>
          <div className="flex items-end"><button className="btn-primary w-full" onClick={generate} disabled={busy || !st?.available || text.trim().length < 3}>{busy && !preview ? <><Spinner size={14} />Generating…</> : "Generate preview"}</button></div>
        </div>
        {preview && (
          <div className="space-y-3 rounded-lg border border-line bg-surface-mid p-3">
            <audio controls className="w-full" src={`/api/tts/${preview.previewId}`} />
            {preview.simulated && <p className="text-xs text-secondary-soft">This preview is a demo tone, not spoken text.</p>}
            {preview.replaced && preview.replaced.length > 0 && <p className="text-xs text-muted">Spoken as: {preview.spokenText}</p>}
          </div>
        )}
      </div>
      </div>
      <div className="panel">
        <div className="panel-h"><span>Approve and add</span><span className="font-mono text-xs font-normal text-subtle">Audio library</span></div>
        <div className="space-y-3 p-4">
          {!can(role, "tts:approve") ? <p className="text-sm text-muted">Only administrators can approve audio into the library.</p>
            : !preview ? <p className="text-sm text-muted">Generate a preview first. You can then name it and add it to the library.</p> : (
              <>
                <div><label htmlFor="tts-title" className="label">Library title</label><input id="tts-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} /></div>
                <div><label htmlFor="tts-cat" className="label">Category</label><select id="tts-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
                <div><label htmlFor="tts-exp" className="label">Last day (optional)</label><input id="tts-exp" type="date" className="input" value={expires} onChange={(e) => setExpires(e.target.value)} /></div>
                <button className="btn-primary w-full" onClick={approve} disabled={busy || title.trim().length < 2}><Check size={16} />Approve and add</button>
              </>)}
        </div>
      </div>
    </section>
  );
}
