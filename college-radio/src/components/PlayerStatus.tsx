"use client";
import { usePlayer } from "./PlayerProvider";
import { cx } from "./ui";
const label: Record<string, string> = { idle: "Ready", loading: "Connecting…", playing: "Connected", reconnecting: "Connection lost, reconnecting…", error: "Can't reach the stream. Check your connection, then press play." };
export function PlayerStatus({ className }: { className?: string }) {
  const { status, transport, source } = usePlayer(); const live = source.kind === "live";
  const bad = live && (status === "error" || status === "reconnecting");
  return <p role="status" data-status={status} data-transport={transport ?? ""} className={cx("font-body text-body-sm", bad ? "rounded-sm border border-live-signal px-gutter-md py-gutter-sm text-primary-soft" : "text-on-surface-muted", className)}>{live ? label[status] : "Playing a podcast. Press Listen live to switch."}{live && status === "playing" && transport ? ` (${transport === "hls" ? "HLS" : "direct stream"})` : ""}</p>;
}
