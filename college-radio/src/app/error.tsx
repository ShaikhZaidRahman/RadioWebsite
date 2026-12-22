"use client";
import { StateCard, btnPrimary } from "@/components/ui";
export default function Error({ reset }: { error: Error; reset: () => void }) {
  return <StateCard role="alert" kicker="Something went wrong" title="Something went wrong on this page" actions={<button type="button" onClick={reset} className={btnPrimary}>Try again</button>}>Your radio keeps playing. Try again.</StateCard>;
}
