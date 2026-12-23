import type { Metadata, Viewport } from "next";
// Self-hosted variable fonts (OFL) from npm: bundled into /_next/static, no request to Google or any CDN at build or run time.
import "@fontsource-variable/hubot-sans";
import "@fontsource-variable/commissioner";
import "@fontsource-variable/reddit-mono";
import "./globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { DemoBanner } from "@/components/DemoBanner";
import { MiniPlayer } from "@/components/MiniPlayer";
import { Reveal } from "@/components/Reveal";
import { PlayerProvider } from "@/components/PlayerProvider";
import { PointerFx } from "@/components/PointerFx";
import { headers } from "next/headers";
import { config } from "@/lib/config";
export const dynamic = "force-dynamic"; // content comes from the Control Room per request (cached in-process), and the CSP nonce needs per-request rendering
export const metadata: Metadata = { metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"), twitter: { card: "summary" }, title: { default: `${config.name}, the college radio`, template: `%s | ${config.name}` }, description: config.tagline, openGraph: { title: config.name, description: config.tagline, type: "website" } };
export const viewport: Viewport = { themeColor: "#1b1416" };
// Applies a saved dark theme before first paint. Carries this request's CSP nonce (src/proxy.ts).
const THEME_SCRIPT = `try{if(localStorage.getItem("ilead-theme")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`;
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body className="flex min-h-screen flex-col bg-surface font-body text-on-surface antialiased">
        <PlayerProvider>
          <div className="boot-loader" aria-hidden="true" data-testid="boot-loader"><div className="wave"><span /><span /><span /><span /></div></div>
          <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[60] focus:rounded-full focus:bg-on-surface focus:px-4 focus:py-2 focus:text-surface">Skip to content</a>
          <DemoBanner /><Header />
          <main id="main" tabIndex={-1} className="w-full flex-1 outline-none">{children}</main>
          <Footer /><MiniPlayer /><Reveal /><PointerFx />
        </PlayerProvider>
      </body>
    </html>
  );
}
