import logo from "@/assets/logo.png";
import { BRAND } from "@/lib/brand";

/** Imported (not from /public) so it is served under /_next/static, which the sign-in proxy does not redirect. */
export function Logo({ className = "h-16 w-auto" }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={logo.src} width={logo.width} height={logo.height} alt={BRAND.station} className={className} />;
}
