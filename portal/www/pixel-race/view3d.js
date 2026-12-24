// The racecourse in perspective, drawn straight to low-resolution pixels.
//
// The course's plan (course.js) is the ground: every ground pixel is cast
// back onto the plan to find how far round the lap and how far off the rail
// it is, so bends really bend and straights really run straight from any
// camera. Horses, rails, trees, poles, the gate and the stand are placed in
// the same space and drawn far to near.
//
// Axes: X, Y on the plan (home straight along the bottom, the stand below
// it), Z up, in metres. u = metres round the lap, y = metres off the inside
// rail, exactly as in the race engine.

import { renderHorse, FRAMES } from "./horse3d.js";
import { DIGITS } from "./sprites.js";

const TAU = 2 * Math.PI;
const HILL = 2.0;              // hill height exaggeration
export const TRACK_W = 24;     // metres from the inside to the outside rail
const NEAR = 1.6;              // nothing nearer than this is drawn (m)
const PAN = 900;               // steps round the horizon for the skyline tables
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const mod = (a, n) => ((a % n) + n) % n;
const rgb = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const pack = (c) => (255 << 24 | c[2] << 16 | c[1] << 8 | c[0]) >>> 0;
const col = (c) => pack(rgb(c));
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const dark = (p, k = 0.62) => (255 << 24 | ((p >> 16 & 255) * k) << 16 | ((p >> 8 & 255) * k) << 8 | (p & 255) * k) >>> 0;
const hash = (a, b = 0) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };

const THEMES = {
  dusk: { sky: ["#2d3a6e", "#7a5a8c", "#e8896a", "#f6c37a"], sun: "#ffe7a8", cloud: "#f2b39a", hill: "#5a4f78", town: "#443b5c", lit: "#ffe9a0",
    turf: ["#4c8a3c", "#3f7a31"], verge: "#386b2c", infield: "#437a35", infield2: "#3a6d2f", dirt: ["#8a6748", "#7d5c3f"], path: "#6d6676",
    tree: ["#1f3d2a", "#2f5a38", "#467a48"], rail: "#f6f3ea", railD: "#aba79c", fog: "#8a6a78", pond: "#8f86a8", stand: ["#cfc6cc", "#8d8494", "#5a5166"], seat: "#3b3148" },
  day: { sky: ["#3f78d0", "#6aa4e2", "#a4d0f0", "#d8ecf6"], sun: "#fff8d8", cloud: "#ffffff", hill: "#7f9cb8", town: "#93a5b8", lit: "#e4eef6",
    turf: ["#58a644", "#4a9437"], verge: "#418530", infield: "#4c9139", infield2: "#438333", dirt: ["#b58d62", "#a78056"], path: "#a5a8a8",
    tree: ["#285231", "#3a7443", "#5b984f"], rail: "#ffffff", railD: "#b0b4b8", fog: "#9fc0d4", pond: "#6f9fd0", stand: ["#eef0f0", "#aeb6bc", "#727c88"], seat: "#4a5262" },
  rain: { sky: ["#3a3e4c", "#4d5160", "#626674", "#7a7f8c"], sun: null, cloud: "#6a6e7c", hill: "#50545f", town: "#484c58", lit: "#e8e0b0",
    turf: ["#3e6e34", "#34602b"], verge: "#2c5325", infield: "#355f2d", infield2: "#2e5427", dirt: ["#5f4a38", "#544130"], path: "#50525a",
    tree: ["#182e20", "#264530", "#38603c"], rail: "#dcdcd8", railD: "#8c8c8c", fog: "#666c74", pond: "#717c8c", stand: ["#b4b6ba", "#7c808a", "#4c505c"], seat: "#2c303c" },
};

export class View3D {
  constructor(W, H, course, theme = "day") {
    this.W = W; this.H = H; this.course = course;
    this.buf = new Uint32Array(W * H);
    this.img = new ImageData(new Uint8ClampedArray(this.buf.buffer), W, H);
    this.th = THEMES[theme]; this.theme = theme;
    this.flat = !course.bend;                                  // a course without bends
    this.L = course.straight; this.R = this.flat ? 160 : course.radius; this.b = course.bend; this.lap = course.lap;
    this.mx = course.direction === "左" ? -1 : 1;              // left-handed: the plan mirrored
    this.dirtRace = course.surface === "ダ";
    this.u0 = this.flat ? 0 : course.startU;
    // height round the lap, one value a metre
    const n = Math.ceil(this.lap) + 2;
    this.elev = new Float32Array(n);
    for (let u = 0; u < n; u++) this.elev[u] = this.flat ? 0 : HILL * course.elevation(mod(u - this.u0, this.lap));
    this.hasHill = this.elev.some(e => e > 0.01);
    this.cache = new Map();
    this.colors();
    this.props();
  }

  colors() {
    const T = this.th, fog = rgb(T.fog);
    const ramp = (c) => Uint32Array.from({ length: 5 }, (_, k) => pack(mix(rgb(c), fog, k * 0.09)));
    const race = this.dirtRace ? T.dirt : T.turf, other = this.dirtRace ? T.turf : T.dirt;
    const m = (c, k) => "#" + rgb(c).map(v => Math.min(255, Math.round(v * k)).toString(16).padStart(2, "0")).join("");
    // 0,1 the raced surface; 2,3 the other course; 4 verge; 5,6 infield; 7 path; 8 pond; 9.. tufts and climbs
    this.mat = [race[0], race[1], other[0], other[1], T.verge, T.infield, T.infield2, T.path, T.pond,
      m(race[1], 0.84), m(race[0], 0.87), m(race[1], 0.87), m(race[0], 1.13)].map(ramp);
    this.skyC = T.sky.map(rgb);
    this.skyRows = Uint32Array.from({ length: 64 }, (_, k) => {
      const t = k / 63 * 3, i = Math.min(2, Math.floor(t));
      return pack(mix(this.skyC[i], this.skyC[i + 1], t - i));
    });
    // skyline: hills and town as angles above the horizon
    this.hillA = new Float32Array(PAN); this.townA = new Float32Array(PAN);
    for (let i = 0; i < PAN; i++) {
      const a = i / PAN * TAU;
      this.hillA[i] = 0.045 + 0.018 * Math.sin(a * 5 + 1) + 0.012 * Math.sin(a * 11 + 2) + 0.006 * Math.sin(a * 23);
    }
    for (let i = 0, k = 0; i < PAN; k++) {
      const w = 3 + Math.floor(hash(k, 5) * 8), h = hash(k, 6) < 0.25 ? 0 : 0.012 + 0.03 * hash(k, 7) ** 2;
      for (let j = 0; j < w && i < PAN; j++, i++) this.townA[i] = h;
    }
    this.clouds = Array.from({ length: 16 }, (_, k) => [hash(k, 1) * TAU, 0.13 + 0.3 * hash(k, 2), 0.1 + 0.16 * hash(k, 3)]);
    this.c = { hill: col(T.hill), town: col(T.town), lit: col(T.lit), cloud: col(T.cloud), sun: T.sun && col(T.sun), rail: col(T.rail), railD: col(T.railD),
      tree: T.tree.map(col), stand: T.stand.map(col), seat: col(T.seat), seat2: dark(col(T.seat), 0.8), red: col("#d02828"), white: col("#f6f4ee"), black: col("#17141c"),
      gate: ["#1f5a33", "#2f7a46", "#4aa868"].map(col), steel: col("#d8dcd4"), yellow: col("#ffd23a"), screen: col("#101a30"), trunk: col("#3a2a22"),
      crowd: ["#d04040", "#e8c840", "#4a78d8", "#f4f0ea", "#48a868", "#e8b48c", "#e8b48c", "#2a2433"].map(col) };
  }

  // --- the plan ---------------------------------------------------------
  // plan position of (u, y); u may run past the lap
  at(u, y) {
    if (this.flat) return [this.course.distance / 2 - u, -(this.R + y)];
    const p = this.course.xy(u - this.u0, y);
    return [p[0] * this.mx, p[1]];
  }
  posS(s, y) { return this.at(this.u0 + s, y); }
  heading(s) {
    const a = this.posS(s - 0.5, 0), b = this.posS(s + 0.5, 0);
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  }
  zU(u) {
    if (!this.hasHill) return 0;
    const v = mod(u, this.lap), k = Math.floor(v);
    return this.elev[k] + (this.elev[k + 1] - this.elev[k]) * (v - k);
  }
  zS(s) { return this.zU(this.u0 + s); }

  // Fixed scenery: trees outside the course and in the infield.
  props() {
    this.trees = [];
    const add = (u, y, h, k) => { const [X, Y] = this.at(u, y); this.trees.push({ X, Y, Z: this.zU(u), h, k }); };
    const from = this.flat ? -60 : 0, to = this.flat ? this.course.distance + 200 : 2 * this.b + this.L;
    for (let u = from, k = 0; u < to; u += 7 + 6 * hash(k, 9), k++) {
      if (this.flat) { add(u, -30 - 40 * hash(k, 4), 5 + 4 * hash(k, 8), k); continue; }
      if (u < 40) continue;                                    // the stand's end
      add(u, TRACK_W + 14 + 10 * hash(k, 4), 4.5 + 3.5 * hash(k, 8), k);
    }
    if (!this.flat) for (let k = 0; k < 26; k++) {
      // clumps in the middle of the infield, clear of the view from the stand
      const X = (hash(k, 21) - 0.5) * (this.L + 60), Y = (hash(k, 22) - 0.35) * this.R * 0.5;
      this.trees.push({ X, Y, Z: 0, h: 2.5 + 3 * hash(k, 23), k: k + 900 });
    }
    // the stand along the home straight and the big screen facing it
    const far = this.R + TRACK_W + 16;
    const x0 = this.flat ? -this.course.distance / 2 - 70 : -this.L / 2 - 45, x1 = this.flat ? x0 + 330 : this.L / 2 - 10;
    this.standWall = { X0: x0, X1: x1, Y: -far, Z0: 0, Z1: 25, tex: "stand" };
    this.vision = { X0: x0 + 85, X1: x0 + 125, Y: -(this.R - 62), Z0: 3, Z1: 16, tex: "vision" };
    if (this.mx < 0) for (const w of [this.standWall, this.vision]) [w.X0, w.X1] = [-w.X1, -w.X0];
  }

  // --- camera -----------------------------------------------------------
  // cam: { pos: [X, Y, Z], look: [X, Y, Z], f } with f in pixels
  setCam(cam) {
    const [X, Y, Z] = cam.pos, dx = cam.look[0] - X, dy = cam.look[1] - Y, dz = cam.look[2] - Z;
    const yaw = Math.atan2(dy, dx), pitch = Math.atan2(-dz, Math.hypot(dx, dy));
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    this.cam = { X, Y, Z, yaw, pitch, f: cam.f, fx: Math.cos(yaw), fy: Math.sin(yaw), cp, sp, cy: cam.cy ?? this.H * 0.5 };
  }
  project(X, Y, Z) {
    const c = this.cam, dx = X - c.X, dy = Y - c.Y, dz = Z - c.Z;
    const cf = dx * c.fx + dy * c.fy, r = dx * c.fy - dy * c.fx;
    const d = cf * c.cp - dz * c.sp, v = cf * c.sp + dz * c.cp;
    if (d < NEAR) return null;
    const k = c.f / d;
    return [this.W / 2 + r * k, c.cy - v * k, d, k];
  }

  // --- drawing ----------------------------------------------------------
  px(x, y, c) { if (x >= 0 && y >= 0 && x < this.W && y < this.H) this.buf[y * this.W + x] = c; }
  rect(x, y, w, h, c) {
    x = Math.round(x); y = Math.round(y);
    const x0 = Math.max(0, x), x1 = Math.min(this.W, x + w), y1 = Math.min(this.H, y + h);
    for (let j = Math.max(0, y); j < y1; j++) this.buf.fill(c, j * this.W + x0, j * this.W + Math.max(x0, x1));
  }
  line(a, b, w, c) {
    const dx = b[0] - a[0], dy = b[1] - a[1], n = Math.max(Math.abs(dx), Math.abs(dy));
    if (n > 4000) return;
    const steep = Math.abs(dy) > Math.abs(dx), o = (w - 1) / 2, m = Math.max(1, Math.ceil(n));
    for (let i = 0; i <= m; i++) {
      const x = a[0] + dx * i / m, y = a[1] + dy * i / m;
      if (steep) for (let k = 0; k < w; k++) this.px(Math.round(x - o + k), Math.round(y), c);
      else for (let k = 0; k < w; k++) this.px(Math.round(x), Math.round(y - o + k), c);
    }
  }

  sky() {
    const { W, H, buf, cam: c } = this;
    const hy = Math.round(c.cy - c.f * Math.tan(c.pitch));
    this.hy = hy;
    if (hy <= -c.f * 0.1) return;
    const f = c.f / c.cp ** 2, C = this.c, top = 0.62;
    for (let y = 0; y < Math.min(H, hy + 1); y++) {
      const t = Math.min(1, Math.max(0, 1 - (hy - y) / f / top)) * 63;
      for (let x = 0; x < W; x++) buf[y * W + x] = this.skyRows[Math.min(63, Math.max(0, Math.round((t + (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 5) / 5) * 5))];
    }
    const sx = (az) => { let d = mod(az - c.yaw + Math.PI, TAU) - Math.PI; return Math.abs(d) > 1.35 ? null : W / 2 - Math.tan(d) * c.f; };
    if (C.sun) {
      const x = sx(Math.PI / 2 - 0.35 * this.mx), y = hy - 0.085 * f, R = Math.max(4, Math.round(0.035 * f));
      if (x != null) for (let j = -R; j <= R; j++) this.rect(x - Math.sqrt(R * R - j * j), y + j, Math.round(2 * Math.sqrt(R * R - j * j)) + 1, 1, C.sun);
    }
    for (const [az, el, len] of this.clouds) {
      const x = sx(az); if (x == null) continue;
      const w = len * f, y = hy - el * f, h = Math.max(1, Math.round(f * 0.008));
      this.rect(x, y, Math.round(w), h, C.cloud); this.rect(x + w * 0.15, y - h, Math.round(w * 0.5), h, C.cloud); this.rect(x + w * 0.3, y + h, Math.round(w * 0.55), h, C.cloud);
    }
    for (let x = 0; x < W; x++) {
      const az = c.yaw - Math.atan((x - W / 2) / c.f), p = mod(az / TAU, 1) * PAN, i = Math.floor(p) % PAN;
      const h1 = Math.round(this.hillA[i] * f), h2 = Math.round(this.townA[i] * f);
      for (let y = Math.max(0, hy - h1); y <= Math.min(H - 1, hy); y++) buf[y * W + x] = C.hill;
      for (let y = Math.max(0, hy - h2); y <= Math.min(H - 1, hy); y++) {
        const win = hash(i, Math.floor((hy - y) / f * 260)) < 0.13 && p - i > 0.3;
        buf[y * W + x] = win ? C.lit : C.town;
      }
    }
  }

  ground() {
    const { W, H, buf, cam: c, R, L, b, mat, flat, mx } = this;
    const half = L / 2, D2 = flat ? this.course.distance / 2 : 0, lap = this.lap;
    const zc = this.focusZ || 0, hill = this.hasHill;
    const y0 = Math.max(0, this.hy + 1);
    for (let j = y0; j < H; j++) {
      const v = c.cy - j - 0.5;
      const down = c.f * c.sp - v * c.cp, a = c.f * c.cp + v * c.sp;
      if (down <= 0.01) continue;
      const tf = (c.Z - zc) / down;
      if (tf <= 0) continue;
      const dist = tf * c.f, wide = dist / c.f;                // metres a pixel covers
      const fogAt = Math.min(3.99, dist / 130);
      const ax = c.X, ay = c.Y;
      for (let i = 0; i < W; i++) {
        const h = i + 0.5 - W / 2, dx = a * c.fx + h * c.fy, dy = a * c.fy - h * c.fx;
        let t = tf, u, y, X, Y;
        for (let pass = 0; ; pass++) {
          X = ax + dx * t; Y = ay + dy * t;
          const Xm = X * mx;
          if (flat) { u = D2 - X; y = -Y - R; }
          else if (Xm > half) { const q = Math.atan2(Y, Xm - half); y = Math.hypot(Xm - half, Y) - R; u = b + L + (Math.PI / 2 - q) / Math.PI * b; }
          else if (Xm < -half) { let q = Math.atan2(Y, Xm + half); if (q > 0) q -= TAU; y = Math.hypot(Xm + half, Y) - R; u = (-Math.PI / 2 - q) / Math.PI * b; }
          else if (Y > 0) { y = Y - R; u = b + Xm + half; }
          else { y = -Y - R; u = 2 * b + L + half - Xm; }
          if (!hill || pass) break;
          const e = this.elev[Math.max(0, Math.min(this.elev.length - 1, u | 0))];
          if (Math.abs(e - zc) < 0.03) break;
          t = (c.Z - e) / down;
          if (t <= 0) t = tf;
        }
        const fog = Math.min(4, Math.floor(fogAt + BAYER[(j & 3) * 4 + (i & 3)] / 16));
        let m;
        if (y >= 0 && y <= TRACK_W) {
          m = wide > 3 ? 0 : (Math.floor(u / 8) & 1);
          if (hill && wide < 1) {                              // the climb: chevrons of darker turf
            const k = u | 0, g = this.elev[k + 1] - this.elev[k];
            if (g > 0.012 && y > 0) m = (Math.floor(u / 2) & 3) === 0 ? 9 : 10 + (m & 1);
          }
          if (wide < 0.12 && m < 9) { const q = hash(Math.floor(u * 3), Math.floor(y * 5)); if (q < 0.05) m = 9; else if (q > 0.965) m = 12; }
        } else if (y > TRACK_W) {
          const home = flat || (Y < 0 && Math.abs(X) < half + 50);
          m = home && y > TRACK_W + 5 ? 7 : 4;
          if (m === 4 && wide < 0.12 && hash(Math.floor(u * 3), Math.floor(y * 4)) < 0.05) m = 6;
        } else if (y > -5) m = 4;
        else if (y > -27) m = wide > 2 ? 2 : 2 + (Math.floor(y / 2.2) & 1);
        else if (y > -31) m = 4;
        else {
          const px = X * 0.022, py = Y * 0.045;
          m = !flat && ((px + 1.1) ** 2 + (py + 0.6) ** 2 < 0.55 || (px - 2) ** 2 + (py - 1) ** 2 < 0.4) ? 8 : 5 + (Math.floor(X / 22) + Math.floor(Y / 22) & 1);
        }
        buf[j * W + i] = mat[m][fog];
      }
    }
  }

  // a vertical wall facing the course (constant Y): the stand, the big screen
  wall(w) {
    const { W, H, buf, cam: c } = this;
    const s = [];
    for (const X of [w.X0, w.X1]) for (const Z of [w.Z0, w.Z1]) s.push(this.project(X, w.Y, Z));
    if (s.every(p => !p)) return;
    let x0 = 0, x1 = W - 1, y0 = 0, y1 = H - 1;
    if (s.every(p => p)) {
      x0 = Math.max(0, Math.floor(Math.min(...s.map(p => p[0])))); x1 = Math.min(W - 1, Math.ceil(Math.max(...s.map(p => p[0]))));
      y0 = Math.max(0, Math.floor(Math.min(...s.map(p => p[1])))); y1 = Math.min(H - 1, Math.ceil(Math.max(...s.map(p => p[1]))));
    }
    const front = w.tex === "stand" ? c.Y > w.Y : c.Y < w.Y;
    for (let j = y0; j <= y1; j++) {
      const v = c.cy - j - 0.5, a = c.f * c.cp + v * c.sp, up = v * c.cp - c.f * c.sp;
      for (let i = x0; i <= x1; i++) {
        const h = i + 0.5 - W / 2, dy = a * c.fy - h * c.fx;
        if (Math.abs(dy) < 1e-6) continue;
        const t = (w.Y - c.Y) / dy;
        if (t <= 0 || t * c.f < NEAR) continue;
        const X = c.X + (a * c.fx + h * c.fy) * t, Z = c.Z + up * t;
        if (X < w.X0 || X > w.X1 || Z < w.Z0 || Z > w.Z1) continue;
        buf[j * W + i] = !front ? this.c.stand[2] : w.tex === "stand" ? this.standTex(X - w.X0, Z, t) : this.visionTex((X - w.X0) / (w.X1 - w.X0), (Z - w.Z0) / (w.Z1 - w.Z0));
      }
    }
  }
  standTex(x, z, wide) {
    const C = this.c;
    if (z > 23.4) return C.stand[0];
    if (z > 22.4) return C.stand[2];
    if ((z > 10.5 && z < 13.5)) return z > 13 || z < 11 ? C.stand[1] : mod(x, 6) < 0.6 ? C.stand[1] : hash(Math.floor(x / 6), 3) < 0.7 ? C.lit : C.stand[2];
    if (mod(x, 34) < 1.6) return C.stand[1];
    if (z < 1.2) return C.stand[1];
    if (wide > 1.2) { const q = hash(Math.floor(x / 2.4), Math.floor(z / 1.8)); return q < 0.3 ? C.crowd[Math.floor(q * 26) % 8] : C.seat; }
    // rows of people; they jump when the finish is near
    const row = Math.floor(z / 1.1), k = Math.floor(x / 0.8), q = hash(k, row);
    const zz = mod(z, 1.1) - (this.cheer && hash(k, row + Math.floor(this.time * 5)) < 0.5 ? 0.25 : 0);
    if (q < 0.78 && zz > 0.05 && zz < 0.8 && mod(x, 0.8) < 0.62) return zz > 0.5 ? C.crowd[5] : C.crowd[Math.floor(q * 97) % 8];
    return row & 1 ? C.seat : C.seat2;
  }
  visionTex(a, b) {
    if (a < 0.02 || a > 0.98 || b < 0.05 || b > 0.95) return this.c.black;
    // the running order, first four, as on the infield board
    const o = this.board || [], cell = Math.floor((a - 0.02) / 0.24), e = o[cell];
    if (!e || cell > 3) return this.c.screen;
    const x = ((a - 0.02) / 0.24 - cell) * 11 - 1, y = (1 - b) * 9 - 1.8;
    if (x < 0 || x >= 9 || y < -0.6 || y >= 6) return this.c.screen;
    const str = String(e.n), off = x - (str.length > 1 ? 1 : 3), q = Math.floor(off / 4), cx = Math.floor(off - q * 4), cy = Math.floor(y);
    if (cy >= 0 && cy < 5 && q >= 0 && q < str.length && cx >= 0 && cx < 3 && DIGITS[+str[q]]?.[cy * 3 + cx] === "1") return e.fg;
    return e.bg;
  }

  blit(s, x, y) {
    const { W, H, buf } = this, x0 = Math.round(x) - s.ax, y0 = Math.round(y) - s.ay;
    const i0 = Math.max(0, -x0), i1 = Math.min(s.w, W - x0), j1 = Math.min(s.h, H - y0);
    for (let j = Math.max(0, -y0); j < j1; j++) for (let i = i0; i < i1; i++) { const p = s.px[j * s.w + i]; if (p) buf[(y0 + j) * W + x0 + i] = p; }
  }

  // an ellipse lying on the ground under a horse
  shadow(X, Y, Z, th, len, wid) {
    const { W, H, buf, cam: c } = this, p = this.project(X, Y, Z);
    if (!p) return;
    const r = Math.ceil(len * p[3]) + 1, ct = Math.cos(th), st = Math.sin(th);
    for (let j = Math.max(0, Math.floor(p[1] - r)); j <= Math.min(H - 1, p[1] + r); j++) {
      const v = c.cy - j - 0.5, down = c.f * c.sp - v * c.cp, a = c.f * c.cp + v * c.sp;
      if (down <= 0) continue;
      const t = (c.Z - Z) / down;
      for (let i = Math.max(0, Math.floor(p[0] - r)); i <= Math.min(W - 1, p[0] + r); i++) {
        const h = i + 0.5 - W / 2, dx = c.X + (a * c.fx + h * c.fy) * t - X, dy = c.Y + (a * c.fy - h * c.fx) * t - Y;
        const q = (dx * ct + dy * st) / len, w = (dy * ct - dx * st) / wid;
        if (q * q + w * w < 1) { const k = j * W + i; buf[k] = dark(buf[k]); }
      }
    }
  }

  horse(h, p, yaw, pitch) {
    const step = Math.max(0, Math.round(Math.log(Math.min(90, p[3])) / 0.09)), scale = Math.exp(step * 0.09);
    const yb = mod(Math.round(yaw / TAU * 28), 28), pb = Math.max(0, Math.min(9, Math.round(pitch / 0.13)));
    const fr = h.still ? 0 : Math.floor(h.phase * FRAMES) % FRAMES;
    const key = (((((h.id * 32 + yb) * 16 + pb) * 64 + step) * FRAMES + fr) * 2 + (h.whip ? 1 : 0)) * 2 + (h.still ? 1 : 0);
    let s = this.cache.get(key);
    if (!s) {
      if (this.cache.size > 2600) this.cache.clear();
      s = renderHorse(h.colors, fr / FRAMES, scale, yb / 28 * TAU, pb * 0.13, { whip: h.whip, still: h.still, number: h.num });
      this.cache.set(key, s);
    }
    this.blit(s, p[0], p[1]);
    return s;
  }

  tree(t, p) {
    const k = p[3], r = t.h * 0.42 * k, C = this.c.tree;
    if (p[0] + r < 0 || p[0] - r > this.W || r < 0.4) return;
    const cy = p[1] - t.h * 0.62 * k;
    this.rect(p[0] - r * 0.08, cy, Math.max(1, Math.round(r * 0.18)), Math.ceil(p[1] - cy), this.c.trunk);
    const blobs = [[0, 0, 1, 0], [-0.5, 0.25, 0.6, 0], [0.5, 0.2, 0.62, 0], [-0.15, -0.25, 0.75, 1], [0.35, -0.05, 0.45, 1], [-0.3, -0.45, 0.42, 2], [0.12, -0.55, 0.3, 2]];
    for (const [bx, by, br, m] of blobs) {
      const R = r * br, x = p[0] + bx * r * (t.k & 1 ? 1 : -1), y = cy + by * r;
      for (let j = Math.ceil(-R); j <= R; j++) { const w = Math.sqrt(R * R - j * j); this.rect(x - w + (hash(t.k, j) - 0.5) * r * 0.12, y + j, Math.max(1, Math.round(2 * w)), 1, C[m]); }
    }
  }

  digitsAt(str, x, y, k, fg, bg) {
    const w = (str.length * 4 - 1) * k;
    x = Math.round(x - w / 2); y = Math.round(y);
    this.rect(x - k, y - k, w + 2 * k, 7 * k, bg);
    for (let q = 0; q < str.length; q++) for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++)
      if (DIGITS[+str[q]][r * 3 + c] === "1") this.rect(x + (q * 4 + c) * k, y + r * k, k, k, fg);
  }

  // One frame. S: { cam, time, focusS, horses: [{id, s, y, phase, whip, still, colors, num, hide}],
  //                 gateT (null after the gate has gone), stalls, particles, board, cheer, signs: [{s, img}], head }
  render(S) {
    this.setCam(S.cam);
    this.time = S.time; this.cheer = S.cheer; this.board = S.board;
    const D = this.course.distance, C = this.c, items = [];
    this.focusZ = this.zS(S.focusS);
    this.sky(); this.ground();
    const far = this.cam.Y > this.standWall.Y;
    if (far) this.wall(this.standWall);
    const add = (X, Y, Z, fn, bias = 0) => { const p = this.project(X, Y, Z); if (p) items.push([p[2] + bias, () => fn(p)]); return p; };
    // the big screen goes in with everything else by distance
    if (!S.noScreen) { const w = this.vision, X = (w.X0 + w.X1) / 2, p = this.project(X, w.Y, 5); if (p) items.push([p[2], () => {
      for (const x of [w.X0 + 6, w.X1 - 6]) { const a = this.project(x, w.Y, 0), b = this.project(x, w.Y, w.Z0); if (a && b) this.line(a, b, Math.max(1, Math.round(a[3])), C.black); }
      this.wall(w); }]); }
    for (const t of this.trees) add(t.X, t.Y, t.Z, (p) => this.tree(t, p));
    // rails, cut into short spans so horses pass in front of and behind them
    const fu = this.u0 + S.focusS;
    const rail = (y, z, lo, hi, post) => {
      let prev = null;
      for (let v = Math.floor((fu - lo) / 3) * 3; v < fu + hi;) {
        const near = Math.abs(v - fu) < 60, step = near ? 3 : 9;
        const [X, Y] = this.at(v, y), Z = this.zU(v), a = this.project(X, Y, Z + z);
        if (a && prev) {
          const q = prev, w = Math.max(1, Math.round(0.11 * a[3])), base = this.project(X, Y, Z);
          if ((a[0] > -40 || q[0] > -40) && (a[0] < this.W + 40 || q[0] < this.W + 40)) items.push([(a[2] + q[2]) / 2, () => {
            if (post && base && a[3] > 3) this.line(base, a, Math.max(1, Math.round(0.07 * a[3])), C.railD);
            this.line(q, a, w, C.rail);
            if (w > 1) this.line([q[0], q[1] + w / 2 + 0.5], [a[0], a[1] + w / 2 + 0.5], 1, C.railD);
          }]);
        }
        prev = a; v += step;
      }
    };
    const span = this.flat ? 500 : Math.min(this.lap / 2, 480);
    rail(0, 1.1, span, span, true);
    rail(TRACK_W, 1.1, span, span, true);
    rail(-28, 1.0, span, span, false);
    // furlong poles: every 200 m to go
    for (let rem = 200; rem < D; rem += 200) {
      const s = D - rem;
      if (Math.abs(s - S.focusS) > 230) continue;
      const [X, Y] = this.posS(s, -0.8), Z = this.zS(s);
      add(X, Y, Z, (p) => {
        const h = 3 * p[3], w = Math.max(1, Math.round(0.16 * p[3]));
        for (let k = 0; k < 6; k++) this.rect(p[0] - w / 2, p[1] - h + k * h / 6, w, Math.ceil(h / 6), k & 1 ? C.red : C.white);
        const q = Math.max(1, Math.round(p[3] / 14));
        if (p[3] > 5) this.digitsAt(String(rem / 200), p[0], p[1] - h - 6 * q, q, C.white, C.red);
      });
    }
    for (const g of S.signs || []) {
      if (Math.abs(g.s - S.focusS) > 160) continue;
      const [X, Y] = this.posS(g.s, -1.6);
      add(X, Y, this.zS(g.s), (p) => {
        const k = Math.max(0.5, Math.round(p[3] / 9) || 0.5), w = g.w * k, h = g.h * k, top = p[1] - 1.4 * p[3] - h;
        this.rect(p[0] - 1, top, Math.max(1, Math.round(0.12 * p[3])), Math.round(p[1] - top), C.trunk);
        this.rect(p[0] - w / 2 - 1, top - 1, Math.round(w) + 2, Math.round(h) + 2, C.black);
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(Math.round(p[0] - w / 2) + i, Math.round(top) + j, g.on[Math.floor(j / k) * g.w + Math.floor(i / k)] ? C.black : C.yellow);
      });
    }
    // goal post on the inside, and the finish line on the turf
    if (Math.abs(D - S.focusS) < 420) {
      const a = this.posS(D, 0), b = this.posS(D, TRACK_W), Z = this.zS(D);
      for (let k = 0; k < 24; k++) {
        const f = k / 24, g = (k + 1) / 24;
        const p = this.project(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Z), q = this.project(a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g, Z);
        if (p && q) this.line(p, q, Math.max(1, Math.round(0.22 * p[3])), C.white);
      }
      const [X, Y] = this.posS(D, -1.2);
      add(X, Y, Z, (p) => {
        const h = 7 * p[3], w = Math.max(1, Math.round(0.25 * p[3])), r = 1.15 * p[3];
        this.rect(p[0] - w / 2, p[1] - h, w, Math.round(h), C.white);
        for (let j = Math.ceil(-r); j <= r; j++) { const q = Math.sqrt(r * r - j * j); this.rect(p[0] - q, p[1] - h + j, Math.round(2 * q), 1, C.red); }
        for (let j = Math.ceil(-r * 0.55); j <= r * 0.55; j++) { const q = Math.sqrt(r * r * 0.3 - j * j); this.rect(p[0] - q, p[1] - h + j, Math.round(2 * q), 1, C.white); }
      });
    }
    if (S.gateT != null) this.gate(S, items);
    // horses
    const seen = [];
    for (const h of S.horses) {
      const [X, Y] = this.posS(h.s, h.y), Z = this.zS(h.s), p = this.project(X, Y, Z);
      if (!p || h.hide) continue;
      const m = 2.2 * p[3];
      if (p[0] < -m || p[0] > this.W + m || p[1] < -m || p[1] - 3 * p[3] > this.H) continue;
      const th = this.heading(h.s);
      if (p[3] > 4) this.shadow(X, Y, Z, th, 1.35, 0.42);
      // the angle it is seen from, off its own line of sight
      const dx = X - this.cam.X, dy = Y - this.cam.Y, yaw = th - Math.atan2(dy, dx), pitch = Math.atan2(this.cam.Z - Z - 1.2, Math.hypot(dx, dy));
      items.push([p[2], () => { this.horse(h, p, yaw, Math.max(0, pitch)); }]);
      seen.push([h.id, p[0], p[1] - 1.3 * p[3], Math.max(8, 1.3 * p[3]), p[1] - 2.6 * p[3], p[2]]);
    }
    for (const q of S.particles || []) {
      const [X, Y] = this.posS(q.s, q.y);
      add(X, Y, this.zS(q.s) + q.z, (p) => { const w = Math.max(1, Math.round(0.07 * p[3])); this.rect(p[0], p[1], w, w, q.c); });
    }
    items.sort((a, b) => b[0] - a[0]);
    for (const it of items) it[1]();
    if (!far) this.wall(this.standWall);
    // riding: the head and neck of the horse we are on
    if (S.head) {
      const h = S.head, k = this.W / 277 * 40, fr = Math.floor(h.phase * FRAMES) % FRAMES, key = "head" + h.id + "/" + fr;
      let s = this.cache.get(key);
      if (!s) { s = renderHorse(h.colors, fr / FRAMES, k, 0, 0.62, { headOnly: true }); this.cache.set(key, s); }
      this.blit(s, this.W / 2, this.H + k * 1.25);
    }
    seen.sort((a, b) => a[5] - b[5]);
    return seen;
  }

  // the starting gate: a frame round each stall, doors that open at the off
  gate(S, items) {
    const C = this.c, N = S.stalls, t = S.gateT, w = S.stallW, F = 1.55, B = -1.6, top = 2.55;
    const P = (s, y, z) => { const [X, Y] = this.posS(s, y); return this.project(X, Y, this.zS(0) + z); };
    const bar = (a, b, m, c) => {
      const p = P(...a), q = P(...b);
      if (p && q) items.push([(p[2] + q[2]) / 2 - 0.05, () => this.line(p, q, Math.max(1, Math.round(m * p[3])), c)]);
    };
    for (let g = 0; g <= N; g++) {
      const y = (g - 0.5) * w;
      bar([F, y, 0], [F, y, top], 0.12, C.gate[1]);
      bar([B, y, 0], [B, y, top], 0.12, C.gate[0]);
      bar([B, y, 1.0], [F, y, 1.0], 0.1, C.gate[1]);
      bar([B, y, top], [F, y, top], 0.14, C.gate[2]);
      if (g === N) break;
      bar([F, y, top], [F, y + w, top], 0.34, C.gate[2]);
      bar([B, y, top], [B, y + w, top], 0.2, C.gate[0]);
      // front doors: two leaves, folding forward
      const a = Math.min(1, Math.max(0, t * 4)) * 1.45, l = w * 0.48;
      for (const [y0, d] of [[y, 1], [y + w, -1]]) for (const z of [0.75, 1.05, 1.35]) bar([F, y0, z], [F + Math.sin(a) * l, y0 + d * Math.cos(a) * l, z], 0.09, C.steel);
      // the stall number over the doors
      const p = P(F + 0.05, y + w / 2, top + 0.05);
      if (p && p[3] > 8) items.push([p[2] - 0.6, () => this.digitsAt(String(g + 1), p[0], p[1] - 3, 1, C.black, C.white)]);
    }
  }
}
