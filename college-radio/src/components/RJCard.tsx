import Link from "next/link";
import type { RJ } from "@/lib/data";
import { SocialLink } from "./SocialLink";
import { Placeholder, card, cx } from "./ui";
export function RJCard({ rj, index = 0, compact = false }: { rj: RJ; index?: number; compact?: boolean }) {
  return (
    <article className={cx(card, "flex flex-col p-gutter-sm sm:p-gutter-md")}>
      <Link href={`/rjs/${rj.id}`} tabIndex={-1} aria-hidden className="mb-gutter-md block aspect-square overflow-hidden rounded-sm border border-outline-variant">
        {rj.photo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={rj.photo} alt={`Photo of ${rj.name}`} width={400} height={400} loading="lazy" className="h-full w-full object-cover" /> : <Placeholder label={rj.name} index={index} className="h-full w-full" />}
      </Link>
      <h3 className="[overflow-wrap:anywhere] font-title text-title-md"><Link href={`/rjs/${rj.id}`} className="hover:text-primary-soft">{rj.name}</Link></h3>
      {rj.show && rj.showSlug && <p className="font-body text-body-sm"><Link href={`/shows/${rj.showSlug}`} className="text-primary-soft hover:underline">{rj.show}</Link></p>}
      {!compact && <>
        <p className="mt-gutter-sm line-clamp-3 font-body text-body-sm text-on-surface-muted">{rj.bio}</p>
        {rj.social.length > 0 && <div className="mt-auto pt-gutter-md"><div className="flex flex-wrap gap-gutter-sm border-t border-outline-variant pt-gutter-sm">{rj.social.map(s => <SocialLink key={s.label} {...s} compact />)}</div></div>}
      </>}
    </article>
  );
}
