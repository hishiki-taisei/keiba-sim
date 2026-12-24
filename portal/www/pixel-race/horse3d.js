// A small 3D horse and jockey, rendered to a pixel sprite from any side.
//
// The body is a list of ellipsoids and tapered limbs in metres (x forward,
// y to the horse's left, z up). renderHorse() projects them at the wanted
// size and angle straight to whole pixels, then adds the outline, so a
// horse seen from the front, the back or the side is always drawn at the
// screen's own pixel size.

import { COATS, FRAME_COLORS, DIGITS } from "./sprites.js";

export const FRAMES = 8;

const rgb = (c) => {
  if (c.length === 4) c = "#" + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
  return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
};
const pack = (r, g, b) => (255 << 24 | b << 16 | g << 8 | r) >>> 0;
const tone = (c, k) => pack(...c.map(v => Math.max(0, Math.min(255, Math.round(v * k)))));
const ramp = (c, lo = 0.68, hi = 1.18) => { const q = rgb(c); return [tone(q, lo), tone(q, 1), tone(q, hi)]; };
const OUTLINE = pack(24, 16, 14);

// upper-leg angle and lower-leg bend over the stride (rotary gallop)
function legPose(ph, fore) {
  const p = ((ph % 1) + 1) % 1;
  if (p < 0.4) {
    const t = p / 0.4;
    return [(fore ? 0.6 : 0.45) - t * (fore ? 1.1 : 1.05), fore ? 0 : 0.15];
  }
  const t = (p - 0.4) / 0.6;
  const a = (fore ? -0.5 : -0.6) + t * (fore ? 1.1 : 1.05);
  const fold = Math.sin(Math.PI * Math.min(1, t * 1.15)) * (fore ? 1.7 : 1.2);
  return [a + (fore ? 0.3 : 0) * Math.sin(Math.PI * t), fore ? fold : -fold * 0.9];
}

// The palette of one horse, made once.
export function horseColors(look, frame) {
  const [body, shade, dark, hi] = COATS[look.coat] || COATS["鹿毛"];
  const cap = FRAME_COLORS[frame] || FRAME_COLORS[1];
  const [s1, s2] = look.silks || ["#ffffff", "#2244aa"];
  const B = [rgb(shade), rgb(body), rgb(hi)].map(c => pack(...c));
  return {
    body: B, far: [tone(rgb(shade), 0.75), pack(...rgb(shade)), pack(...rgb(shade))],
    dark: ramp(dark, 0.8, 1.25), sock: ramp(look.coat === "芦毛" ? shade : dark, 0.8, 1.2),
    cap: ramp(cap[0], 0.72, 1.1), capText: pack(...rgb(cap[1])), silk: ramp(s1), silk2: ramp(s2),
    white: ramp("#f0efe8", 0.78, 1.05), boot: ramp("#1c1a1c"), skin: ramp("#eebf96"), black: ramp("#141014"),
    blaze: ramp("#efeae2"), pattern: look.pattern || 0, hasBlaze: !!look.blaze,
  };
}

// The solid parts at one moment of the stride: ellipsoids [x, y, z, rx, ry, rz, material]
function parts(ph, C, opts) {
  const P = [], TAU = 2 * Math.PI;
  const E = (x, y, z, rx, ry, rz, m) => P.push([x, y, z, rx, ry, rz, m]);
  const limb = (a, b, r0, r1, m) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(2, Math.ceil(len / 0.07));
    for (let i = 0; i <= n; i++) {
      const t = i / n, r = r0 + (r1 - r0) * t;
      E(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, r, r, r, m);
    }
  };
  const run = opts.still ? 0 : 1;
  const bob = 0.06 * run * Math.sin(TAU * (ph * 2 + 0.15)), rock = 0.05 * run * Math.sin(TAU * (ph + 0.1));
  const z = 1.24 + bob, reach = 0.08 * run * Math.sin(TAU * (ph + 0.1));
  const poll = opts.still ? [1.3, 0, z + 0.86] : [1.5 + reach, 0, z + 0.52 - rock];
  const nose = opts.still ? [1.72, 0, z + 0.5] : [2.02 + reach, 0, z + 0.2 - rock];
  // neck, mane, head, ears
  limb([0.78, 0, z + 0.14], [poll[0] - 0.05, 0, poll[2] - 0.04], 0.27, 0.15, C.body);
  limb([0.82, 0, z + 0.42], [poll[0] - 0.08, 0, poll[2] + 0.12], 0.06, 0.05, C.dark);
  limb(poll, nose, 0.145, 0.095, C.body);
  if (C.hasBlaze) limb([poll[0] + 0.12, 0, poll[2] + 0.03], [nose[0] + 0.02, 0, nose[2] + 0.06], 0.07, 0.05, C.blaze);
  for (const s of [-1, 1]) {
    limb([poll[0] - 0.02, s * 0.08, poll[2] + 0.1], [poll[0] - 0.02, s * 0.1, poll[2] + 0.24], 0.045, 0.03, C.body);
    E(poll[0] + 0.14, s * 0.12, poll[2] + 0.02, 0.035, 0.035, 0.035, C.black);
  }
  if (opts.headOnly) return P;
  // barrel, quarters, chest
  E(0, 0, z, 0.88, 0.3, 0.33, C.body);
  E(-0.66, 0, z + 0.06, 0.43, 0.31, 0.37, C.body);
  E(0.6, 0, z + 0.0, 0.4, 0.28, 0.4, C.body);
  // tail
  const tw = 0.1 * run * Math.sin(TAU * ph);
  limb([-1.05, 0, z + 0.22], [-1.38, tw, z - 0.02], 0.09, 0.085, C.dark);
  limb([-1.38, tw, z - 0.02], [-1.5, tw * 1.6, z - 0.48], 0.085, 0.04, C.dark);
  // legs: pairs split a little either side of the middle
  const legs = [[-0.72, 1, false, 0], [-0.72, -1, false, 0.08], [0.66, 1, true, 0.33], [0.66, -1, true, 0.42]];
  for (const [x, side, fore, off] of legs) {
    const [a, bend] = opts.still ? [0, 0] : legPose(ph + off, fore);
    const y = side * 0.17, up = 0.54, low = 0.54, z0 = z - 0.14;
    const k = [x + Math.sin(a) * up, y, z0 - Math.cos(a) * up], a2 = a - bend;
    const f = [k[0] + Math.sin(a2) * low, y, Math.max(0.05, k[2] - Math.cos(a2) * low)];
    limb([x, y, z0], k, fore ? 0.14 : 0.18, 0.075, C.body);
    limb(k, f, 0.065, 0.055, C.sock);
    E(f[0] + 0.04, y, f[2], 0.075, 0.06, 0.05, C.black);
  }
  // saddle cloth in the frame colour, over the back behind the jockey's leg
  E(-0.32, 0, z + 0.045, 0.36, 0.325, 0.3, C.cap);
  // jockey: crouched, pumping with the stride
  const pump = (opts.whip ? 0.09 : 0.045) * run * Math.sin(TAU * ph * 2), j = z + 0.66;
  const up = opts.still ? 0.12 : 0;
  for (const s of [-1, 1]) {
    limb([-0.12 + pump * 0.5, s * 0.17, j - 0.1], [0.32, s * 0.3, z + 0.2], 0.1, 0.085, C.white);
    limb([0.32, s * 0.3, z + 0.2], [0.1, s * 0.33, z - 0.08], 0.075, 0.065, C.boot);
  }
  const hip = [-0.16 + pump, 0, j], sh = [0.36 + pump - up, 0, j + 0.14 + up * 1.4];
  limb(hip, sh, 0.18, 0.205, C.silk);
  if (C.pattern === 1) { E(hip[0] + 0.14, 0, j + 0.05, 0.05, 0.21, 0.21, C.silk2); E(hip[0] + 0.32, 0, j + 0.1, 0.05, 0.22, 0.22, C.silk2); }
  if (C.pattern === 2) E(hip[0] + 0.24, 0, j + 0.09, 0.1, 0.215, 0.215, C.silk2);
  if (C.pattern === 3) limb([hip[0] - 0.02, 0, j], [hip[0] + 0.16, 0, j + 0.04], 0.19, 0.2, C.silk2);
  const whip = opts.whip && Math.sin(TAU * ph * 2) > 0;
  for (const s of [-1, 1]) {
    if (whip && s < 0) {
      limb([sh[0] - 0.04, s * 0.2, sh[2]], [sh[0] - 0.26, s * 0.34, sh[2] + 0.24], 0.07, 0.06, C.silk2);
      limb([sh[0] - 0.26, s * 0.34, sh[2] + 0.24], [sh[0] - 0.75, s * 0.36, sh[2] + 0.34], 0.028, 0.022, C.black);
    } else limb([sh[0], s * 0.19, sh[2] - 0.02], [0.86 + reach, s * 0.13, z + 0.42], 0.075, 0.055, C.silk2);
  }
  E(sh[0] + 0.24, 0, sh[2] + 0.13, 0.17, 0.155, 0.165, C.cap);
  E(sh[0] + 0.33, 0, sh[2] + 0.05, 0.1, 0.1, 0.09, C.skin);
  return P;
}

// Render one sprite. scale: pixels per metre; yaw: the horse's heading
// relative to the view direction (0 = running away from the camera, pi/2 =
// to the left of the screen, pi = straight at it); pitch: how far the
// camera looks down (radians). Returns { w, h, ax, ay, px } with (ax, ay)
// the ground point under the middle of the horse.
export function renderHorse(C, phase, scale, yaw, pitch, opts = {}) {
  const P = parts(phase, C, opts);
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const half = Math.ceil(scale * (0.45 + 1.95 * Math.abs(sy) + 0.1)) + 2;
  const above = Math.ceil(scale * (2.6 * cp + 2.1 * sp * Math.abs(cy) + 0.2)) + 2;
  const below = Math.ceil(scale * (2.1 * sp * Math.abs(cy) + 0.5 * sp + 0.1)) + 2;
  const w = 2 * half + 1, h = above + below + 1;
  const px = new Uint32Array(w * h), zb = new Float32Array(w * h).fill(1e9), inv = 1 / scale;
  // horse axes in view space (right, up, depth)
  const ax = [-sy, cy * sp, cy * cp], ay = [-cy, -sy * sp, -sy * cp], az = [0, cp, -sp];
  for (const [x, y, z, rx, ry, rz, m] of P) {
    const vx = x * ax[0] + y * ay[0], vy = x * ax[1] + y * ay[1] + z * az[1], vd = x * ax[2] + y * ay[2] + z * az[2];
    // extent of the ellipsoid on screen
    const ex = Math.sqrt((rx * ax[0]) ** 2 + (ry * ay[0]) ** 2), ey = Math.sqrt((rx * ax[1]) ** 2 + (ry * ay[1]) ** 2 + (rz * az[1]) ** 2);
    const px0 = half + vx * scale, py0 = above - vy * scale;
    const x0 = Math.max(0, Math.floor(px0 - ex * scale)), x1 = Math.min(w - 1, Math.ceil(px0 + ex * scale));
    const y0 = Math.max(0, Math.floor(py0 - ey * scale)), y1 = Math.min(h - 1, Math.ceil(py0 + ey * scale));
    // the ray through a pixel in the ellipsoid's own axes: o + d * t
    const dx = ax[2] / rx, dy = ay[2] / ry, dz = az[2] / rz, A = dx * dx + dy * dy + dz * dz;
    let hit = false;
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const u = (i - px0) * inv, v = (py0 - j) * inv;
      const ox = (u * ax[0] + v * ax[1]) / rx, oy = (u * ay[0] + v * ay[1]) / ry, oz = (v * az[1]) / rz;
      const B = ox * dx + oy * dy + oz * dz, D = B * B - A * (ox * ox + oy * oy + oz * oz - 1);
      if (D < 0) continue;
      const t = (-B - Math.sqrt(D)) / A, k = j * w + i, d = vd + t;
      hit = true;
      if (d >= zb[k]) continue;
      zb[k] = d;
      const nz = (oz + dz * t);
      px[k] = m[nz > 0.62 ? 2 : nz < -0.42 ? 0 : 1];
    }
    // thin parts never vanish between pixels
    if (!hit) {
      const i = Math.round(px0), j = Math.round(py0);
      if (i >= 0 && j >= 0 && i < w && j < h && vd < zb[j * w + i]) { zb[j * w + i] = vd; px[j * w + i] = m[1]; }
    }
  }
  // the number on the cloth, when the side is turned to the camera
  if (opts.number && Math.abs(sy) > 0.55 && scale > 8.5 && !opts.headOnly) {
    const str = String(opts.number), side = sy > 0 ? 1 : -1, big = scale >= 21 ? 2 : 1;
    const bob = opts.still ? 0 : 0.06 * Math.sin(2 * Math.PI * (phase * 2 + 0.15)), z = 1.24 + bob + 0.08;
    // the side facing the camera: heading left shows the near (left) side
    const cx = -0.36, wy = side * 0.32;
    const nx = Math.round(half + (cx * ax[0] + wy * ay[0]) * scale), ny = Math.round(above - (cx * ax[1] + wy * ay[1] + z * az[1]) * scale);
    const tw = (str.length * 4 - 1) * big, x0 = nx - (tw >> 1), y0 = ny - (5 * big >> 1);
    // a plain plate behind the digits so they stay readable
    for (let j = -1; j <= 5 * big; j++) for (let i = -1; i <= tw; i++) { const k = (y0 + j) * w + x0 + i; if (px[k]) px[k] = C.cap[1]; }
    for (let q = 0; q < str.length; q++) {
      const g = DIGITS[+str[q]];
      for (let r = 0; r < 5 * big; r++) for (let c = 0; c < 3 * big; c++)
        if (g[(r / big | 0) * 3 + (c / big | 0)] === "1") px[(y0 + r) * w + x0 + q * 4 * big + c] = C.capText;
    }
  }
  // outline
  if (scale > 6) {
    const src = px.slice();
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i;
      if (src[k]) continue;
      if ((i && src[k - 1]) || (i < w - 1 && src[k + 1]) || (j && src[k - w]) || (j < h - 1 && src[k + w])) px[k] = OUTLINE;
    }
  }
  return { w, h, ax: half, ay: above, px };
}
