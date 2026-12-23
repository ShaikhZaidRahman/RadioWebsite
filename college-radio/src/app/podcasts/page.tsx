import { Showcase } from "@/components/Showcase";
import { PodcastArchive } from "@/components/PodcastArchive";
import { getSiteContent } from "@/lib/siteContent";
export default async function Page() { return <PodcastArchive episodes={(await getSiteContent()).data.episodes}><Showcase only={["shows", "rjs"]} /></PodcastArchive>; }
