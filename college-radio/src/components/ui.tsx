import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
/** Shared building blocks of the iLEAD Radio design system (badge, buttons, kicker, cards, state cards, section header). */
export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
export const btnPrimary = "btn-go relative inline-flex min-h-12 items-center justify-center gap-gutter-sm overflow-hidden rounded-full bg-primary px-gutter-xl py-gutter-sm font-label text-label-lg font-bold text-on-primary shadow-lg shadow-black/20 hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60";
export const btnSecondary = "relative inline-flex min-h-12 items-center justify-center gap-gutter-sm overflow-hidden rounded-full border-2 border-on-surface/70 px-gutter-xl py-gutter-sm font-label text-label-lg font-bold text-on-surface hover:-translate-y-0.5 hover:bg-on-surface/10 disabled:cursor-not-allowed disabled:opacity-60";
export const chip = "relative inline-flex min-h-11 items-center overflow-hidden rounded-full border border-on-surface/30 px-gutter-lg font-label text-label-lg text-on-surface hover:border-primary hover:bg-primary/10 aria-pressed:border-on-surface aria-pressed:bg-on-surface aria-pressed:text-surface";
export const iconBtn = "inline-flex h-11 w-11 items-center justify-center rounded-full border border-on-surface/30 text-on-surface hover:bg-on-surface/10";
export const card = "rounded-md border border-outline-variant bg-surface-container-low";
export const field = "w-full rounded border border-outline-variant bg-surface-container px-gutter-lg py-gutter-md font-body text-base text-on-surface placeholder:text-outline focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/20 focus-visible:outline-2";
export const Kicker = ({ children, tone = "navy", className }: { children: ReactNode; tone?: "navy" | "muted" | "soft"; className?: string }) => <p className={cx("font-mono text-label-sm uppercase", tone === "navy" ? "text-secondary-soft" : tone === "soft" ? "text-primary-soft" : "text-on-surface-muted", className)}>{children}</p>;
export const PageTitle = ({ kicker, children, aside }: { kicker?: string; children: ReactNode; aside?: ReactNode }) => (
  <div className="mb-section flex flex-wrap items-end justify-between gap-gutter-md">
    <div>{kicker && <Kicker className="mb-gutter-xs">{kicker}</Kicker>}<h1 className="font-display text-display-lg-mobile uppercase text-on-surface md:text-display-lg">{children}</h1></div>{aside}
  </div>);
export const Badge = ({ children, tone = "navy" }: { children: ReactNode; tone?: "navy" | "live" | "muted" }) => <span className={cx("inline-flex items-center gap-gutter-sm rounded-full px-gutter-md py-gutter-xs font-mono text-label-sm uppercase", tone === "live" ? "shrink-0 whitespace-nowrap bg-live-signal text-on-live-signal ring-1 ring-on-surface/20" : tone === "navy" ? "bg-on-surface/10 text-on-surface" : "border border-on-surface/25 text-on-surface-muted")}>{children}</span>;
export const Wave = () => <span className="wave" aria-hidden><span /><span /><span /><span /></span>;
export const OnAirBadge = ({ label = "ON AIR" }: { label?: string }) => <Badge tone="live"><Wave />{label}</Badge>;
export const SectionHeader = ({ title, href, linkLabel = "See all", note }: { title: string; href?: string; linkLabel?: string; note?: string }) => (
  <div className="mb-gutter-xl flex flex-wrap items-end justify-between gap-gutter-md"><h2 className="sheet-title">{title}</h2>
    {href ? <Link href={href} className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border border-on-surface/30 px-gutter-lg font-mono text-label-sm uppercase hover:bg-on-surface/10">{note ? `${note} · ` : ""}{linkLabel}</Link> : note ? <span className="font-mono text-label-sm uppercase text-on-surface-muted">{note}</span> : null}</div>);
export const BackLink = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className="mb-gutter-xl inline-flex min-h-11 items-center gap-gutter-sm font-label text-label-lg text-primary-soft hover:text-on-surface"><ArrowLeft className="h-4 w-4" aria-hidden />{children}</Link>;
export const MoreLink = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className="inline-flex items-center gap-gutter-sm font-mono text-label-sm uppercase text-primary-soft hover:text-on-surface">{children}<ArrowRight className="h-4 w-4" aria-hidden /></Link>;
/** Centered poster-style card for empty, not-found and error states. */
export function StateCard({ kicker, title, children, actions, role, art }: { kicker: string; title: string; children?: ReactNode; actions?: ReactNode; role?: "alert" | "status"; art?: ReactNode }) {
  return <div role={role} className="surface-in tone-ink -mt-[84px] grid min-h-[100svh] items-center gap-gutter-xl px-page-margin py-28 md:grid-cols-2"><div><Kicker tone="soft" className="mb-gutter-sm">{kicker}</Kicker><h1 className="display page-hero-title">{title}</h1>{children && <div className="mt-gutter-lg font-body text-lg text-on-surface-muted">{children}</div>}{actions && <div className="mt-gutter-xl flex flex-wrap gap-gutter-md">{actions}</div>}</div>{art}</div>;
}
/** Placeholder block for an image the app does not have: crimson, navy or grey by index, with initials (never a stock photo). */
export function Placeholder({ label, index = 0, className }: { label: string; index?: number; className?: string }) {
  const tone = ["bg-[#d10a16] text-white", "bg-[#3d0a12] text-white", "bg-[#ffe3a0] text-[#8f0a14]"][index % 3];
  const initials = label.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase();
  return <div aria-hidden className={cx("grid place-items-center overflow-hidden font-display text-headline-lg font-extrabold", tone, className)}>{initials}</div>;
}
export const hueIndex = (hue: number) => Math.abs(Math.round(hue / 60));
