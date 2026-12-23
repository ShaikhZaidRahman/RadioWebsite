import type { ReactNode } from "react";
import { Toy3D } from "./three/Toy3D";
import type { ToyKind } from "./three/scenes";
import { cx } from "./ui";
export type Tone = "crimson" | "maroon" | "ink" | "blush" | "butter";
/** The compact hero at the top of every inner page: title and intro beside the page's own 3D object. */
export function PageHero({ tone, kicker, title, lead, toy, counts, back, children }: { tone: Tone; kicker?: ReactNode; title: ReactNode; lead?: ReactNode; toy: ToyKind; counts?: number[]; back?: ReactNode; children?: ReactNode }) {
  return (
    <div className={cx("page-hero", `tone-${tone}`)}>
      <div className="rise relative z-[2] min-w-0">
        {back}
        {kicker && <p className="mb-gutter-md font-mono text-label-sm uppercase text-secondary-soft">{kicker}</p>}
        <h1 className="display page-hero-title [overflow-wrap:anywhere]">{title}</h1>
        {lead && <div className="mt-gutter-lg max-w-[46ch] font-body text-lg text-on-surface-muted">{lead}</div>}
        {children && <div className="mt-gutter-xl">{children}</div>}
      </div>
      <Toy3D kind={toy} counts={counts} />
    </div>
  );
}
