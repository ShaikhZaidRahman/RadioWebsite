"use client";
import Link from "next/link";
import { CalendarClock, Inbox, Library, Megaphone, Mic, ScrollText, Siren } from "lucide-react";
import { can } from "@/lib/permissions";
import type { Role } from "@/lib/types";
import { AnnouncementQueue } from "./AnnouncementQueue";
import { BroadcastStatusCard } from "./BroadcastStatusCard";
import { NowPlayingCard } from "./NowPlayingCard";
import { StationStatusCard } from "./StationStatusCard";

export function DashboardView({ role }: { role: Role }) {
  // Link names must not contain a sidebar label ("Song requests", "Emergency output"): tests and screen readers tell them apart by name.
  const actions = [
    { href: "/announcements", label: "Open announcements", icon: Megaphone, show: true },
    { href: "/tts", label: "Make a spoken clip", icon: Mic, show: can(role, "tts:preview") },
    { href: "/library", label: "Open audio library", icon: Library, show: can(role, "library:view") },
    { href: "/schedule", label: "View schedule", icon: CalendarClock, show: can(role, "schedule:view") },
    { href: "/requests", label: "Review requests", icon: Inbox, show: can(role, "requests:view") },
    { href: "/logs", label: "Open activity logs", icon: ScrollText, show: can(role, "logs:view") },
    { href: "/emergency", label: "Emergency controls", icon: Siren, show: can(role, "announcement:force"), urgent: true },
  ].filter((a) => a.show);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-3">
        <StationStatusCard /><NowPlayingCard /><BroadcastStatusCard />
      </div>
      <div className="flex flex-wrap gap-2">
        {actions.map(({ href, label, icon: Icon, urgent }) => (
          <Link key={href} href={href} className={`${urgent ? "btn-danger" : "btn-ghost"} min-h-10 grow sm:grow-0`}><Icon size={18} />{label}</Link>
        ))}
      </div>
      <AnnouncementQueue role={role} limit={6} />
    </div>
  );
}
