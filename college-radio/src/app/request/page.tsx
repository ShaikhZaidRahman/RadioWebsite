import { Showcase } from "@/components/Showcase";
import { CtaBand } from "@/components/CtaBand";
import { PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import { RequestForm } from "@/components/RequestForm";
import { Kicker, card, cx } from "@/components/ui";
export const metadata: Metadata = { title: "Request a song", description: "Request a song or send a dedication. Our operators review every request." };
export default function Page() { return (<><PageHero tone="maroon" toy="request" title="Request a song" lead={"Dedicate a song to your study group, your bench partner or your stressed-out self."} /><section className="sheet tone-page">
    <div className="grid items-start gap-gutter-xl lg:grid-cols-[2fr_3fr]">
      <div className={cx(card, "p-gutter-lg")}><Kicker tone="soft" className="mb-gutter-sm">Booth notes</Kicker><p className="font-body text-body-sm text-on-surface-muted">Requests are reviewed by station operators and are never played automatically. Your email or phone is never shown on air.</p></div>
      <RequestForm />
    </div></section><Showcase only={["shows", "rjs", "episodes"]} /><CtaBand title="See what’s coming up" text="Find the show for your dedication." links={[["/schedule", "View the schedule"], ["/rjs", "Meet the RJs"]]} />
    </>); }
