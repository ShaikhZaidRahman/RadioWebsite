import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { config } from "@/lib/config";
export const alt = `${config.name}, the college radio`; export const size = { width: 1200, height: 630 }; export const contentType = "image/png";
export default async function Image() {
  const logo = `data:image/png;base64,${(await readFile(path.join(process.cwd(), "public/brand/ilead-radio-logo.png"))).toString("base64")}`;
  return new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", padding: 80, gap: 72, background: "#121212", color: "#FFF8F8" }}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={logo} alt="" height={480} />
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}><div style={{ fontSize: 88, fontWeight: 800 }}>{config.name}</div><div style={{ fontSize: 36, color: "#FFB3AE", marginTop: 16 }}>Student-run college radio. Listen live.</div></div></div>, size);
}
