"use client";
import { useState } from "react";
import { LIMITS, validateRequest } from "@/lib/requestValidation";
import { btnPrimary, card, cx, field } from "./ui";
import { Loader2 } from "lucide-react";
type Res = { ok: boolean; demo?: boolean; error?: string; errors?: Record<string, string> };
// label, "(optional…)" suffix, type, position in the two-column desktop grid (the DOM order stays the phone order)
const F = [["name", "Your name or nickname", " (optional)", "text", "lg:order-3"], ["title", "Song title", "", "text", "lg:order-1"], ["artist", "Artist", "", "text", "lg:order-2"], ["message", "Dedication message", " (optional)", "textarea", "lg:order-6 lg:col-span-2"], ["email", "Email", " (email or mobile needed, never shown on air)", "email", "lg:order-4"], ["mobile", "Mobile number", " (email or mobile needed)", "tel", "lg:order-5"]] as const;
export function RequestForm() {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false); const [res, setRes] = useState<Res | null>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const data = Object.fromEntries(new FormData(form));
    const { errors: local } = validateRequest(data); setErrors(local as Record<string, string>); setRes(null);
    if (Object.keys(local).length) { (form.elements.namedItem(Object.keys(local)[0]) as HTMLElement)?.focus(); return; }
    setBusy(true);
    try { const r = await fetch("/api/song-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }); const j: Res = await r.json(); setRes(j); if (j.errors) setErrors(j.errors); if (j.ok) form.reset(); }
    catch { setRes({ ok: false, error: "Network problem. Check your connection and try again." }); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} onInput={(e) => setDraft(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>)} onReset={() => setDraft({})} noValidate className={cx(card, "grid gap-gutter-lg p-gutter-lg lg:grid-cols-2 lg:p-gutter-xl")}>
      {F.map(([k, label, opt, type, pos]) => { const p = { id: k, name: k, maxLength: LIMITS[k], className: cx(field, errors[k] && "border-live-signal"), "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `${k}-err` : undefined, required: k === "title" || k === "artist", autoComplete: k === "email" ? "email" : k === "mobile" ? "tel-national" : undefined, inputMode: k === "mobile" ? "numeric" as const : undefined };
        return (<div key={k} className={pos}><label htmlFor={k} className="mb-gutter-xs block font-label text-label-lg">{label}{opt && <span className="font-normal text-on-surface-muted">{opt}</span>}</label>{type === "textarea" ? <textarea rows={3} {...p} /> : <input type={type} {...p} />}
          {errors[k] && <p id={`${k}-err`} className="mt-gutter-xs font-body text-body-sm text-primary-soft">{errors[k]}</p>}</div>); })}
      {(draft.title || draft.artist || draft.message) && <div data-testid="request-preview" className="rounded-md bg-secondary p-gutter-lg [overflow-wrap:anywhere] lg:order-6 lg:col-span-2">
        <p className="mb-gutter-xs text-body-sm text-on-surface-muted">Preview of your request</p>
        <p className="font-title text-title-md">{[draft.title, draft.artist].filter(Boolean).join(" by ")}</p>
        {draft.message && <p className="mt-gutter-xs">“{draft.message}”</p>}{draft.name && <p className="mt-gutter-xs text-body-sm">From {draft.name}</p>}
      </div>}
      <div aria-hidden className="absolute -left-[9999px]"><label>Leave empty<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      <button disabled={busy} className={cx(btnPrimary, "lg:order-7 lg:col-span-2 lg:justify-self-end")}>{busy ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />Sending…</> : "Send request"}</button>
      <div role="status" aria-live="polite" className="empty:hidden lg:order-8 lg:col-span-2">{res?.ok && <p className="rounded-sm bg-secondary p-gutter-md font-body text-body-md">{res.demo ? "Your request was saved, but it has not reached the studio yet." : "Request received. Operators review every request before anything goes on air."}</p>}</div>
      {res && !res.ok && !res.errors && <p role="alert" className="rounded-sm border border-live-signal p-gutter-md font-body text-body-md text-primary-soft lg:order-9 lg:col-span-2">{res.error}</p>}
    </form>
  );
}
