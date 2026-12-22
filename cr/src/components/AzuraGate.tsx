"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, PlugZap } from "lucide-react";
import { api } from "@/lib/client";
import { useStation } from "./StationProvider";

/** What the gate knows once the station status says AzuraCast is not connected. Never holds a secret: the origin has no credentials and the reason is cleaned on the server. */
export interface GateInfo { configured: boolean; origin: string | null; reason: string | null }

/** Consecutive "not connected" answers needed before the dim layer appears, once the station has been connected in this tab.
 *  A first answer that already says "not connected", or "not configured" (a setting, it cannot flicker), shows at once. */
export const GATE_FAILED_POLLS = 2;

/**
 * Decides from the existing station poll (StationProvider, every 5 s: no second poller) whether to show the "AzuraCast not connected" layer.
 * usePoll only re-renders when the answer changed, and a demo snapshot carries a new fetchedAt on every poll, so a new fetchedAt = one more answer.
 */
export function useAzuraGate(): GateInfo | null {
  const { data } = useStation();
  const [info, setInfo] = useState<GateInfo | null>(null);
  const failed = useRef(0), everLive = useRef(false), stamp = useRef<string | null>(null);
  useEffect(() => {
    const s = data?.station;
    if (!data || !s) return; // nothing is shown before the first status answer: no flicker on load
    if (s.mode === "live") { failed.current = 0; everLive.current = true; stamp.current = s.fetchedAt; setInfo(null); return; }
    if (s.fetchedAt !== stamp.current) { stamp.current = s.fetchedAt; failed.current += 1; }
    const need = !data.azuraConfigured ? 1 : everLive.current ? GATE_FAILED_POLLS : 1;
    if (failed.current >= need) setInfo({ configured: data.azuraConfigured, origin: data.azuraOrigin, reason: s.reason });
  }, [data]);
  return info;
}

export function AzuraGateModal({ info }: { info: GateInfo }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null), out = useRef<HTMLButtonElement>(null);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => { if (before && document.contains(before) && before !== document.body) before.focus(); };
  }, []);
  const signOut = async () => { setLeaving(true); try { await api("/api/auth/logout", { method: "POST" }); } finally { router.push("/login"); router.refresh(); } };
  // Not a dialog the user closes: no Escape, no close button. Tab stays on the only control; everything behind is inert.
  const onKey = (e: React.KeyboardEvent) => { if (e.key === "Tab") { e.preventDefault(); out.current?.focus(); } };
  const reason = info.reason ? info.reason.replace(/^Could not reach AzuraCast:\s*/i, "") : "";
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4" data-testid="azura-gate">
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="azura-gate-title" aria-describedby="azura-gate-text" tabIndex={-1} onKeyDown={onKey}
        className="w-full max-w-md rounded-lg border border-outline bg-surface-low p-5 shadow-xl outline-none" data-testid="azura-gate-dialog">
        <div className="flex items-start gap-3">
          <PlugZap size={22} className="mt-0.5 shrink-0 text-amber-text" aria-hidden />
          <div className="min-w-0">
            <h2 id="azura-gate-title" className="font-display text-lg font-bold text-on-surface">AzuraCast is not connected</h2>
            <div id="azura-gate-text" className="mt-2 space-y-2 break-words text-sm text-muted">
              {info.configured
                ? <><p data-testid="azura-gate-message">AzuraCast is not reachable at {info.origin ?? "the configured address"}. Check that it is running.</p>{reason && <p className="font-mono text-xs" data-testid="azura-gate-reason">{reason}</p>}</>
                : <p data-testid="azura-gate-message">AzuraCast is not connected. Set AZURACAST_BASE_URL and AZURACAST_STATION_ID in cr/.env.local and restart.</p>}
              <p className="text-xs text-subtle">This message goes away by itself as soon as the connection is up. No now-playing information is shown while it is missing.</p>
            </div>
          </div>
        </div>
        <div className="mt-4 flex justify-end">
          <button ref={out} type="button" className="btn-ghost" onClick={signOut} disabled={leaving}><LogOut size={16} />Sign out</button>
        </div>
      </div>
    </div>
  );
}
