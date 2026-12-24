// The look of the horses: coats, JRA frame colours, the 3x5 digits, and a
// stable coat and silks for each horse name. The horse itself is horse3d.js.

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

// 3x5 digits for saddle cloths and the scoreboard
export const DIGITS = ["111101101101111", "010110010010111", "111001111100111", "111001111001111", "101101111001001",
  "111100111001111", "111100111101111", "111001010010010", "111101111101111", "111101111001111"];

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
