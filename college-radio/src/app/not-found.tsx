import Link from "next/link";
import { StateCard, btnPrimary, btnSecondary } from "@/components/ui";
export default function NotFound() { return <StateCard kicker="404 · Signal lost" title="Page not found" actions={<><Link href="/" className={btnPrimary}>Back to the homepage</Link><Link href="/schedule" className={btnSecondary}>View schedule</Link></>}>That page doesn&apos;t exist or has moved.</StateCard>; }
