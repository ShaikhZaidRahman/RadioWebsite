import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { authentication } from "@/lib/adapters/authentication";
import { SchedulePanel } from "@/components/SchedulePanel";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await authentication.currentUser();
  if (!user) redirect("/login");
  return (
    <div className="space-y-4">
      <PageHeader title="Schedule" sub="Queue announcements to play at a set date and time." />
      <SchedulePanel role={user.role} canForce={user.canForce} />
    </div>
  );
}
