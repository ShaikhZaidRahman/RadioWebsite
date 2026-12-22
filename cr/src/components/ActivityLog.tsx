"use client";
import { useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { fmtTime, usePoll } from "@/lib/client";
import { DESTINATION_LABEL, type LogRow } from "@/lib/types";

interface Resp { logs: LogRow[]; facets: { operators: string[]; actions: string[]; statuses: string[] } }

export function ActivityLog() {
  const [date, setDate] = useState("");
  const [operator, setOperator] = useState("");
  const [action, setAction] = useState("");
  const [status, setStatus] = useState("");
  const q = new URLSearchParams();
  if (date) { // the browser's local day, converted to an exact UTC range
    const start = new Date(`${date}T00:00:00`); const end = new Date(start.getTime() + 86400000);
    q.set("from", start.toISOString()); q.set("to", end.toISOString());
  }
  if (operator) q.set("operator", operator);
  if (action) q.set("action", action);
  if (status) q.set("status", status);
  const { data, reload } = usePoll<Resp>(`/api/logs?${q}`, 10000);
  const f = data?.facets;
  const sel = (id: string, label: string, v: string, set: (s: string) => void, opts: string[] = []) => (
    <div><label htmlFor={id} className="label">{label}</label>
      <select id={id} className="input" value={v} onChange={(e) => set(e.target.value)}><option value="">All</option>{opts.map((o) => <option key={o}>{o}</option>)}</select></div>
  );
  return (
    <section className="panel" aria-label="Activity log">
      <div className="panel-h"><span>Entries</span><span className="flex gap-2">
        <a className="btn-ghost px-2 py-1" href={`/api/logs/export?${(() => { const e = new URLSearchParams(q); e.delete("limit"); return e; })()}`} download data-testid="csv-export"><Download size={14} />Download CSV</a>
        <button className="btn-ghost px-2 py-1" onClick={reload} aria-label="Refresh"><RefreshCw size={14} /></button></span></div>
      <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div><label htmlFor="f-date" className="label">Date</label><input id="f-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        {sel("f-op", "Operator", operator, setOperator, f?.operators)}
        {sel("f-act", "Action", action, setAction, f?.actions)}
        {sel("f-st", "Status", status, setStatus, f?.statuses)}
        <div className="flex items-end"><button className="btn-ghost w-full" onClick={() => { setDate(""); setOperator(""); setAction(""); setStatus(""); }}>Clear filters</button></div>
      </div>
      <div className="px-1 pb-2">
        <table className="rtable w-full [&_.td]:px-2 [&_.th]:px-2">
          <thead><tr className="border-b border-line"><th className="th">Time</th><th className="th">Operator</th><th className="th">Action</th><th className="th">Announcement</th><th className="th">Destination</th><th className="th">Priority</th><th className="th">Status</th><th className="th">Detail</th></tr></thead>
          <tbody className="divide-y divide-line">
            {data && data.logs.length === 0 && <tr><td colSpan={8} className="td text-subtle">No entries match these filters.</td></tr>}
            {data?.logs.map((l) => (
              <tr key={l.id}>
                <td data-label="Time" className="td whitespace-nowrap font-mono text-xs">{fmtTime(l.ts)}</td><td data-label="Operator" className="td [overflow-wrap:anywhere]">{l.operator}</td>
                <td data-label="Action" className="td text-primary-soft [overflow-wrap:anywhere]">{l.action}</td><td data-label="Announcement" className="td [overflow-wrap:anywhere]">{l.announcement_title ?? "n/a"}</td>
                <td data-label="Destination" className="td [overflow-wrap:anywhere]">{l.destination ? DESTINATION_LABEL[l.destination] : "n/a"}</td>
                <td data-label="Priority" className="td">{l.priority === "priority" ? <span className="badge bg-secondary text-secondary-soft">Priority</span> : l.priority ? "Normal" : "n/a"}</td>
                <td data-label="Status" className="td"><span className={`badge ${/fail|bad|error|denied|locked/.test(l.status) ? "bg-red-bg text-red-text" : l.status === "cancelled" || l.status === "skipped" || l.status === "missed" || l.status === "rejected" || l.status === "pending" || l.status === "paused" || l.status === "revoked" ? "bg-surface-high text-muted" : "bg-green-bg text-green-text"}`}>{l.status}</span></td>
                <td data-label="Detail" className="td max-w-[240px] break-words text-xs text-muted [overflow-wrap:anywhere]">{l.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
