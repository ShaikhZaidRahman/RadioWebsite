"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export async function api<T = unknown>(url: string, init: RequestInit = {}): Promise<T> {
  const isForm = typeof FormData !== "undefined" && init.body instanceof FormData;
  const res = await fetch(url, {
    cache: "no-store", ...init,
    headers: init.body && !isForm ? { "Content-Type": "application/json", ...(init.headers ?? {}) } : init.headers,
  });
  let data: { error?: string } | null = null;
  try { data = await res.json(); } catch { /* no body */ }
  if (res.status === 401 && typeof window !== "undefined" && !url.includes("/api/auth/")) window.location.href = "/login";
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data as T;
}

/** Fired when this browser tab changes the destination presets, so other panels need not wait for their next poll. */
export const PRESETS_CHANGED = "cr:presets-changed";

export function usePoll<T>(url: string, ms: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef(url);
  urlRef.current = url;
  // The last response as text. An unchanged poll must not touch React state: re-rendering a page while a native
  // <select> popup is open can make the browser close that popup (the owner could not pick an option).
  const lastJson = useRef<string | null>(null);
  const load = useCallback(async () => {
    try {
      const next = await api<T>(urlRef.current);
      const json = JSON.stringify(next);
      if (json !== lastJson.current) { lastJson.current = json; setData(next); }
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : "Failed to load"); }
  }, []);
  useEffect(() => {
    lastJson.current = null; // a new url must always show its first response
    load();
    const t = setInterval(load, ms);
    return () => clearInterval(t);
  }, [load, ms, url]);
  return { data, error, reload: load };
}

export const fmtTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "medium" }) : "n/a");
export const fmtClock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
