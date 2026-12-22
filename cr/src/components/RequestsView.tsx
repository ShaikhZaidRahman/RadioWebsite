"use client";
import { useState } from "react";
import { Check, RotateCcw, Trash2, X } from "lucide-react";
import { api, fmtTime, usePoll } from "@/lib/client";
import { REQUEST_STATUSES, REQUEST_TRANSITIONS, type RequestStatus, type SongRequestRow } from "@/lib/types";
import { useNotify } from "./NotificationSystem";

const BADGE: Record<RequestStatus, string> = { pending: "bg-amber-bg text-amber-text", approved: "bg-green-bg text-green-text", rejected: "bg-surface-high text-muted", played: "bg-secondary text-primary-soft" };

export function RequestsView({ canModerate }: { canModerate: boolean }) {
  const [filter, setFilter] = useState<RequestStatus | "">("pending");
  const { data, error, reload } = usePoll<{ requests: SongRequestRow[]; pending: number }>(`/api/requests${filter ? `?status=${filter}` : ""}`, 5000);
  const notify = useNotify();
  const [movingId, setMovingId] = useState<number | null>(null);
  const move = async (r: SongRequestRow, status: RequestStatus) => {
    setMovingId(r.id); try { await api(`/api/requests/${r.id}`, { method: "PATCH", body: JSON.stringify({ from: r.status, status }) }); notify("success", `"${r.song}" is now ${status}`); reload(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Could not update"); reload(); }
    finally { setMovingId(null); }
  };
  const erase = async (r: SongRequestRow) => {
    if (!window.confirm(`Erase the contact details and name of the request for "${r.song}"? This cannot be undone.`)) return;
    try { await api(`/api/requests/${r.id}`, { method: "DELETE" }); notify("success", "Contact details erased"); reload(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Could not erase"); reload(); }
  };
  return (
    <section className="panel" aria-label="Song requests">
      <div className="panel-h">
        <span>Requests from the website{data ? ` (${data.pending} pending)` : ""}</span>
        <select aria-label="Filter by status" className="input !w-auto py-1" value={filter} onChange={(e) => setFilter(e.target.value as RequestStatus | "")}>
          <option value="">All</option>{REQUEST_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      <p className="px-4 pt-3 text-xs text-subtle">Approving or marking a request as played only records a decision. Nothing is added to a playlist or broadcast from this page. Contact details and names are erased automatically after the retention period (default 30 days); "Erase contact" does it now.</p>
      {error && <p role="alert" className="px-4 py-2 text-sm text-red-text">{error}</p>}
      <div className="px-1 pb-2">
        <table className="rtable w-full">
          <thead><tr className="border-b border-line"><th className="th">Received</th><th className="th">Song</th><th className="th">From</th><th className="th">Message</th><th className="th">Status</th><th className="th"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-line">
            {data && data.requests.length === 0 && <tr><td colSpan={6} className="td text-subtle">No requests{filter ? ` with status "${filter}"` : ""}.</td></tr>}
            {data?.requests.map((r) => (
              <tr key={r.id}>
                {/* Text from the public internet: rendered as plain text by React, never as HTML. */}
                <td data-label="Received" className="td font-mono text-xs">{fmtTime(r.created_at)}</td>
                <td data-label="Song" className="td font-medium text-on-surface">{r.song}{r.artist && <span className="font-normal text-muted"> · {r.artist}</span>}</td>
                <td data-label="From" className="td break-words"><div>{r.requester_name || <span className="text-subtle">anonymous</span>}{r.contact && <div className="text-xs text-muted">{r.contact}</div>}</div></td>
                <td data-label="Message" className="td max-w-xs break-words">{r.message}</td>
                <td data-label="Status" className="td"><div><span className={`badge ${BADGE[r.status]}`}>{r.status}</span>{r.moderated_by && <div className="text-xs text-subtle">{r.moderated_by}</div>}</div></td>
                <td data-label="Actions" className="td"><div className="flex flex-wrap gap-1">{canModerate && REQUEST_TRANSITIONS[r.status].map((to) => (
                  <button key={to} className="btn-ghost px-2 py-1" disabled={movingId === r.id} aria-busy={movingId === r.id} onClick={() => move(r, to)}>
                    {to === "approved" || to === "played" ? <Check size={14} /> : to === "rejected" ? <X size={14} /> : <RotateCcw size={14} />}{to === "pending" ? "Reopen" : to === "approved" ? "Approve" : to === "rejected" ? "Reject" : "Mark played"}
                  </button>))}
                  {canModerate && (r.contact || r.requester_name) && <button className="btn-ghost px-2 py-1" onClick={() => erase(r)} title="Erase contact details and name now"><Trash2 size={14} />Erase contact</button>}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
