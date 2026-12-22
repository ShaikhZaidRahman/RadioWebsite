"use client";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { api, PRESETS_CHANGED, usePoll } from "@/lib/client";
import { DESTINATION_LABEL, DESTINATIONS, type Destination, type DestinationPreset } from "@/lib/types";
import { useNotify } from "./NotificationSystem";
import { Spinner } from "./Spinner";

/** Administrator: saved destination presets. A preset stores where an announcement goes, never its priority. */
export function PresetsPanel() {
  const { data, reload } = usePoll<{ presets: DestinationPreset[] }>("/api/presets", 30000);
  const notify = useNotify();
  const [name, setName] = useState("");
  const [dest, setDest] = useState<Destination>("BOTH");
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); try { await fn(); notify("success", ok); reload(); window.dispatchEvent(new Event(PRESETS_CHANGED)); } catch (e) { notify("error", e instanceof Error ? e.message : "Failed"); } finally { setBusy(false); } };
  return (
    <section className="panel" aria-label="Destination presets">
      <div className="panel-h"><span>Destination presets</span><span className="font-mono text-xs font-normal text-subtle">{data?.presets.length ?? 0} saved</span></div>
      <div className="space-y-3 p-4">
        <p className="text-xs text-subtle">A preset saves a destination under a name (for example &quot;Hostel speakers&quot;). Operators pick it when sending or scheduling. It never carries priority: forced announcements keep their own permission and confirmation.</p>
        <ul className="divide-y divide-line">
          {data?.presets.length === 0 && <li className="text-sm text-muted">No presets yet.</li>}
          {data?.presets.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 basis-full truncate text-sm text-on-surface sm:basis-64">{p.name}</span>
              <select className="input !w-52 max-w-full" aria-label={`Destination of preset ${p.name}`} value={p.destination}
                onChange={(e) => run(() => api(`/api/presets/${p.id}`, { method: "PUT", body: JSON.stringify({ name: p.name, destination: e.target.value }) }), `Preset "${p.name}" updated`)}>
                {DESTINATIONS.map((d) => <option key={d} value={d}>{DESTINATION_LABEL[d]}</option>)}</select>
              <button className="btn-ghost px-2 py-1 text-red-text" aria-label={`Delete preset ${p.name}`} onClick={() => run(() => api(`/api/presets/${p.id}`, { method: "DELETE" }), `Preset "${p.name}" deleted`)}><Trash2 size={14} /></button>
            </li>))}
        </ul>
        <div className="grid gap-2 border-t border-line pt-3 sm:grid-cols-[1fr_auto_auto]">
          <div><label htmlFor="pr-name" className="label">New preset name</label><input id="pr-name" className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></div>
          <div><label htmlFor="pr-dest" className="label">Destination</label><select id="pr-dest" className="input" value={dest} onChange={(e) => setDest(e.target.value as Destination)}>{DESTINATIONS.map((d) => <option key={d} value={d}>{DESTINATION_LABEL[d]}</option>)}</select></div>
          <div className="flex items-end"><button className="btn-primary" aria-busy={busy} disabled={busy || name.trim().length < 2}
            onClick={() => run(async () => { await api("/api/presets", { method: "POST", body: JSON.stringify({ name, destination: dest }) }); setName(""); }, "Preset saved")}>{busy && <Spinner size={14} />}Save preset</button></div>
        </div>
      </div>
    </section>
  );
}
