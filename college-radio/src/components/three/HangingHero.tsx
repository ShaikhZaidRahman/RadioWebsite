"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowDown } from "lucide-react";
import { config } from "@/lib/config";

const ART = "/brand/ilead-onair-hang.png";
const LOCK = "intro-locked";
let entered = false; // the intro is shown once per page load; coming back to Home does not lock again
/** Home intro: the station's headphone logo hanging from a cord fills the screen. Swing it; pull it down (or "Skip intro", or Escape)
 *  to open the page. Without JavaScript nothing is locked; without WebGL the flat logo is shown. */
export function HangingHero() {
  const hang = useRef<HTMLButtonElement>(null), flat = useRef<HTMLImageElement>(null), words = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const enter = () => {
    entered = true; document.documentElement.classList.remove(LOCK);
    // the page was hidden until now: scroll after it has been laid out
    requestAnimationFrame(() => document.getElementById("tune-in")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }));
  };

  useEffect(() => {
    if (entered || location.hash || window.scrollY > 8) return;
    document.documentElement.classList.add(LOCK);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") enter(); };
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("keydown", esc); document.documentElement.classList.remove(LOCK); };
  }, []);

  useEffect(() => {
    const host = hang.current; if (!host) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const P = { a: calm ? 0 : .2, va: 0, l: calm ? 0 : -420, vl: 0 };
    let drag: { x: number; y: number; l: number; moved: number } | null = null, pulled = false;
    let cancelled = false, frame = 0, visible = true, dispose = () => {};
    let render: ((t: number) => void) | null = null;

    const tick = (t: number) => {
      frame = 0; if (!visible || document.hidden) return;
      if (!drag) { P.va += -P.a * .012; P.va *= .985; P.a += P.va; P.vl += -P.l * .03; P.vl *= .86; P.l += P.vl; }
      if (render) render(t); else if (flat.current) flat.current.style.transform = `rotate(${P.a}rad) translateY(${P.l}px)`;
      frame = requestAnimationFrame(tick);
    };
    const start = () => { if (!frame && visible && !document.hidden) frame = requestAnimationFrame(tick); };
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; start(); }); io.observe(host);
    document.addEventListener("visibilitychange", start);

    host.onpointerdown = e => { host.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, l: P.l, moved: 0 }; pulled = false; };
    host.onpointermove = e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved = Math.max(drag.moved, Math.hypot(dx, dy)); const a = Math.max(-.7, Math.min(.7, -dx / 400)); P.va = (a - P.a) * .3; P.a = a; P.l = Math.max(-40, Math.min(200, drag.l + dy)); setReady(P.l > 100); start(); };
    const drop = () => { if (!drag) return; const moved = drag.moved; drag = null; setReady(false); if (P.l > 100) { pulled = true; enter(); } else if (moved < 6) { P.va += .06; P.vl += 14; } };
    host.onpointerup = drop; host.onpointercancel = () => { drag = null; setReady(false); };
    host.onclick = e => { if (!e.detail && !pulled) enter(); }; // keyboard
    start();

    (async () => {
      const T = await import("three"); if (cancelled) return;
      let r: InstanceType<typeof T.WebGLRenderer>;
      try { r = new T.WebGLRenderer({ antialias: true, alpha: true }); } catch { return; }
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); r.domElement.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none";
      const tex = await new T.TextureLoader().loadAsync(ART); if (cancelled) { tex.dispose(); r.dispose(); return; }
      tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = r.capabilities.getMaxAnisotropy();
      const scene = new T.Scene(), cam = new T.PerspectiveCamera(32, 1, .1, 60); cam.position.z = 10;
      const S = 4.6 / 480, W = 192 * S, H = 480 * S, N = 40, DEPTH = .26;
      const pivot = new T.Group(); scene.add(pivot); const spin = new T.Group(); spin.position.y = -2.7 - H / 2; pivot.add(spin);
      const solid = new T.Group(); solid.position.x = (96 - 70.5) * S; spin.add(solid);
      const plane = new T.PlaneGeometry(W, H), mats: InstanceType<typeof T.MeshBasicMaterial>[] = [];
      for (let i = 0; i < N; i++) { const t = i / (N - 1), k = .22 + .78 * t * t; const m = new T.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: .5, side: T.DoubleSide }); m.color.setRGB(k, k * (.9 + .1 * t), k * (.9 + .1 * t), T.SRGBColorSpace); mats.push(m); const p = new T.Mesh(plane, m); p.position.z = -DEPTH / 2 + DEPTH * t; solid.add(p); }
      const rope = new T.Mesh(new T.CylinderGeometry(.056, .056, 9, 12), new T.MeshBasicMaterial({ color: 0xdc0914 })); rope.position.y = -2.73 + 4.5; pivot.add(rope);
      host.prepend(r.domElement);
      // on narrow screens the words sit under the logo: the drawing stops above them so they never overlap
      const view = () => (host.clientWidth < 768 ? Math.max(200, host.clientHeight - (words.current?.offsetHeight ?? 0)) : host.clientHeight) || 1;
      const fit = () => { const w = host.clientWidth || 1, h = view(); r.domElement.style.height = `${h}px`; r.setSize(w, h, false); cam.aspect = w / h; cam.position.z = 9.4 * Math.max(1, .7 / cam.aspect) * (host.clientWidth < 768 ? 1.12 : 1); cam.updateProjectionMatrix(); render?.(0); };
      render = t => {
        const upp = 2 * Math.tan(cam.fov * Math.PI / 360) * cam.position.z / view();
        pivot.position.y = 5 - P.l * upp; pivot.rotation.z = -P.a * .7;
        spin.rotation.y = calm ? .35 : Math.sin(t * .0011) * .5 + P.a * 1.2; spin.rotation.x = calm ? 0 : Math.sin(t * .0017) * .05;
        r.render(scene, cam);
      };
      const ro = new ResizeObserver(fit); ro.observe(host); fit();
      if (flat.current) flat.current.style.display = "none";
      dispose = () => { ro.disconnect(); plane.dispose(); rope.geometry.dispose(); (rope.material as InstanceType<typeof T.MeshBasicMaterial>).dispose(); mats.forEach(m => m.dispose()); tex.dispose(); r.dispose(); r.forceContextLoss(); r.domElement.remove(); };
    })().catch(() => { /* the flat logo stays */ });

    return () => { cancelled = true; cancelAnimationFrame(frame); io.disconnect(); document.removeEventListener("visibilitychange", start); render = null; dispose(); };
  }, []);

  return (
    <div className="stage" data-ready={ready} data-testid="home-stage">
      {/* the grab area is the middle column only */}
      <button ref={hang} type="button" aria-label="Pull the headphone cord down to enter the site" className="absolute inset-y-0 left-1/2 w-[min(78vw,460px)] -translate-x-1/2 cursor-grab touch-none select-none active:cursor-grabbing">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={flat} src={ART} alt="" draggable={false} className="pointer-events-none absolute left-[calc(50%-min(20vw,130px)*.73)] top-0 w-[min(40vw,260px)] origin-[36.5%_0]" />
      </button>
      <div ref={words} className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-gutter-md px-page-margin pb-14">
        <p className="max-w-[26ch] font-body text-body-md text-white/85 md:text-lg">{config.tagline}<span className="mt-gutter-xs block text-body-sm text-white/75">Swing the headphones, then pull the cord down to tune in.</span></p>
        <button type="button" onClick={enter} className="pointer-events-auto inline-flex min-h-11 items-center gap-gutter-sm rounded-full border border-white/40 px-gutter-lg font-label text-label-lg text-white hover:bg-white/10">Skip intro<ArrowDown className="h-4 w-4" aria-hidden /></button>
      </div>
    </div>
  );
}
