import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { authentication } from "@/lib/adapters/authentication";
import { DashboardView } from "@/components/DashboardView";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await authentication.currentUser();
  if (!user) redirect("/login");
  return (
    <div className="space-y-4">
      <PageHeader title="Dashboard" sub="Live station status, current playback and the announcement queue." />
      <DashboardView role={user.role} />
    </div>
  );
}
