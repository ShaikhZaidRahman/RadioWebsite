import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { authentication } from "@/lib/adapters/authentication";
import { RandomView } from "@/components/RandomView";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await authentication.currentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "random:view")) redirect("/");
  return (
    <div className="space-y-4">
      <PageHeader title="Random announcements" sub="Rules for automatic triggers, the clips that may be chosen, quiet dates and history." />
      <RandomView canManage={can(user.role, "random:manage")} canPause={can(user.role, "random:pause")} />
    </div>
  );
}
