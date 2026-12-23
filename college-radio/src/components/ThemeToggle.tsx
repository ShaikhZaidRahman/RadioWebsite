"use client";
import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
/** Light/dark switch. The saved choice is applied before first paint by the small script in layout.tsx. */
export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => { setDark(document.documentElement.dataset.theme === "dark"); }, []);
  const flip = () => { const next = !dark; setDark(next); document.documentElement.dataset.theme = next ? "dark" : "light"; try { localStorage.setItem("ilead-theme", next ? "dark" : "light"); } catch { /* private window */ } };
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  return <button type="button" onClick={flip} aria-label={label} title={label} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-on-surface/30 hover:bg-on-surface/10">{dark ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}</button>;
}
