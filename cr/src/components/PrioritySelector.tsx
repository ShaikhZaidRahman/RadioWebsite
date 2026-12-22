"use client";
import { AlertTriangle, Megaphone } from "lucide-react";
import type { Priority } from "@/lib/types";

export function PrioritySelector({ value, onChange, disabled, allowPriority = true, showHelp = true }: { value: Priority; onChange: (p: Priority) => void; disabled?: boolean; allowPriority?: boolean; showHelp?: boolean }) {
  const opt = (p: Priority, label: string, Icon: typeof Megaphone, on: string) => (
    <button type="button" role="radio" aria-checked={value === p} disabled={disabled || (p === "priority" && !allowPriority)} onClick={() => onChange(p)}
      className={`choice flex-1 font-medium ${value === p ? on : "border-line bg-surface-mid text-muted hover:border-outline"}`}>
      <span className={`dot ${value === p ? "border-primary bg-primary" : "border-outline"}`}>{value === p && <span className="h-1.5 w-1.5 rounded-full bg-white" />}</span><Icon size={16} className="shrink-0" />{label}
    </button>
  );
  return (
    <fieldset>
      <legend className="label">Priority</legend>
      <div className="flex gap-2" role="radiogroup">
        {opt("normal", "Normal", Megaphone, "border-primary bg-primary/30 text-on-surface")}
        {opt("priority", "Priority", AlertTriangle, "border-status-amber bg-amber-bg text-amber-text")}
      </div>
      {showHelp && <p className="mt-1.5 text-xs text-subtle">Priority moves the item ahead of other pending announcements in this app&apos;s queue. It does not interrupt a live broadcast.</p>}
    </fieldset>
  );
}
