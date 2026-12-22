import type { Metadata } from "next";
import { RJCard } from "@/components/RJCard";
import { PageTitle } from "@/components/ui";
import { config } from "@/lib/config";
import { getSiteContent } from "@/lib/siteContent";
export const metadata: Metadata = { title: "Our RJs" };
export default async function Page() { const { data: { rjs } } = await getSiteContent(); return (
  <div><PageTitle kicker="Studio crew">RJ profiles</PageTitle>
    <p className="-mt-gutter-xl mb-section font-body text-body-md text-on-surface-muted">The student voices of {config.collegeName}.</p>
    {rjs.length === 0 && <p className="font-body text-body-md text-on-surface-muted">No RJs are listed yet.</p>}
    <div className="grid grid-cols-2 gap-gutter-md lg:grid-cols-3">{rjs.map((r, i) => <RJCard key={r.id} rj={r} index={i} />)}</div></div>); }
