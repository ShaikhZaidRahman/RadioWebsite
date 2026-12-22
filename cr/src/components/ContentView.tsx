"use client";
import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { api, usePoll } from "@/lib/client";
import { CONTENT_KINDS, type ContentKind, type ContentRow } from "@/lib/types";
import { useNotify } from "./NotificationSystem";
import { Spinner } from "./Spinner";

type FieldUi = { name: string; label: string; hint?: string; long?: boolean };
const KIND_LABEL: Record<ContentKind, string> = { shows: "Shows", rjs: "RJs", podcasts: "Podcasts" };
const FIELDS: Record<ContentKind, FieldUi[]> = {
  shows: [
    { name: "title", label: "Title" }, { name: "rj_slug", label: "RJ (slug)", hint: "slug of an RJ below, e.g. aanya" }, { name: "category", label: "Category", hint: "e.g. Music" },
    { name: "schedule_text", label: "Broadcast times", hint: "Mon-Fri 08:00-09:00; Sat 21:00-23:00 (station time)" },
    { name: "description", label: "Description", long: true }, { name: "social", label: "Links", hint: "Instagram https://instagram.com/x; YouTube https://youtube.com/y" },
  ],
  rjs: [{ name: "name", label: "Name" }, { name: "bio", label: "Bio", long: true }, { name: "social", label: "Links", hint: "Instagram https://instagram.com/x; X https://x.com/y" }],
  podcasts: [
    { name: "title", label: "Title" }, { name: "show_slug", label: "Show (slug)" }, { name: "rj_slug", label: "Host RJ (slug)" }, { name: "category", label: "Category" },
    { name: "published_on", label: "Date", hint: "2026-11-20" }, { name: "duration_sec", label: "Length (seconds)", hint: "2400" },
    { name: "url", label: "Audio address", hint: "https://… (leave empty if there is no audio yet)" }, { name: "description", label: "Description", long: true },
  ],
};
const titleOf = (k: ContentKind, r: ContentRow) => String(k === "rjs" ? r.name : r.title);

export function ContentView() {
  const [kind, setKind] = useState<ContentKind>("shows");
  const { data, error, reload } = usePoll<{ items: ContentRow[] }>(`/api/admin/content/${kind}`, 10000);
  const [editing, setEditing] = useState<ContentRow | "new" | null>(null);
  const notify = useNotify();
  const patch = async (r: ContentRow, body: Record<string, string>, msg: string) => {
    try { await api(`/api/admin/content/${kind}/${r.id}`, { method: "PATCH", body: JSON.stringify(body) }); notify("success", msg); reload(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Could not save"); }
  };
  const remove = async (r: ContentRow) => {
    if (!window.confirm(`Delete "${titleOf(kind, r)}" from the website content? This cannot be undone. (Hide it instead to keep it.)`)) return;
    try { await api(`/api/admin/content/${kind}/${r.id}`, { method: "DELETE" }); notify("success", "Deleted"); reload(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Could not delete"); }
  };
  return (
    <section className="panel" aria-label="Website content">
      <div className="panel-h">
        <span>Shows, RJs and podcasts for the public website</span>
        <button className="btn-primary px-2 py-1" onClick={() => setEditing("new")}><Plus size={14} />Add {KIND_LABEL[kind].replace(/s$/, "").toLowerCase()}</button>
      </div>
      <div role="tablist" aria-label="Content type" className="flex flex-wrap gap-2 border-b border-line px-4 py-3">
        {CONTENT_KINDS.map((k) => <button key={k} role="tab" aria-selected={k === kind} onClick={() => { setKind(k); setEditing(null); }}
          className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${k === kind ? "border-primary bg-primary text-white" : "border-line bg-surface-mid text-muted hover:text-on-surface"}`}>{KIND_LABEL[k]}</button>)}
      </div>
      {kind === "shows" && <p role="note" data-testid="schedule-source-warning" className="mx-4 mt-3 rounded border border-status-amber bg-amber-bg px-3 py-2 text-sm text-amber-text"><strong>Broadcast times here are the one programme schedule for the public website.</strong> They do NOT change what AzuraCast plays. After you change a time here, change the matching AzuraCast playlist schedule to the same times (see docs/OPERATOR_GUIDE.md, "Programme schedule").</p>}
      <p className="px-4 pt-3 text-xs text-subtle">The public website reads only items marked Published, about a minute after a change. Hidden items stay here but are not shown. Until the website is connected it shows clearly labelled sample content instead.</p>
      {error && <p role="alert" className="px-4 py-2 text-sm text-red-text">{error}</p>}
      {editing && <ContentForm key={editing === "new" ? "new" : editing.id} kind={kind} row={editing === "new" ? null : editing} onChanged={reload} onDone={() => { setEditing(null); reload(); }} />}
      <div className="px-1 pb-2">
        <table className="rtable w-full">
          <thead><tr className="border-b border-line"><th className="th">Slug</th><th className="th">{kind === "rjs" ? "Name" : "Title"}</th><th className="th">State</th><th className="th"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-line">
            {data && data.items.length === 0 && <tr><td colSpan={4} className="td text-subtle">Nothing here yet.</td></tr>}
            {data?.items.map((r) => (
              <tr key={r.id}>
                <td data-label="Slug" className="td font-mono text-xs">{r.slug}</td>
                <td data-label={kind === "rjs" ? "Name" : "Title"} className="td font-medium text-on-surface">{titleOf(kind, r)}</td>
                <td data-label="State" className="td"><span className={`badge ${r.status === "published" ? "bg-green-bg text-green-text" : "bg-surface-high text-muted"}`}>{r.status}</span></td>
                <td data-label="Actions" className="td"><div className="flex flex-wrap gap-1">
                  <button className="btn-ghost px-2 py-1" onClick={() => setEditing(r)}><Pencil size={14} />Edit</button>
                  <button className="btn-ghost px-2 py-1" onClick={() => patch(r, { status: r.status === "published" ? "hidden" : "published" }, r.status === "published" ? "Hidden from the website" : "Published")}>
                    {r.status === "published" ? <EyeOff size={14} /> : <Eye size={14} />}{r.status === "published" ? "Hide" : "Publish"}</button>
                  <button className="btn-ghost px-2 py-1" onClick={() => remove(r)}><Trash2 size={14} />Delete</button>
                </div></td>
              </tr>))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ContentForm({ kind, row, onDone, onChanged }: { kind: ContentKind; row: ContentRow | null; onDone: () => void; onChanged: () => void }) {
  const notify = useNotify();
  const [slug, setSlug] = useState(row?.slug ?? "");
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(FIELDS[kind].map((f) => [f.name, String(row?.[f.name] ?? "")])));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const body = { slug, status: row?.status ?? "published", ...vals };
      await api(row ? `/api/admin/content/${kind}/${row.id}` : `/api/admin/content/${kind}`, { method: row ? "PATCH" : "POST", body: JSON.stringify(body) });
      notify("success", row ? "Saved" : "Created"); onDone();
    } catch (x) { setErr(x instanceof Error ? x.message : "Could not save"); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={save} className="grid gap-3 border-b border-line p-4 md:grid-cols-2" aria-label={row ? "Edit item" : "New item"}>
      <div><label className="label" htmlFor="c-slug">Slug (the address part: a-z, 0-9, hyphens)</label><input id="c-slug" className="input" required maxLength={60} value={slug} onChange={(e) => setSlug(e.target.value)} /></div>
      {FIELDS[kind].map((f) => (
        <div key={f.name} className={f.long ? "md:col-span-2" : ""}>
          <label className="label" htmlFor={`c-${f.name}`}>{f.label}</label>
          {f.long ? <textarea id={`c-${f.name}`} className="input min-h-[5rem]" value={vals[f.name]} onChange={(e) => setVals({ ...vals, [f.name]: e.target.value })} />
            : <input id={`c-${f.name}`} className="input" placeholder={f.hint} value={vals[f.name]} onChange={(e) => setVals({ ...vals, [f.name]: e.target.value })} />}
        </div>))}
      <PictureField kind={kind} row={row} onChanged={onChanged} />
      {err && <p role="alert" className="text-sm text-red-text md:col-span-2">{err}</p>}
      <div className="flex gap-2 md:col-span-2"><button className="btn-primary" disabled={busy}>{row ? "Save changes" : "Create"}</button><button type="button" className="btn-ghost" onClick={onDone}>Cancel</button></div>
    </form>
  );
}

function PictureField({ kind, row, onChanged }: { kind: ContentKind; row: ContentRow | null; onChanged: () => void }) {
  const notify = useNotify();
  const [image, setImage] = useState(typeof row?.image === "string" ? row.image : "");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [pending, setPending] = useState<"upload" | "remove" | null>(null);
  const [broken, setBroken] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const u = URL.createObjectURL(file); setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  if (!row) return <p className="text-sm text-subtle md:col-span-2" data-testid="picture-save-first">Save this item first, then you can add a picture to it.</p>;
  const base = `/api/admin/content/${kind}/${row.id}/image`;
  const upload = async () => {
    if (!file) return;
    setPending("upload"); setErr(null);
    try {
      const body = new FormData(); body.append("file", file);
      const r = await api<{ item: ContentRow }>(base, { method: "POST", body });
      notify("success", image ? "Picture replaced" : "Picture added");
      setImage(typeof r.item.image === "string" ? r.item.image : ""); setBroken(false); setFile(null);
      if (picker.current) picker.current.value = "";
      onChanged();
    } catch (x) { setErr(x instanceof Error ? x.message : "Could not upload the picture"); } finally { setPending(null); }
  };
  const remove = async () => {
    if (!window.confirm("Remove this picture? The website will show the initials placeholder instead.")) return;
    setPending("remove"); setErr(null);
    try {
      await api(base, { method: "DELETE" });
      notify("success", "Picture removed"); setImage(""); setBroken(false); onChanged();
    } catch (x) { setErr(x instanceof Error ? x.message : "Could not remove the picture"); } finally { setPending(null); }
  };
  const shown = preview ?? (image && !broken ? `${base}?v=${encodeURIComponent(image)}` : null);
  return (
    <fieldset className="md:col-span-2 rounded-lg border border-line p-3" aria-busy={pending !== null} data-testid="picture-field">
      <legend className="label px-1">Picture (PNG, JPEG or WebP)</legend>
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-surface-mid text-xs text-subtle">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {shown ? <img src={shown} alt={preview ? "Chosen picture, not saved yet" : "Current picture"} width={112} height={112} className="h-full w-full object-cover" data-testid="picture-preview" onError={() => { if (!preview) setBroken(true); }} />
            : <span className="px-2 text-center">{image && broken ? "Picture could not be loaded" : "No picture"}</span>}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <label className="label" htmlFor="c-picture">{image ? "Choose a new picture to replace it" : "Choose a picture"}</label>
          <input id="c-picture" ref={picker} type="file" accept="image/png,image/jpeg,image/webp" className="input" disabled={pending !== null}
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); setErr(null); }} />
          {file && <p className="text-xs text-subtle">Not saved yet: {file.name}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary px-2 py-1" disabled={!file || pending !== null} onClick={upload}>{pending === "upload" ? <Spinner size={14} /> : <Upload size={14} />}{pending === "upload" ? "Uploading…" : image ? "Replace picture" : "Upload picture"}</button>
            {file && <button type="button" className="btn-ghost px-2 py-1" disabled={pending !== null} onClick={() => { setFile(null); setErr(null); if (picker.current) picker.current.value = ""; }}>Discard choice</button>}
            {image && <button type="button" className="btn-ghost px-2 py-1" disabled={pending !== null} onClick={remove}>{pending === "remove" ? <Spinner size={14} /> : <Trash2 size={14} />}{pending === "remove" ? "Removing…" : "Remove picture"}</button>}
          </div>
          {err && <p role="alert" data-testid="picture-error" className="text-sm text-red-text">{err}</p>}
        </div>
      </div>
    </fieldset>
  );
}
