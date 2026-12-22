import type { Metadata } from "next";
import { LivePlayer } from "@/components/LivePlayer";
import { RecentlyPlayed } from "@/components/RecentlyPlayed";
export const metadata: Metadata = { title: "Listen live" };
export default function Page() {
  return (
    <div><h1 className="sr-only">Listen live</h1>
      <div className="grid items-start gap-gutter-lg lg:grid-cols-[3fr_2fr]"><LivePlayer /><RecentlyPlayed /></div></div>
  );
}
