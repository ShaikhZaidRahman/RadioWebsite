"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Menu, X } from "lucide-react";
import { config } from "@/lib/config";
import { nav } from "@/lib/nav";
import { usePlayer } from "./PlayerProvider";
import { Badge, Kicker, OnAirBadge, cx } from "./ui";
export function Header() {
  const path = usePathname(); const [open, setOpen] = useState(false); const { np } = usePlayer();
  const bar = useRef<HTMLElement>(null); const [top, setTop] = useState(69);
  const current = (h: string) => (h === "/" ? path === "/" : path === h || path.startsWith(`${h}/`));
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => { const f = () => setScrolled(window.scrollY > 8); f(); window.addEventListener("scroll", f, { passive: true }); return () => window.removeEventListener("scroll", f); }, []);
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (!open) return; setTop(bar.current?.getBoundingClientRect().bottom ?? 69); const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", esc); document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", esc); document.body.style.overflow = ""; };
  }, [open]);
  return (
    <header ref={bar} className={cx("sticky top-0 z-40 border-b bg-surface", scrolled ? "border-outline shadow-lg shadow-black/40" : "border-outline-variant")} data-scrolled={scrolled}>
      <div className="mx-auto flex h-[68px] max-w-screen-2xl items-center justify-between gap-gutter-lg px-page-margin md:h-[72px]">
        <Link href="/" className="flex items-center" aria-label={`${config.name} home`}>
          {/* the logo file carries the iLEAD Radio name; a station renamed in the settings shows its name as text instead */}
          {config.name === "iLEAD Radio" ? /* eslint-disable-next-line @next/next/no-img-element */ <img src="/brand/ilead-radio-logo.png" alt={config.name} className="h-16 w-auto" /> : <span className="font-display text-title-lg uppercase">{config.name}</span>}
        </Link>
        <nav aria-label="Main" className="hidden h-full gap-gutter-lg md:flex lg:gap-gutter-xl">{nav.map(([h, l]) => <Link key={h} href={h} aria-current={current(h) ? "page" : undefined} className={cx("flex items-center border-b-2 font-label text-label-lg", current(h) ? "border-primary text-on-surface" : "border-transparent text-on-surface-muted hover:text-on-surface")}>{l}</Link>)}</nav>
        <div className="hidden md:block">{np?.online ? <OnAirBadge /> : <Badge tone="muted">{np ? "OFF AIR" : "STATUS UNKNOWN"}</Badge>}</div>
        <button type="button" className={cx("grid h-11 w-11 place-items-center rounded-full border border-outline-variant md:hidden", open ? "bg-primary" : "bg-surface-container")} aria-label="Toggle menu" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X className="h-5 w-5" aria-hidden /> : <Menu className="h-5 w-5" aria-hidden />}</button>
      </div>
      {open && (
        <div className="surface-in fixed inset-x-0 bottom-0 flex flex-col overflow-y-auto bg-surface-container-low px-page-margin pb-28 pt-gutter-xl md:hidden" style={{ top }}>
          <Kicker className="mb-gutter-md">Navigation</Kicker>
          <nav aria-label="Mobile" className="flex flex-col gap-gutter-sm">{nav.map(([h, l]) => <Link key={h} href={h} aria-current={current(h) ? "page" : undefined} onClick={() => setOpen(false)} className={cx("flex items-center justify-between rounded-sm border px-gutter-lg py-gutter-md font-display text-headline-md uppercase", current(h) ? "border-primary bg-primary" : "border-outline-variant bg-surface-container")}>{l}{current(h) ? <span aria-hidden className="font-mono text-label-sm">Current</span> : <ArrowRight className="h-5 w-5 text-on-surface-muted" aria-hidden />}</Link>)}</nav>
          <div className="mt-auto border-t border-outline-variant pt-gutter-lg"><Kicker tone="soft">{config.collegeName}</Kicker><p className="mt-gutter-xs font-body text-body-sm text-on-surface-muted">{config.address}</p></div>
        </div>)}
    </header>
  );
}
