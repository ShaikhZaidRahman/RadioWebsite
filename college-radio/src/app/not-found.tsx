import Link from "next/link";
import { PageHero } from "@/components/PageHero";
import { btnPrimary, btnSecondary } from "@/components/ui";
export default function NotFound() {
  return <PageHero tone="ink" toy="lost" kicker="404 · Signal lost" title="Page not found" lead="That page doesn’t exist or has moved."><div className="flex flex-wrap gap-gutter-md"><Link href="/" className={btnPrimary}>Back to the homepage</Link><Link href="/schedule" className={btnSecondary}>View schedule</Link></div></PageHero>;
}
