"use client";
import { useState } from "react";
import Image from "next/image";
import { Music } from "lucide-react";
import { config } from "@/lib/config";
const priv = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1)/;
/** Optimised via next/image only for the AzuraCast origin on a public host; everything else is a plain lazy <img> (dev/local servers can't be proxied by the optimiser).
 *  C1: when the picture fails to load (404, blocked, offline) a music-note placeholder shows instead of a broken-image icon. */
export function Artwork({ src, size, alt = "" }: { src: string; size: number; alt?: string }) {
  const [failed, setFailed] = useState(false);
  let optimise = false;
  try { const u = new URL(src); optimise = !!config.baseUrl && u.origin === new URL(config.baseUrl).origin && !priv.test(u.hostname); } catch { /* relative or invalid URL */ }
  const cls = "h-full w-full object-cover";
  if (failed) return <Music className="h-5 w-5 text-on-surface-muted" aria-hidden />;
  // eslint-disable-next-line @next/next/no-img-element
  return optimise ? <Image src={src} alt={alt} width={size} height={size} className={cls} onError={() => setFailed(true)} /> : <img src={src} alt={alt} width={size} height={size} loading="lazy" className={cls} onError={() => setFailed(true)} />;
}
