import type * as THREE from "three";
/** One small procedural scene per page. No model files: everything is built from primitives, so each is only a few kilobytes. */
export type ToyKind = "listen" | "request" | "schedule" | "rjs" | "podcasts" | "about" | "show" | "rj" | "episode" | "lost";
export type Toy = { spin: THREE.Object3D[]; thump: THREE.Object3D[]; src: [number, number]; top: number; calendar?: (day: number, month: string, date: number, weekday: string, count: number) => void };

const RED = 0xdc0914, INK = 0x1b1416, CRM = 0xfde0dd, BUT = 0xffe3a0, WINE = 0x3d0a12, WHITE = 0xffffff;

export function buildToy(T: typeof THREE, kind: ToyKind, obj: THREE.Group, station: string): Toy {
  const M = (c: number, shininess = 60) => new T.MeshPhongMaterial({ color: c, shininess, specular: 0x222222, side: T.DoubleSide });
  const add = <G extends THREE.BufferGeometry>(g: G, c: number | THREE.Material, x = 0, y = 0, z = 0, p: THREE.Object3D = obj) => { const m = new T.Mesh(g, typeof c === "number" ? M(c) : c); m.position.set(x, y, z); p.add(m); return m; };
  const box = (w: number, h: number, d: number, c: number, x: number, y: number, z: number, p?: THREE.Object3D) => add(new T.BoxGeometry(w, h, d), c, x, y, z, p);
  const cyl = (R: number, h: number, c: number | THREE.Material, x: number, y: number, z: number, p?: THREE.Object3D, R2 = R) => add(new T.CylinderGeometry(R, R2, h, 40), c, x, y, z, p);
  const disc = (R: number, h: number, c: number, x: number, y: number, z: number, p?: THREE.Object3D) => { const m = cyl(R, h, c, x, y, z, p); m.rotation.x = Math.PI / 2; return m; };
  const ring = (R: number, t: number, c: number, x: number, y: number, z: number, p?: THREE.Object3D, arc?: number) => add(new T.TorusGeometry(R, t, 12, 56, arc), c, x, y, z, p);
  const canvas = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return { q: c.getContext("2d")!, t }; };
  const label = (text: string, w: number, h: number, bg: string, fg: string, x: number, y: number, z: number, rz = 0, p: THREE.Object3D = obj) => {
    const H = Math.round(512 * h / w), { q, t } = canvas(512, H);
    q.fillStyle = bg; q.fillRect(0, 0, 512, H); q.fillStyle = fg; q.textAlign = "center"; q.textBaseline = "middle";
    let f = H * .62; do q.font = `900 ${f--}px system-ui,sans-serif`; while (q.measureText(text).width > 470 && f > 8); q.fillText(text, 256, H / 2);
    const m = add(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: t }), x, y, z, p); m.rotation.z = rz; return m;
  };
  const toy: Toy = { spin: [], thump: [], src: [0, 0], top: 1.55 };
  const record = (x: number, y: number, z: number, R: number, c: number) => {
    const g = new T.Group(); g.position.set(x, y, z); obj.add(g); cyl(R, .08, INK, 0, 0, 0, g);
    [.82, .66, .5].forEach(k => { ring(R * k, .008, 0x555555, 0, .045, 0, g).rotation.x = Math.PI / 2; });
    cyl(R * .32, .1, c, 0, 0, 0, g); box(R * .4, .11, .06, WHITE, R * .1, 0, 0, g); toy.spin.push(g); return g;
  };

  if (kind === "listen") { // gramophone
    box(2.8, .8, 2, WINE, 0, -1.3, 0); box(2.95, .14, 2.15, BUT, 0, -.85, 0); box(2.95, .14, 2.15, BUT, 0, -1.74, 0);
    record(-.2, -.72, 0, .95, RED); label("no skips", 1.2, .34, "#ffe3a0", "#1b1416", -.5, -1.3, 1.02, -.08); label("lo-fi", .7, .3, "#fde0dd", "#1b1416", .8, -1.35, 1.02, .1);
    add(new T.TubeGeometry(new T.CatmullRomCurve3([[1.1, -.8, -.5], [1.3, .1, -.6], [.8, .6, -.4], [.25, .75, 0]].map(v => new T.Vector3(...(v as [number, number, number])))), 32, .13, 12), BUT);
    const pts = Array.from({ length: 21 }, (_, i) => { const t = i / 20; return new T.Vector2(.13 + 1.15 * Math.pow(t, 2.6), t * 1.5); });
    const horn = add(new T.LatheGeometry(pts, 40), M(BUT, 120), .25, .75, 0); horn.rotation.set(.9, 0, .75); ring(1.28, .06, INK, 0, 1.5, 0, horn).rotation.x = Math.PI / 2;
    toy.src = [.3, 1.1]; toy.top = -.2;
  } else if (kind === "request") { // boombox
    box(3.4, 1.9, .9, RED, 0, -.3, 0); ring(1.1, .09, INK, 0, .65, 0, obj, Math.PI);
    [-1.05, 1.05].forEach(x => { const g = new T.Group(); g.position.set(x, -.45, .5); obj.add(g); ring(.55, .09, BUT, 0, 0, 0, g); disc(.5, .08, WINE, 0, 0, 0, g); add(new T.SphereGeometry(.2, 20, 14), CRM, 0, 0, .04, g); toy.thump.push(g); });
    label(station, 1.3, .4, "#fde0dd", "#1b1416", 0, .35, .46); label("play it!", .8, .3, "#ffe3a0", "#1b1416", 0, -.6, .47, -.12); toy.src = [0, -.2]; toy.top = .7;
  } else if (kind === "schedule") { // desk calendar showing the chosen weekday
    box(2.8, 2.7, .35, CRM, 0, -.35, 0); box(2.9, .7, .45, RED, 0, .75, 0); box(2.8, 2.7, .2, WINE, .14, -.47, -.3);
    [-.8, 0, .8].forEach(x => { ring(.2, .055, BUT, x, 1.1, .05).rotation.y = Math.PI / 2; });
    const page = canvas(512, 384), head = canvas(512, 100);
    add(new T.PlaneGeometry(2.6, 1.95), new T.MeshBasicMaterial({ map: page.t }), 0, -.66, .19);
    add(new T.PlaneGeometry(2.6, .5), new T.MeshBasicMaterial({ map: head.t, transparent: true }), 0, .73, .235);
    toy.calendar = (_day, month, date, weekday, count) => {
      const h = head.q; h.clearRect(0, 0, 512, 100); h.fillStyle = "#fde0dd"; h.textAlign = "center"; h.font = "900 64px system-ui,sans-serif"; h.fillText(month, 256, 72); head.t.needsUpdate = true;
      const g = page.q; g.fillStyle = "#fde0dd"; g.fillRect(0, 0, 512, 384); g.textAlign = "center"; g.fillStyle = "#d10a16"; g.font = "900 220px system-ui,sans-serif"; g.fillText(String(date), 256, 220);
      g.fillStyle = "#1b1416"; g.font = "800 62px system-ui,sans-serif"; g.fillText(weekday, 256, 300); g.fillStyle = "#3d0a12"; g.font = "700 36px system-ui,sans-serif"; g.fillText(`${count} ${count === 1 ? "show" : "shows"}`, 256, 355); page.t.needsUpdate = true;
    };
    toy.src = [0, .4]; toy.top = 1.25;
  } else if (kind === "rjs") { // studio microphone
    cyl(.75, 1.1, M(CRM, 90), 0, .45, 0); add(new T.SphereGeometry(.75, 32, 16, 0, 7, 0, 1.6), M(CRM, 90), 0, 1, 0);
    add(new T.SphereGeometry(.77, 18, 12), new T.MeshBasicMaterial({ color: INK, wireframe: true }), 0, 1, 0);
    cyl(.79, .22, BUT, 0, 0, 0); cyl(.55, 1.4, RED, 0, -.8, 0, obj, .35); ring(.95, .08, BUT, 0, 0, 0, obj, Math.PI).rotation.z = Math.PI;
    label("ON MIC", .8, .32, "#ffe3a0", "#1b1416", 0, .45, .77); cyl(.7, .16, INK, 0, -1.6, 0); toy.src = [0, .8]; toy.top = 1.7;
  } else if (kind === "podcasts") { // cassette
    box(3.5, 2.2, .45, INK, 0, -.3, 0); box(3, 1.45, .05, RED, 0, -.15, .24); box(2.3, .7, .05, WINE, 0, -.3, .27);
    [-.7, .7].forEach(x => { const g = new T.Group(); g.position.set(x, -.3, .32); g.userData.z = true; obj.add(g); ring(.24, .06, WHITE, 0, 0, 0, g); box(.44, .07, .04, WHITE, 0, 0, 0, g); box(.07, .44, .04, WHITE, 0, 0, 0, g); toy.spin.push(g); });
    label("side A: campus stories", 2.6, .34, "#fde0dd", "#1b1416", 0, .33, .28); box(2, .3, .5, CRM, 0, -1.25, 0); toy.top = .8;
  } else if (kind === "about") { // broadcast tower
    const leg = (x: number) => { const m = cyl(.07, 3.1, CRM, x * .45, -.35, 0); m.rotation.z = x * .27; };
    leg(-1); leg(1); [-1.35, -.55, .25].forEach((y, i) => { box(1.5 - i * .42, .08, .08, BUT, 0, y, 0); const d = box(1.5 - i * .3, .06, .06, CRM, 0, y + .4, 0); d.rotation.z = (i % 2 ? -1 : 1) * .5; });
    cyl(.05, .7, CRM, 0, 1.4, 0); add(new T.SphereGeometry(.2, 20, 14), BUT, 0, 1.8, 0); box(2.2, .25, .9, INK, 0, -1.95, 0);
    label("student run", 1.5, .36, "#ffe3a0", "#1b1416", 0, -1.95, .46); toy.src = [0, 1.8]; toy.top = 1.9;
  } else if (kind === "rj") { // headphones
    ring(1.35, .15, CRM, 0, .15, 0, obj, Math.PI);
    [-1, 1].forEach(k => { const g = new T.Group(); g.position.set(k * 1.35, -.2, 0); obj.add(g); const cup = cyl(.65, .5, RED, 0, 0, 0, g); cup.rotation.z = Math.PI / 2; const pad = cyl(.5, .24, INK, -k * .32, 0, 0, g); pad.rotation.z = Math.PI / 2; ring(.34, .06, BUT, k * .28, 0, 0, g).rotation.y = Math.PI / 2; toy.thump.push(g); });
    toy.top = 1.5;
  } else if (kind === "episode") { // spinning record on edge, with a tone arm
    const g = new T.Group(); g.rotation.x = Math.PI / 2; g.position.y = -.3; obj.add(g); const spin = new T.Group(); g.add(spin);
    cyl(1.55, .14, INK, 0, 0, 0, spin); [1.3, 1.05, .8].forEach(R => { ring(R, .012, 0x66575a, 0, .08, 0, spin).rotation.x = Math.PI / 2; });
    cyl(.55, .17, RED, 0, 0, 0, spin); box(.7, .19, .1, BUT, 0, 0, .18, spin); cyl(.08, .24, CRM, 0, 0, 0, spin); toy.spin.push(spin);
    const arm = box(.1, 1.7, .1, CRM, 1.45, .35, .3); arm.rotation.z = .42; box(.3, .36, .18, BUT, 1.05, -.45, .3).rotation.z = .42; add(new T.SphereGeometry(.2, 16, 12), BUT, 1.8, 1.1, .3); toy.top = 1.25;
  } else if (kind === "lost") { // a radio with its needle off station
    box(3.4, 2, .7, CRM, 0, -.4, 0); box(2.9, .75, .05, INK, 0, -.05, .37); for (let i = 0; i < 13; i++) box(.03, i % 3 ? .18 : .32, .02, CRM, -1.2 + i * .2, -.1, .41);
    const needle = box(.06, .65, .03, RED, 1.2, -.05, .43); toy.thump.push(needle);
    [-.9, .9].forEach(x => { disc(.3, .2, RED, x, -.95, .42); }); label("no signal", 1, .3, "#ffe3a0", "#1b1416", 0, -.95, .37);
    const a = cyl(.04, 1.5, INK, 1.1, 1.2, 0); a.rotation.z = -.6; toy.top = .6;
  } else { // "show": the studio ON AIR sign
    box(3.5, 1.7, .6, BUT, 0, -.3, 0); label("ON AIR", 3.1, 1.3, "#dc0914", "#fde0dd", 0, -.3, .31);
    [-1, 1].forEach(k => { cyl(.05, 1.3, INK, k * .55, 1.05, 0).rotation.z = k * .75; });
    label("student run", 1.4, .34, "#fde0dd", "#1b1416", -.7, -1.35, .33, -.08); label(station, 1.2, .34, "#ffe3a0", "#1b1416", .9, -1.35, .33, .1);
  }
  return toy;
}
