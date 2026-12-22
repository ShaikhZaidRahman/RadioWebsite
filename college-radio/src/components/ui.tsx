import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
/** Shared building blocks of the iLEAD Radio design system (badge, buttons, kicker, cards, state cards, section header). */
export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
export const btnPrimary = "inline-flex min-h-11 items-center justify-center gap-gutter-sm rounded-full bg-primary px-gutter-xl py-gutter-sm font-label text-label-lg text-on-primary transition-colors duration-state-change ease-state-change hover:bg-live-signal disabled:cursor-not-allowed disabled:opacity-60";
export const btnSecondary = "inline-flex min-h-11 items-center justify-center gap-gutter-sm rounded-full border border-outline-variant bg-surface-container px-gutter-xl py-gutter-sm font-label text-label-lg text-on-surface transition-colors duration-state-change ease-state-change hover:bg-surface-container-high disabled:cursor-not-allowed disabled:opacity-60";
export const chip = "inline-flex min-h-11 items-center rounded-full border border-outline-variant bg-surface-container px-gutter-lg font-label text-label-lg text-on-surface-muted transition-colors duration-state-change ease-state-change hover:text-on-surface aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-on-primary";
export const iconBtn = "inline-flex h-11 w-11 items-center justify-center rounded-full border border-outline-variant bg-surface-container text-on-surface transition-colors duration-state-change ease-state-change hover:bg-surface-container-high";
export const card = "rounded-md border border-outline-variant bg-surface-container-low";
export const field = "w-full rounded-sm border border-outline-variant bg-surface-container px-gutter-md py-gutter-md font-body text-body-md text-on-surface placeholder:text-outline focus:border-on-surface-muted focus:outline-none focus-visible:outline-2";
export const Kicker = ({ children, tone = "navy", className }: { children: ReactNode; tone?: "navy" | "muted" | "soft"; className?: string }) => <p className={cx("font-mono text-label-sm uppercase", tone === "navy" ? "text-secondary-soft" : tone === "soft" ? "text-primary-soft" : "text-on-surface-muted", className)}>{children}</p>;
export const PageTitle = ({ kicker, children, aside }: { kicker?: string; children: ReactNode; aside?: ReactNode }) => (
  <div className="mb-section flex flex-wrap items-end justify-between gap-gutter-md">
    <div>{kicker && <Kicker className="mb-gutter-xs">{kicker}</Kicker>}<h1 className="font-display text-display-lg-mobile uppercase text-on-surface md:text-display-lg">{children}</h1></div>{aside}
  </div>);
export const Badge = ({ children, tone = "navy" }: { children: ReactNode; tone?: "navy" | "live" | "muted" }) => <span className={cx("inline-flex items-center gap-gutter-sm rounded-sm px-gutter-sm py-gutter-xs font-mono text-label-sm uppercase", tone === "live" ? "shrink-0 whitespace-nowrap bg-live-signal text-on-live-signal" : tone === "navy" ? "bg-secondary text-secondary-soft" : "border border-outline-variant bg-surface-container text-on-surface-muted")}>{children}</span>;
export const Wave = () => <span className="wave" aria-hidden><span /><span /><span /><span /></span>;
export const OnAirBadge = ({ label = "ON AIR" }: { label?: string }) => <Badge tone="live"><Wave />{label}</Badge>;
export const SectionHeader = ({ title, href, linkLabel = "See all", note }: { title: string; href?: string; linkLabel?: string; note?: string }) => (
  <div className="mb-gutter-lg flex items-baseline justify-between gap-gutter-md"><h2 className="font-headline text-headline-lg text-on-surface">{title}</h2>
    {href ? <Link href={href} className="shrink-0 whitespace-nowrap font-mono text-label-sm uppercase text-secondary-soft hover:text-on-surface">{note ? `${note} · ` : ""}{linkLabel}</Link> : note ? <span className="font-mono text-label-sm uppercase text-on-surface-muted">{note}</span> : null}</div>);
export const BackLink = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className="mb-gutter-xl inline-flex min-h-11 items-center gap-gutter-sm font-label text-label-lg text-primary-soft hover:text-on-surface"><ArrowLeft className="h-4 w-4" aria-hidden />{children}</Link>;
export const MoreLink = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className="inline-flex items-center gap-gutter-sm font-mono text-label-sm uppercase text-primary-soft hover:text-on-surface">{children}<ArrowRight className="h-4 w-4" aria-hidden /></Link>;
/** Centered poster-style card for empty, not-found and error states. */
export function StateCard({ kicker, title, children, actions, role }: { kicker: string; title: string; children?: ReactNode; actions?: ReactNode; role?: "alert" | "status" }) {
  return <div role={role} className={cx(card, "surface-in mx-auto my-section max-w-xl p-gutter-xl")}><Kicker tone="soft" className="mb-gutter-sm">{kicker}</Kicker><h1 className="font-display text-display-lg-mobile uppercase md:text-display-lg">{title}</h1>{children && <div className="mt-gutter-md font-body text-body-md text-on-surface-muted">{children}</div>}{actions && <div className="mt-gutter-xl flex flex-wrap gap-gutter-md">{actions}</div>}</div>;
}
/** Placeholder block for an image the app does not have: crimson, navy or grey by index, with initials (never a stock photo). */
export function Placeholder({ label, index = 0, className }: { label: string; index?: number; className?: string }) {
  const tone = ["bg-primary", "bg-secondary", "bg-surface-container-high"][index % 3];
  const initials = label.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase();
  return <div aria-hidden className={cx("grid place-items-center overflow-hidden font-display text-headline-lg text-on-surface/80", tone, className)}>{initials}</div>;
}
export const hueIndex = (hue: number) => Math.abs(Math.round(hue / 60));
