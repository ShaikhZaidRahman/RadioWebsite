import Link from "next/link";
import type { RJ } from "@/lib/data";
import { SocialLink } from "./SocialLink";
import { Placeholder, cx } from "./ui";
/** A tall capsule portrait with the name under it. `compact` (home) leaves out the bio and social links. */
export function RJCard({ rj, index = 0, compact = false }: { rj: RJ; index?: number; compact?: boolean }) {
  return (
    <article className="group flex min-w-0 flex-col">
      <Link href={`/rjs/${rj.id}`} tabIndex={-1} aria-hidden className="capsule mb-gutter-lg block aspect-[5/8] max-h-[55svh] w-full overflow-hidden border border-on-surface/25 group-hover:-translate-y-2 group-hover:shadow-2xl group-hover:shadow-black/40">
        {rj.photo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={rj.photo} alt={`Photo of ${rj.name}`} width={400} height={640} loading="lazy" className="h-full w-full object-cover" /> : <Placeholder label={rj.name} index={index} className="h-full w-full !text-[clamp(2rem,6vw,4rem)]" />}
      </Link>
      <h3 className="display text-[clamp(1.2rem,2.4vw,1.9rem)] !leading-[1.05]"><Link href={`/rjs/${rj.id}`} className="hover:text-primary-soft">{rj.name}</Link></h3>
      {rj.show && rj.showSlug && <p className="mt-gutter-sm font-body text-body-md"><Link href={`/shows/${rj.showSlug}`} className={cx("font-semibold text-primary-soft hover:underline")}>{rj.show}</Link></p>}
      {!compact && <>
        <p className="mt-gutter-sm line-clamp-3 font-body text-body-md text-on-surface-muted">{rj.bio}</p>
        {rj.social.length > 0 && <div className="mt-auto flex flex-wrap gap-gutter-sm pt-gutter-lg">{rj.social.map(s => <SocialLink key={s.label} {...s} compact />)}</div>}
      </>}
    </article>
  );
}
