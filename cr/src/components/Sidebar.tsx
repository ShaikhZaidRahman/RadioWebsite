"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, CalendarClock, Globe, Inbox, LayoutDashboard, Library, Megaphone, Mic, Radio, ScrollText, Shuffle, Siren, Users, X } from "lucide-react";
import { BRAND } from "@/lib/brand";
import { can } from "@/lib/permissions";
import type { Role } from "@/lib/types";
import type { Permission } from "@/lib/permissions";
import { Logo } from "./Logo";

const NAV: { href: string; label: string; icon: typeof Radio; perm: Permission }[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, perm: "station:view" },
  { href: "/announcements", label: "Announcements", icon: Megaphone, perm: "queue:view" },
  { href: "/library", label: "Audio library", icon: Library, perm: "library:view" },
  { href: "/tts", label: "Text-to-speech", icon: Mic, perm: "tts:preview" },
  { href: "/schedule", label: "Schedule", icon: CalendarClock, perm: "schedule:view" },
  { href: "/random", label: "Random announcements", icon: Shuffle, perm: "random:view" },
  { href: "/requests", label: "Song requests", icon: Inbox, perm: "requests:view" },
  { href: "/content", label: "Website content", icon: Globe, perm: "content:manage" },
  { href: "/users", label: "Users & permissions", icon: Users, perm: "users:manage" },
  { href: "/monitoring", label: "Monitoring", icon: Activity, perm: "station:view" },
  { href: "/live", label: "Go live", icon: Radio, perm: "station:view" },
  { href: "/emergency", label: "Emergency output", icon: Siren, perm: "station:view" },
  { href: "/logs", label: "Activity log", icon: ScrollText, perm: "logs:view" },
];
const ACCESS: Record<Role, string> = { admin: "Full access", operator: "Operator access", rj: "View only · RJ" };

/** Fixed column from 1024 px up; below that a drawer opened by the menu button in the top bar. */
export function Sidebar({ role, open, onClose }: { role: Role; open: boolean; onClose: () => void }) {
  const path = usePathname();
  const items = NAV.filter((n) => can(role, n.perm));
  return (
    <nav aria-label="Main" id="main-nav"
      className={`fixed inset-y-0 left-0 z-40 flex transition-[transform,visibility] duration-200 ease-out lg:transition-none w-[248px] max-w-[85vw] shrink-0 flex-col border-r border-line bg-surface-low lg:visible lg:static lg:translate-x-0 ${open ? "translate-x-0" : "invisible -translate-x-full"}`}>
      <div className="flex h-20 shrink-0 items-center justify-between gap-2 border-b border-line px-3">
        <Logo />
        <span className="kicker hidden lg:block">Desk</span>
        <button type="button" className="btn-ghost px-2 lg:hidden" onClick={onClose} aria-label="Close menu"><X size={18} /></button>
      </div>
      <div className="flex items-center justify-between px-3 pt-3">
        <span className="kicker">{role === "rj" ? "View only" : "Navigation"}</span>
      </div>
      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {items.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? path === "/" : path.startsWith(href);
          const emergency = href === "/emergency";
          return (
            <li key={href}>
              <Link href={href} title={label} aria-current={active ? "page" : undefined} onClick={onClose}
                className={`flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm ${active
                  ? `font-semibold text-white ${emergency ? "bg-status-red" : "bg-primary"}`
                  : `${emergency ? "text-red-text" : "text-muted"} hover:bg-surface-mid hover:text-on-surface`}`}>
                <Icon size={18} className="shrink-0" /><span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="border-t border-line p-3">
        <div className={`kicker ${role === "rj" ? "text-secondary-soft" : ""}`}>{ACCESS[role]}</div>
        <div className="mt-1 text-[13px] text-on-surface">{BRAND.college}</div>
      </div>
    </nav>
  );
}
