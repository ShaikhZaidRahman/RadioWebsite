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
  const linkCls = "text-secondary-soft underline-offset-2 hover:underline focus-visible:underline";
  return (
    <footer className="mx-auto w-full max-w-screen-2xl px-page-margin pb-gutter-lg" data-testid="site-footer">
      <div className="grid gap-gutter-lg border-t border-outline-variant pt-gutter-lg md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_auto] lg:items-start">
        <div className="min-w-0 space-y-1">
          <p className="font-headline text-headline-md uppercase">{config.name}</p>
          <p className="font-body text-body-md text-primary-soft" data-testid="footer-tagline">
            The student-run radio of{" "}
            {college.website ? <a href={college.website} target="_blank" rel="noopener noreferrer" className={linkCls}>{config.collegeName}<span className="sr-only"> (official website, opens in a new tab)</span></a> : config.collegeName}.
          </p>
          {config.address && <p className="font-body text-body-sm text-on-surface-muted" data-testid="footer-address">{config.address}</p>}
          {config.contactEmail && <p className="font-body text-body-sm"><a href={`mailto:${config.contactEmail}`} className={`${linkCls} break-all`}>{config.contactEmail}</a></p>}
        </div>
        <nav aria-label="Footer" className="flex flex-wrap content-start gap-x-gutter-lg">
          {nav.map(([h, l]) => <Link key={h} href={h} aria-current={path === h ? "page" : undefined} className={`inline-flex min-h-11 items-center font-label text-label-lg hover:text-on-surface focus-visible:text-on-surface ${path === h ? "text-on-surface" : "text-on-surface-muted"}`}>{l}</Link>)}
        </nav>
        {social.instagram && (
          <div className="flex gap-gutter-md" data-testid="footer-social">
            <SocialLink label="Instagram" href={social.instagram} compact />
          </div>
        )}
      </div>
      <p className="mt-gutter-md font-body text-body-sm text-on-surface-muted" data-testid="footer-year">&copy; {year} {config.name}</p>
    </footer>
  );
}
