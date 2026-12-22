import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { authentication } from "@/lib/adapters/authentication";
import { EmergencyView } from "@/components/EmergencyView";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await authentication.currentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "station:view")) redirect("/");
  return (
    <div className="space-y-4">
      <PageHeader title="Emergency output" sub="A separate path to the PA for urgent safety clips. Web radio is not affected." />
      <EmergencyView canConfigure={can(user.role, "emergency:configure")} />
    </div>
  );
}
