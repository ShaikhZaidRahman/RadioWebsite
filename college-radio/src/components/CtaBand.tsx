import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { btnPrimary, btnSecondary } from "./ui";
/** Closing band of a page: one line and where to go next (existing routes only). */
export function CtaBand({ title, text, links }: { title: string; text: string; links: [string, string][] }) {
  return (
    <section className="sheet tone-crimson pb-28">
      <h2 className="sheet-title">{title}</h2><p className="mt-gutter-lg max-w-[44ch] text-lg text-on-surface-muted">{text}</p>
      <div className="mt-gutter-xl flex flex-wrap gap-gutter-md">{links.map(([href, label], i) => <Link key={href} href={href} className={i ? btnSecondary : btnPrimary}>{label}<ArrowRight className="h-4 w-4" aria-hidden /></Link>)}</div>
    </section>
  );
}
