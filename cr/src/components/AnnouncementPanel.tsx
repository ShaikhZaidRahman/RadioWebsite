"use client";
import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import { api, PRESETS_CHANGED, usePoll } from "@/lib/client";
import { canUser } from "@/lib/permissions";
import { DESTINATION_LABEL, type AnnouncementRow, type Destination, type DestinationPreset, type Priority, type Role } from "@/lib/types";
import { ConfirmationDialog } from "./ConfirmationDialog";
import { DestinationSelector } from "./DestinationSelector";
import { useNotify } from "./NotificationSystem";
import { PrioritySelector } from "./PrioritySelector";
import { useStation } from "./StationProvider";

export function AnnouncementPanel({ role, canForce, onTriggered }: { role: Role; canForce: boolean; onTriggered: () => void }) {
  const { data } = usePoll<{ announcements: AnnouncementRow[] }>("/api/announcements", 15000);
  const station = useStation();
  const notify = useNotify();
  const presetPoll = usePoll<{ presets: DestinationPreset[] }>("/api/presets", 30000);
  const presets = presetPoll.data?.presets ?? [];
  const reloadPresets = presetPoll.reload;
  useEffect(() => { window.addEventListener(PRESETS_CHANGED, reloadPresets); return () => window.removeEventListener(PRESETS_CHANGED, reloadPresets); }, [reloadPresets]);
  const [presetId, setPresetId] = useState("");
  // Expired clips are not offered (the server refuses them anyway).
  const active = (data?.announcements ?? []).filter((a) => a.status === "active" && !a.expired);
  const [id, setId] = useState<number | null>(null);
  const [destination, setDestination] = useState<Destination>("BOTH");
  const [priority, setPriority] = useState<Priority>("normal");
  // Must come after `destination` is declared: with at least one preset this callback runs on the first render (a "before initialization" crash otherwise).
  const preset = presets.find((p) => String(p.id) === presetId && p.destination === destination);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (id === null && active.length) setId(active[0].id); }, [active, id]);
  const selected = active.find((a) => a.id === id);
  const canTrigger = canUser({ role, canForce }, "announcement:trigger");
  const canPriority = canUser({ role, canForce }, "announcement:force");

  const send = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await api("/api/queue", { method: "POST", body: JSON.stringify({ announcementId: selected.id, destination, ...(preset ? { presetId: preset.id } : {}), priority, confirmed: priority === "priority" }) });
      notify("success", `Queued "${selected.title}" for ${DESTINATION_LABEL[destination]}${station.data?.backend.simulated ? " (not connected to the broadcast system: nothing is broadcast)" : ""}.`);
      setConfirm(false); onTriggered(); station.reload();
    } catch (e) { notify("error", e instanceof Error ? e.message : "Could not queue announcement"); setConfirm(false); }
    finally { setBusy(false); }
  };

  return (
    <section className="panel" aria-label="Trigger announcement">
      <div className="panel-h"><span>Trigger announcement</span></div>
      <div className="space-y-4 p-4">
        {!canTrigger && <p className="note border-secondary bg-secondary text-on-surface">Your role (RJ) is read-only. Ask an operator to trigger announcements.</p>}
        <div>
          <label htmlFor="ann" className="label">Announcement</label>
          <select id="ann" className="input" value={id ?? ""} onChange={(e) => setId(Number(e.target.value))} disabled={!canTrigger || !active.length}>
            {!active.length && <option value="">No active announcements. Activate one in the audio library.</option>}
            {active.map((a) => <option key={a.id} value={a.id}>{a.title} ({a.category})</option>)}
          </select>
          {selected && (
            <div className="mt-2 space-y-1">
              {selected.description && <p className="text-xs text-muted">{selected.description}</p>}
              <audio controls preload="none" className="h-9 w-full" src={`/api/announcements/${selected.id}/audio`} key={selected.id} />
            </div>
          )}
        </div>
        {presets.length > 0 && (
          <div><label htmlFor="preset" className="label">Saved destination</label>
            <select id="preset" className="input" value={preset ? presetId : ""} disabled={!canTrigger}
              onChange={(e) => { setPresetId(e.target.value); const p = presets.find((x) => String(x.id) === e.target.value); if (p) setDestination(p.destination); }}>
              <option value="">Choose below</option>{presets.map((p) => <option key={p.id} value={p.id}>{p.name} ({DESTINATION_LABEL[p.destination]})</option>)}</select></div>)}
        <DestinationSelector value={destination} onChange={setDestination} disabled={!canTrigger} />
        <PrioritySelector value={priority} onChange={setPriority} disabled={!canTrigger} allowPriority={canPriority} />
        {canTrigger && !canPriority && <p className="note border-line bg-surface-mid text-xs text-muted" data-testid="force-denied">Forced announcements are limited to named users, and you have not been granted that permission. Ask an administrator.</p>}
        {canPriority && <p className="text-xs text-secondary-soft" data-testid="force-allowed">You hold the forced-announcement permission. Every forced send is recorded under your name.</p>}
        <button className={priority === "priority" ? "btn-warn w-full" : "btn-primary w-full"} disabled={!canTrigger || !selected || busy}
          onClick={() => (priority === "priority" ? setConfirm(true) : send())}>
          <Send size={16} />{priority === "priority" ? "Send priority announcement…" : "Queue announcement"}
        </button>
      </div>
      <ConfirmationDialog open={confirm} title="Send priority announcement?" confirmLabel="Yes, send priority" busy={busy} onConfirm={send} onCancel={() => setConfirm(false)}>
        <p><strong className="text-on-surface">{selected?.title}</strong> will go to <strong className="text-on-surface">{DESTINATION_LABEL[destination]}</strong> and jump ahead of other pending items.</p>
        <p className="text-muted">{station.data?.backend.simulated ? "Not connected to the broadcast system: nothing is broadcast and nothing is interrupted." : "Priority sends a forced announcement: it cuts in immediately on the chosen outputs, replacing music and any live DJ until it ends."}</p>
      </ConfirmationDialog>
    </section>
  );
}
