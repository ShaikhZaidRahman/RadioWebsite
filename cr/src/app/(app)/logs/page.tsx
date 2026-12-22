import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { authentication } from "@/lib/adapters/authentication";
import { can } from "@/lib/permissions";
import { ActivityLog } from "@/components/ActivityLog";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await authentication.currentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "logs:view")) redirect("/");
  return (
    <div className="space-y-4">
      <PageHeader title="Activity log" sub="Who did what, and when." />
      <ActivityLog />
    </div>
  );
}
