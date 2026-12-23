import { Showcase } from "@/components/Showcase";
import { CtaBand } from "@/components/CtaBand";
import { PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import { LivePlayer } from "@/components/LivePlayer";
import { RecentlyPlayed } from "@/components/RecentlyPlayed";
export const metadata: Metadata = { title: "Listen live" };
export default function Page() {
  return (
    <><PageHero tone="crimson" toy="listen" title="Listen live" lead={"Your break between classes, and your company while revising."} /><section className="sheet tone-page">
      <div className="grid items-start gap-gutter-lg lg:grid-cols-[3fr_2fr]"><LivePlayer /><RecentlyPlayed /></div></section><Showcase only={["shows", "rjs", "episodes"]} /><CtaBand title="Missing a song?" text="Send it to the studio." links={[["/request", "Send a request"], ["/schedule", "View the schedule"]]} />
    </>
  );
}
