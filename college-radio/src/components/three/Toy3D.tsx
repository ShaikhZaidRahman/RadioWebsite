"use client";
import { useEffect, useRef, useState } from "react";
import type { ToyKind } from "./scenes";
import { usePlayer } from "../PlayerProvider";
import { config } from "@/lib/config";
import { days } from "@/lib/data";
import { stationMinutes } from "@/lib/schedule";

const LABEL: Record<ToyKind, string> = {
  listen: "3D gramophone. Drag to turn it, tap to drop the needle.", request: "3D boombox. Drag to turn it, tap to turn up the bass.",
  schedule: "3D desk calendar. Drag to turn it, tap for the next day.", rjs: "3D studio microphone. Drag to turn it.",
  podcasts: "3D cassette. Drag to turn it, tap to wind the tape.", about: "3D broadcast tower. Drag to turn it, tap to send a signal.",
  show: "3D studio sign. Drag to turn it.", rj: "3D headphones. Drag to turn them.", episode: "3D record. Drag to turn it, tap to spin it.", lost: "3D radio without a signal. Drag to turn it.",
};

/** The page's own 3D object: loads three.js only when needed, pauses off screen, stands still under reduced motion,
 *  and shows a drawn record instead when WebGL is not available. It is decoration with a little play: no page needs it to work. */
export function Toy3D({ kind, counts }: { kind: ToyKind; counts?: number[] }) {
  const host = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "none">("loading");
  const { status } = usePlayer(); const playing = useRef(false); playing.current = status === "playing";

  useEffect(() => {
    const el = host.current; if (!el) return;
    let cancelled = false, cleanup = () => {};
    (async () => {
      const [T, { buildToy }] = await Promise.all([import("three"), import("./scenes")]);
      if (cancelled) return;
      let r: InstanceType<typeof T.WebGLRenderer>;
      try { r = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" }); } catch { setState("none"); return; }
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      r.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%"; el.prepend(r.domElement);
      const scene = new T.Scene(), cam = new T.PerspectiveCamera(32, 1, .1, 60); cam.position.z = 10;
      const pivot = new T.Group(), obj = new T.Group(); pivot.add(obj); scene.add(pivot);
      const toy = buildToy(T, kind, obj, config.name);
      // notes and rings streaming out of the object
      const noteTex = (ch: string, col: string) => { const c = document.createElement("canvas"); c.width = c.height = 128; const q = c.getContext("2d")!; q.font = "900 96px system-ui,sans-serif"; q.textAlign = "center"; q.textBaseline = "middle"; q.lineJoin = "round"; q.lineWidth = 12; q.strokeStyle = "#1b1416"; q.strokeText(ch, 64, 68); q.fillStyle = col; q.fillText(ch, 64, 68); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; };
      const texes = ["#ffe3a0", "#fde0dd", "#ff4b55"].map((c, i) => noteTex("♪♫♬"[i], c));
      const notes = Array.from({ length: 10 }, (_, i) => { const m = new T.Sprite(new T.SpriteMaterial({ map: texes[i % 3], transparent: true, depthWrite: false })); obj.add(m); return m; });
      const waves = [0, 1, 2].map(() => { const m = new T.Mesh(new T.TorusGeometry(1, .02, 6, 56), new T.MeshBasicMaterial({ color: 0xffe3a0, transparent: true, depthWrite: false })); m.position.set(toy.src[0], toy.src[1], -.6); obj.add(m); return m; });
      scene.add(new T.AmbientLight(0xffffff, 2)); const key = new T.DirectionalLight(0xffffff, 1.4); key.position.set(3, 4, 6); scene.add(key);

      // the calendar follows the schedule's day buttons
      let day = 0;
      const showDay = (n: number) => {
        day = n; const mins = stationMinutes(new Date(), config.timezone), today = Math.floor(mins / 1440);
        const d = new Date(); d.setDate(d.getDate() + ((n - today + 7) % 7));
        const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleString("en-IN", { timeZone: config.timezone, ...o });
        toy.calendar?.(n, part({ month: "long" }), Number(part({ day: "numeric" })), days[n], counts?.[n] ?? 0);
      };
      const tabs = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label="Day of week"] button'));
      const onTab = (e: Event) => { const i = tabs().indexOf((e.target as Element).closest("button") as HTMLButtonElement); if (i >= 0) { showDay(i); draw(); } };
      if (toy.calendar) { showDay(Math.floor(stationMinutes(new Date(), config.timezone) / 1440)); document.addEventListener("click", onTab); }

      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      let yaw = 0, pull = 0, sway = calm ? 0 : .25, va = 0, boost = 0, frame = 0, visible = true;
      let drag: { x: number; y: number; yaw: number; moved: number } | null = null;
      function draw(t = 0) {
        if (!drag) { va += -sway * .012; va *= .985; sway += va; yaw *= .96; pull *= .9; }
        boost *= .96; pivot.rotation.z = sway * .5; pivot.position.y = -pull;
        obj.rotation.y = yaw + (calm ? -.35 : Math.sin(t * .0009) * .45); obj.rotation.x = .18;
        const on = !calm && (playing.current || boost > .05);
        toy.spin.forEach(g => { const v = (on ? .04 : .008) + boost * .2; if (calm) return; if (g.userData.z) g.rotation.z -= v; else g.rotation.y -= v; });
        if (!calm) toy.thump.forEach(g => g.scale.setScalar(1 + Math.abs(Math.sin(t * .012)) * (.02 + boost * .18)));
        const tt = calm ? 1500 : t;
        notes.forEach((m, i) => { const k = (tt * .00022 + i / notes.length) % 1, side = i % 2 ? 1 : -1; m.position.set(toy.src[0] + side * (.5 + k * 1.6) + Math.sin(k * 9 + i) * .18, toy.src[1] + k * 1.3 + Math.sin(k * 6.3 + i) * .35, .8); m.scale.setScalar(.22 + k * .3 + boost * .2); m.material.opacity = Math.min(1, k * 6, (1 - k) * 2.5); m.material.rotation = Math.sin(k * 8 + i) * .35; });
        waves.forEach((w, i) => { const k = (tt * .0004 + i / 3) % 1; w.scale.setScalar(.8 + k * 1.5); w.material.opacity = (1 - k) * .4; });
        r.render(scene, cam);
      }
      const loop = (t: number) => { frame = 0; if (!visible || document.hidden) return; draw(t); frame = requestAnimationFrame(loop); };
      const start = () => { if (!calm && !frame && visible && !document.hidden) frame = requestAnimationFrame(loop); };
      const fit = () => { const w = el.clientWidth || 1, h = el.clientHeight || 1; r.setSize(w, h, false); cam.aspect = w / h; cam.position.z = 11 * Math.max(1, .95 / cam.aspect); cam.updateProjectionMatrix(); draw(); };
      const ro = new ResizeObserver(fit); ro.observe(el);
      const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; start(); }); io.observe(el);
      document.addEventListener("visibilitychange", start);

      const tap = () => {
        boost = 1; va += .05;
        if (toy.calendar) tabs()[(day + 1) % 7]?.click();
        if (calm) draw();
      };
      el.onpointerdown = e => { el.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, yaw, moved: 0 }; };
      el.onpointermove = e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved = Math.max(drag.moved, Math.hypot(dx, dy)); sway = Math.max(-.4, Math.min(.4, dx / 500)); yaw = drag.yaw + dx / 90; pull = Math.max(-.4, Math.min(.6, dy / 200)); va = 0; if (calm) draw(); };
      el.onpointerup = () => { if (drag && drag.moved < 6) tap(); drag = null; };
      el.onpointercancel = () => { drag = null; };
      el.onclick = e => { if (!e.detail) tap(); }; // keyboard
      el.onkeydown = e => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); yaw += e.key === "ArrowLeft" ? -.5 : .5; if (calm) draw(); } };

      fit(); start(); setState("ready");
      cleanup = () => {
        cancelAnimationFrame(frame); ro.disconnect(); io.disconnect(); document.removeEventListener("visibilitychange", start); document.removeEventListener("click", onTab);
        scene.traverse(o => { const m = o as unknown as { geometry?: { dispose(): void }; material?: { map?: { dispose(): void } | null; dispose(): void } }; m.geometry?.dispose(); m.material?.map?.dispose(); m.material?.dispose(); });
        r.dispose(); r.forceContextLoss(); r.domElement.remove();
      };
    })().catch(() => { if (!cancelled) setState("none"); });
    return () => { cancelled = true; cleanup(); };
  }, [kind, counts]);

  return (
    <button ref={host} type="button" aria-label={LABEL[kind]} data-testid="toy3d" data-kind={kind} data-state={state}
      className="relative z-[1] h-[220px] w-full cursor-grab touch-pan-y select-none self-stretch rounded-md active:cursor-grabbing md:h-auto md:min-h-[min(60svh,520px)]">
      {state !== "ready" && <span aria-hidden className={`absolute inset-0 m-auto h-36 w-36 rounded-full bg-[repeating-radial-gradient(#111_0_3px,#2c2426_4px_6px)] ${state === "loading" ? "animate-pulse" : ""}`}><span className="absolute inset-0 m-auto h-12 w-12 rounded-full bg-[#d10a16]" /></span>}
    </button>
  );
}
