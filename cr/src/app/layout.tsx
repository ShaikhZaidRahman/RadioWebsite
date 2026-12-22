import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/hubot-sans";
import "@fontsource-variable/commissioner";
import "@fontsource-variable/reddit-mono";
import "./globals.css";
import icon from "@/assets/icon.png"; // served under /_next/static, which the sign-in proxy does not redirect

// Every page is rendered per request: the CSP nonce changes each time, and the login page would otherwise be prerendered without one.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Control Room · iLEAD Radio", description: "Staff console for iLEAD Radio, iLEAD College, Kolkata", icons: { icon: icon.src, apple: icon.src } };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
