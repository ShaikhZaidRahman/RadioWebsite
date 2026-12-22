"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * One shared IntersectionObserver for scroll reveal. Content is visible by default (this file only ever ADDS
 * classes after JavaScript has run), only blocks that start below the fold are hidden, each animates ONCE, and
 * every class is removed afterwards so no transform is left behind. Does nothing under prefers-reduced-motion.
 * A fallback timer reveals anything the observer has not shown, so nothing can stay hidden.
 */
export function Reveal() {
  const path = usePathname();
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timers: number[] = [];
    const show = (el: Element) => {
      el.classList.add("reveal-in");
      timers.push(window.setTimeout(() => el.classList.remove("reveal-pending", "reveal-in"), 600));
    };
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); show(e.target); }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
    const pending: Element[] = [];
    document.querySelectorAll("main section, main article").forEach((el) => {
      if (el.getBoundingClientRect().top <= window.innerHeight) return; // already on screen: never hide
      el.classList.add("reveal-pending"); pending.push(el); io.observe(el);
    });
    const fallback = window.setTimeout(() => { for (const el of pending) if (el.classList.contains("reveal-pending") && !el.classList.contains("reveal-in")) { io.unobserve(el); show(el); } }, 4000);
    return () => { io.disconnect(); window.clearTimeout(fallback); timers.forEach(clearTimeout); pending.forEach((el) => el.classList.remove("reveal-pending", "reveal-in")); };
  }, [path]);
  return null;
}
