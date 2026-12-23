"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { config } from "@/lib/config";
import { nav } from "@/lib/nav";
import { SocialLink } from "./SocialLink";

/** Compact footer: identity and contact, every page, the station's social links, then one small line with the year. Contact items appear only when set. */
export function Footer() {
  const path = usePathname();
  const { college, social } = config;
  const year = new Date().getFullYear();
  const linkCls = "text-primary-soft underline-offset-4 hover:underline focus-visible:underline";
  return (
    <footer className="tone-ink relative z-[1] -mt-8 w-full rounded-t-[clamp(24px,4vw,40px)] px-page-margin pb-gutter-xl pt-[clamp(3rem,7vw,5rem)]" data-testid="site-footer">
      <span aria-hidden className="absolute inset-x-8 top-0 h-1.5 rounded-b-full bg-[linear-gradient(90deg,#d10a16,#ff6a3d_55%,#ffe3a0)]" />
      <div className="grid gap-gutter-xl md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_auto] lg:items-start">
        <div className="min-w-0 space-y-gutter-sm">
          <p className="display text-[clamp(2.2rem,6vw,3.5rem)]">{config.name}</p>
          <p className="font-body text-body-md text-on-surface-muted" data-testid="footer-tagline">
            The student-run radio of{" "}
            {college.website ? <a href={college.website} target="_blank" rel="noopener noreferrer" className={linkCls}>{config.collegeName}<span className="sr-only"> (official website, opens in a new tab)</span></a> : config.collegeName}.
          </p>
          {config.address && <p className="max-w-sm font-body text-body-sm text-on-surface-muted" data-testid="footer-address">{config.address}</p>}
          {config.contactEmail && <p className="font-body text-body-sm"><a href={`mailto:${config.contactEmail}`} className={`${linkCls} break-all`}>{config.contactEmail}</a></p>}
        </div>
        <nav aria-label="Footer" className="flex flex-wrap content-start gap-x-gutter-xl">
          {nav.map(([h, l]) => <Link key={h} href={h} aria-current={path === h ? "page" : undefined} className={`inline-flex min-h-11 items-center font-label text-label-lg underline-offset-8 hover:translate-x-1 hover:text-on-surface focus-visible:text-on-surface focus-visible:underline ${path === h ? "text-on-surface underline decoration-[#d10a16] decoration-2" : "text-on-surface-muted"}`}>{l}</Link>)}
        </nav>
        {(social.instagram || social.youtube) && (
          <div className="flex gap-gutter-md" data-testid="footer-social">
            {social.instagram && <SocialLink label="Instagram" href={social.instagram} compact />}
            {social.youtube && <SocialLink label="YouTube" href={social.youtube} compact />}
          </div>
        )}
      </div>
      <p className="mt-gutter-xl border-t border-outline-variant pt-gutter-lg font-body text-body-sm text-on-surface-muted" data-testid="footer-year">&copy; {year} {config.name}</p>
    </footer>
  );
}
