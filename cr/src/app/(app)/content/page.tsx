import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { authentication } from "@/lib/adapters/authentication";
import { ContentView } from "@/components/ContentView";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await authentication.currentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "content:manage")) redirect("/");
  return (
    <div className="space-y-4">
      <PageHeader title="Website content" sub="Shows, RJs and podcasts shown on the public website." />
      <ContentView />
    </div>
  );
}
