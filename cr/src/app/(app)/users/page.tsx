import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { authentication } from "@/lib/adapters/authentication";
import { UsersView } from "@/components/UsersView";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await authentication.currentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "users:manage")) redirect("/");
  return (
    <div className="space-y-4">
      <PageHeader title="Users &amp; permissions" sub="Who may send forced announcements." />
      <UsersView />
    </div>
  );
}
