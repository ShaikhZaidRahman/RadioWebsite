import type { Metadata } from "next";
import { RequestForm } from "@/components/RequestForm";
import { Kicker, card, cx } from "@/components/ui";
export const metadata: Metadata = { title: "Request a song", description: "Request a song or send a dedication. Our operators review every request." };
export default function Page() { return (
  <div className="relative grid items-start gap-gutter-xl lg:grid-cols-[2fr_3fr]">
    <div><Kicker className="mb-gutter-xs">On air requests</Kicker><h1 className="font-display text-display-lg-mobile uppercase md:text-display-lg">Request a song</h1><p className="mt-gutter-sm font-body text-body-md text-on-surface-muted">Send a track or a dedication to the studio.</p>
      <div className={cx(card, "mt-gutter-xl p-gutter-lg")}><Kicker tone="soft" className="mb-gutter-sm">Booth notes</Kicker><p className="font-body text-body-sm text-on-surface-muted">Requests are reviewed by station operators and are never played automatically. Your email or phone is never shown on air.</p></div></div>
    <RequestForm />
  </div>); }
