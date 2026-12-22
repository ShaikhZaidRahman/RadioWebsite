import type { ReactNode } from "react";

export function PageHeader({ title, sub, aside }: { title: string; sub: string; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-[22px] font-bold leading-tight text-on-surface">{title}</h1>
        <p className="mt-1 text-[13px] text-muted">{sub}</p>
      </div>
      {aside}
    </div>
  );
}
