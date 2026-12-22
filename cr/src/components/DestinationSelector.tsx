"use client";
import { Globe, Layers, Speaker } from "lucide-react";
import { DESTINATION_LABEL, DESTINATIONS, type Destination } from "@/lib/types";

const ICON = { PA_ONLY: Speaker, WEB_ONLY: Globe, BOTH: Layers };
const NAME = { PA_ONLY: "PA ONLY", WEB_ONLY: "WEB RADIO ONLY", BOTH: "BOTH" };
const SUB = { PA_ONLY: "Campus speakers", WEB_ONLY: "Internet stream", BOTH: "Speakers + stream" };

export function DestinationSelector({ value, onChange, disabled }: { value: Destination; onChange: (d: Destination) => void; disabled?: boolean }) {
  return (
    <fieldset disabled={disabled}>
      <legend className="label">Destination</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup">
        {DESTINATIONS.map((d) => {
          const Icon = ICON[d]; const on = value === d;
          return (
            <button type="button" key={d} role="radio" aria-checked={on} onClick={() => onChange(d)}
              className={`choice ${on ? "border-primary bg-primary/30 text-on-surface" : "border-line bg-surface-mid text-muted hover:border-outline"}`}>
              <span className={`dot ${on ? "border-primary bg-primary" : "border-outline"}`}>{on && <span className="h-1.5 w-1.5 rounded-full bg-white" />}</span>
              <span className="min-w-0"><span className="flex items-center gap-1 text-xs font-semibold"><Icon size={14} className="shrink-0" />{NAME[d]}</span><span className="block text-[11px] text-subtle">{SUB[d]}</span></span>
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-xs text-subtle">Saved with the request as <span className="text-muted">{DESTINATION_LABEL[value]}</span>. Separate PA and web outputs only work once your audio engine is configured for them.</p>
    </fieldset>
  );
}
