"use client";
import { fmtTime } from "@/lib/client";
import { NowPlayingCard } from "./NowPlayingCard";
import { StationStatusCard } from "./StationStatusCard";
import { useStation } from "./StationProvider";

export function MonitoringView() {
  const { data } = useStation();
  const s = data?.station;
  const rows: [string, string][] = s ? [
    ["Data source", s.mode === "live" ? "AzuraCast API (server-side)" : "Built-in demo data"],
    ["Stream availability", s.streamOk === null ? "Not checked" : s.streamOk ? "Reachable" : "Unreachable"],
    ["DJ / RJ connection", s.isLiveDj ? `Live: ${s.djName}` : "No live DJ (AutoDJ)"],
    ["Current playlist", s.nowPlaying?.playlist || "Not reported"],
    ["Station uptime", s.uptime ?? "Not provided by the AzuraCast now-playing API"],
    ["Fallback status", s.fallbackActive === null ? "Not reported by API" : s.fallbackActive ? "Fallback active" : "Normal"],
    ["Last API synchronisation", fmtTime(s.fetchedAt)],
    ["Announcement backend", data ? `${data.backend.name}${data.backend.simulated ? " (not connected to the broadcast system: nothing is broadcast)" : data.backend.reachable === false ? " (UNREACHABLE)" : data.backend.reachable ? " (reachable)" : ""}${data.backend.note ? `. ${data.backend.note}` : ""}` : ""],
  ] : [];
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2"><StationStatusCard /><NowPlayingCard /></div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <section className="panel"><div className="panel-h">System details</div>
        <dl className="divide-y divide-line px-4">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2 text-sm"><dt className="shrink-0 text-muted">{k}</dt><dd className="min-w-0 break-words text-right font-mono text-xs text-on-surface">{v}</dd></div>)}</dl></section>
      <section className="panel"><div className="panel-h">Recently played</div>
        <ul className="divide-y divide-line px-4">{s?.history.length ? s.history.map((h, i) => <li key={i} className="flex gap-3 py-2 text-sm"><span className="shrink-0 font-mono text-xs text-subtle">{fmtTime(h.playedAt)}</span><span className="min-w-0 break-words text-on-surface">{h.title} <span className="text-muted">· {h.artist}</span></span></li>) : <li className="py-3 text-sm text-subtle">No history reported.</li>}</ul></section>
      </div>
    </div>
  );
}
