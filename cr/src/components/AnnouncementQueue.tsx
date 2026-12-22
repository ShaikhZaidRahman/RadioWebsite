"use client";
import { useImperativeHandle, forwardRef, useState } from "react";
import { X } from "lucide-react";
import { api, fmtTime, usePoll } from "@/lib/client";
import { can } from "@/lib/permissions";
import { DESTINATION_LABEL, type QueueRow, type QueueStatus, type Role } from "@/lib/types";
import { ConfirmationDialog } from "./ConfirmationDialog";
import { useNotify } from "./NotificationSystem";

const STATUS: Record<QueueStatus, string> = {
  pending: "bg-amber-bg text-amber-text", playing: "bg-green-bg text-green-text", completed: "bg-green-bg text-green-text",
  cancelled: "bg-surface-high text-muted", failed: "bg-red-bg text-red-text",
};

export const AnnouncementQueue = forwardRef<{ reload: () => void }, { role: Role; limit?: number }>(function AnnouncementQueue({ role, limit }, ref) {
  const { data, reload } = usePoll<{ queue: QueueRow[] }>("/api/queue", 3000);
  const notify = useNotify();
  const [target, setTarget] = useState<QueueRow | null>(null);
  useImperativeHandle(ref, () => ({ reload }));
  const rows = (data?.queue ?? []).slice(0, limit ?? 50);

  const cancel = async () => {
    if (!target) return;
    try { await api(`/api/queue/${target.id}`, { method: "DELETE" }); notify("success", `Cancelled "${target.title}"`); reload(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Could not cancel"); }
    setTarget(null);
  };
  return (
    <section className="panel" aria-label="Announcement queue">
      <div className="panel-h"><span>Announcement queue</span><span className="text-xs font-normal text-muted">{rows.filter((r) => r.status === "pending").length} pending</span></div>
      <div className="px-1 pb-2">
        <table className="rtable w-full">
          <thead><tr className="border-b border-line"><th className="th">Title</th><th className="th">Destination</th><th className="th">Priority</th><th className="th">Requested by</th><th className="th">Created</th><th className="th">Status</th><th className="th">Result</th><th className="th"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-line">
            {rows.length === 0 && <tr><td colSpan={8} className="td text-subtle">Nothing queued yet. Trigger an announcement to see it here.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id}>
                <td data-label="Title" className="td font-medium text-on-surface">{r.title}</td>
                <td data-label="Destination" className="td">{DESTINATION_LABEL[r.destination]}</td>
                <td data-label="Priority" className="td">{r.priority === "priority" ? <span className="badge bg-secondary text-secondary-soft">Priority</span> : "Normal"}</td>
                <td data-label="Requested by" className="td">{r.requested_by}</td>
                <td data-label="Created" className="td font-mono text-xs">{fmtTime(r.created_at)}</td>
                <td data-label="Status" className="td"><div className="flex flex-wrap gap-1"><span className={`badge ${STATUS[r.status]}`}>{r.status}</span>{r.mode === "simulated" && <span className="badge bg-amber-bg text-amber-text">simulated</span>}</div></td>
                <td data-label="Result" className="td max-w-[220px] text-xs text-muted">{r.result ?? "Waiting"}</td>
                <td className="td">{r.status === "pending" && can(role, "queue:cancel") && <button className="btn-ghost px-2 py-1 text-red-text" onClick={() => setTarget(r)} aria-label={`Cancel ${r.title}`}><X size={14} />Cancel</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ConfirmationDialog open={!!target} title="Cancel this announcement?" confirmLabel="Remove from queue" tone="danger" onConfirm={cancel} onCancel={() => setTarget(null)}>
        <p>&quot;{target?.title}&quot; has not played yet and will be removed from the queue.</p>
      </ConfirmationDialog>
    </section>
  );
});
