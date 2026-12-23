"use client";
import { useEffect, useRef } from "react";
/** A large statement whose words light up as it scrolls into view. Fully lit without JavaScript or under reduced motion. */
export function ScrollWords({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const words = Array.from(el.querySelectorAll<HTMLElement>("span"));
    const update = () => { const q = (window.innerHeight * .92 - el.getBoundingClientRect().top) / (window.innerHeight * .55); words.forEach((w, i) => { w.style.opacity = i < q * words.length ? "1" : ".14"; }); };
    update(); addEventListener("scroll", update, { passive: true }); addEventListener("resize", update);
    return () => { removeEventListener("scroll", update); removeEventListener("resize", update); };
  }, []);
  return <p ref={ref} className="display max-w-[20ch] text-[clamp(2rem,5.4vw,4.75rem)] !leading-[1.08]">{text.split(" ").map((w, i) => <span key={i} className="transition-opacity duration-500">{w} </span>)}</p>;
}
