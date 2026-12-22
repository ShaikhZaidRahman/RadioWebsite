"use client";
import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import { api, fmtTime, usePoll } from "@/lib/client";
import { CATEGORIES, DESTINATION_LABEL, DESTINATIONS, type Destination, type EventDay, type LogRow, type QuietDate, type RandomCategoryRule, type RandomSettings } from "@/lib/types";
import { useNotify } from "./NotificationSystem";
import { SkeletonRows } from "./Spinner";

interface Resp { settings: RandomSettings; categories: RandomCategoryRule[]; recent: LogRow[]; clips: { id: number; title: string; category: string; random_enabled: boolean }[]; backend: { name: string; simulated: boolean } }

interface Dates { timezone: string; today: string; quiet: QuietDate[]; events: EventDay[] }

function RandomDates({ canManage, clips }: { canManage: boolean; clips: { id: number; title: string }[] }) {
  const { data, reload } = usePoll<Dates>("/api/random/dates", 20000);
  const notify = useNotify();
  const [qDate, setQDate] = useState("");
  const [qNote, setQNote] = useState("");
  const [eDate, setEDate] = useState("");
  const [eClips, setEClips] = useState<number[]>([]);
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); notify("success", ok); reload(); } catch (e) { notify("error", e instanceof Error ? e.message : "Failed"); } };
  const post = (body: unknown) => api("/api/random/dates", { method: "POST", body: JSON.stringify(body) });
  const del = (kind: string, date: string) => api(`/api/random/dates?kind=${kind}&date=${date}`, { method: "DELETE" });
  return (
    <section className="panel" aria-label="Quiet dates and event days">
      <div className="panel-h"><span>Quiet dates and event days</span>{data && <span className="text-xs font-normal text-subtle">dates are in {data.timezone}; today is {data.today}</span>}</div>
      <div className="grid gap-6 p-4 md:grid-cols-2">
        <div className="space-y-2">
          <p className="label">Quiet dates: nothing is triggered automatically all day</p>
          <ul className="divide-y divide-line text-sm">
            {data?.quiet.length === 0 && <li className="py-1.5 text-muted">None.</li>}
            {data?.quiet.map((d) => <li key={d.date} className="flex items-center gap-2 py-1.5"><span className="font-mono">{d.date}</span><span className="flex-1 truncate text-xs text-subtle">{d.note}</span>
              {canManage && <button className="btn-ghost px-2 py-0.5 text-xs" onClick={() => run(() => del("quiet", d.date), `${d.date} is no longer quiet`)}>Remove</button>}</li>)}
          </ul>
          {canManage && <div className="grid gap-2 sm:grid-cols-[auto_1fr_auto]">
            <input type="date" className="input" aria-label="Quiet date" min={data?.today} value={qDate} onChange={(e) => setQDate(e.target.value)} />
            <input className="input" aria-label="Note for the quiet date" placeholder="Note (optional)" maxLength={120} value={qNote} onChange={(e) => setQNote(e.target.value)} />
            <button className="btn-primary" disabled={!qDate} onClick={() => run(async () => { await post({ kind: "quiet", date: qDate, note: qNote }); setQDate(""); setQNote(""); }, "Quiet date saved")}>Add</button></div>}
        </div>
        <div className="space-y-2">
          <p className="label">Event days: only the listed clips may be chosen that day</p>
          <ul className="divide-y divide-line text-sm">
            {data?.events.length === 0 && <li className="py-1.5 text-muted">None.</li>}
            {data?.events.map((d) => <li key={d.date} className="flex items-start gap-2 py-1.5"><span className="font-mono">{d.date}</span><span className="flex-1 text-xs text-muted">{d.clips.map((c) => c.title).join(", ")}</span>
              {canManage && <button className="btn-ghost px-2 py-0.5 text-xs" onClick={() => run(() => del("event", d.date), `${d.date} is no longer an event day`)}>Remove</button>}</li>)}
          </ul>
          {canManage && <div className="space-y-2">
            <input type="date" className="input !w-44" aria-label="Event day" min={data?.today} value={eDate} onChange={(e) => setEDate(e.target.value)} />
            <ul className="max-h-32 overflow-y-auto text-sm">{clips.map((c) => <li key={c.id}><label className="flex items-center gap-2"><input type="checkbox" checked={eClips.includes(c.id)} onChange={(e) => setEClips(e.target.checked ? [...eClips, c.id] : eClips.filter((x) => x !== c.id))} />{c.title}</label></li>)}</ul>
            <p className="text-xs text-subtle">The listed clips must still be ticked for random play, in an allowed category and not expired.</p>
            <button className="btn-primary" disabled={!eDate || !eClips.length} onClick={() => run(async () => { await post({ kind: "event", date: eDate, announcementIds: eClips }); setEDate(""); setEClips([]); }, "Event day saved")}>Save event day</button></div>}
        </div>
      </div>
    </section>
  );
}

export function RandomView({ canManage, canPause }: { canManage: boolean; canPause: boolean }) {
  const { data, error, reload } = usePoll<Resp>("/api/random", 10000);
  const notify = useNotify();
  const [form, setForm] = useState<RandomSettings | null>(null);
  const [cats, setCats] = useState<RandomCategoryRule[]>([]);
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (data && !dirty) { setForm(data.settings); setCats(data.categories); } }, [data, dirty]);
  if (!data || !form) return error ? <p className="text-sm text-muted">{error}</p> : <SkeletonRows rows={4} label="Loading" />;
  const s = data.settings;
  const edit = (p: Partial<RandomSettings>) => { setForm({ ...form, ...p }); setDirty(true); };
  const save = async () => {
    try {
      await api("/api/random", { method: "PUT", body: JSON.stringify({ enabled: form.enabled, timezone: form.timezone, allowed_from: form.allowed_from, allowed_to: form.allowed_to,
        min_gap_minutes: Number(form.min_gap_minutes), max_gap_minutes: Number(form.max_gap_minutes), allow_during_live_dj: form.allow_during_live_dj, categories: cats }) });
      setDirty(false); notify("success", "Random announcement settings saved and recorded in the activity log."); reload();
    } catch (e) { notify("error", e instanceof Error ? e.message : "Could not save"); }
  };
  const pause = async (paused: boolean) => {
    try { await api("/api/random/pause", { method: "POST", body: JSON.stringify({ paused }) }); notify("success", paused ? "Paused. Nothing will be triggered automatically." : "Resumed with a fresh countdown."); reload(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Could not change the pause switch"); }
  };
  const tick = async (id: number, enabled: boolean) => {
    try { await api("/api/random/clips", { method: "POST", body: JSON.stringify({ announcementId: id, enabled }) }); reload(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Could not change the clip"); }
  };
  const state = !s.enabled ? "OFF" : s.paused ? "PAUSED" : "ON";
  return (
    <div className="space-y-4">
      <section className="panel" aria-label="Random announcements status">
        <div className="panel-h"><span>Status</span>
          <span className="flex items-center gap-2">
            
            <span data-testid="random-state" className={`badge ${state === "ON" ? "bg-green-bg text-green-text" : state === "PAUSED" ? "bg-amber-bg text-amber-text" : "bg-surface-high text-muted"}`}>{state}</span>
          </span>
        </div>
        <div className="space-y-2 p-4 text-sm text-muted">
          <p>{data.backend.simulated ? "Not connected to the broadcast system: automatic triggers are recorded but nothing is broadcast." : `Backend: ${data.backend.name}. Automatic triggers are sent to the real playout engine.`} Random announcements are <strong>off by default</strong> and are never forced.</p>
          <p className="text-muted">Last automatic trigger: {s.last_trigger_at ? fmtTime(new Date(s.last_trigger_at).toISOString()) : "never"}. {s.enabled && !s.paused && s.next_due_at ? `Next one due after ${fmtTime(new Date(s.next_due_at).toISOString())} (if every rule below allows it).` : ""}{s.last_skip_reason ? ` Currently held back: ${s.last_skip_reason}.` : ""}</p>
          {canPause && s.enabled && (s.paused
            ? <button className="btn-primary" onClick={() => pause(false)}><Play size={16} />Resume</button>
            : <button className="btn-ghost" onClick={() => pause(true)}><Pause size={16} />Pause now</button>)}
          {!canManage && <p className="text-xs text-subtle">Only an administrator can change the rules. Operators can pause and resume.</p>}
        </div>
      </section>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section className="panel" aria-label="Random announcement rules">
        <div className="panel-h"><span>Rules</span></div>
        <fieldset disabled={!canManage} className="grid gap-4 p-4 md:grid-cols-2">
          <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" checked={form.enabled} onChange={(e) => edit({ enabled: e.target.checked })} />Enable random announcements</label>
          <div><label htmlFor="rz-tz" className="label">Time zone (IANA name)</label><input id="rz-tz" className="input" value={form.timezone} onChange={(e) => edit({ timezone: e.target.value })} /><p className="mt-1 text-xs text-subtle">The allowed hours below are in this time zone (default Asia/Kolkata).</p></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label htmlFor="rz-from" className="label">Allowed from</label><input id="rz-from" className="input" value={form.allowed_from} onChange={(e) => edit({ allowed_from: e.target.value })} placeholder="09:00" /></div>
            <div><label htmlFor="rz-to" className="label">Allowed until</label><input id="rz-to" className="input" value={form.allowed_to} onChange={(e) => edit({ allowed_to: e.target.value })} placeholder="21:00" /></div>
          </div>
          <div><label htmlFor="rz-min" className="label">Minimum gap (minutes)</label><input id="rz-min" type="number" min={1} max={1440} className="input" value={form.min_gap_minutes} onChange={(e) => edit({ min_gap_minutes: Number(e.target.value) })} /></div>
          <div><label htmlFor="rz-max" className="label">Longest gap (minutes)</label><input id="rz-max" type="number" min={1} max={1440} className="input" value={form.max_gap_minutes} onChange={(e) => edit({ max_gap_minutes: Number(e.target.value) })} /><p className="mt-1 text-xs text-subtle">The next trigger is picked at random between the two gaps.</p></div>
          <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" checked={form.allow_during_live_dj} onChange={(e) => edit({ allow_during_live_dj: e.target.checked })} />Allow during a live RJ show (off: never while an RJ is on air, and not when that cannot be checked)</label>
          <div className="md:col-span-2">
            <p className="label">Categories that may be chosen, and where each may play</p>
            <table className="w-full text-sm"><tbody>
              {CATEGORIES.map((c) => { const r = cats.find((x) => x.category === c) ?? { category: c, enabled: false, destination: "WEB_ONLY" as Destination };
                const set = (p: Partial<RandomCategoryRule>) => { setCats([...cats.filter((x) => x.category !== c), { ...r, ...p }]); setDirty(true); };
                return (<tr key={c} className="border-t border-line"><td className="td"><label className="flex items-center gap-2"><input type="checkbox" checked={r.enabled} onChange={(e) => set({ enabled: e.target.checked })} aria-label={`Allow category ${c}`} />{c}</label></td>
                  <td className="td w-1/2"><select className="input" aria-label={`Destination for ${c}`} value={r.destination} onChange={(e) => set({ destination: e.target.value as Destination })}>{DESTINATIONS.map((d) => <option key={d} value={d}>{DESTINATION_LABEL[d]}</option>)}</select></td></tr>); })}
            </tbody></table>
          </div>
          {canManage && <div className="md:col-span-2"><button type="button" className="btn-primary" onClick={save} disabled={!dirty}>Save rules</button></div>}
        </fieldset>
      </section>

      <section className="panel" aria-label="Clips for random play">
        <div className="panel-h"><span>Clips that may be chosen</span></div>
        <div className="p-4">
          <p className="mb-2 text-xs text-subtle">A clip is chosen only if it is active, ticked here, and its category is allowed above. The clip played last is never chosen twice in a row.</p>
          {!data.clips.length && <p className="text-sm text-muted">No active announcements.</p>}
          <ul className="space-y-1">{data.clips.map((a) => (
            <li key={a.id}><label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={!canManage} checked={a.random_enabled} onChange={(e) => tick(a.id, e.target.checked)} aria-label={`Random play for ${a.title}`} />{a.title} <span className="text-xs text-subtle">({a.category})</span></label></li>
          ))}</ul>
        </div>
      </section>

      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <RandomDates canManage={canManage} clips={data.clips} />

      <section className="panel" aria-label="Recent automatic triggers">
        <div className="panel-h"><span>Recent automatic triggers</span></div>
        <ul className="divide-y divide-line text-sm">
          {!data.recent.length && <li className="p-4 text-muted">None yet.</li>}
          {data.recent.map((l) => <li key={l.id} className="p-3"><span className="font-mono text-xs text-subtle">{fmtTime(l.ts)}</span> {l.announcement_title} <span className="text-muted">to {l.destination ? DESTINATION_LABEL[l.destination] : "?"}</span></li>)}
        </ul>
      </section>
      </div>
    </div>
  );
}
