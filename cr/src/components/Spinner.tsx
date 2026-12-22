import { Loader2 } from "lucide-react";

/** Small spinning icon for a button or line that is waiting on the server. Callers always keep a text label next to it, so it still reads with motion switched off. */
export function Spinner({ size = 16 }: { size?: number }) {
  return <Loader2 size={size} className="shrink-0 animate-spin" aria-hidden />;
}

/** Grey block that pulses while content loads. The caller sets its size to match the real content so nothing shifts when the data arrives. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-lg bg-surface-high ${className}`} />;
}

/** Rows of skeleton lines inside a panel; `label` is announced to screen readers. */
export function SkeletonRows({ rows = 3, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-busy="true" className="space-y-2 p-4" data-testid="skeleton">
      <span className="sr-only">{label}…</span>
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}
    </div>
  );
}
