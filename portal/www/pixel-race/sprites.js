// Pixel-art horse and jockey sprites, drawn procedurally into RGBA buffers.
//
// A sprite is a SW x SH pixel frame, horse facing right. The body, neck and
// head are filled shapes; the legs follow a rotary-gallop cycle so any
// number of frames can be made. An outline and a two-tone shade pass give
// the pixel-art look. Works in the browser and in node (no canvas needed).

export const SW = 40, SH = 30;     // frame size
export const FRAMES = 8;           // frames per stride
export const GROUND = SH - 2;      // row the hooves touch

// Coat colours: body, shade, mane/tail/lower legs, highlight
export const COATS = {
  "鹿毛":   ["#8b4a24", "#5e2f15", "#1e1410", "#b0683a"],
  "黒鹿毛": ["#53301c", "#36200f", "#140d0a", "#74472b"],
  "栗毛":   ["#b8682c", "#86461a", "#d89a58", "#d88a48"],
  "芦毛":   ["#b9b9bd", "#87878f", "#e4e4e8", "#dcdce0"],
  "青鹿毛": ["#2e2420", "#1b1512", "#0b0807", "#4b3a32"],
};
// JRA frame (枠) colours for caps and saddle cloths: fill, text
export const FRAME_COLORS = [null, ["#f4f4f0", "#222"], ["#26262a", "#fff"], ["#e0303a", "#fff"], ["#2f6fe0", "#fff"],
  ["#f2d22a", "#222"], ["#2aa05a", "#fff"], ["#f08a24", "#222"], ["#f48ab4", "#222"]];

const hex = c => c.length === 4 ? hex("#" + c[1] + c[1] + c[2] + c[2] + c[3] + c[3]) : [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16), 255];

// 3x5 digits for saddle cloths and the scoreboard
export const DIGITS = ["111101101101111", "010110010010111", "111001111100111", "111001111001111", "101101111001001",
  "111100111001111", "111100111101111", "111001010010010", "111101111101111", "111101111001111"];

class Buf {
  constructor(w, h) { this.w = w; this.h = h; this.k = new Uint8Array(w * h); this.c = new Array(w * h).fill(null); }
  set(x, y, col, kind = 1) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.k[y * this.w + x] = kind; this.c[y * this.w + x] = col;
  }
  flip() {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w >> 1; x++) {
      const a = y * this.w + x, b = y * this.w + this.w - 1 - x;
      [this.k[a], this.k[b]] = [this.k[b], this.k[a]]; [this.c[a], this.c[b]] = [this.c[b], this.c[a]];
    }
  }
  get(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : this.k[y * this.w + x]; }
  ellipse(cx, cy, rx, ry, col, kind) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, col, kind);
      }
  }
  // thick line from (x0,y0) to (x1,y1), width w0 tapering to w1
  limb(x0, y0, x1, y1, w0, w1, col, kind) {
    const n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, w = (w0 + (w1 - w0) * t) / 2;
      this.ellipse(x, y, Math.max(w, 0.5), Math.max(w, 0.5), col, kind);
    }
  }
  poly(pts, col, kind) {
    const ys = pts.map(p => p[1]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
      const xs = [];
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
        const yy = y + 0.5;
        if ((ay <= yy && by > yy) || (by <= yy && ay > yy)) xs.push(ax + (yy - ay) / (by - ay) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2)
        for (let x = Math.round(xs[i]); x < Math.round(xs[i + 1]); x++) this.set(x, y, col, kind);
    }
  }
}

// Leg angles over the stride (phase 0..1) for a rotary gallop.
// Returns [upper angle, lower bend] in radians, 0 = straight down,
// positive = swung forward.
function legPose(ph, fore) {
  const p = ((ph % 1) + 1) % 1;
  // stance ~40% of the cycle: hoof planted, limb sweeps from forward to back
  if (p < 0.4) {
    const t = p / 0.4;
    return [(fore ? 0.55 : 0.35) - t * (fore ? 1.0 : 0.95), fore ? 0 : 0.15];
  }
  // swing: lift, fold and reach forward
  const t = (p - 0.4) / 0.6;
  const a = (fore ? -0.45 : -0.6) + t * (fore ? 1.0 : 0.95);
  const fold = Math.sin(Math.PI * Math.min(1, t * 1.15)) * (fore ? 1.6 : 1.1);
  return [a + (fore ? 0.25 : 0) * Math.sin(Math.PI * t), fore ? fold : -fold * 0.9];
}

// Draw one frame. opts: coat, cap ([fill,text]), silks ([main, second]),
// pattern (0..3), number, phase (0..1), whip (bool), blaze (bool)
export function drawFrame(opts) {
  const b = new Buf(SW, SH);
  const [body, shade, dark, hi] = COATS[opts.coat] || COATS["鹿毛"];
  const ph = opts.phase ?? 0;
  const bob = Math.round(1.2 * Math.sin(2 * Math.PI * (ph * 2 + 0.15)));   // two bounces per stride
  const by = 13 + bob;                    // back line
  const legC = opts.coat === "芦毛" ? shade : dark;
  // far-side legs first (darker), then near side
  const legs = [
    { x: 11, y: by + 6, fore: false, ph: ph + 0.08, far: true },
    { x: 27, y: by + 6, fore: true, ph: ph + 0.42, far: true },
    { x: 12, y: by + 6, fore: false, ph: ph, far: false },
    { x: 28, y: by + 6, fore: true, ph: ph + 0.33, far: false },
  ];
  const drawLeg = (L) => {
    const [a, bend] = legPose(L.ph, L.fore);
    const col = L.far ? shade : body;
    const up = L.fore ? 6 : 6.5, low = L.fore ? 6.5 : 6;
    const kx = L.x + Math.sin(a) * up, ky = L.y + Math.cos(a) * up;
    const a2 = a - bend;
    const fx = kx + Math.sin(a2) * low, fy = ky + Math.cos(a2) * low;
    b.limb(L.x, L.y - 1, kx, ky, L.fore ? 3.4 : 4.2, 2, col, L.far ? 3 : 1);
    b.limb(kx, ky, fx, fy, 1.8, 1.6, L.far ? dark : legC, L.far ? 3 : 2);
    b.set(fx + (L.fore ? 0.6 : 0.4), fy + 0.6, "#111", 2);
  };
  legs.filter(l => l.far).forEach(drawLeg);
  // tail
  const tw = Math.sin(2 * Math.PI * ph) * 1.2;
  b.limb(6, by + 1, 2.5, by + 6 + tw, 2.6, 1.6, dark, 2);
  b.limb(2.5, by + 6 + tw, 2, by + 10 + tw, 1.6, 1, dark, 2);
  // barrel and quarters
  b.ellipse(19.5, by + 4.5, 11.5, 5.2, body, 1);
  b.ellipse(10.5, by + 3.6, 5.2, 5.0, body, 1);
  b.ellipse(27, by + 4.2, 5.2, 5.6, body, 1);
  // neck: forward and up, stretching a little with the stride
  const reach = Math.sin(2 * Math.PI * (ph + 0.1)) * 0.8;
  b.poly([[25, by + 1], [30 + reach, by - 4.5], [33.5 + reach, by - 4], [32 + reach, by + 3], [27, by + 7]], body, 1);
  // head
  const hx = 34 + reach, hy = by - 4.5;
  b.poly([[hx - 2, hy - 1.5], [hx + 1, hy - 2.5], [hx + 5.5, hy + 1.2], [hx + 5.2, hy + 3], [hx + 2.5, hy + 3], [hx - 1.5, hy + 2]], body, 1);
  b.set(hx - 0.5, hy - 3, body, 1); b.set(hx, hy - 3, body, 1);                    // ear
  b.set(hx + 1.2, hy - 0.2, "#111", 4);                                            // eye
  if (opts.blaze) { b.set(hx + 3, hy + 0.8, "#eee", 4); b.set(hx + 4, hy + 1.6, "#eee", 4); }
  // mane
  for (let k = 0; k < 5; k++) b.set(hx - 3 - k, hy - 0.8 + k * 1.1, dark, 2);
  // bridle / reins
  b.set(hx + 2, hy + 1, "#3a2a1a", 4);
  legs.filter(l => !l.far).forEach(drawLeg);

  // saddle cloth with the number
  const cap = opts.cap || FRAME_COLORS[1];
  b.poly([[9.5, by - 0.5], [19, by - 0.5], [18.5, by + 5.5], [10.5, by + 5.5]], cap[0], 5);
  // jockey: crouched over the withers, pumping with the stride
  const pump = Math.sin(2 * Math.PI * (ph * 2)) * (opts.whip ? 1.0 : 0.5);
  const jx = 22 + pump, jy = by - 3.5;
  const [s1, s2] = opts.silks || ["#ffffff", "#2244aa"];
  b.limb(19.5 + pump * 0.5, by - 1.5, 23.5, by + 2.5, 2.6, 2.2, "#f2f2ee", 7);      // thigh (white breeches)
  b.limb(23.5, by + 2.5, 21.5, by + 5, 2, 1.7, "#1a1a1a", 7);                         // boot
  b.poly([[jx - 5.5, jy + 1], [jx - 1, jy - 3], [jx + 4.5, jy - 2.5], [jx + 3.5, jy + 1.5], [jx - 1, jy + 3.5], [jx - 5, jy + 3.5]], s1, 8);   // torso
  if (opts.pattern === 1) for (let x = -4; x < 4; x += 2) b.limb(jx + x, jy + 2.5, jx + x + 2, jy - 1.5, 0.9, 0.9, s2, 8);  // stripes
  if (opts.pattern === 2) b.ellipse(jx, jy + 0.5, 1.4, 1.2, s2, 8);                                                       // star
  if (opts.pattern === 3) b.poly([[jx - 5, jy + 1.5], [jx - 1, jy - 1], [jx - 1, jy + 2.8], [jx - 4, jy + 3.2]], s2, 8);   // half
  // arm: reins forward, or whip raised
  if (opts.whip && Math.sin(2 * Math.PI * ph * 2) > 0) {
    b.limb(jx - 1, jy - 1, jx - 4, jy - 5, 1.4, 1.2, s2, 8);
    b.limb(jx - 4, jy - 5, jx - 8, jy - 6.5, 0.8, 0.8, "#222", 9);
  } else b.limb(jx + 1, jy, jx + 6.5 + reach, jy + 3, 1.5, 1.2, s2, 8);
  b.ellipse(jx + 5.2, jy - 3.8, 2.3, 2.2, cap[0], 8);                                // helmet in frame colour
  b.set(jx + 7, jy - 2.8, "#f0c8a0", 8); b.set(jx + 6.4, jy - 2.2, "#f0c8a0", 8);                                         // face

  if (opts.mirror) b.flip();
  if (opts.number != null) {
    const s = String(opts.number), w = s.length * 4 - 1, x0 = Math.round((opts.mirror ? SW - 14.3 : 14.3) - w / 2);
    for (let d = 0; d < s.length; d++) {
      const g = DIGITS[+s[d]];
      for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++)
        if (g[r * 3 + c] === "1") b.set(x0 + d * 4 + c, by + r + 0.5, cap[1], 6);
    }
  }
  // outline and shading
  const out = new Uint8ClampedArray(SW * SH * 4);
  const OUT = [24, 16, 14, 255];
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
    const i = y * SW + x, k = b.k[i];
    let rgba = null;
    if (k) {
      rgba = hex(b.c[i]);
      // horse parts: lighter top edge, darker bottom edge
      if (k === 1) {
        if (!b.get(x, y - 1) || b.get(x, y - 1) >= 5) rgba = hex(hi);
        else if (!b.get(x, y + 1) || !b.get(x, y + 2)) rgba = hex(shade);
      }
      if (k === 8 && !b.get(x, y + 1)) rgba = rgba.map((v, j) => j < 3 ? v * 0.72 : v);
    } else if (b.get(x - 1, y) || b.get(x + 1, y) || b.get(x, y - 1) || b.get(x, y + 1)) rgba = OUT;
    if (rgba) out.set(rgba, i * 4);
  }
  return out;
}

// A per-horse look from its name: coat, silks colours and pattern.
const SILK_COLORS = ["#ffffff", "#d42a2a", "#2a52c8", "#f0d020", "#1d8a4a", "#7a2ab0", "#f07a1a", "#111111", "#e858a0", "#18a8c8", "#8a5a2a"];
export function lookFor(name, coatHint) {
  let h = 2166136261;
  for (const ch of name) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const coats = Object.keys(COATS);
  const coat = coatHint && COATS[coatHint] ? coatHint : coats[[0, 0, 0, 1, 1, 2, 2, 3, 4][h % 9]];
  const a = (h >>> 4) % SILK_COLORS.length;
  let c = (h >>> 9) % SILK_COLORS.length; if (c === a) c = (c + 3) % SILK_COLORS.length;
  return { coat, silks: [SILK_COLORS[a], SILK_COLORS[c]], pattern: (h >>> 13) % 4, blaze: ((h >>> 17) & 3) === 0 };
}
