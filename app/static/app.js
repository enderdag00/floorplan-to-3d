// Kat Planından 3B Ev: arayüz ve 3B sahne
import * as T from "three";
import { OrbitControls } from "./vendor/OrbitControls.js";

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const H = 2.7, SILL = .9, TOP = 2.1, EYE = 1.6, RADIUS = .2; // metre
const CALM = matchMedia("(prefers-reduced-motion: reduce)").matches;
const tr = (n, d = 1) => n.toLocaleString("tr", { maximumFractionDigits: d });
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t;
const io = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2, out = t => 1 - (1 - t) ** 3;
const damp = (a, b, k, dt) => mix(a, b, 1 - Math.exp(-k * dt));

/* ---------- Sahne ---------- */
const box = $("#view"), R = new T.WebGLRenderer({ antialias: true, alpha: true });
R.setPixelRatio(Math.min(devicePixelRatio, 2));
R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
box.append(R.domElement);
const S = new T.Scene(), cam = new T.PerspectiveCamera(40, 1, .05, 600), orb = new OrbitControls(cam, R.domElement);
orb.enableDamping = true; orb.dampingFactor = .07; orb.zoomSpeed = .8; orb.minDistance = 2;
const hemi = new T.HemisphereLight(0xffffff, 0xb9c4bb, 1.9), sun = new T.DirectionalLight(0xffffff, 2);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0003; sun.shadow.normalBias = .03; sun.shadow.radius = 4;
S.add(hemi, sun, sun.target);

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; }
  return t;
}
const rng = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(7);
// Ahşap zemin: 2,4 x 2,4 metrelik döşeme
const planks = canvasTex(1024, 1024, (g, w, h) => {
  const n = 16, r = h / n;
  for (let i = 0; i < n; i++) {
    let x = -rng() * w * .5;
    while (x < w) {
      const L = w * (.35 + rng() * .3), l = 70 + rng() * 9;
      g.fillStyle = `hsl(${33 + rng() * 4} ${34 + rng() * 8}% ${l}%)`; g.fillRect(x, i * r, L, r);
      for (let k = 0; k < 9; k++) { g.fillStyle = `rgba(110,72,30,${.03 + rng() * .05})`; g.fillRect(x + rng() * L * .5, i * r + rng() * r, L * (.2 + rng() * .5), 1 + rng() * 1.5); }
      g.fillStyle = "rgba(80,50,22,.38)"; g.fillRect(x, i * r, 1.5, r); x += L;
    }
    g.fillStyle = "rgba(80,50,22,.32)"; g.fillRect(0, i * r, w, 1.5);
  }
}, true);
planks.repeat.set(1 / 2.4, 1 / 2.4);

const std = o => new T.MeshStandardMaterial({ roughness: .95, ...o });
const M = {
  wall: std({ color: 0xfafaf6, vertexColors: true }), cap: std({ color: 0x20413a }),
  leaf: std({ color: 0xe07a32, roughness: .7 }), frame: std({ color: 0xffffff, roughness: .6 }),
  glass: std({ color: 0x5aa2ea, transparent: true, opacity: .24, roughness: .08, side: T.DoubleSide, depthWrite: false }),
  slab: std({ color: 0xcfae80 }), ceil: std({ color: 0xffffff, side: T.BackSide, emissive: 0xffffff, emissiveIntensity: .3 }),
};

/* ---------- Durum ---------- */
let D = null, cur = null, mode = "orbit", stage = "start", sel = -1, here = -1;
let house = null, desk = null, sheet = null; // ev, mat, kağıt
const doors = [], floors = [], hist = [];
const setStage = s => document.body.dataset.stage = stage = s;

/* ---------- Animasyon ---------- */
const tweens = new Map();
function tween(key, ms, fn, done, ease = io) {
  tweens.get(key)?.cancel?.();
  tweens.set(key, { t: 0, ms: CALM ? 1 : ms, fn, done, ease }); fn(0);
}
const wait = (key, ms) => new Promise(r => tween(key, ms, () => { }, r));
const play = (key, ms, fn, ease) => new Promise(r => tween(key, ms, fn, r, ease));
function runTweens(dt) {
  for (const [k, w] of [...tweens]) {
    w.t += dt * 1000; const u = Math.min(1, w.t / w.ms); w.fn(w.ease(u));
    if (u >= 1 && tweens.get(k) === w) { tweens.delete(k); w.done?.(); }
  }
}

/* ---------- Geometri ---------- */
// Plan (x, y) -> Shape (x, -y) -> yere yatınca (x, yükseklik, y)
const vec = a => a.map(q => new T.Vector2(q[0], -q[1]));
function shape(p) { const s = new T.Shape(vec(p.outer)); for (const h of p.holes || []) s.holes.push(new T.Path(vec(h))); return s; }
function solid(p, y0, y1, mat) {
  const g = new T.ExtrudeGeometry(shape(p), { depth: y1 - y0, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, y0, 0);
  const [lid, side] = g.groups, half = lid.count / 2; g.clearGroups(); // yalnızca kesit yüzeyi (tavan hizası) koyu
  g.addGroup(0, half, 1); g.addGroup(half, half, y1 === H ? 0 : 1); g.addGroup(side.start, side.count, 1);
  const P = g.attributes.position, c = new Float32Array(P.count * 3); // zemine yakın yerler hafif koyu
  for (let i = 0; i < P.count; i++) c.fill(mix(.8, 1, Math.min(1, P.getY(i) / 1.4)), i * 3, i * 3 + 3);
  g.setAttribute("color", new T.BufferAttribute(c, 3));
  const m = new T.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
}
function flat(p, y, mat, uv) {
  const g = new T.ShapeGeometry(shape(p)); if (uv) uv(g); g.rotateX(-Math.PI / 2);
  const m = new T.Mesh(g, mat); m.position.y = y; m.receiveShadow = true; return m;
}
// Kapı/pencere dikdörtgeninin merkezi, uzun ekseni ve ölçüleri
function rect(o) {
  const [a, b, c] = o, l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]), long = l1 >= l2;
  const u = long ? [(b[0] - a[0]) / l1, (b[1] - a[1]) / l1] : [(c[0] - b[0]) / l2, (c[1] - b[1]) / l2];
  return { x: (a[0] + c[0]) / 2, y: (a[1] + c[1]) / 2, u, L: Math.max(l1, l2), W: Math.min(l1, l2) };
}
function bar(G, r, at, len, thick, y0, y1, mat, cast = true) {
  const m = new T.Mesh(new T.BoxGeometry(len, y1 - y0, thick), mat);
  m.position.set(r.x + r.u[0] * at, (y0 + y1) / 2, r.y + r.u[1] * at); m.rotation.y = -Math.atan2(r.u[1], r.u[0]);
  m.castShadow = cast; m.receiveShadow = true; G.add(m); return m;
}
// Kapının menteşe ucunu ve açılacağı yönü seçer: kanat duvara çarpmasın, geniş odaya açılsın, yolu kapatmasın
function swing(r, w, n) {
  const base = -Math.atan2(r.u[1], r.u[0]); let b = { v: -1, s: -1, dir: 1, max: 1.5 };
  for (const s of n > 1 ? [-1] : [-1, 1]) for (const dir of [-1, 1]) {
    const tip = (a, k, z = s) => { const f = base + a * dir * z; return [r.x + r.u[0] * z * (r.L / 2 - .04) - z * Math.cos(f) * w * k, r.y + r.u[1] * z * (r.L / 2 - .04) + z * Math.sin(f) * w * k]; };
    let a = 1.3; while (a < 2.75 && (n > 1 ? [-1, 1] : [s]).every(z => !hit(...tip(a + .1, 1.02, z)) && !hit(...tip(a + .1, .55, z)))) a += .05;
    const i = roomAt(...tip(1.5, 1)), v = a + (i >= 0 ? Math.min(D.rooms[i].area, 20) / 25 : 0); if (v > b.v) b = { v, s, dir, max: a };
  }
  return b;
}
function drop(o) { if (!o) return; S.remove(o); o.traverse(x => { x.geometry?.dispose(); if (x.userData.own) { x.material.map?.dispose(); x.material.dispose(); } }); }

/* Kesim matı: her kare 1 metre. Ölçek bilinmeden çizgiler görünmez. */
function buildDesk(w, h, cx, cy, grid) {
  drop(desk); desk = new T.Group();
  const s = new T.Shape(), a = w / 2, b = h / 2, r = .35;
  s.moveTo(-a + r, -b).lineTo(a - r, -b).quadraticCurveTo(a, -b, a, -b + r).lineTo(a, b - r).quadraticCurveTo(a, b, a - r, b).lineTo(-a + r, b).quadraticCurveTo(-a, b, -a, b - r).lineTo(-a, -b + r).quadraticCurveTo(-a, -b, -a + r, -b);
  const g = new T.ExtrudeGeometry(s, { depth: .04, bevelEnabled: false }); g.rotateX(-Math.PI / 2);
  const base = new T.Mesh(g, std({ color: 0x2f6a5c })); base.position.y = -.17; base.receiveShadow = base.castShadow = true; base.userData.own = 1; desk.add(base);
  const px = Math.min(72, 3600 / Math.max(w, h)), lines = canvasTex(Math.round(w * px), Math.round(h * px), (c, W, Hh) => {
    const o = .55 * px, nx = Math.floor(w - 1.1), ny = Math.floor(h - 1.1);
    for (let i = 0; i <= nx; i++) { c.fillStyle = `rgba(222,240,226,${i % 5 ? .26 : .62})`; c.fillRect(o + i * px - 1, o, i % 5 ? 1.6 : 2.6, ny * px); }
    for (let i = 0; i <= ny; i++) { c.fillStyle = `rgba(222,240,226,${i % 5 ? .26 : .62})`; c.fillRect(o, o + i * px - 1, nx * px, i % 5 ? 1.6 : 2.6); }
    c.fillStyle = "rgba(232,246,235,.9)"; c.font = `500 ${px * .3}px Barlow,sans-serif`; c.textAlign = "center"; c.textBaseline = "middle";
    for (let i = 0; i <= nx; i += 5) c.fillText(i ? `${i} m` : "0", o + i * px, o * .55);
    c.textAlign = "right"; for (let i = 5; i <= ny; i += 5) c.fillText(i, o * .82, o + i * px);
  });
  const lm = new T.MeshBasicMaterial({ map: lines, transparent: true, opacity: grid ? 1 : 0, depthWrite: false }), lp = new T.Mesh(new T.PlaneGeometry(w, h).rotateX(-Math.PI / 2), lm);
  lp.position.y = -.127; lp.userData.own = 1; desk.add(lp); desk.userData.lines = lm;
  const sh = new T.Mesh(new T.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new T.ShadowMaterial({ opacity: .22 })); sh.position.y = -.171; sh.receiveShadow = true; sh.userData.own = 1; desk.add(sh);
  desk.position.set(cx, 0, cy); S.add(desk);
}

/* Plan kağıdı, tarama ışığı ve maskenin açılması */
function buildSheet(tex, w, h, cx, cy) {
  drop(sheet); sheet = new T.Group();
  const pl = () => new T.PlaneGeometry(w, h).rotateX(-Math.PI / 2);
  const paper = new T.Mesh(pl(), new T.MeshBasicMaterial({ map: tex, transparent: true })); paper.position.y = .012;
  const mask = new T.Mesh(pl(), new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { map: { value: null }, r: { value: 0 }, o: { value: 1 }, has: { value: 0 }, beam: { value: 0 } },
    vertexShader: "varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `varying vec2 v;uniform sampler2D map;uniform float r,o,has,beam;
      void main(){float d=r-v.x;vec4 c=has>.5&&d>0.?texture2D(map,v):vec4(0.);float e=smoothstep(.22,0.,d)*step(0.,d)*beam;
      float k=smoothstep(.006,0.,abs(d))*beam;vec3 b=vec3(.17,.62,.5);
      gl_FragColor=vec4(mix(c.rgb,b,max(e*.5,k)),max(c.a,max(e*.34,k))*o);
      #include <colorspace_fragment>
      }` })); mask.position.y = .03;
  sheet.userData = { paper: paper.material, mask: mask.material }; paper.userData.own = mask.userData.own = 1; paper.receiveShadow = false;
  sheet.add(paper, mask); sheet.position.set(cx, 0, cy); S.add(sheet);
}

function buildHouse(d, tex) {
  drop(house); doors.length = floors.length = 0; house = new T.Group();
  const G = new T.Group(); house.userData.rise = G; house.add(G); // G: yükselen parçalar
  const W = [M.cap, M.wall], [ox, oy] = d.origin_px, [mw, mh] = cur.maskSize, k = d.meters_per_px;
  d.footprint.forEach(p => { const m = solid(p, -.13, 0, M.slab); m.position.y = -.002; house.add(m); });
  d.walls.forEach(p => G.add(solid(p, 0, H, W)));
  d.doors.forEach(p => {
    G.add(solid(p, TOP, H, W)); const r = rect(p.outer), n = r.L > 1.35 ? 2 : 1, w = (r.L - .06) / n, sw = swing(r, w, n);
    bar(G, r, -r.L / 2 + .02, .04, r.W + .03, 0, TOP, M.frame); bar(G, r, r.L / 2 - .02, .04, r.W + .03, 0, TOP, M.frame); bar(G, r, 0, r.L, r.W + .03, TOP - .04, TOP + .01, M.frame);
    for (let i = 0; i < n; i++) {
      const s = n > 1 ? (i ? 1 : -1) : sw.s, piv = new T.Group(), leaf = new T.Mesh(new T.BoxGeometry(w, TOP - .07, .045), M.leaf);
      piv.position.set(r.x + r.u[0] * s * (r.L / 2 - .04), (TOP - .05) / 2 + .01, r.y + r.u[1] * s * (r.L / 2 - .04)); leaf.position.x = -s * w / 2; leaf.castShadow = leaf.receiveShadow = true;
      const knob = new T.Mesh(new T.BoxGeometry(.11, .025, .11), M.cap); knob.position.set(-s * (w - .12), 0, 0); piv.add(leaf, knob); G.add(piv);
      doors.push({ piv, base: -Math.atan2(r.u[1], r.u[0]), s, r, a: 0, dir: sw.dir, max: sw.max, open: false });
    }
  });
  d.windows.forEach(p => {
    G.add(solid(p, 0, SILL, W), solid(p, TOP, H, W)); const r = rect(p.outer), t = Math.min(.09, r.W), n = Math.max(1, Math.round(r.L / 1.1));
    bar(G, r, 0, r.L, t, SILL, SILL + .05, M.frame); bar(G, r, 0, r.L, t, TOP - .05, TOP, M.frame);
    for (let i = 0; i <= n; i++) bar(G, r, clamp(-r.L / 2 + r.L * i / n, -r.L / 2 + .025, r.L / 2 - .025), .05, t, SILL, TOP, M.frame);
    bar(G, r, 0, r.L, .012, SILL, TOP, M.glass, false);
  });
  d.rooms.forEach((r, i) => {
    const m = flat(r, .004, std({ map: planks, roughness: .8 })); m.userData = { own: 0, room: i }; floors.push(m); house.add(m);
  });
  d.footprint.forEach(p => { const c = new T.ShapeGeometry(shape(p)); c.rotateX(-Math.PI / 2); const m = new T.Mesh(c, M.ceil); m.position.y = H - .02; m.userData.helper = 1; G.add(m); }); // tavan yalnızca içeriden görünür
  // Duvar diplerinde yumuşak gölge
  const [w, h] = d.size_m, q = 40, pad = .6, ao = canvasTex(Math.ceil((w + 2 * pad) * q), Math.ceil((h + 2 * pad) * q), g => {
    g.filter = `blur(${q * .2}px)`; g.fillStyle = "#1c1208"; g.setTransform(q, 0, 0, q, (w / 2 + pad) * q, (h / 2 + pad) * q);
    for (const p of [...d.walls, ...d.windows]) { g.beginPath(); for (const ring of [p.outer, ...(p.holes || [])]) { ring.forEach((a, i) => i ? g.lineTo(...a) : g.moveTo(...a)); g.closePath(); } g.fill("evenodd"); }
  });
  const am = new T.Mesh(new T.PlaneGeometry(w + 2 * pad, h + 2 * pad).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: ao, transparent: true, opacity: .42, depthWrite: false })); am.position.y = .009; am.userData = { own: 1, helper: 1 }; house.add(am);
  // Zemine serilen plan
  const pm = new T.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false }); house.userData.plan = pm;
  d.footprint.forEach(p => { const m = flat(p, .014, pm, g => { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, (u.getX(i) / k + ox) / mw, 1 - (-u.getY(i) / k + oy) / mh); }); m.userData.helper = 1; m.renderOrder = 1; house.add(m); });
  S.add(house); setSun();
}

function setSun() {
  const t = +$("#sun").value, a = (t - 7) / 12 * Math.PI, e = Math.sin(a), s = D ? Math.max(...D.size_m) : 12, el = .16 + e * .95;
  sun.position.set(Math.cos(a) * Math.cos(el), Math.sin(el), .55 * Math.cos(el)).normalize().multiplyScalar(s * 1.6);
  sun.color.setHSL(mix(.07, .12, e), 1, mix(.72, .95, e)); sun.intensity = mix(1.7, 2.3, e); hemi.intensity = mix(1.35, 1.95, e);
  const c = sun.shadow.camera; c.left = c.bottom = -s * .85; c.right = c.top = s * .85; c.near = .1; c.far = s * 3.5; c.updateProjectionMatrix();
  $("#hour").textContent = `${Math.floor(t)}.${String(Math.floor(t % 1 * 60 + .001)).padStart(2, "0")}`;
}

/* ---------- Kamera ---------- */
// Panelin kapatmadığı alanın merkezine göre kaydır
function layout() {
  const w = box.clientWidth, h = box.clientHeight, small = w <= 820, start = stage === "start";
  R.setSize(w, h); cam.aspect = w / h;
  view.l = small || start ? 0 : 364; view.b = start ? 0 : small ? h * .44 : 70;
  document.documentElement.style.setProperty("--shift", view.l / 2 + "px"); applyView(); pill();
}
const view = { l: 0, b: 0, cl: 0, cb: 0 };
function applyView() { const w = box.clientWidth, h = box.clientHeight; cam.setViewOffset(w, h, -view.cl / 2, view.cb / 2, w, h); }
// Kutunun 8 köşesi görünür alana sığana kadar uzaklaş
function fitPos(dir, sz, c, hh, fov) {
  const W = box.clientWidth, Hh = box.clientHeight, p = new T.PerspectiveCamera(fov, W / Hh, .05, 900), d = new T.Vector3(...dir).normalize(), q = new T.Vector3();
  const fx = (W - view.l) / W * .88, fy = (Hh - view.b) / Hh * .86; let k = Math.max(...sz) * .4;
  for (let n = 0; n < 120; n++, k *= 1.035) {
    p.position.copy(d).multiplyScalar(k).add(c); p.lookAt(c); p.updateMatrixWorld(); let ok = true;
    for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [0, hh]) { q.set(c.x + x * sz[0] / 2, y, c.z + z * sz[1] / 2).applyMatrix4(p.matrixWorldInverse); if (q.z > -.1) { ok = false; continue; } q.applyMatrix4(p.projectionMatrix); if (Math.abs(q.x) > fx || Math.abs(q.y) > fy) ok = false; }
    if (ok) break;
  }
  return d.multiplyScalar(k);
}
let flying = false;
const sph = v => new T.Spherical().setFromVector3(v);
// Hedefi ve hedefe göre konumu küresel koordinatta birlikte yürütür: düz çizgi yerine yay çizer
function fly(target, offset, fov, ms) {
  const t0 = lookTarget(), a = sph(cam.position.clone().sub(t0)), b = sph(offset), f0 = cam.fov; let dt = b.theta - a.theta; dt -= Math.round(dt / 2 / Math.PI) * 2 * Math.PI;
  flying = true; orb.enabled = false; const s = new T.Spherical(), t = new T.Vector3();
  return play("fly", ms, u => {
    t.lerpVectors(t0, target, u); s.set(Math.exp(mix(Math.log(a.radius), Math.log(b.radius), u)), clamp(mix(a.phi, b.phi, u), .0008, Math.PI - .001), a.theta + dt * u);
    cam.position.setFromSpherical(s).add(t); cam.fov = mix(f0, fov, u); cam.updateProjectionMatrix(); cam.lookAt(t); orb.target.copy(t);
  }).then(() => { flying = false; });
}
function lookTarget() { if (mode0 !== "walk") return orb.target.clone(); return new T.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).add(cam.position); }
let mode0 = "orbit"; // kameranın o an bulunduğu mod

const HINT = { orbit: "Sürükle: döndür. Tekerlek: yakınlaş. Odaya tıkla: yaklaş.", top: "Sürükle: kaydır. Tekerlek: yakınlaş.", walk: "W A S D: yürü. Sürükle: etrafa bak. Zemine veya plana tıkla: oraya git." };
let hintT;
function hint(t) { const e = $("#hint"); e.textContent = t; e.classList.add("show"); clearTimeout(hintT); hintT = setTimeout(() => e.classList.remove("show"), 6500); }
function pill() { const b = $(`#modes [data-v="${mode}"]`); $("#pill").style.width = b.offsetWidth + "px"; $("#pill").style.transform = `translateX(${b.offsetLeft}px)`; }
async function setMode(m, { ms = 1500, spot, keep } = {}) {
  if (!D) return; if (!keep) stopTour(); mode = m; stopWalk();
  $$("#modes [data-v]").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === m)); pill(); hint(HINT[m]);
  document.body.classList.toggle("walking", m === "walk"); if (m === "walk") selectRoom(-1); else $$(".here").forEach(e => e.classList.remove("here"));
  here = -2;
  const c = new T.Vector3(0, 0, 0);
  if (m === "walk") {
    const s = spot || bestSpot(largest()), dir = new T.Vector3(-Math.sin(s.yaw) * Math.cos(-.04), Math.sin(-.04), -Math.cos(s.yaw) * Math.cos(-.04)), eye = new T.Vector3(s.x, EYE, s.y);
    trail.length = 0; const p = fly(eye.clone().add(dir), dir.clone().negate(), 68, ms); mode0 = "orbit"; await p; if (mode !== "walk") return;
    mode0 = "walk"; me.yaw = me.ty = s.yaw; me.pitch = me.tp = -.04; me.vx = me.vz = 0;
  } else {
    const p = fly(c, m === "top" ? fitPos([0, 1, .0001], D.size_m, c, H, 32) : fitPos([-.3, .78, .62], D.size_m, c, H, 36), m === "top" ? 32 : 36, ms); mode0 = m; await p; if (mode !== m) return;
    orb.enabled = true; orb.enableRotate = m === "orbit"; orb.mouseButtons.LEFT = m === "top" ? T.MOUSE.PAN : T.MOUSE.ROTATE; orb.touches.ONE = m === "top" ? T.TOUCH.PAN : T.TOUCH.ROTATE; orb.maxPolarAngle = Math.PI / 2 - .05;
  }
}
function focusRoom(i) {
  const r = D.rooms[i], xs = r.outer.map(p => p[0]), ys = r.outer.map(p => p[1]), a = [Math.max(...xs) - Math.min(...xs) + .8, Math.max(...ys) - Math.min(...ys) + .8];
  const c = new T.Vector3((Math.max(...xs) + Math.min(...xs)) / 2, 0, (Math.max(...ys) + Math.min(...ys)) / 2);
  const dir = mode === "top" ? [0, 1, .0001] : cam.position.clone().sub(orb.target).normalize().setY(.95).toArray();
  const o = fitPos(dir, a, c, H, cam.fov); o.multiplyScalar(1.25); fly(c, o, cam.fov, 1100).then(() => { if (mode !== "walk") orb.enabled = true; });
}

/* ---------- Çarpışma ve yol bulma ---------- */
const inRing = (x, y, a) => { let c = false; for (let i = 0, j = a.length - 1; i < a.length; j = i++) if ((a[i][1] > y) !== (a[j][1] > y) && x < (a[j][0] - a[i][0]) * (y - a[i][1]) / (a[j][1] - a[i][1]) + a[i][0]) c = !c; return c; };
const inPoly = (x, y, p) => inRing(x, y, p.outer) && !(p.holes || []).some(h => inRing(x, y, h));
const hit = (x, y) => D.walls.some(p => inPoly(x, y, p)) || D.windows.some(p => inPoly(x, y, p));
const free = (x, y) => !hit(x, y) && ![0, 1, 2, 3, 4, 5, 6, 7].some(i => hit(x + Math.cos(i * Math.PI / 4) * RADIUS, y + Math.sin(i * Math.PI / 4) * RADIUS));
const roomAt = (x, y) => D.rooms.findIndex(r => inPoly(x, y, r));
const largest = () => 0; // odalar büyükten küçüğe sıralı gelir
let nav;
function buildNav() {
  const c = .14, [w, h] = D.size_m, nx = Math.ceil((w + 2) / c), ny = Math.ceil((h + 2) / c), n = nx * ny, x0 = -nx * c / 2, y0 = -ny * c / 2;
  const ok = new Uint8Array(n), clr = new Float32Array(n), room = new Int16Array(n), q = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, x = x0 + (i + .5) * c, y = y0 + (j + .5) * c; ok[k] = free(x, y); room[k] = roomAt(x, y); if (!ok[k]) q.push(k); else clr[k] = 1e9; }
  for (let a = 0; a < q.length; a++) { const k = q[a], i = k % nx, j = k / nx | 0; for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const I = i + u, J = j + v, m = J * nx + I; if (I >= 0 && J >= 0 && I < nx && J < ny && clr[m] > clr[k] + 1) { clr[m] = clr[k] + 1; q.push(m); } } }
  nav = { c, nx, ny, n, x0, y0, ok, clr, room, at: (x, y) => { const i = clamp((x - x0) / c | 0, 0, nx - 1), j = clamp((y - y0) / c | 0, 0, ny - 1); return j * nx + i; }, pos: k => [x0 + (k % nx + .5) * c, y0 + ((k / nx | 0) + .5) * c] };
  nav.spots = D.rooms.map((_, r) => { let b = -1; for (let k = 0; k < n; k++) if (room[k] === r && ok[k] && (b < 0 || clr[k] > clr[b])) b = k; return b; });
}
function nearestOk(k) { if (nav.ok[k]) return k; const [x, y] = nav.pos(k); let b = -1, m = 1.2 ** 2; for (let i = 0; i < nav.n; i++) if (nav.ok[i]) { const p = nav.pos(i), d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < m) { m = d; b = i; } } return b; }
// Dijkstra: duvara yakın hücreler pahalı, böylece yol kapıların ortasından geçer
function field(from) {
  const { nx, ny, n, ok, clr } = nav, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), heap = [[0, from]]; dist[from] = 0;
  const push = e => { let i = heap.push(e) - 1; while (i) { const p = i - 1 >> 1; if (heap[p][0] <= heap[i][0]) break;[heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (; ;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break;[heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } } return t; };
  while (heap.length) {
    const [d, k] = pop(); if (d > dist[k]) continue; const i = k % nx, j = k / nx | 0;
    for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { if (!u && !v) continue; const I = i + u, J = j + v; if (I < 0 || J < 0 || I >= nx || J >= ny) continue; const m = J * nx + I; if (!ok[m] || (u && v && (!ok[j * nx + I] || !ok[J * nx + i]))) continue; const e = d + Math.hypot(u, v) * (1 + 3 / (1 + clr[m])); if (e < dist[m]) { dist[m] = e; prev[m] = k; push([e, m]); } }
  }
  return { dist, prev };
}
function pathTo(f, k) {
  let p = []; for (let a = k; a >= 0; a = f.prev[a]) p.push(nav.pos(a)); p.reverse();
  for (let n = 0; n < 14; n++) p = p.map((q, i) => { if (!i || i === p.length - 1) return q; const s = [(p[i - 1][0] + q[0] * 2 + p[i + 1][0]) / 4, (p[i - 1][1] + q[1] * 2 + p[i + 1][1]) / 4]; return nav.ok[nav.at(...s)] ? s : q; });
  return p;
}
// Odada en uzun bakış mesafesini veren nokta ve yön
function bestSpot(r) {
  let b = { s: -1, x: 0, y: 0, yaw: 0 }; const ks = []; for (let k = 0; k < nav.n; k++) if (nav.room[k] === r && nav.clr[k] >= 3) ks.push(k);
  const step = Math.max(1, ks.length / 60 | 0); if (!ks.length) { const k = nav.spots[r] >= 0 ? nav.spots[r] : nearestOk(nav.at(0, 0)); [b.x, b.y] = nav.pos(Math.max(0, k)); return b; }
  for (let i = 0; i < ks.length; i += step) { const [x, y] = nav.pos(ks[i]); for (let a = 0; a < 24; a++) { const w = a * Math.PI / 12; let s = 0; for (const o of [-.35, 0, .35]) { let d = 0; while (d < 9 && !hit(x - Math.sin(w + o) * d, y - Math.cos(w + o) * d)) d += .2; s += d; } if (s > b.s) b = { s, x, y, yaw: w }; } }
  return b;
}

// Bulunulan noktadan en uzağı gören yön
function openYaw(x, y) { let b = 0, m = -1; for (let a = 0; a < 24; a++) { const w = a * Math.PI / 12; let s = 0; for (const o of [-.4, 0, .4]) { let d = 0; while (d < 9 && !hit(x - Math.sin(w + o) * d, y - Math.cos(w + o) * d)) d += .15; s += d; } if (s > m) { m = s; b = w; } } return b; }

/* ---------- Yürüyüş ---------- */
const me = { yaw: 0, pitch: 0, ty: 0, tp: 0, vx: 0, vz: 0, step: 0 }, keys = {}, trail = []; let route = null;
function stopWalk() { route?.done?.(false); route = null; $("#route").setAttribute("points", ""); }
function walkPath(p, speed = 1.9) {
  stopWalk(); const cum = [0]; for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  $("#route").setAttribute("points", p.map(q => toMap(...q).join()).join(" "));
  return new Promise(done => { route = { p, cum, len: cum.at(-1), d: 0, v: 0, speed, done }; });
}
function along(r, d) { d = clamp(d, 0, r.len); let i = 1; while (i < r.cum.length - 1 && r.cum[i] < d) i++; if (r.p.length < 2) return r.p[0]; const u = (d - r.cum[i - 1]) / (r.cum[i] - r.cum[i - 1] || 1); return [mix(r.p[i - 1][0], r.p[i][0], u), mix(r.p[i - 1][1], r.p[i][1], u)]; }
async function goTo(x, y) {
  if (mode0 !== "walk" || flying) return; const k = nearestOk(nav.at(x, y)), a = nearestOk(nav.at(cam.position.x, cam.position.z)); if (k < 0 || a < 0) return toast("Oraya gidilemiyor.");
  const f = field(a); if (f.dist[k] < Infinity) return walkPath([[cam.position.x, cam.position.z], ...pathTo(f, k).slice(1)]);
  toast("Bu odanın kapısı bulunamadı, doğrudan geçiliyor."); const [X, Y] = nav.pos(k), r = nav.room[k]; setMode("walk", { spot: r >= 0 ? bestSpot(r) : { x: X, y: Y, yaw: me.yaw }, keep: !!tour });
}
const turn = (a, b) => { const d = b - a; return a + d - Math.round(d / 2 / Math.PI) * 2 * Math.PI; };
function walkStep(dt) {
  const on = k => keys[k] ? 1 : 0, p = cam.position; let f = on("KeyW") + on("ArrowUp") - on("KeyS") - on("ArrowDown"), r = on("KeyD") - on("KeyA"), t = on("ArrowLeft") - on("ArrowRight");
  if (f || r || t) { if (tour) stopTour(); if (route) stopWalk(); }
  me.ty += t * 1.9 * dt; let sp = 0;
  if (route) {
    const q = route, left = q.len - q.d; q.v = damp(q.v, Math.min(q.speed, .25 + left * 1.8), 4, dt); q.d += q.v * dt;
    const a = along(q, q.d), b = along(q, q.d + 1.1); p.x = damp(p.x, a[0], 12, dt); p.z = damp(p.z, a[1], 12, dt); sp = q.v;
    if (left < 1.5) { q.end ??= openYaw(...q.p.at(-1)); me.ty = turn(me.yaw, q.end); } // varmadan odaya dönmeye başla
    else me.ty = turn(me.yaw, Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]))); me.tp = damp(me.tp, -.05, 2, dt);
    if (left < .03) { const d = q.done; route = null; $("#route").setAttribute("points", ""); me.ty = turn(me.yaw, openYaw(p.x, p.z)); me.slow = 1; d(true); }
  } else {
    const v = (on("ShiftLeft") + on("ShiftRight") ? 4 : 2.3) / (Math.hypot(f, r) || 1), c = Math.cos(me.yaw), s = Math.sin(me.yaw);
    me.vx = damp(me.vx, (-s * f + c * r) * v, 9, dt); me.vz = damp(me.vz, (-c * f - s * r) * v, 9, dt);
    const inside = !free(p.x, p.z); if (inside || free(p.x + me.vx * dt, p.z)) p.x += me.vx * dt; else me.vx = 0; if (inside || free(p.x, p.z + me.vz * dt)) p.z += me.vz * dt; else me.vz = 0;
    sp = Math.hypot(me.vx, me.vz);
  }
  if (drag || t || f || r) me.slow = 0; const k = route || me.slow ? 3.4 : 15; me.yaw = damp(me.yaw, me.ty, k, dt); me.pitch = damp(me.pitch, me.tp, k, dt);
  me.step += sp * dt * 4.4; p.y = damp(p.y, EYE + (CALM ? 0 : Math.sin(me.step) * .018 * Math.min(1, sp / 1.5)), 14, dt); cam.rotation.set(me.pitch, me.yaw, 0, "YXZ");
}
let tour = null;
function stopTour() { if (!tour) return; tour.stop = true; tour = null; tweens.delete("pan"); $("#tour").setAttribute("aria-pressed", "false"); $("#tour span").textContent = "Evi dolaş"; }
async function startTour() {
  const me0 = tour = {}; $("#tour").setAttribute("aria-pressed", "true"); $("#tour span").textContent = "Turu durdur";
  if (mode !== "walk") { await setMode("walk", { keep: true, ms: 2000 }); if (me0.stop) return; }
  const left = new Set(D.rooms.map((r, i) => i).filter(i => D.rooms[i].area > 4 && nav.spots[i] >= 0)); let first = true;
  const stop = {}; left.forEach(i => { const b = bestSpot(i); stop[i] = nearestOk(nav.at(b.x, b.y)); }); // odanın en geniş göründüğü nokta
  left.delete(roomAt(cam.position.x, cam.position.z));
  for (; ;) {
    const y0 = me.ty, w = first ? .9 : 1.5; first = false; // odaya bakın
    await play("pan", 2600, u => { me.ty = y0 + Math.sin(u * Math.PI * 1.5) * w * .75; }, u => u); if (me0.stop) return;
    const a = nearestOk(nav.at(cam.position.x, cam.position.z)), f = field(a); let b = -1; for (const i of left) if (f.dist[stop[i]] < Infinity && (b < 0 || f.dist[stop[i]] < f.dist[stop[b]])) b = i;
    if (b < 0) break; left.delete(b); if (!await walkPath([[cam.position.x, cam.position.z], ...pathTo(f, stop[b]).slice(1)], 1.7) || me0.stop) return;
  }
  stopTour(); setMode("orbit", { ms: 2200 });
}

/* ---------- Plan haritası ---------- */
const toMap = (x, y) => [x / D.meters_per_px + D.origin_px[0], y / D.meters_per_px + D.origin_px[1]], toWorld = (x, y) => [(x - D.origin_px[0]) * D.meters_per_px, (y - D.origin_px[1]) * D.meters_per_px];
const svgPoint = e => { const b = $("#map").getBoundingClientRect(), [w, h] = cur.maskSize; return [(e.clientX - b.left) / b.width * w, (e.clientY - b.top) / b.height * h]; };
function buildMap() {
  const [w, h] = cur.maskSize; $("#map").setAttribute("viewBox", `0 0 ${w} ${h}`); const NS = "http://www.w3.org/2000/svg";
  $("#mrooms").replaceChildren(...D.rooms.map((r, i) => { const p = document.createElementNS(NS, "path"); p.setAttribute("class", "mr"); p.setAttribute("d", [r.outer, ...r.holes].map(a => "M" + a.map(q => toMap(...q).map(v => v.toFixed(1)).join()).join("L") + "Z").join("")); p.setAttribute("fill-rule", "evenodd"); p.dataset.i = i; return p; }));
  const n = D.rooms.length; $("#total").textContent = n ? `${n} oda, ${tr(D.rooms.reduce((t, r) => t + r.area, 0))} m²` : "Kapalı oda bulunamadı";
  $("#rooms").replaceChildren(...D.rooms.map((r, i) => {
    const li = document.createElement("li"), inp = document.createElement("input"), b = document.createElement("button"); inp.value = cur.names[i] || `Oda ${i + 1}`; inp.setAttribute("aria-label", `Oda ${i + 1} adı`); inp.title = "Adını değiştirmek için yaz"; inp.maxLength = 24;
    inp.oninput = () => { cur.names[i] = inp.value.trim(); tagText(i); here = -2; }; inp.onfocus = () => inp.select(); inp.onkeydown = e => e.key === "Enter" && inp.blur(); b.textContent = `${tr(r.area)} m²`; b.title = "Odaya git"; b.setAttribute("aria-label", `Oda ${i + 1}, ${tr(r.area)} metrekare, odaya git`); b.onclick = () => useRoom(i); li.append(inp, b); return li;
  }));
  $("#tags").replaceChildren(...D.rooms.map(() => { const e = document.createElement("div"); e.className = "tag"; return e; })); D.rooms.forEach((_, i) => tagText(i));
  $("#sctxt").textContent = `Dıştan dışa ${tr(D.size_m[0])} × ${tr(D.size_m[1])} m. ` + ({ "kapı": "Kapılar 0,9 m sayılarak tahmin edildi.", "ölçü": "Girdiğin ölçüye göre hesaplandı.", "varsayılan": "Yeterli kapı bulunamadı, uzun kenar 10 m sayıldı." })[D.scale_source];
}
const roomName = i => cur.names[i] || `Oda ${i + 1}`;
function tagText(i) { const b = document.createElement("b"); b.textContent = cur.names[i] ? cur.names[i] + " " : ""; $("#tags").children[i].replaceChildren(b, `${tr(D.rooms[i].area)} m²`); }
function selectRoom(i) { sel = i; $$(".mr").forEach((p, k) => p.classList.toggle("on", k === i)); [...$("#rooms").children].forEach((p, k) => p.classList.toggle("on", k === i)); [...$("#tags").children].forEach((p, k) => p.classList.toggle("on", k === i)); }
function useRoom(i) { if (mode === "walk") { stopTour(); const k = nav.spots[i]; if (k >= 0) goTo(...nav.pos(k)); else goTo(...D.rooms[i].label); } else if (sel === i) { selectRoom(-1); setMode(mode, { ms: 1100 }); } else { selectRoom(i); focusRoom(i); } }
function updateMap() {
  const [x, y] = toMap(cam.position.x, cam.position.z), k = cur.maskSize[0] / ($("#map").clientWidth || 310);
  $("#me").setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${k.toFixed(3)}) rotate(${(-me.yaw * 180 / Math.PI).toFixed(1)})`);
  const l = trail.at(-1); if (!l || Math.hypot(l[0] - x, l[1] - y) > 4 * k) { trail.push([+x.toFixed(1), +y.toFixed(1)]); if (trail.length > 500) trail.shift(); $("#trail").setAttribute("points", trail.join(" ")); }
  const r = roomAt(cam.position.x, cam.position.z); if (r !== here) {
    here = r; $$(".mr").forEach((p, i) => p.classList.toggle("here", i === r)); [...$("#rooms").children].forEach((p, i) => p.classList.toggle("here", i === r)); const w = $("#where");
    if (r >= 0) { const s = document.createElement("span"); s.textContent = `${tr(D.rooms[r].area)} m²`; w.replaceChildren(roomName(r), s); w.classList.add("show"); } else w.classList.remove("show");
  }
}
$("#cone").setAttribute("d", "M0 0L-17 -30A34 34 0 0 1 17 -30Z"); $("#dot").setAttribute("r", 7); $("#halo").setAttribute("r", 7);

/* ---------- Etiketler, kapılar, zemin ---------- */
const V = new T.Vector3();
function updateTags() {
  const show = stage === "ready" && mode !== "walk" && !flying && $("#labels").checked, W = box.clientWidth, Hh = box.clientHeight, used = [];
  const order = D.rooms.map((_, i) => i); if (sel >= 0) order.sort((a, b) => (b === sel) - (a === sel));
  for (const i of order) {
    const e = $("#tags").children[i], l = D.rooms[i].label; V.set(l[0], .05, l[1]).project(cam); const x = (V.x + 1) / 2 * W, y = (1 - V.y) / 2 * Hh, w = e._w ||= e.offsetWidth / 2 + 4;
    let ok = show && V.z < 1 && x > view.l + w && x < W - w && y > 20 && y < Hh - 20; if (ok && used.some(u => Math.abs(u[0] - x) < u[2] + w && Math.abs(u[1] - y) < 28)) ok = false; if (ok) used.push([x, y, w]);
    e.style.opacity = ok ? 1 : 0; e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
  }
}
const GREEN = new T.Color(0x7fcbb0), WHITE = new T.Color(0xffffff);
function updateHouse(dt) {
  for (const d of doors) {
    let want = 1.15; if (mode0 === "walk" && !flying) { const dx = cam.position.x - d.r.x, dy = cam.position.z - d.r.y, q = Math.hypot(dx, dy), nearer = q < (d.open ? 2.7 : 2.2); d.open = nearer; want = nearer ? d.max : 0; }
    d.a = damp(d.a, want, 5.5, dt); d.piv.rotation.y = d.base + d.a * d.dir * d.s;
  }
  floors.forEach((f, i) => f.material.color.lerp(i === sel ? GREEN : WHITE, 1 - Math.exp(-8 * dt)));
  const p = house.userData.plan; p.opacity = damp(p.opacity, planOn, 6, dt);
}
let planOn = 0;

/* ---------- Plan açma ---------- */
const toast = (t, err) => { const e = $("#toast"); e.textContent = t; e.classList.toggle("err", !!err); e.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("show"), err ? 7000 : 4200); };
const loadTex = url => new Promise((ok, no) => new T.TextureLoader().load(url, t => { t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; ok(t); }, undefined, () => no(Error("Görüntü açılamadı. PNG veya JPG yükle."))));
async function ask(p, mpp) {
  let r; try {
    if (p.sample) r = await fetch("api/sample" + (mpp ? `?meters_per_px=${mpp}` : "")); else { const f = new FormData(); f.append("file", p.blob); if (mpp) f.append("meters_per_px", mpp); r = await fetch("api/analyze", { method: "POST", body: f }); }
  } catch { throw Error("Sunucuya ulaşılamadı. Siyah pencere (main.py) açık mı?"); }
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Error(typeof j.detail === "string" ? j.detail : "Plan işlenemedi. Başka bir görüntü dene."); return j;
}
function showPlan(p) {
  const [w, h] = p.tex.userData.size, k = Math.min(312 / w, Math.min(270, innerHeight * .34) / h); $("#plan").style.width = w * k + "px"; $("#plan").style.height = h * k + "px"; $("#img").src = p.url; $("#badge").hidden = !p.sample;
}
let job = 0;
async function open(p) {
  const id = ++job, was = { D, cur, stage }; stopTour(); stopWalk(); selectRoom(-1); resetPick(); closePops();
  try {
    p.tex ||= await loadTex(p.url); p.tex.userData.size = [p.tex.image.naturalWidth, p.tex.image.naturalHeight]; if (id !== job) return;
    setStage("scan"); $("#tags").replaceChildren(); $("#hint").classList.remove("show"); document.body.classList.remove("walking"); layout(); showPlan(p); $("#ov").style.opacity = 0; $("#map").style.visibility = "hidden"; drop(house); house = null; D = null; here = -1;
    // Ölçek daha bilinmiyor: kağıdın uzun kenarını geçici olarak 16 birim say
    const [iw, ih] = p.tex.userData.size, k = 16 / Math.max(iw, ih), w = iw * k, h = ih * k, z = new T.Vector3(); buildDesk(w + 3, h + 3, 0, 0, false); buildSheet(p.tex, w, h, 0, 0);
    mode0 = mode = "top"; const f = fly(z, fitPos([0, 1, .0001], [w + 1, h + 1], z, 0, 32), 32, 1200), m = sheet.userData.mask.uniforms; let wait1 = true, t = 0;
    m.beam.value = 1; const scan = { fn: dt => { t += dt; m.r.value = CALM ? 0 : (t * .55 % 1.25); } }; loop.add(scan);
    let j; try { [j] = await Promise.all([p.j || ask(p), f]); } finally { loop.delete(scan); } if (id !== job) return;
    p.j = j; await reveal(p, id);
  } catch (e) {
    if (id !== job) return; toast(e.message, true); if (was.cur?.j && was.cur !== p) return open(was.cur); drop(sheet); sheet = null; setStage("start"); layout(); idleView();
  }
}
async function reveal(p, id) {
  cur = p; D = p.j.scene; cur.maskSize = p.j.mask_size; const [mw, mh] = p.j.mask_size, s = D.meters_per_px, W = mw * s, Hh = mh * s, cx = (mw / 2 - D.origin_px[0]) * s, cy = (mh / 2 - D.origin_px[1]) * s;
  const mask = await loadTex(p.j.overlay); if (id !== job) return; tweens.delete("fly"); flying = false;
  // Gerçek ölçeğe geç, kamerayı aynı oranda taşı: ekranda hiçbir şey kıpırdamaz
  const g = W / sheet.children[0].geometry.parameters.width; cam.position.multiplyScalar(g).add(new T.Vector3(cx, 0, cy)); orb.target.multiplyScalar(g).add(new T.Vector3(cx, 0, cy));
  buildDesk(W + 3 * g, Hh + 3 * g, cx, cy, false); buildSheet(p.tex, W, Hh, cx, cy); buildMap(); buildNav(); if (!hist.includes(p)) { hist.unshift(p); hist.splice(8); } buildHist();
  $("#ov").src = p.j.overlay; const m = sheet.userData.mask.uniforms; m.map.value = mask; m.has.value = 1; m.beam.value = 1;
  $("#map").style.visibility = ""; await play("scan", 1300, u => { m.r.value = u * 1.24; $("#ov").style.opacity = $("#tog").checked ? u : 0; }); if (id !== job) return;
  await wait("hold", 350); if (id !== job) return; buildHouse(D, p.tex); const G = house.userData.rise, lines = desk.userData.lines, pap = sheet.userData.paper; house.userData.plan.opacity = 1; G.scale.y = .001; doors.forEach(d => d.a = 0);
  setStage("ready"); layout(); const go = setMode("orbit", { ms: 2300, keep: true });
  play("grid", 1500, u => lines.opacity = u); play("rise", 1900, u => { G.scale.y = Math.max(.001, u); }, u => out(clamp((u - .12) / .88, 0, 1)));
  play("paper", 1200, u => { pap.opacity = 1 - u; m.o.value = 1 - u; }, out); await go; if (id === job && sheet) sheet.visible = false;
}
async function rescale(mpp) {
  try { const j = await ask(cur, mpp); cur.j = j; const old = D.meters_per_px; D = j.scene; const g = D.meters_per_px / old, [mw, mh] = j.mask_size, s = D.meters_per_px; stopTour(); stopWalk(); drop(sheet); sheet = null;
    if (mode0 !== "walk") { cam.position.multiplyScalar(g); orb.target.multiplyScalar(g); } buildDesk(mw * s + 3, mh * s + 3, (mw / 2 - D.origin_px[0]) * s, (mh / 2 - D.origin_px[1]) * s, true); buildMap(); buildNav(); buildHouse(D, cur.tex); here = -1; setMode(mode === "walk" ? "orbit" : mode, { ms: 1100 }); toast(`Ölçek güncellendi: ${tr(D.size_m[0])} × ${tr(D.size_m[1])} m`);
  } catch (e) { toast(e.message, true); }
}
function openFile(f) { if (!f) return; if (!/^image\/(png|jpeg)$/.test(f.type)) return toast("Bu dosya açılamıyor. PNG veya JPG yükle.", true); open({ blob: f, url: URL.createObjectURL(f), names: [], name: f.name }); }
const sampleP = { sample: true, url: "ornek_plan.png", names: ["Salon", "Mutfak", "Banyo", "Yatak odası"], name: "Örnek ev" };
function buildHist() { $("#hist").hidden = hist.length < 2; $("#thumbs").replaceChildren(...hist.map(p => { const b = document.createElement("button"), i = new Image(); i.src = p.url; i.alt = p.name; b.title = p.name; b.setAttribute("aria-pressed", p === cur); b.onclick = () => p !== cur && open(p); b.append(i); return b; })); }

/* ---------- Ölçü alma ---------- */
let picks = [];
function resetPick() { picks = []; $("#pts").innerHTML = ""; $("#lenbox").hidden = true; $("#plan").classList.remove("pick"); $("#pick").textContent = "Ölçü gir"; }
$("#pick").onclick = () => { const on = $("#plan").classList.contains("pick") || picks.length; resetPick(); if (!on) { $("#plan").classList.add("pick"); $("#pick").textContent = "Vazgeç"; toast("Planda uzunluğunu bildiğin duvarın iki ucuna tıkla."); } };
$("#map").onclick = e => {
  if (!D) return; const p = svgPoint(e);
  if ($("#plan").classList.contains("pick")) {
    picks.push(p); const st = 'stroke="#d8262f" stroke-linecap="round" vector-effect="non-scaling-stroke"'; $("#pts").innerHTML = picks.map(q => `<path d="M${q}h.01" ${st} stroke-width="10"/>`).join("") + (picks[1] ? `<path d="M${picks[0]}L${picks[1]}" ${st} stroke-width="3"/>` : "");
    if (picks.length === 2) { $("#plan").classList.remove("pick"); $("#lenbox").hidden = false; $("#len").focus(); $("#lenbox").scrollIntoView({ block: "nearest", behavior: "smooth" }); } return;
  }
  if (mode === "walk") { stopTour(); goTo(...toWorld(...p)); } else if (e.target.dataset.i) useRoom(+e.target.dataset.i);
};
$("#lenbox").onsubmit = e => { e.preventDefault(); const m = +$("#len").value, px = Math.hypot(picks[0][0] - picks[1][0], picks[0][1] - picks[1][1]); if (!(m > 0) || px < 5) return toast("Geçerli bir uzunluk gir.", true); resetPick(); $("#more").scrollTo({ top: 0, behavior: "smooth" }); rescale(m / px); };

/* ---------- Girişler ---------- */
$$(".file").forEach(f => f.onchange = () => { openFile(f.files[0]); f.value = ""; }); $$("[data-sample]").forEach(b => b.onclick = () => cur !== sampleP && open(sampleP));
let depth = 0; addEventListener("dragenter", e => { e.preventDefault(); depth++; document.body.classList.add("over"); }); addEventListener("dragover", e => e.preventDefault()); addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; document.body.classList.remove("over"); } }); addEventListener("drop", e => { e.preventDefault(); depth = 0; document.body.classList.remove("over"); openFile(e.dataTransfer.files[0]); });
$$("#modes [data-v]").forEach(b => b.onclick = () => { setMode(b.dataset.v); if (sel >= 0) selectRoom(-1); b.blur(); }); $("#tour").onclick = () => { $("#tour").blur(); tour ? (stopTour(), stopWalk()) : startTour(); };
$("#tog").onchange = e => $("#ov").style.opacity = +e.target.checked; $("#onfloor").onchange = e => planOn = e.target.checked ? 1 : 0; $("#sun").oninput = setSun;
$("#fold").onclick = () => { const f = $("#panel").classList.toggle("folded"); $("#fold").setAttribute("aria-expanded", !f); };
const pops = [["#bview", "#pview"], ["#bsave", "#psave"]]; function closePops(x) { for (const [b, p] of pops) if (p !== x) { $(p).hidden = true; $(b).setAttribute("aria-expanded", "false"); } }
for (const [b, p] of pops) $(b).onclick = () => { closePops(p); const o = $(p).hidden; $(p).hidden = !o; $(b).setAttribute("aria-expanded", o); };
$("#bfull").onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
const fileName = () => (cur.name || "ev").replace(/\.\w+$/, ""), saveAs = (blob, n) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = n; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
$("#shot").onclick = () => { closePops(); R.render(S, cam); const s = R.domElement, c = document.createElement("canvas"), g = c.getContext("2d"); c.width = s.width; c.height = s.height; g.fillStyle = "#e6ece9"; g.fillRect(0, 0, c.width, c.height); g.drawImage(s, 0, 0); c.toBlob(b => { saveAs(b, `${fileName()}_3B.png`); toast("Görüntü kaydedildi."); }); };
$("#glb").onclick = async () => { closePops(); try { const { GLTFExporter } = await import("./vendor/GLTFExporter.js"), g = house.clone(true); { const x = []; g.traverse(o => o.userData.helper && x.push(o)); x.forEach(o => o.removeFromParent()); } g.traverse(o => o.userData = {}); g.updateMatrixWorld(true); saveAs(new Blob([await new GLTFExporter().parseAsync(g, { binary: true })], { type: "model/gltf-binary" }), `${fileName()}.glb`); toast("3B model indirildi."); } catch (e) { console.error(e); toast("Model kaydedilemedi. Sayfayı yenileyip tekrar dene.", true); } };

const typing = e => /INPUT|TEXTAREA/.test(e.target.tagName) && e.target.type !== "checkbox" && e.target.type !== "range";
addEventListener("keydown", e => {
  if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return; if (e.key === "Escape") { closePops(); if (tour) { stopTour(); stopWalk(); } else if (mode === "walk" && stage === "ready") setMode("orbit"); return; }
  if (stage !== "ready") return; const m = { 1: "orbit", 2: "top", 3: "walk" }[e.key]; if (m && !e.repeat) return void setMode(m); if (e.code === "KeyT" && !e.repeat) return void $("#tour").click();
  if (mode === "walk" && e.target.type !== "range") { keys[e.code] = 1; if (e.code.startsWith("Arrow")) e.preventDefault(); }
});
addEventListener("keyup", e => delete keys[e.code]); addEventListener("blur", () => { for (const k in keys) delete keys[k]; });
// Sürükleme bakış, kısa tıklama ise "oraya git" demek
let drag = null; const ray = new T.Raycaster(), el = R.domElement;
el.addEventListener("pointerdown", e => { closePops(); if (e.button) return; drag = { x: e.clientX, y: e.clientY, m: 0 }; if (mode0 === "walk") el.setPointerCapture(e.pointerId); });
el.addEventListener("pointermove", e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.m += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY; if (mode0 === "walk" && !flying && drag.m > 4) { if (tour) stopTour(); if (route) stopWalk(); me.ty += dx * .0036; me.tp = clamp(me.tp + dy * .0036, -1.1, 1.1); } });
el.addEventListener("pointerup", e => {
  const c = drag && drag.m < 5; drag = null; if (!c || stage !== "ready" || flying) return; ray.setFromCamera(new T.Vector2(e.clientX / box.clientWidth * 2 - 1, 1 - e.clientY / box.clientHeight * 2), cam);
  const h = ray.intersectObjects([house, desk], true).find(o => !o.object.userData.helper && o.object.material !== M.glass && !(o.object.material === M.ceil)); if (!h) return; const i = h.object.userData.room;
  if (mode0 === "walk") { stopTour(); if (h.point.y < .1) goTo(h.point.x, h.point.z); } else if (i !== undefined) useRoom(i); else if (sel >= 0) { selectRoom(-1); }
});

/* ---------- Döngü ---------- */
const loop = new Set();
function step(dt) {
  runTweens(dt); loop.forEach(f => f.fn(dt)); const a = view.cl, b = view.cb; view.cl = damp(a, view.l, 5, dt); view.cb = damp(b, view.b, 5, dt); if (Math.abs(a - view.cl) + Math.abs(b - view.cb) > .01) applyView();
  if (!flying && mode0 === "walk" && D) walkStep(dt); else if (!flying && orb.enabled) orb.update();
  if (D && house) { updateHouse(dt); if (mode0 === "walk") updateMap(); updateTags(); } R.render(S, cam);
}
let last = performance.now(), manual = false;
(function frame(t) { if (!manual) { step(Math.min(.05, Math.max(0, (t - last) / 1000))); last = t; requestAnimationFrame(frame); } })(last);
function idleView() { D = null; drop(house); house = null; buildDesk(17, 11.5, 0, 0, true); setSun(); mode0 = "orbit"; cam.fov = 36; cam.position.set(-3, 13, 9); orb.target.set(0, 0, 0); cam.lookAt(0, 0, 0); orb.enabled = false; }
new ResizeObserver(layout).observe(box); layout(); view.cl = view.l; view.cb = view.b; applyView(); idleView(); document.fonts?.ready.then(() => { if (stage === "start") idleView(); pill(); });
fetch("api/status").then(r => r.json()).then(s => $("#status").textContent = s.ready ? `Model hazır: ${s.arch === "unet" ? "U-Net" : "ResNet34 U-Net"}, doğrulama mIoU ${tr(s.val_miou, 3)}` : "Model yüklü değil. Örnek evi deneyebilirsin.").catch(() => $("#status").textContent = "Sunucuya ulaşılamadı. Siyah pencere (main.py) açık mı?");
// Test için: çizim döngüsünü durdurup zamanı elle ilerletir
window.__t = { stop() { manual = true; }, run(s, dt = 1 / 30) { for (let i = 0; i < s / dt; i++) { const r = R.render; if (i < s / dt - 1) R.render = () => { }; step(dt); R.render = r; } }, cam, get D() { return D; }, get nav() { return nav; }, field, pathTo, get state() { return { mode, mode0, stage, flying, tour: !!tour, route: !!route, here }; } };
