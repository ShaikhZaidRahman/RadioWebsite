"use client";
import { useStation } from "./StationProvider";

function Item({ label, state, text }: { label: string; state: "on" | "off" | "unknown"; text: string }) {
  const color = state === "on" ? "bg-status-green" : state === "off" ? "bg-outline" : "bg-status-amber";
  return (
    <li className="flex items-center justify-between gap-3 py-2 text-sm">
      <span className="flex items-center gap-2 text-muted"><span className={`h-2.5 w-2.5 rounded-full ${color}`} />{label}</span>
      <span className={`min-w-0 break-words text-right font-mono text-xs font-semibold ${state === "on" ? "text-green-text" : "text-on-surface"}`}>{text}</span>
    </li>
  );
}

export function BroadcastStatusCard() {
  const { data } = useStation();
  const s = data?.station?.mode === "demo" ? undefined : data?.station; // template station data is never shown
  const notConnected = data?.station?.mode === "demo";
  const playing = data?.announcement.playing;
  return (
    <section className="panel" aria-label="Broadcasting status">
      <div className="panel-h"><span>Broadcasting status</span></div>
      <ul className="divide-y divide-line px-4 py-1">
        <Item label="Scheduled playlist" state={s ? (!s.isLiveDj && s.nowPlaying?.playlist ? "on" : "off") : "unknown"} text={s ? (!s.isLiveDj && s.nowPlaying?.playlist ? s.nowPlaying.playlist : "Not active") : notConnected ? "Not connected" : "…"} />
        <Item label="Live RJ connected" state={s ? (s.isLiveDj ? "on" : "off") : "unknown"} text={s?.isLiveDj ? s.djName ?? "Yes" : notConnected ? "Not connected" : "No"} />
        <Item label="Announcement playing" state={playing ? "on" : "off"} text={playing ? `${playing.title}` : `None${data?.announcement.pending ? ` · ${data.announcement.pending} pending` : ""}`} />
        <Item label="Station fallback" state={s?.fallbackActive === null || !s ? "unknown" : s.fallbackActive ? "on" : "off"} text={notConnected ? "Not connected" : !s || s.fallbackActive === null ? "Not reported by API" : s.fallbackActive ? "Fallback active" : "Normal"} />
      </ul>
    </section>
  );
}
