"use client";
import type { ReactNode } from "react";
import { Users, Wifi, WifiOff } from "lucide-react";
import { fmtTime } from "@/lib/client";
import { useStation } from "./StationProvider";
import { SkeletonRows } from "./Spinner";

const Row = ({ k, children }: { k: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-3 py-1.5 text-sm"><dt className="text-muted">{k}</dt><dd className="text-right text-on-surface">{children}</dd></div>
);

export function StationStatusCard() {
  const { data, error } = useStation();
  const s = data?.station;
  return (
    <section className="panel" aria-label="Station status">
      <div className="panel-h"><span>Station status</span>
        {s && <span className={`badge ${s.mode === "live" ? "bg-green-bg text-green-text" : "bg-amber-bg text-amber-text"}`}>{s.mode === "live" ? "LIVE DATA" : "NOT CONNECTED"}</span>}</div>
      <div className="px-4 py-2">
        {error && <p className="py-2 text-sm text-red-text">Control room API error: {error}</p>}
        {!s && !error && <SkeletonRows rows={3} label="Loading station status" />}
        {s && s.mode === "demo" && <p className="py-2 text-sm text-subtle" data-testid="station-not-connected">Not connected to AzuraCast. No station data is shown.</p>}
        {s && s.mode !== "demo" && (
          <>
            <div className="my-2 flex items-center justify-between gap-3">
              <span className={s.online ? "chip-green" : "chip-red"}>{s.online ? <Wifi size={14} /> : <WifiOff size={14} />}{s.online ? "ONLINE" : "OFFLINE"}</span>
              <span className="truncate text-xs text-muted">{s.stationName}</span>
            </div>
            <dl className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-surface-mid p-3"><dt className="kicker flex items-center gap-1"><Users size={14} />Listeners</dt><dd className="font-display text-2xl font-bold text-on-surface">{s.listeners ?? "n/a"}</dd></div>
              <div className="rounded-lg bg-surface-mid p-3"><dt className="kicker">Current RJ</dt><dd className="mt-1 break-words text-base font-semibold text-on-surface">{s.isLiveDj ? s.djName : "AutoDJ (no live RJ)"}</dd></div>
            </dl>
            <dl className="mt-2 divide-y divide-line">
              <Row k="Stream connection">{s.streamOk === null ? <span className="text-subtle">Not checked</span> : s.streamOk ? <span className="text-green-text">Reachable</span> : <span className="text-red-text">Unreachable</span>}</Row>
              <Row k="Last update"><span className="font-mono text-xs">{fmtTime(s.fetchedAt)}</span></Row>
            </dl>
            {s.reason && <p className="note my-2 border-status-amber bg-amber-bg text-xs text-amber-text">{s.reason}</p>}
          </>
        )}
      </div>
    </section>
  );
}
