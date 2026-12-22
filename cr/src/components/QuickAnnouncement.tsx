"use client";
import { useState } from "react";
import { AlertTriangle, Megaphone } from "lucide-react";
import { api, usePoll } from "@/lib/client";
import { canUser } from "@/lib/permissions";
import { DESTINATION_LABEL, type Destination, type Priority, type Role } from "@/lib/types";
import { ConfirmationDialog } from "./ConfirmationDialog";
import { DestinationSelector } from "./DestinationSelector";
import { useNotify } from "./NotificationSystem";
import { PrioritySelector } from "./PrioritySelector";
import { Spinner } from "./Spinner";
import { useStation } from "./StationProvider";

interface Info { tts: { available: boolean; engine: string; simulated: boolean; message: string | null; voices: { id: string; label: string }[] }; maxChars: number; duck: { levelPercent: number; fadeDownSec: number; fadeUpSec: number }; liveEngine: boolean }

/** One flow: say what is to be announced, choose where, send. The engine lowers the music by itself while it plays. */
export function QuickAnnouncement({ role, canForce, onTriggered }: { role: Role; canForce: boolean; onTriggered: () => void }) {
  // Without the permission the endpoint answers 403: do not even ask (no request, no console error), show a read-only note and no controls.
  if (!canUser({ role, canForce }, "announcement:trigger")) return (
    <section className="panel" aria-label="Quick announcement" data-testid="quick-announcement">
      <div className="panel-h"><span>Quick announcement</span></div>
      <div className="p-4"><p className="note border-secondary bg-secondary text-on-surface" data-testid="quick-readonly">Your role (RJ) is read-only. Ask an operator to make announcements.</p></div>
    </section>
  );
  return <QuickAnnouncementForm role={role} canForce={canForce} onTriggered={onTriggered} />;
}

function QuickAnnouncementForm({ role, canForce, onTriggered }: { role: Role; canForce: boolean; onTriggered: () => void }) {
  const { data } = usePoll<Info>("/api/announcements/quick", 60000);
  const station = useStation();
  const notify = useNotify();
  const [text, setText] = useState("");
  const [destination, setDestination] = useState<Destination>("BOTH");
  const [priority, setPriority] = useState<Priority>("normal");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const canTrigger = canUser({ role, canForce }, "announcement:trigger");
  const canPriority = canUser({ role, canForce }, "announcement:force");
  const tts = data?.tts, max = data?.maxChars ?? 500, duck = data?.duck;
  const notConnected = station.data?.backend.simulated;

  const send = async () => {
    setBusy(true);
    try {
      const r = await api<{ simulatedSpeech: boolean }>("/api/announcements/quick", { method: "POST", body: JSON.stringify({ text, destination, priority, confirmed: priority === "priority" }) });
      notify("success", `Announcement queued for ${DESTINATION_LABEL[destination]}${r.simulatedSpeech ? " as a demo tone (not spoken words)" : ""}${notConnected ? ". Not connected to the broadcast system: nothing is broadcast" : ""}.`);
      setText(""); setConfirm(false); onTriggered(); station.reload();
    } catch (e) { notify("error", e instanceof Error ? e.message : "Could not send the announcement"); setConfirm(false); }
    finally { setBusy(false); }
  };

  return (
    <section className="panel" aria-label="Quick announcement" data-testid="quick-announcement">
      <div className="panel-h"><span>Quick announcement</span>{tts && <span className="badge bg-surface-high text-muted">voice: {tts.engine}</span>}</div>
      <div className="space-y-4 p-4">
        {!canTrigger && <p className="note border-secondary bg-secondary text-on-surface">Your role (RJ) is read-only. Ask an operator to make announcements.</p>}
        {tts && !tts.available && <div className="flex gap-2 rounded-lg border border-status-amber bg-amber-bg p-3 text-sm text-amber-text"><AlertTriangle size={16} className="mt-0.5 shrink-0" /><div><strong>Text-to-speech is not set up.</strong><br />{tts.message}</div></div>}
        {tts?.available && tts.simulated && <div className="flex gap-2 rounded-lg border border-outline bg-secondary p-3 text-sm text-secondary-soft" data-testid="quick-demo-note"><AlertTriangle size={16} className="mt-0.5 shrink-0" /><div><strong>Demo voice: the announcement will be a tone melody, not spoken words.</strong><br />Real speech needs Piper (see README, Text-to-speech). Piper has not been verified on this station yet.</div></div>}
        {tts?.available && !tts.simulated && <p className="text-xs text-subtle" data-testid="quick-piper-note">Spoken by Piper. Piper speech has not been verified on a real station yet: listen to the first announcements before relying on it.</p>}
        <div>
          <label htmlFor="quick-text" className="label">What should be announced?</label>
          <textarea id="quick-text" className="input" rows={4} maxLength={max} value={text} onChange={(e) => setText(e.target.value)} disabled={!canTrigger || !tts?.available} placeholder="Type the announcement exactly as it should be said." />
          <div className={`mt-1 text-right text-xs ${text.length > max * 0.9 ? "text-amber-text" : "text-subtle"}`}>{text.length} / {max}</div>
        </div>
        <DestinationSelector value={destination} onChange={setDestination} disabled={!canTrigger} />
        {canPriority && <PrioritySelector value={priority} onChange={setPriority} disabled={!canTrigger} allowPriority showHelp={false} />}
        <button className={priority === "priority" ? "btn-warn w-full" : "btn-primary w-full"} disabled={!canTrigger || !tts?.available || text.trim().length < 3 || busy}
          onClick={() => (priority === "priority" ? setConfirm(true) : send())}>
          {busy ? <><Spinner size={14} />Sending…</> : <><Megaphone size={16} />{priority === "priority" ? "Make priority announcement…" : "Make announcement"}</>}
        </button>
        <p className="text-xs text-subtle" data-testid="quick-duck-note">
          {priority === "priority"
            ? "Priority announcement: it replaces the music completely on the chosen outputs until it ends."
            : duck ? `While it plays the music is lowered to ${duck.levelPercent}% (fades down over ${duck.fadeDownSec} s before it starts and back up over ${duck.fadeUpSec} s after it ends), on the chosen outputs only. This happens by itself every time.` : "While it plays the music is lowered by itself."}
          {" "}Listeners on the website hear it a few seconds after the PA, because the web stream is buffered.
          {notConnected && " Not connected to the broadcast system: nothing is broadcast."}
        </p>
      </div>
      <ConfirmationDialog open={confirm} title="Send priority announcement?" confirmLabel="Yes, send priority" busy={busy} onConfirm={send} onCancel={() => setConfirm(false)}>
        <p>&ldquo;{text.trim().slice(0, 120)}&rdquo; will go to <strong className="text-on-surface">{DESTINATION_LABEL[destination]}</strong>.</p>
        <p className="text-muted">{notConnected ? "Not connected to the broadcast system: nothing is broadcast and nothing is interrupted." : "Priority sends a forced announcement: it cuts in immediately on the chosen outputs, replacing music and any live DJ until it ends."}</p>
      </ConfirmationDialog>
    </section>
  );
}
