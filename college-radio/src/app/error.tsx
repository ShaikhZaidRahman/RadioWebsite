"use client";
import { PageHero } from "@/components/PageHero";
import { btnPrimary } from "@/components/ui";
export default function Error({ reset }: { error: Error; reset: () => void }) {
  return <div role="alert"><PageHero tone="ink" toy="lost" title="Something went wrong on this page" lead="Try loading it again."><button type="button" onClick={reset} className={btnPrimary}>Try again</button></PageHero></div>;
}
