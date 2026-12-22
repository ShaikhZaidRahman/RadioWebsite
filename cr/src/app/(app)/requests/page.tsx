import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { authentication } from "@/lib/adapters/authentication";
import { RequestsView } from "@/components/RequestsView";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await authentication.currentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "requests:view")) redirect("/");
  return (
    <div className="space-y-4">
      <PageHeader title="Song requests" sub="Review requests sent from the website." />
      <RequestsView canModerate={can(user.role, "requests:moderate")} />
    </div>
  );
}
