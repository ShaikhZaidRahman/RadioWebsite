"use client";
import { useRef, useState, type FormEvent } from "react";
import { Upload } from "lucide-react";
import { api } from "@/lib/client";
import { CATEGORIES } from "@/lib/types";
import { useNotify } from "./NotificationSystem";
import { Spinner } from "./Spinner";

const MAX_MB = 10;

export function AnnouncementUploader({ onUploaded }: { onUploaded: () => void }) {
  const notify = useNotify();
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const file = fd.get("file");
    if (!(file instanceof File) || !file.size) return notify("error", "Choose an audio file first.");
    if (!/\.(mp3|wav|ogg)$/i.test(file.name)) return notify("error", "Only .mp3, .wav and .ogg files are accepted.");
    if (file.size > MAX_MB * 1024 * 1024) return notify("error", `File is larger than ${MAX_MB} MB.`);
    setBusy(true);
    try {
      await api("/api/announcements", { method: "POST", body: fd });
      notify("success", "Uploaded as a draft. Activate it to make it available to operators.");
      form.current?.reset(); onUploaded();
    } catch (err) { notify("error", err instanceof Error ? err.message : "Upload failed"); }
    finally { setBusy(false); }
  };
  return (
    <form ref={form} onSubmit={submit} className="panel" aria-label="Upload announcement">
      <div className="panel-h"><span>Upload announcement</span><span className="font-mono text-xs font-normal text-subtle">MP3, WAV or OGG · max {MAX_MB} MB</span></div>
      <div className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-4">
        <div><label htmlFor="up-title" className="label">Title</label><input id="up-title" name="title" className="input" required minLength={2} maxLength={120} /></div>
        <div><label htmlFor="up-cat" className="label">Category</label><select id="up-cat" name="category" className="input">{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
        <div className="md:col-span-2 xl:col-span-3 xl:row-start-2"><label htmlFor="up-desc" className="label">Description</label><textarea id="up-desc" name="description" className="input" rows={1} maxLength={500} /></div>
        <div><label htmlFor="up-exp" className="label">Last day it may play (optional)</label><input id="up-exp" name="expires_on" type="date" className="input" /></div>
        <div className="min-w-0 md:col-span-2 xl:col-span-2"><label htmlFor="up-file" className="label">Audio file (.mp3, .wav, .ogg, up to {MAX_MB} MB)</label><input id="up-file" name="file" type="file" accept=".mp3,.wav,.ogg,audio/*" className="input file:mr-3 file:rounded-md file:border-0 file:bg-surface-high file:px-3 file:py-1 file:text-sm file:text-white" required /></div>
        <div className="flex items-end md:col-span-2 xl:col-span-1 xl:row-start-2"><button className="btn-primary w-full" disabled={busy}>{busy ? <Spinner size={16} /> : <Upload size={16} />}{busy ? "Uploading…" : "Upload as draft"}</button></div>
      </div>
    </form>
  );
}
