"use client";
import { useEffect, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, FlaskConical, LogOut, Megaphone, Menu } from "lucide-react";
import { api } from "@/lib/client";
import { ROLE_LABEL } from "@/lib/permissions";
import type { SessionUser } from "@/lib/types";
import { useStation } from "./StationProvider";

export function Header({ user, menuButton, menuOpen, onMenu }: { user: SessionUser; menuButton: RefObject<HTMLButtonElement | null>; menuOpen: boolean; onMenu: () => void }) {
  const { data } = useStation();
  const router = useRouter();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const st = data?.station;
  const live = st?.isLiveDj;
  const logout = async () => { await api("/api/auth/logout", { method: "POST" }); router.push("/login"); router.refresh(); };
  const warn = "chip-red whitespace-normal";
  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-surface-low px-3 py-2">
      <button ref={menuButton} type="button" className="btn-ghost order-1 px-2 lg:hidden" onClick={onMenu} aria-label="Open menu" aria-expanded={menuOpen} aria-controls="main-nav"><Menu size={18} /></button>
      {/* On narrow screens the status chips drop to their own row, so no warning is ever hidden. */}
      <div className="order-3 flex min-w-0 basis-full flex-wrap items-center gap-2 xl:order-2 xl:basis-0 xl:grow">
        <span className={live ? "chip-green" : "chip-navy"}>
          <span className={`h-2 w-2 rounded-full ${live ? "bg-green-text" : "bg-secondary-soft"}`} />
          {live ? `LIVE: ${st?.djName}` : "AUTO-DJ"}
        </span>
        {st && st.mode === "demo" && <span className="chip-amber" title={st.reason ?? ""}><FlaskConical size={14} />DEMO / OFFLINE MODE</span>}
        {data && !data.backend.simulated && data.backend.reachable !== false && <span className="chip-green" title="Announcements are sent to the Liquidsoap control service. Completion is reported by Liquidsoap."><Megaphone size={14} />ANNOUNCEMENTS LIVE (LIQUIDSOAP)</span>}
        {data && !data.backend.simulated && data.backend.reachable === false && <span className={warn} title={data.backend.reachableMessage ?? ""}><AlertCircle size={14} className="shrink-0" />LIQUIDSOAP UNREACHABLE: ANNOUNCEMENTS WILL FAIL</span>}
        {data && data.worker.mode !== "external" && data.worker.mode !== "embedded" && !data.worker.running && <span className={warn} title="WORKER_MODE=off and no worker process is running.">QUEUE WORKER OFF: ANNOUNCEMENTS WILL NOT ADVANCE</span>}
        {data && data.worker.mode !== "off" && !data.worker.running && <span className={warn} title={data.worker.lastBeatAt ? `Last heartbeat ${data.worker.lastBeatAt}` : "No heartbeat yet. Start the app server, or run `npm run worker` when WORKER_MODE=external."}>QUEUE WORKER NOT RUNNING: ANNOUNCEMENTS WILL NOT ADVANCE</span>}
      </div>
      <div className="order-2 ml-auto flex items-center gap-3 xl:order-3">
        <time className="hidden font-mono text-xs text-on-surface sm:block" suppressHydrationWarning>{now ? now.toLocaleTimeString([], { hour12: false }) : "--:--:--"}</time>
        <div className="flex items-center gap-2 sm:border-l sm:border-line sm:pl-3">
          <span className="max-w-[9rem] truncate text-sm font-semibold text-on-surface">{user.displayName}</span>
          <span className="badge bg-secondary text-secondary-soft">{ROLE_LABEL[user.role]}</span>
        </div>
        <button onClick={logout} className="btn-ghost px-2 md:px-3" aria-label="Sign out" title="Sign out"><LogOut size={16} /><span className="hidden md:inline">Sign out</span></button>
      </div>
    </header>
  );
}
