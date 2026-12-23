"use client";
import { CtaBand } from "@/components/CtaBand";
import { PageHero } from "./PageHero";
import { useState } from "react";
import { Podcast, Search } from "lucide-react";
import Link from "next/link";
import { PodcastCard } from "@/components/PodcastCard";
import type { Episode } from "@/lib/data";
import { btnPrimary, card, chip, cx, field } from "./ui";
export function PodcastArchive({ episodes, children }: { episodes: Episode[]; children?: React.ReactNode }) {
  const cats = ["All", ...new Set(episodes.map(e => e.category))]; const [c, setC] = useState("All"); const [q, setQ] = useState("");
  const s = q.trim().toLowerCase();
  const list = episodes.filter(e => (c === "All" || e.category === c) && (!s || [e.title, e.description, e.show, e.host].some(x => (x || "").toLowerCase().includes(s)))).sort((a, b) => b.date.localeCompare(a.date));
  return (
    <><PageHero tone="butter" toy="podcasts" title="Podcasts" lead="Campus fun, exam survival and ways to unwind, whenever you need them." /><section className="sheet tone-page">
      <div className="mb-gutter-md flex flex-col gap-gutter-md md:flex-row md:items-center md:justify-between">
        <div className="relative w-full md:max-w-sm"><label htmlFor="q" className="sr-only">Search episodes</label><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-muted" aria-hidden />
          <input id="q" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search by title, show or host" className={cx(field, "pl-10")} /></div>
        <div role="group" aria-label="Filter by category" className="flex flex-wrap gap-gutter-sm">{cats.map(x => <button type="button" key={x} aria-pressed={c === x} onClick={() => setC(x)} className={chip}>{x}</button>)}</div>
      </div>
      <p role="status" className="mb-gutter-xl border-b border-outline-variant pb-gutter-md font-mono text-mono-sm text-on-surface-muted">{list.length} {list.length === 1 ? "episode" : "episodes"}</p>
      {list.length ? <div className="grid gap-gutter-md md:grid-cols-2">{list.map(e => <PodcastCard key={e.id} ep={e} />)}</div>
        : episodes.length === 0 ? <div className={cx(card, "p-gutter-xl text-center")}><Podcast className="mx-auto h-6 w-6 text-on-surface-muted" aria-hidden /><h2 className="mt-gutter-md font-headline text-headline-md">No podcasts yet</h2><p className="mb-gutter-lg mt-gutter-sm font-body text-body-md text-on-surface-muted">New episodes appear here as soon as they are published.</p><Link href="/listen" className={btnPrimary}>Listen live instead</Link></div>
        : <p className="font-body text-body-md text-on-surface-muted">No episodes match. Clear the search or pick another category.</p>}
    </section>{children}<CtaBand title="Want your story on air?" text="Send the studio a request." links={[["/request", "Send a request"], ["/rjs", "Meet the RJs"]]} />
    </>
  );
}
