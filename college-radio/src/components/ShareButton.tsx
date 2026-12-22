"use client";
import { useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { Kicker, btnPrimary, btnSecondary } from "./ui";
export function ShareButton({ title, label = "Share" }: { title: string; label?: string }) {
  const [msg, setMsg] = useState("");
  const url = () => window.location.href;
  const copy = async () => { try { await navigator.clipboard.writeText(url()); setMsg("Link copied"); } catch { window.prompt("Copy this link", url()); } };
  const share = async () => { try { await navigator.share({ title, url: url() }); } catch (e) { if ((e as Error).name !== "AbortError") copy(); } };
  return (<div><Kicker tone="muted" className="mb-gutter-sm">{label}</Kicker><div className="flex flex-wrap items-center gap-gutter-sm">
    <button type="button" onClick={share} className={btnPrimary}><Share2 className="h-4 w-4" aria-hidden />Share</button>
    <button type="button" onClick={copy} className={btnSecondary}>{msg ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}Copy link</button>
    <a className={btnSecondary} target="_blank" rel="noopener noreferrer" href="#" onClick={e => { e.currentTarget.href = `https://x.com/intent/post?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url())}`; }}>Post on X</a>
    <span role="status" className="font-body text-body-sm text-secondary-soft">{msg}</span></div></div>);
}
