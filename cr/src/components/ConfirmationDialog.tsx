"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Spinner } from "./Spinner";

export function ConfirmationDialog(p: {
  open: boolean; title: string; children: ReactNode; confirmLabel: string; tone?: "danger" | "warn" | "primary";
  busy?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const cancelRef = useRef(p.onCancel);
  cancelRef.current = p.onCancel;
  useEffect(() => {
    if (!p.open) return;
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return cancelRef.current();
      if (e.key !== "Tab" || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href]")].filter((el) => !el.matches(":disabled"));
      if (!items.length) return e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      items[i < 0 ? 0 : (i + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus();
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); if (before?.isConnected) before.focus(); };
  }, [p.open]);
  if (!p.open) return null;
  const danger = p.tone === "danger";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 fade-in" onMouseDown={p.onCancel}>
      <div ref={box} role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" className={`panel pop-in max-h-full w-full max-w-md overflow-y-auto p-5 ${danger ? "border-status-red" : "border-status-amber"}`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-2">
          <AlertTriangle size={20} className={`mt-0.5 shrink-0 ${danger ? "text-red-text" : "text-amber-text"}`} />
          <h2 id="dlg-title" className="text-lg font-semibold text-on-surface">{p.title}</h2>
        </div>
        <div className="space-y-2 py-4 text-sm">{p.children}</div>
        <div className="flex flex-wrap justify-end gap-2">
          <button className="btn-ghost" onClick={p.onCancel} disabled={p.busy}>Cancel</button>
          <button ref={ref} className={danger ? "btn-danger" : "btn-primary"} onClick={p.onConfirm} disabled={p.busy}>{p.busy ? <><Spinner size={14} />Working…</> : p.confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
