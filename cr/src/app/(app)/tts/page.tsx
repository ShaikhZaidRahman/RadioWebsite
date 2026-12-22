import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { authentication } from "@/lib/adapters/authentication";
import { can } from "@/lib/permissions";
import { TTSPanel } from "@/components/TTSPanel";
import { PronunciationDictionary } from "@/components/PronunciationDictionary";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await authentication.currentUser();
  if (!user || !can(user.role, "tts:preview")) redirect("/");
  return (
    <div className="space-y-4">
      <PageHeader title="Text-to-speech" sub="Write an announcement, preview how it is spoken and add it to the library." />
      <TTSPanel role={user.role} />
      <PronunciationDictionary canManage={can(user.role, "pronunciation:manage")} />
    </div>
  );
}
