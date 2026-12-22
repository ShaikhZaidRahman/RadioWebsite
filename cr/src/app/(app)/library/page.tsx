import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { authentication } from "@/lib/adapters/authentication";
import { LibraryPanel } from "@/components/LibraryPanel";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await authentication.currentUser();
  if (!user) redirect("/login");
  return (
    <div className="space-y-4">
      <PageHeader title="Audio library" sub="Upload clips, set the last day they may play, and activate or archive them." />
      <LibraryPanel role={user.role} />
    </div>
  );
}
