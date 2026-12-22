"use client";
import { useState } from "react";
import { Search } from "lucide-react";
import { api, fmtClock, usePoll } from "@/lib/client";
import { can } from "@/lib/permissions";
import { CATEGORIES, type AnnouncementRow, type Role } from "@/lib/types";
import { AnnouncementUploader } from "./AnnouncementUploader";
import { ConfirmationDialog } from "./ConfirmationDialog";
import { useNotify } from "./NotificationSystem";

const BADGE = { active: "bg-green-bg text-green-text", draft: "bg-amber-bg text-amber-text", archived: "bg-surface-high text-muted" };

export function LibraryPanel({ role }: { role: Role }) {
  const [showArchived, setShowArchived] = useState(false);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const params = new URLSearchParams();
  if (showArchived) params.set("archived", "1");
  if (q.trim()) params.set("q", q.trim());
  if (category) params.set("category", category);
  if (status) params.set("status", status);
  const { data, reload } = usePoll<{ announcements: AnnouncementRow[]; today: string; timezone: string }>(`/api/announcements?${params}`, 15000);
  const notify = useNotify();
  const [del, setDel] = useState<AnnouncementRow | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  const manage = can(role, "library:manage");

  const [actingId, setActingId] = useState<number | null>(null);
  const act = async (a: AnnouncementRow, action: "activate" | "archive" | "restore", msg: string) => {
    setActingId(a.id); try { await api(`/api/announcements/${a.id}`, { method: "PATCH", body: JSON.stringify({ action }) }); notify("success", `${a.title}: ${msg}`); reload(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Action failed"); }
    finally { setActingId(null); }
  };
  const setExpiry = async (a: AnnouncementRow, value: string) => {
    try { await api(`/api/announcements/${a.id}`, { method: "PATCH", body: JSON.stringify({ action: "expiry", expires_on: value || null }) }); notify("success", value ? `${a.title}: expires after ${value}` : `${a.title}: no expiry`); reload(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Could not change the expiry"); }
  };
  const remove = async () => {
    if (!del) return;
    try { await api(`/api/announcements/${del.id}`, { method: "DELETE" }); notify("success", `Deleted "${del.title}"`); reload(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Delete failed"); }
    setDel(null);
  };
  const rows = data?.announcements ?? [];
  return (
    <div className="space-y-4">
      {manage && <AnnouncementUploader onUploaded={reload} />}
      <section className="panel" aria-label="Announcement library">
        <div className="panel-h"><span>Library ({rows.length}){data?.timezone ? <span className="ml-2 text-xs font-normal text-subtle">expiry dates are in {data.timezone}; today is {data.today}</span> : null}</span>
          <label className="flex items-center gap-2 text-xs font-normal text-muted"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />Show archived</label></div>
        <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_6rem]">
          <div><label htmlFor="lib-q" className="label">Search title or description</label>
            <div className="relative"><Search size={14} className="pointer-events-none absolute left-2.5 top-3 text-subtle" /><input id="lib-q" type="search" className="input pl-8" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} placeholder="e.g. fee, exam, परीक्षा" /></div></div>
          <div><label htmlFor="lib-cat" className="label">Category</label><select id="lib-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
          <div><label htmlFor="lib-st" className="label">Status</label><select id="lib-st" className="input" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All</option><option value="active">active</option><option value="draft">draft</option><option value="archived">archived</option></select></div>
          <div className="flex items-end"><button className="btn-ghost w-full" onClick={() => { setQ(""); setCategory(""); setStatus(""); }}>Clear</button></div>
        </div>
        <div className="px-1 pb-2">
          <table className="rtable w-full">
            <thead><tr className="border-b border-line"><th className="th">Title</th><th className="th">Category</th><th className="th">Length</th><th className="th">Status</th><th className="th">Expires</th><th className="th">Source</th><th className="th">Preview</th>{manage && <th className="th">Actions</th>}</tr></thead>
            <tbody className="divide-y divide-line">
              {rows.length === 0 && <tr><td colSpan={8} className="td text-subtle">{q || category || status ? "No announcement matches these filters." : <>The library is empty. {manage ? "Upload an audio file above." : "An administrator can add announcements."}</>}</td></tr>}
              {rows.map((a) => (
                <tr key={a.id}>
                  <td data-label="Title" className="td"><div><div className="font-medium text-on-surface">{a.title}</div>{a.description && <div className="max-w-[16rem] truncate text-xs text-subtle">{a.description}</div>}</div></td>
                  <td data-label="Category" className="td">{a.category}</td>
                  <td data-label="Length" className="td font-mono text-xs">{a.duration_sec ? fmtClock(a.duration_sec) : "n/a"}</td>
                  <td data-label="Status" className="td"><span className={`badge ${BADGE[a.status]}`}>{a.status}</span></td>
                  <td data-label="Expires" className="td"><div>
                    {a.expired && <span className="badge mb-1 block w-fit bg-red-bg text-red-text" data-testid="expired-badge">expired</span>}
                    {manage
                      ? <input type="date" className="input h-8 !w-36 max-w-full px-2 py-0 text-xs" aria-label={`Last day for ${a.title}`} defaultValue={a.expires_on ?? ""} key={`${a.id}-${a.expires_on ?? ""}`} onBlur={(e) => { if (e.target.value !== (a.expires_on ?? "")) setExpiry(a, e.target.value); }} />
                      : <span className="text-xs text-muted">{a.expires_on ?? "never"}</span>}
                  </div></td>
                  <td data-label="Source" className="td text-xs text-muted">{a.source}</td>
                  <td data-label="Preview" className="td">{playing === a.id
                    ? <audio controls autoPlay className="h-8 w-44 max-w-full" src={`/api/announcements/${a.id}/audio`} onEnded={() => setPlaying(null)} />
                    : <button className="btn-ghost px-2 py-1" onClick={() => setPlaying(a.id)}>Play</button>}</td>
                  {manage && (
                    <td data-label="Actions" className="td"><div className="flex flex-wrap gap-1">
                      {a.status === "draft" && <button className="btn-ghost px-2 py-1 text-green-text" disabled={actingId === a.id} aria-busy={actingId === a.id} onClick={() => act(a, "activate", "activated")}>Activate</button>}
                      {a.status !== "archived" && <button className="btn-ghost px-2 py-1" disabled={actingId === a.id} aria-busy={actingId === a.id} onClick={() => act(a, "archive", "archived")} aria-label={`Archive ${a.title}`}>Archive</button>}
                      {a.status === "archived" && <button className="btn-ghost px-2 py-1" disabled={actingId === a.id} aria-busy={actingId === a.id} onClick={() => act(a, "restore", "restored as draft")} aria-label={`Restore ${a.title}`}>Restore</button>}
                      <button className="btn-ghost px-2 py-1 text-red-text" onClick={() => setDel(a)} aria-label={`Delete ${a.title}`}>Delete</button>
                    </div></td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <ConfirmationDialog open={!!del} title="Delete announcement?" confirmLabel="Delete permanently" tone="danger" onConfirm={remove} onCancel={() => setDel(null)}>
        <p>&quot;{del?.title}&quot; and its audio file will be removed. Archive it instead if you may need it again.</p>
      </ConfirmationDialog>
    </div>
  );
}
