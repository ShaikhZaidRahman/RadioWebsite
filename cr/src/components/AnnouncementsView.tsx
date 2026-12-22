"use client";
import { useRef } from "react";
import { can } from "@/lib/permissions";
import type { Role } from "@/lib/types";
import { AnnouncementPanel } from "./AnnouncementPanel";
import { AnnouncementQueue } from "./AnnouncementQueue";
import { PresetsPanel } from "./PresetsPanel";
import { QuickAnnouncement } from "./QuickAnnouncement";

export function AnnouncementsView({ role, canForce }: { role: Role; canForce: boolean }) {
  const queue = useRef<{ reload: () => void }>(null);
  return (
    <div className="space-y-4">
      <QuickAnnouncement role={role} canForce={canForce} onTriggered={() => queue.current?.reload()} />
      <div className="grid gap-4 min-[1400px]:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] min-[1400px]:items-start">
        <AnnouncementPanel role={role} canForce={canForce} onTriggered={() => queue.current?.reload()} />
        <AnnouncementQueue ref={queue} role={role} />
      </div>
      {can(role, "presets:manage") && <PresetsPanel />}
    </div>
  );
}
