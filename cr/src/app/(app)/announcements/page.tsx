import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { authentication } from "@/lib/adapters/authentication";
import { AnnouncementsView } from "@/components/AnnouncementsView";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await authentication.currentUser();
  if (!user) redirect("/login");
  return (
    <div className="space-y-4">
      <PageHeader title="Announcements" sub="Send recorded clips to the PA and web radio, and follow the queue." />
      <AnnouncementsView role={user.role} canForce={user.canForce} />
    </div>
  );
}
