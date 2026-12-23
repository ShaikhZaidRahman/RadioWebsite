"use client";
import { useEffect, useRef } from "react";
/** Decorative pointer effects: a ripple on press and an inverted cursor circle for mouse users. Changes no behaviour. */
export function PointerFx() {
  const dot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const down = (e: PointerEvent) => {
      const t = (e.target as Element).closest?.("button, a.row, a.btn-go"); if (!t || getComputedStyle(t).position === "static") return;
      const r = t.getBoundingClientRect(), s = Math.max(r.width, r.height) * 2, u = document.createElement("u"); u.className = "rip"; u.setAttribute("aria-hidden", "true");
      u.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`; t.appendChild(u); window.setTimeout(() => u.remove(), 650);
    };
    const move = (e: PointerEvent) => {
      const c = dot.current; if (!c || e.pointerType !== "mouse") return;
      c.style.opacity = "1"; c.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      c.dataset.big = String(!!(e.target as Element).closest?.("a, button, input, textarea"));
    };
    const leave = () => { if (dot.current) dot.current.style.opacity = "0"; };
    addEventListener("pointerdown", down); addEventListener("pointermove", move, { passive: true }); document.addEventListener("mouseleave", leave);
    return () => { removeEventListener("pointerdown", down); removeEventListener("pointermove", move); document.removeEventListener("mouseleave", leave); };
  }, []);
  return <div ref={dot} className="cursor" aria-hidden="true" />;
}
