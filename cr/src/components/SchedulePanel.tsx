"use client";
import { useState } from "react";
import { X } from "lucide-react";
import { api, fmtTime, usePoll } from "@/lib/client";
import { can, canUser } from "@/lib/permissions";
import { DESTINATION_LABEL, DESTINATIONS, type AnnouncementRow, type Destination, type DestinationPreset, type Priority, type Role, type ScheduleRow } from "@/lib/types";
import { ConfirmationDialog } from "./ConfirmationDialog";
import { useNotify } from "./NotificationSystem";

export function SchedulePanel({ role, canForce }: { role: Role; canForce: boolean }) {
  const { data, reload } = usePoll<{ schedule: ScheduleRow[] }>("/api/schedule", 5000);
  const lib = usePoll<{ announcements: AnnouncementRow[] }>("/api/announcements", 30000);
  const notify = useNotify();
  const manage = can(role, "schedule:manage");
  const mayForce = canUser({ role, canForce }, "announcement:force");
  const presets = usePoll<{ presets: DestinationPreset[] }>("/api/presets", 30000).data?.presets ?? [];
  const [presetId, setPresetId] = useState("");
  const [dest, setDest] = useState<Destination>("BOTH");
  const preset = presets.find((p) => String(p.id) === presetId && p.destination === dest);
  const active = (lib.data?.announcements ?? []).filter((a) => a.status === "active" && !a.expired);
  const [annId, setAnnId] = useState("");
  const [pri, setPri] = useState<Priority>("normal");
  const [runAt, setRunAt] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      // A forced (priority) entry carries the explicit confirmation the server requires.
      await api("/api/schedule", { method: "POST", body: JSON.stringify({ announcementId: Number(annId || active[0]?.id), destination: dest, ...(preset ? { presetId: preset.id } : {}), priority: pri, confirmed: pri === "priority", runAt: new Date(runAt).toISOString() }) });
      notify("success", "Scheduled. The background queue worker will queue it when it is due (nothing needs to be open)."); setRunAt(""); reload();
    } catch (e) { notify("error", e instanceof Error ? e.message : "Could not schedule"); }
    finally { setBusy(false); setConfirm(false); }
  };
  const cancel = async (s: ScheduleRow) => {
    try { await api(`/api/schedule/${s.id}`, { method: "DELETE" }); notify("success", `Cancelled "${s.title}"`); reload(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Could not cancel"); }
  };
  return (
    <div className="space-y-4">
      {manage && (
        <section className="panel" aria-label="New scheduled announcement">
          <div className="panel-h"><span>Schedule an announcement</span></div>
          <div className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-4">
            <div className="min-w-0"><label htmlFor="s-ann" className="label">Announcement</label><select id="s-ann" className="input" value={annId} onChange={(e) => setAnnId(e.target.value)}>{active.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select></div>
            {presets.length > 0 && <div><label htmlFor="s-preset" className="label">Saved destination</label><select id="s-preset" className="input" value={preset ? presetId : ""} onChange={(e) => { setPresetId(e.target.value); const p = presets.find((x) => String(x.id) === e.target.value); if (p) setDest(p.destination); }}><option value="">Choose at right</option>{presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>}
            <div><label htmlFor="s-dest" className="label">Destination</label><select id="s-dest" className="input" value={dest} onChange={(e) => setDest(e.target.value as Destination)}>{DESTINATIONS.map((d) => <option key={d} value={d}>{DESTINATION_LABEL[d]}</option>)}</select></div>
            <div><label htmlFor="s-pri" className="label">Priority</label><select id="s-pri" className="input" value={pri} onChange={(e) => setPri(e.target.value as Priority)}><option value="normal">Normal</option><option value="priority" disabled={!mayForce}>{mayForce ? "Priority (forced)" : "Priority (not permitted)"}</option></select></div>
            <div><label htmlFor="s-at" className="label">Run at</label><input id="s-at" type="datetime-local" className="input" value={runAt} onChange={(e) => setRunAt(e.target.value)} /></div>
            <div className="md:col-span-2 xl:col-span-4"><button className="btn-primary" onClick={() => (pri === "priority" ? setConfirm(true) : create())} disabled={!runAt || !active.length || busy}>{pri === "priority" ? "Add priority entry…" : "Add to schedule"}</button></div>
          </div>
        </section>
      )}
      <ConfirmationDialog open={confirm} title="Schedule a priority announcement?" confirmLabel="Yes, schedule priority" busy={busy} onConfirm={create} onCancel={() => setConfirm(false)}>
        <p>At the chosen time this will be sent as a <strong className="text-on-surface">forced</strong> announcement. With a live backend it cuts in immediately, replacing music and any live DJ until it ends. When not connected to the broadcast system, nothing is broadcast.</p>
      </ConfirmationDialog>
      <section className="panel" aria-label="Schedule">
        <div className="panel-h"><span>Scheduled announcements</span></div>
        <div className="px-1 pb-2">
          <table className="rtable w-full">
            <thead><tr className="border-b border-line"><th className="th">Run at</th><th className="th">Title</th><th className="th">Destination</th><th className="th">Priority</th><th className="th">By</th><th className="th">Status</th><th className="th"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody className="divide-y divide-line">
              {data && data.schedule.length === 0 && <tr><td colSpan={7} className="td text-subtle">Nothing scheduled.</td></tr>}
              {data?.schedule.map((s) => (
                <tr key={s.id}><td data-label="Run at" className="td font-mono text-xs">{fmtTime(s.run_at)}</td><td data-label="Title" className="td font-medium text-on-surface">{s.title}</td><td data-label="Destination" className="td">{DESTINATION_LABEL[s.destination]}</td>
                  <td data-label="Priority" className="td">{s.priority === "priority" ? <span className="badge bg-secondary text-secondary-soft">Priority</span> : "Normal"}</td><td data-label="By" className="td">{s.created_by}</td>
                  <td data-label="Status" className="td"><span className="badge bg-surface-high text-muted">{s.status}</span></td>
                  <td className="td">{manage && s.status === "scheduled" && <button className="btn-ghost px-2 py-1 text-red-text" onClick={() => cancel(s)}><X size={14} />Cancel</button>}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="text-xs text-subtle">Due entries are queued by the server-side worker (nothing needs to be open). An entry found more than 5 minutes late, for example after downtime, is skipped and logged as missed.</p>
    </div>
  );
}
