import { Instagram, Linkedin, Youtube } from "lucide-react";
import { cx } from "./ui";
const icons: Record<string, typeof Instagram> = { instagram: Instagram, youtube: Youtube, linkedin: Linkedin };
/** A social link. `compact` shows only the icon (the label stays as the accessible name); unknown services always show their label. */
export function SocialLink({ label, href, compact = false }: { label: string; href: string; compact?: boolean }) {
  const Icon = icons[label.toLowerCase()]; const x = /^(x|twitter)$/i.test(label);
  const only = compact && (!!Icon || x);
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={only ? label : undefined} className={cx("inline-flex min-h-11 items-center justify-center gap-gutter-sm border border-on-surface/30 font-label text-label-lg text-on-surface hover:-translate-y-0.5 hover:bg-primary hover:text-on-primary", only ? "w-11 rounded-full" : "rounded-full px-gutter-lg")}>
      {Icon ? <Icon className="h-4 w-4" aria-hidden /> : x ? <span aria-hidden className="font-display text-title-md">𝕏</span> : null}{only ? null : label}
    </a>
  );
}
