import { Loader2, WifiOff } from "lucide-react";
export const LoadingState = ({ label = "Loading" }: { label?: string }) => (
  <div role="status" className="flex items-center gap-gutter-sm font-body text-body-md text-on-surface-muted"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{label}</div>
);
export const ErrorState = ({ title, hint }: { title: string; hint?: string }) => (
  <div role="alert" className="flex gap-gutter-md rounded-md border border-live-signal bg-surface-container-low p-gutter-lg">
    <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-primary-soft" aria-hidden />
    <div><p className="font-title text-title-md">{title}</p>{hint && <p className="mt-gutter-xs font-body text-body-md text-on-surface-muted">{hint}</p>}</div>
  </div>
);
