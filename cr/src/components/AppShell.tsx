"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Eye } from "lucide-react";
import type { SessionUser } from "@/lib/types";
import { AzuraGateModal, useAzuraGate } from "./AzuraGate";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { NotificationProvider } from "./NotificationSystem";
import { Sidebar } from "./Sidebar";
import { StationProvider } from "./StationProvider";

export interface FooterInfo { station: string; version: string; year: number; siteUrl: string }

export function AppShell({ user, footer, children }: { user: SessionUser; footer: FooterInfo; children: ReactNode }) {
  return (
    <NotificationProvider>
      <StationProvider><ShellBody user={user} footer={footer}>{children}</ShellBody></StationProvider>
    </NotificationProvider>
  );
}

function ShellBody({ user, footer, children }: { user: SessionUser; footer: FooterInfo; children: ReactNode }) {
  const rawGate = useAzuraGate();
  const path = usePathname();
  // /emergency is a separate path to the PA that does not depend on AzuraCast, so the "not connected" layer never covers it (owner decision, 21 Dec 2026).
  const gate = path === "/emergency" || path.startsWith("/emergency/") ? null : rawGate;
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (!open) return;
    const button = menuButton.current;
    document.querySelector<HTMLElement>("#main-nav a")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const wide = window.matchMedia("(min-width: 1024px)");
    const onWide = () => { if (wide.matches) setOpen(false); };
    window.addEventListener("keydown", onKey); wide.addEventListener("change", onWide);
    return () => { window.removeEventListener("keydown", onKey); wide.removeEventListener("change", onWide); requestAnimationFrame(() => button?.focus()); };
  }, [open]);
  return (
    <>
        {/* While the "AzuraCast not connected" layer is up, everything behind it is inert: not clickable, not focusable, hidden from screen readers. */}
        <div className="flex h-dvh" inert={gate !== null}>
          <Sidebar role={user.role} open={open} onClose={close} />
          {open && <div className="fixed inset-0 z-30 bg-black/70 lg:hidden" onClick={close} aria-hidden />}
          {/* inert keeps focus inside the open drawer */}
          <div className="flex min-w-0 flex-1 flex-col" inert={open}>
            <Header user={user} menuButton={menuButton} menuOpen={open} onMenu={() => setOpen(true)} />
            <main className="flex min-h-0 flex-1 flex-col overflow-y-auto px-[clamp(0.75rem,2.5vw,2.5rem)] py-3 md:py-5">
              {user.role === "rj" && (
                <div className="note mb-4 flex flex-wrap items-center gap-2 border-secondary bg-secondary text-secondary-soft" data-testid="view-only-banner">
                  <Eye size={18} className="shrink-0" /><span className="min-w-0 flex-1 text-on-surface">View-only access: RJ accounts can see broadcast status, the library and schedules, but cannot change anything.</span><span className="kicker text-secondary-soft">Read only</span>
                </div>
              )}
              <div className="mx-auto flex w-full min-w-0 max-w-[100rem] flex-col gap-4" data-testid="page-content">{children}</div>
              <Footer {...footer} />
            </main>
          </div>
        </div>
        {gate && <AzuraGateModal info={gate} />}
    </>
  );
}
