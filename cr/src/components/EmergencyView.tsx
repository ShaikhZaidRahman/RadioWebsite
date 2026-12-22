"use client";
import { useRef, useState } from "react";
import { Siren } from "lucide-react";
import { api, fmtTime, usePoll } from "@/lib/client";
import type { EmergencyEvent, EmergencySettings } from "@/lib/types";
import { useNotify } from "./NotificationSystem";
import { ConfirmationDialog } from "./ConfirmationDialog";
import { SkeletonRows, Spinner } from "./Spinner";

interface Resp {
  settings: EmergencySettings; blocked: string | null; active: EmergencyEvent | null; canStart: boolean; recent: EmergencyEvent[];
  engine: { name: string; simulated: boolean; state: "idle" | "active" | "unreachable" | "n/a"; message: string | null };
}

/** Separate emergency path to the PA. Off by default. Starting needs the forced-announcement permission and the typed word EMERGENCY. */
export function EmergencyView({ canConfigure }: { canConfigure: boolean }) {
  const { data, reload } = usePoll<Resp>("/api/emergency", 3000);
  const clips = usePoll<{ announcements: { id: number; title: string; status: string; random_enabled: boolean }[] }>(canConfigure ? "/api/announcements" : "/api/emergency", 60000);
  const notify = useNotify();
  const [dlg, setDlg] = useState<"start" | "stop" | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [clip, setClip] = useState<string>("");
  const [upTitle, setUpTitle] = useState("");
  const [upBusy, setUpBusy] = useState(false);
  const upFile = useRef<HTMLInputElement>(null);
  /** A4: upload a clip here through the existing upload route (same validation), activate it, then select it. The clip is never saved or switched on until the administrator presses Save clip. */
  const uploadClip = async () => {
    const file = upFile.current?.files?.[0];
    if (!file || !file.size) return notify("error", "Choose an audio file first.");
    if (upTitle.trim().length < 2) return notify("error", "Give the clip a title (at least 2 characters).");
    if (!/\.(mp3|wav|ogg)$/i.test(file.name)) return notify("error", "Only .mp3, .wav and .ogg files are accepted.");
    if (file.size > 10 * 1024 * 1024) return notify("error", "File is larger than 10 MB.");
    setUpBusy(true);
    try {
      const fd = new FormData();
      fd.set("title", upTitle.trim()); fd.set("category", "Safety"); fd.set("file", file);
      const created = await api<{ announcement: { id: number } }>("/api/announcements", { method: "POST", body: fd });
      await api(`/api/announcements/${created.announcement.id}`, { method: "PATCH", body: JSON.stringify({ action: "activate" }) });
      await clips.reload();
      setClip(String(created.announcement.id));
      setUpTitle(""); if (upFile.current) upFile.current.value = "";
      notify("success", "Clip uploaded and chosen. Press Save clip to keep it.");
    } catch (e) { notify("error", e instanceof Error ? e.message : "Upload failed"); }
    setUpBusy(false);
  };
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); notify("success", ok); } catch (e) { notify("error", e instanceof Error ? e.message : "Failed"); }
    setBusy(false); setDlg(null); setTyped(""); reload();
  };
  if (!data) return <SkeletonRows rows={4} label="Loading emergency settings" />;
  const { settings, active, engine } = data;
  const options = (clips.data as { announcements?: { id: number; title: string; status: string; random_enabled: boolean }[] } | null)?.announcements?.filter((a) => a.status === "active" && !a.random_enabled) ?? [];
  const selected = clip !== "" ? clip : settings.announcement_id ? String(settings.announcement_id) : "";
  return (
    <div className="space-y-4">
      {active && (
        <p role="status" className="note flex items-start gap-3 border-status-red bg-red-bg p-4 font-semibold text-red-text"><Siren size={22} className="shrink-0" />
          <span className="min-w-0">ACTIVE since {fmtTime(active.started_at)}, started by {active.started_by}.
            {engine.state === "unreachable" && ` Contact with Liquidsoap is lost (${engine.message}). It may or may not be playing.`}</span></p>
      )}
      <div className={`grid items-start gap-4 ${canConfigure ? "xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : ""}`}>
      <section className="panel" aria-label="Emergency broadcast">
        <div className="panel-h"><span>Emergency broadcast to the PA</span><span className={settings.enabled ? "chip-green" : "chip-navy"}>{settings.enabled ? "Switched ON" : "Switched OFF"}</span></div>
        <div className="space-y-3 p-4 text-sm">
          {engine.simulated && <p className="note border-status-amber bg-amber-bg text-amber-text">Not connected to the broadcast system: nothing is sent to any engine and nothing is broadcast.</p>}
          <p>Clip: <strong>{settings.announcement_title ?? "none chosen"}</strong>. It plays once, on the PA only, over everything else, and does not use the announcement queue.</p>
          {active ? null : data.blocked ? <p className="text-muted">Not available: {data.blocked}</p> : <p className="text-muted">Ready. Nothing is playing.</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-danger" disabled={!data.canStart || !!active || !!data.blocked} onClick={() => setDlg("start")}>Start emergency broadcast</button>
            <button className="btn-ghost" disabled={!data.canStart || !active} onClick={() => setDlg("stop")}>Stop</button>
          </div>
          {!data.canStart && <p className="text-xs text-subtle">Starting and stopping need the forced-announcement permission. Ask an administrator.</p>}
        </div>
      </section>
      {canConfigure && (
        <section className="panel" aria-label="Emergency settings">
          <div className="panel-h"><span>Settings (administrator)</span></div>
          <div className="space-y-3 p-4">
            <div><label htmlFor="em-clip" className="label">Emergency clip</label>
              <select id="em-clip" className="input" value={selected} onChange={(e) => setClip(e.target.value)}>
                <option value="">None</option>{options.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select>
              <p className="mt-1 text-xs text-subtle">{options.length === 0 ? "No clip can be chosen yet. Upload one and activate it (not as a random announcement) in the " : "Only active, non-random clips are listed. Add more in the "}<a className="underline" href="/library">Audio library</a>.</p></div>
            <fieldset className="space-y-2 rounded-lg border border-line p-3" disabled={upBusy || !!active}>
              <legend className="px-1 text-xs font-semibold text-on-surface">Upload a new emergency clip</legend>
              <div><label htmlFor="em-up-title" className="label">Title</label><input id="em-up-title" className="input" maxLength={120} value={upTitle} onChange={(e) => setUpTitle(e.target.value)} /></div>
              <div className="min-w-0"><label htmlFor="em-up-file" className="label">Audio file (.mp3, .wav, .ogg, up to 10 MB)</label><input id="em-up-file" ref={upFile} type="file" accept=".mp3,.wav,.ogg,audio/*" className="input file:mr-3 file:rounded-md file:border-0 file:bg-surface-high file:px-3 file:py-1 file:text-sm file:text-white" /></div>
              <button type="button" className="btn-ghost w-full" onClick={uploadClip} disabled={upBusy} aria-busy={upBusy}>{upBusy ? <><Spinner size={14} />Uploading…</> : "Upload and choose"}</button>
            </fieldset>
            <div><button className="btn-primary w-full" disabled={busy || !!active}
              onClick={() => run(() => api("/api/emergency", { method: "PUT", body: JSON.stringify({ enabled: settings.enabled, announcementId: selected ? Number(selected) : null }) }), "Clip saved")}>Save clip</button></div>
            <div><button className={`${settings.enabled ? "btn-ghost" : "btn-danger"} w-full`} disabled={busy || !!active || (!settings.enabled && !selected)}
              onClick={() => run(() => api("/api/emergency", { method: "PUT", body: JSON.stringify({ enabled: !settings.enabled, announcementId: selected ? Number(selected) : null }) }), settings.enabled ? "Switched off" : "Switched on")}>{settings.enabled ? "Switch off" : "Switch on"}</button></div>
          </div>
        </section>
      )}
      </div>
      <section className="panel" aria-label="Recent emergency events">
        <div className="panel-h"><span>Recent events</span></div>
        <ul className="divide-y divide-line p-4 text-sm">
          {data.recent.length === 0 && <li className="text-muted">None.</li>}
          {data.recent.map((e) => <li key={e.id} className="py-1.5">#{e.id} {fmtTime(e.started_at)} by {e.started_by}: <strong className="text-on-surface">{e.state}</strong>{e.mode === "simulated" ? " (simulated)" : ""}<span className="block text-xs text-subtle">{e.result}</span></li>)}
        </ul>
      </section>
      <ConfirmationDialog open={dlg === "start"} title="Start the emergency broadcast?" confirmLabel="Start now" tone="danger" busy={busy}
        onCancel={() => { setDlg(null); setTyped(""); }} onConfirm={() => typed === "EMERGENCY" && run(() => api("/api/emergency/start", { method: "POST", body: JSON.stringify({ confirm: typed }) }), "Emergency broadcast started")}>
        <p>This plays &quot;{settings.announcement_title}&quot; on the PA now, over everything else. It is recorded in the activity log under your name.</p>
        <label htmlFor="em-type" className="label">Type EMERGENCY to confirm</label>
        <input id="em-type" className="input" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
      </ConfirmationDialog>
      <ConfirmationDialog open={dlg === "stop"} title="Stop the emergency broadcast?" confirmLabel="Stop" tone="danger" busy={busy}
        onCancel={() => setDlg(null)} onConfirm={() => run(() => api("/api/emergency/stop", { method: "POST", body: JSON.stringify({ confirmed: true }) }), "Emergency broadcast stopped")}>
        <p>The PA returns to its normal programme. This is recorded under your name.</p>
      </ConfirmationDialog>
    </div>
  );
}
