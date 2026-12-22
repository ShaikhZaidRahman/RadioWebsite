"use client";
import { useState } from "react";
import { api, usePoll } from "@/lib/client";
import { useNotify } from "./NotificationSystem";

interface Rj { id: number; name: string; username: string; allowed: boolean }

/** Operators and administrators choose which RJs may use the microphone. */
export function MicAccess() {
  const notify = useNotify();
  const { data, reload } = usePoll<{ rjs: Rj[] }>("/api/live/access", 5000);
  // the tick shows the choice at once; the server list takes over again after it has been reloaded (or if saving fails)
  const [saving, setSaving] = useState<{ id: number; allowed: boolean } | null>(null);
  const set = async (r: Rj, allowed: boolean) => {
    setSaving({ id: r.id, allowed });
    try {
      await api("/api/live/access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: r.id, allowed }) });
      notify("success", `Microphone ${allowed ? "allowed" : "removed"} for ${r.name}`);
    } catch (e) { notify("error", e instanceof Error ? e.message : "Could not save"); } finally { await reload(); setSaving(null); }
  };
  return (
    <section className="panel" aria-labelledby="mic-access-h" data-testid="mic-access">
      <div className="panel-h" id="mic-access-h">Who may use the microphone</div>
      <div className="px-4 py-3 text-sm">
        {!data ? <p className="text-subtle">Checking…</p> : data.rjs.length === 0 ? <p className="text-subtle">There are no RJ accounts yet.</p>
          : <ul>{data.rjs.map((r) => (
            <li key={r.id}><label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="h-5 w-5" checked={saving?.id === r.id ? saving.allowed : r.allowed} disabled={saving !== null} onChange={(e) => void set(r, e.target.checked)} data-testid={`mic-allow-${r.username}`} />
              <span>{r.name} <span className="text-subtle">({r.username})</span></span>
            </label></li>))}</ul>}
      </div>
    </section>
  );
}
