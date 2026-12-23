"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Menu, X } from "lucide-react";
import { config } from "@/lib/config";
import { nav } from "@/lib/nav";
import { usePlayer } from "./PlayerProvider";
import { ThemeToggle } from "./ThemeToggle";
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
    <header ref={bar} className="sticky top-0 z-40 px-gutter-sm pt-gutter-sm md:px-gutter-lg md:pt-gutter-md" data-scrolled={scrolled}>
      <div className={cx("tone-ink mx-auto flex h-[64px] max-w-[1240px] items-center justify-between gap-gutter-md rounded-full border py-1 pl-gutter-lg pr-gutter-sm transition-shadow md:h-[68px]", scrolled ? "border-outline shadow-2xl shadow-black/40" : "border-outline-variant shadow-lg shadow-black/20")}>
        <Link href="/" className="flex shrink-0 items-center gap-gutter-md" aria-label={`${config.name} home`}>
          {/* the station's own logo is always shown; a station renamed in the settings also gets its name as text */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/ilead-onair-nav.png" alt={config.name} width={285} height={160} data-testid="header-logo" className="h-10 w-auto sm:h-12" />
          {config.name !== "iLEAD Radio" && <span className="display hidden text-title-lg sm:block">{config.name}</span>}
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-0.5 md:flex lg:gap-gutter-xs">{nav.map(([h, l]) => <Link key={h} href={h} aria-current={current(h) ? "page" : undefined} className={cx("flex min-h-11 items-center rounded-full px-2 font-label text-[13px] font-semibold lg:px-gutter-lg lg:text-label-lg", current(h) ? "bg-primary text-on-primary" : "text-on-surface-muted hover:bg-on-surface/10 hover:text-on-surface")}>{l}</Link>)}</nav>
        <div className="flex shrink-0 items-center gap-gutter-sm">
          <div className="hidden lg:block">{np?.online ? <OnAirBadge /> : <Badge tone="muted">{np ? "OFF AIR" : "STATUS UNKNOWN"}</Badge>}</div>
          <ThemeToggle />
          <button type="button" className={cx("grid h-11 w-11 place-items-center rounded-full border border-on-surface/30 md:hidden", open && "bg-primary")} aria-label="Toggle menu" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X className="h-5 w-5" aria-hidden /> : <Menu className="h-5 w-5" aria-hidden />}</button>
        </div>
      </div>
      {open && (
        <div className="surface-in tone-ink fixed inset-x-0 bottom-0 flex flex-col overflow-y-auto rounded-t-lg px-page-margin pb-28 pt-gutter-xl md:hidden" style={{ top: top + 8 }}>
          <Kicker tone="soft" className="mb-gutter-md">Navigation</Kicker>
          <nav aria-label="Mobile" className="flex flex-col">{nav.map(([h, l]) => <Link key={h} href={h} aria-current={current(h) ? "page" : undefined} onClick={() => setOpen(false)} className={cx("display flex min-h-14 shrink-0 items-center justify-between border-t border-outline-variant px-gutter-sm py-gutter-sm text-[1.7rem]", current(h) && "rounded-full !border-transparent bg-primary px-gutter-lg")}>{l}{current(h) ? <span aria-hidden className="font-mono text-label-sm uppercase">Current</span> : <ArrowRight className="h-5 w-5 -rotate-45 text-on-surface-muted" aria-hidden />}</Link>)}</nav>
          <div className="mt-auto border-t border-outline-variant pt-gutter-lg"><Kicker tone="soft">{config.collegeName}</Kicker><p className="mt-gutter-xs font-body text-body-sm text-on-surface-muted">{config.address}</p></div>
        </div>)}
    </header>
  );
}
