import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { authentication } from "@/lib/adapters/authentication";
import { BRAND } from "@/lib/brand";
import { publicWebsiteUrl } from "@/lib/config";
import pkg from "../../../package.json";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await authentication.currentUser();
  if (!user) redirect("/login");
  const footer = { station: BRAND.station, version: typeof pkg.version === "string" ? pkg.version : "", year: new Date().getFullYear(), siteUrl: publicWebsiteUrl() };
  return <AppShell user={user} footer={footer}>{children}</AppShell>;
}
