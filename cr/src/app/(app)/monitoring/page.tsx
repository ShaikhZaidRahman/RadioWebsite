import { MonitoringView } from "@/components/MonitoringView";
import { PageHeader } from "@/components/PageHeader";

export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <div className="space-y-4">
      <PageHeader title="Station monitoring" sub="Station status, current playback, system details and recently played tracks." />
      <MonitoringView />
    </div>
  );
}
