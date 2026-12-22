import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { LiveView } from "@/components/LiveView";
import { authentication } from "@/lib/adapters/authentication";
import { liveSourceInfo } from "@/lib/liveSource";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await authentication.currentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "station:view")) redirect("/");
  return (
    <div className="space-y-4">
      <PageHeader title="Go live" sub="Speak live from this device, or with BUTT or Mixxx. The streamer password is never shown." />
      <LiveView info={liveSourceInfo()} canGrant={can(user.role, "live:grant")} />
    </div>
  );
}
