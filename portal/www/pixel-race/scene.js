// Pixel-art scenery for the side-on race view: sky, distant scenery,
// infield, rails, turf, crowd. Every layer is drawn once into an offscreen
// canvas that tiles horizontally; the renderer scrolls them at different
// speeds (parallax).

const rnd = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function canvas(w, h) {
  const c = typeof OffscreenCanvas !== "undefined" && !globalThis.document ? new OffscreenCanvas(w, h) : document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

const rgb = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];

// Vertical gradient through colour stops, ordered-dithered to a few bands.
function ditherSky(ctx, w, h, stops, bands = 9) {
  const img = ctx.createImageData(w, h);
  const cols = stops.map(([t, c]) => [t, rgb(c)]);
  const at = (t) => {
    let k = 0;
    while (k < cols.length - 2 && t > cols[k + 1][0]) k++;
    const [t0, a] = cols[k], [t1, b] = cols[k + 1];
    const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    return a.map((v, i) => v + (b[i] - v) * f);
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = y / (h - 1);
    const q = t * bands + (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5);
    const c = at(Math.min(1, Math.max(0, Math.round(q) / bands)));
    img.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
  }
  ctx.putImageData(img, 0, 0);
}

export const PALETTES = {
  // Arima Kinen goes off around 15:40 in late December: low winter sun
  dusk: { sky: [[0, "#2d3a6e"], [0.45, "#7a5a8c"], [0.75, "#e8896a"], [1, "#f6c37a"]], sun: "#ffe7a8",
          far: "#5a4f78", far2: "#6e5f86", tree: "#24452e", tree2: "#2f5a38", treeHi: "#3f7046",
          turf: ["#4c8a3c", "#438034"], turfDark: "#32662a", turfHi: "#6aa24c", rail: "#f4f2ea", railShade: "#a9a69c",
          crowd: ["#2b2433", "#3a3044", "#4b3d52", "#5d4a5a"], light: "#ffe9a0" },
  rain: { sky: [[0, "#3a3e4c"], [0.7, "#5c6170"], [1, "#7a7f8c"]], sun: null,
          far: "#4a4e5c", far2: "#575c6a", tree: "#1f3a28", tree2: "#284a30", treeHi: "#33583a",
          turf: ["#3e6e34", "#38662e"], turfDark: "#2a5224", turfHi: "#4e7e40", rail: "#dcdcd8", railShade: "#909090",
          crowd: ["#1e2028", "#2a2c36", "#363a44", "#444852"], light: "#e8e0b0" },
  day: { sky: [[0, "#3f78d0"], [0.7, "#8cc0ee"], [1, "#d8ecf6"]], sun: "#fff8d8",
         far: "#7f9cb8", far2: "#93aec4", tree: "#2c5a32", tree2: "#367040", treeHi: "#4f8a4c",
         turf: ["#54a040", "#4b9338"], turfDark: "#3a7a2c", turfHi: "#78b85a", rail: "#ffffff", railShade: "#b0b4b8",
         crowd: ["#2a2e3a", "#3c4250", "#545a66", "#6a6e78"], light: "#ffffff" },
};

// Layers for one palette and canvas width; heights are in internal pixels.
export function buildScene(W, H, pal, opts = {}) {
  const r = rnd(opts.seed ?? 7);
  const horizon = Math.round(H * 0.27);         // where the far scenery meets the infield
  const TW = 512;                               // tile width of the scrolling layers

  // sky (fixed), with the low sun and a few clouds
  const sky = canvas(W, horizon + 4);
  const sc = sky.getContext("2d");
  ditherSky(sc, W, horizon + 4, pal.sky);
  if (pal.sun) {
    sc.fillStyle = pal.sun;
    const sx = Math.round(W * 0.72), sy = Math.round(horizon * 0.72), R = Math.max(5, Math.round(H * 0.035));
    for (let y = -R; y <= R; y++) { const hw = Math.round(Math.sqrt(R * R - y * y)); sc.fillRect(sx - hw, sy + y, 2 * hw + 1, 1); }
  }
  const clouds = canvas(TW, horizon);
  const cc = clouds.getContext("2d");
  for (let k = 0; k < 6; k++) {
    const cx = r() * TW, cy = 4 + r() * horizon * 0.45, len = 18 + r() * 40;
    cc.fillStyle = pal === PALETTES.dusk ? "rgba(255,200,170,0.55)" : "rgba(255,255,255,0.8)";
    cc.fillRect(Math.round(cx), Math.round(cy), Math.round(len), 2);
    cc.fillRect(Math.round(cx + 4), Math.round(cy - 2), Math.round(len * 0.5), 2);
    cc.fillRect(Math.round(cx + len * 0.3), Math.round(cy + 2), Math.round(len * 0.6), 1);
  }

  // distant hills and the town, two depths
  const far = canvas(TW, horizon);
  const fc = far.getContext("2d");
  for (const [col, base, amp, f] of [[pal.far, horizon - 6, 10, 0.018], [pal.far2, horizon - 2, 6, 0.031]]) {
    fc.fillStyle = col;
    for (let x = 0; x < TW; x++) {
      const yy = base - amp * (0.6 + 0.4 * Math.sin(x * f * 2 * Math.PI / (TW * f) * Math.round(TW * f / 6.28) + 1) * Math.sin(x * f * 0.7 + 2));
      fc.fillRect(x, Math.round(yy), 1, horizon - Math.round(yy));
    }
  }
  // town: blocks with lit windows
  for (let x = 0; x < TW;) {
    const w = 6 + Math.floor(r() * 14), h = 3 + Math.floor(r() * 9);
    fc.fillStyle = r() < 0.5 ? "#3d3550" : "#4a4060";
    if (pal === PALETTES.day) fc.fillStyle = r() < 0.5 ? "#8a98a8" : "#9eacba";
    fc.fillRect(x, horizon - h, w, h);
    fc.fillStyle = pal.light;
    for (let k = 0; k < w * h / 14; k++) fc.fillRect(x + 1 + Math.floor(r() * (w - 2)), horizon - h + 1 + Math.floor(r() * (h - 2)), 1, 1);
    x += w + Math.floor(r() * 10);
  }

  // infield: tree line, ponds, the big screen, the grass beyond the inner rail
  const railY = Math.round(H * 0.36);
  const mid = canvas(TW, railY - horizon + 14);
  const mc = mid.getContext("2d");
  const mh = mid.height;
  mc.fillStyle = pal.turfDark; mc.fillRect(0, 10, TW, mh);
  // big screen (turf vision)
  if (opts.screen !== false) {
    const bx = 300, bw = 64, bh = 20, by = 0;
    mc.fillStyle = "#1b1b22"; mc.fillRect(bx - 2, by, bw + 4, bh + 4);
    mc.fillStyle = "#24304a"; mc.fillRect(bx, by + 2, bw, bh);
    mc.fillStyle = "#3a4a6e"; for (let y = by + 2; y < by + 2 + bh; y += 2) mc.fillRect(bx, y, bw, 1);
    mc.fillStyle = "#555"; mc.fillRect(bx + 10, by + bh + 4, 3, 8); mc.fillRect(bx + bw - 13, by + bh + 4, 3, 8);
  }
  // trees
  for (let x = -10; x < TW + 10;) {
    const R = 4 + Math.floor(r() * 5), cx = x + R, cy = 9 - Math.floor(r() * 4);
    if (!(cx > 290 && cx < 372)) {
      for (let y = -R; y <= R; y++) {
        const hw = Math.round(Math.sqrt(R * R - y * y) * 1.15);
        mc.fillStyle = y < -R / 3 ? pal.treeHi : y < R / 3 ? pal.tree2 : pal.tree;
        mc.fillRect(((cx - hw) % TW + TW) % TW, cy + y, 2 * hw + 1, 1);
      }
    }
    x += R + 2 + Math.floor(r() * 6);
  }
  // pond glints
  mc.fillStyle = "#6f9ac0";
  for (let k = 0; k < 3; k++) { const px = Math.floor(r() * TW); mc.fillRect(px, mh - 6, 30 + Math.floor(r() * 30), 2); }
  mc.fillStyle = pal.turf[1];
  mc.fillRect(0, mh - 3, TW, 3);

  // crowd in the foreground: rows of heads, some flags and towels
  const crowdH = Math.round(H * 0.11);
  const crowd = canvas(TW, crowdH);
  const kc = crowd.getContext("2d");
  kc.fillStyle = pal.crowd[0]; kc.fillRect(0, 0, TW, crowdH);
  for (let row = 0; row < 4; row++) {
    for (let x = (row & 1) * 2; x < TW; x += 4) {
      kc.fillStyle = pal.crowd[(row + (x >> 2)) % pal.crowd.length];
      const yy = 1 + row * (crowdH / 4);
      kc.fillRect(x, Math.round(yy), 3, 3);
      kc.fillStyle = ["#d04040", "#e0c040", "#4070d0", "#f0f0f0", "#40a060"][Math.floor(r() * 5)];
      if (r() < 0.12) kc.fillRect(x, Math.round(yy) + 3, 3, 2);
    }
  }
  // the far side of the course, for the back straight and the bends: a
  // hedge, the outer fence, houses and pylons beyond
  const back = canvas(TW, mh);
  const bc = back.getContext("2d");
  bc.fillStyle = pal.turfDark; bc.fillRect(0, 10, TW, mh);
  for (let x = 0; x < TW;) {
    const w = 10 + Math.floor(r() * 16), h = 6 + Math.floor(r() * 8);
    bc.fillStyle = pal === PALETTES.day ? (r() < 0.5 ? "#c9b8a0" : "#b4a690") : (r() < 0.5 ? "#4a3a52" : "#5a4658");
    bc.fillRect(x, 12 - h, w, h);
    bc.fillStyle = pal === PALETTES.day ? "#8a5a48" : "#3a2a3a";
    for (let k = 0; k < w; k++) bc.fillRect(x + k, 12 - h - Math.round(Math.min(k, w - k) * 0.4), 1, Math.round(Math.min(k, w - k) * 0.4) + 1);
    bc.fillStyle = pal.light;
    if (r() < 0.6) bc.fillRect(x + 3, 12 - h + 3, 2, 2);
    x += w + 3 + Math.floor(r() * 12);
  }
  for (let x = 40; x < TW; x += 170) {             // pylons
    bc.fillStyle = "#555a66"; bc.fillRect(x, -0, 1, 14); bc.fillRect(x - 3, 2, 7, 1); bc.fillRect(x - 2, 5, 5, 1);
  }
  for (let x = 0; x < TW; x++) {                    // hedge
    bc.fillStyle = (x * 7 + (x >> 3)) % 5 ? pal.tree2 : pal.tree;
    bc.fillRect(x, 11 - ((x * 13) % 3), 1, 6);
  }
  bc.fillStyle = pal.turf[1]; bc.fillRect(0, mh - 3, TW, 3);
  return { sky, clouds, far, mid, back, crowd, horizon, railY, TW };
}

export { canvas };
