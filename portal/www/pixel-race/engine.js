// Race engine for the race theater.
//
// Runs one race at a time, horse by horse, in fixed time steps. The same
// code drives the browser animation, the in-browser "run it 1000 times"
// tally, and the validation tools. Win rates are whatever comes out of the
// races: nothing is fitted to a win model or to the odds.
//
// Each horse has:
//   ability   m/s added to its top speed (from its rating: tools/ability.mjs)
//   style     where it likes to sit, 0 = leads ... 1 = last
//   move      tendency to make ground before the straight (まくり), -1..1
//   kick      finishing speed, seconds of last-600m edge over its fields
//   stamina   long-distance aptitude, -1..1
//   going     aptitude for soft ground, -1..1
//   form_sd   how much its form swings from race to race (1 = average)
//
// Mechanics: a pace profile taken from past lap times on the same course
// and distance, horses holding their preferred position, an energy budget
// drained by speed and hills, saving energy tucked in behind others, losing
// ground wide on the bends, getting held up behind slower horses, and a
// final spurt whose start depends on style, move and stamina.
//
// Sideways, a rider picks a path every few seconds (choosePath) and the horse
// eases onto it and stays there: in toward the rail when there is room, out
// to get round a slower horse, otherwise straight on.

import { courseFor } from "./course.js";

export const DT = 0.25;

// Tunable constants, exported so the validation tools can try other values. Set so that running
// style, draw, closing speed and stamina matter as much as they did in 3000 real races
// (tools/tune.py, tools/effects.py).
export const P = {
  FORM_TURF: 0.215, FORM_DIRT: 0.36, PACE_SD: 0.012, LEAD_PACE: 0.0, LEAD_AT: 0.15,
  DRAFT: 0.85, SLOW_P: 0.04, SLOW_MAX: 0.9, CONSIST: 0.0, GATE_W: 0.9, TUCK: 1.8, WEAR: 0.35, WEAR_W: 5, KICK_GAIN: 0.22, STAM_E: 0.002, E_SD: 0.012, WANT_SD: 0.08,
  IN_EARLY: 0.3, IN_BEND: 0.2, IN_BACK: 0.06,   // how much a metre nearer the rail is worth (m/s): settling, on or near a bend, elsewhere
  TURN_OUT: 0.08,  // what a metre of sideways travel costs when choosing a path (m/s)
  STAY: 0.25, STAY_RUN: 0.1,   // how much better a new path must be to leave the present one (m/s); in the final run
  LAT_V: 1.1, LAT_A: 0.4,   // fastest sideways speed (m/s) and how quickly it builds (m/s2)
  WIDE: 0.6,       // share of the extra ground out wide on a bend that costs time (the outside runs on better turf and keeps its momentum)
  EASE_AT: 8, EASE: 0.06, EASE_MAX: 2.0,          // beaten horses are eased: metres behind the fifth, how much, at most
  BUDGET: 1.05,   // energy budget over the cost of running the par profile
  SPREAD: 2.15, SPURT_STYLE: 51, SPURT_MOVE: 20, SPURT_STAM: 3, MOVE_RUN: 25.5, MOVE_GAP: 0,
};

const LANE = 1.25;           // lateral spacing between two horses side by side (m)
const BODY = 1.0;            // the least sideways distance between two horses level with each other (m)
const CLEAR = 3.2;           // nose-to-nose distance needed to cross in front of or behind another horse (m)
const LENGTH = 2.6;          // nose-to-nose distance that counts as right behind (m)
const START_LOSS = 1.35;     // seconds the engine's standing start costs
// how much a horse's speed swings from one race to the next (m/s, times
// form_sd); set so the distance from winner to last matches past races
const FORM = () => ({ "芝": P.FORM_TURF, "ダ": P.FORM_DIRT });
const GOING = {              // overall speed, and how much going aptitude counts
  "芝": { "良": [1.0, 0.0], "稍重": [0.992, 0.4], "重": [0.982, 0.8], "不良": [0.958, 1.0] },
  "ダ": { "良": [1.0, 0.0], "稍重": [1.003, 0.4], "重": [1.006, 0.8], "不良": [1.008, 1.0] },
};
const PACE = { slow: 0.986, mid: 1.0, fast: 1.016 };

// Where the sections of the pace profile end, for a race of D metres.
export function sections(D) {
  const early = Math.min(1000, Math.max(D - 1000, 0.35 * D));
  return { early, pre: Math.max(early, D - 1000), last: D - 600 };
}

// Typical lap speeds when the database has none for this course: the
// leader's average speed in m/s for each section.
export function defaultPace(D, surface = "芝") {
  const v = 17.95 - 0.57 * D / 1000 - (surface === "ダ" ? 0.65 : 0);
  return { early: v, mid: v - 0.5, pre: v + 0.2, last600: v + 0.7 };
}

// Speed profile (m/s) the field runs to, before the race's pace factor.
// `pace` is the median leader speed per section from past races; the
// engine's own standing start is taken out of the early section.
export function makeProfile(pace, D) {
  const sec = sections(D);
  const early = sec.early / (sec.early / pace.early - START_LOSS);
  const mid = pace.mid * 1.004, pre = pace.pre * 1.004;
  return {
    cap: pace.last600 + 0.25,
    at(s) {
      if (s < sec.early) return early;
      if (s < sec.pre) return mid;
      if (s < sec.last) return (sec.pre < sec.last ? mid + (s - sec.pre) / (sec.last - sec.pre) * (pre - mid) : pre);
      return pre;
    },
  };
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rand) {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

const CACHE = new WeakMap();   // field -> its profile and energy budget

export function courseOf(field) {
  return courseFor(field.course || {});
}

// Energy an average horse spends running the par profile, plus the spurt;
// cached per course and profile.
export function parCost(course, prof) {
  const D = course.distance;
  let cost = 0;
  for (let s = 0; s < D; s += 5) {
    const v = D - s < 560 ? prof.cap : prof.at(s);
    cost += (v / 16) ** 3 * (1 + 35 * Math.max(course.grade(s), 0)) * 5 / v;
  }
  return cost;
}

// opts: seed, pace ("auto" | "slow" | "mid" | "fast"), going ("良" ...),
//       trace (record every step for animation), gates (array of post
//       positions, one per horse; default: the field's own, or a random draw)
export function runRace(field, opts = {}) {
  const course = opts.course || courseOf(field);
  const rand = mulberry32(opts.seed ?? 1);
  const horses = field.horses;
  const H = horses.length;
  const D = course.distance;
  const surface = course.surface || (field.course && field.course.surface === "ダ" ? "ダ" : "芝");
  const goingTable = GOING[surface] || GOING["芝"];
  const [goingSpeed, goingWeight] = goingTable[opts.going || field.going || "良"] || goingTable["良"];
  let cached = CACHE.get(field);
  if (!cached || cached.course !== course.name) {
    const prof = makeProfile(field.pace || defaultPace(D, surface), D);
    cached = { course: course.name, prof, budget: P.BUDGET * parCost(course, prof) };
    CACHE.set(field, cached);
  }
  const { prof, budget } = cached;
  const longish = Math.min(1, D / 3000);

  let gates = opts.gates;
  if (!gates) {
    if (horses.every(h => h.gate)) gates = horses.map(h => h.gate);
    else {
      gates = horses.map((_, i) => i + 1);
      for (let i = H - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [gates[i], gates[j]] = [gates[j], gates[i]];
      }
    }
  }

  // field.speed_scale is set by calibration so the median winning time
  // matches past races on the course
  const scale = field.speed_scale ?? 1;
  // pace of the day: random, and faster the more horses want to lead
  // (P.LEAD_PACE per front-runner above two)
  const nFront = horses.reduce((a, h) => a + ((h.style ?? 0.5) < P.LEAD_AT ? 1 : 0), 0);
  const paceDraw = 1 + P.PACE_SD * normal(rand) + P.LEAD_PACE * (nFront - 2);
  const pace = (opts.pace && opts.pace !== "auto" ? PACE[opts.pace] : paceDraw) * goingSpeed * scale;

  // per-horse, per-race draws
  const cap = new Float64Array(H), want = new Float64Array(H), spurtAt = new Float64Array(H),
    moveAt = new Float64Array(H), kickV = new Float64Array(H), e0 = new Float64Array(H);
  for (let i = 0; i < H; i++) {
    const h = horses[i];
    // stronger horses run closer to their best from race to race (P.CONSIST)
    const form = (FORM()[surface] ?? 0.22) * (h.form_sd ?? 1) * Math.exp(-P.CONSIST * (h.ability ?? 0)) * normal(rand);
    cap[i] = (prof.cap * scale + (h.ability ?? 0) + 0.12 * goingWeight * (h.going ?? 0) + form) * goingSpeed;
    want[i] = clamp((h.style ?? 0.5) + P.WANT_SD * normal(rand), 0, 1);
    const move = h.move ?? 0, stam = h.stamina ?? 0;
    moveAt[i] = Math.min(900, 0.45 * D) + P.MOVE_RUN * longish * move + 80 * normal(rand);
    spurtAt[i] = clamp(540 + longish * (P.SPURT_STYLE * want[i] + P.SPURT_MOVE * move + P.SPURT_STAM * stam) + 50 * normal(rand), 380, Math.min(850, 0.6 * D));
    kickV[i] = P.KICK_GAIN * clamp(h.kick ?? 0, -1.2, 1.5) * goingSpeed;
    e0[i] = budget * (1 + P.STAM_E * stam) * (1 + P.E_SD * normal(rand));
  }

  // a slow start: held in the gate for up to SLOW_MAX s (about 1-8 m lost)
  const delay = new Float64Array(H);
  for (let i = 0; i < H; i++) if (rand() < P.SLOW_P) delay[i] = 0.15 + rand() * P.SLOW_MAX;
  const s = new Float64Array(H), y = new Float64Array(H), v = new Float64Array(H),
    e = Float64Array.from(e0), tFin = new Float64Array(H).fill(Infinity), t600 = new Float64Array(H).fill(NaN);
  const done = new Uint8Array(H);
  // sideways: the path each horse is making for, its sideways speed, and when its rider next looks around
  const path = new Float64Array(H), vy = new Float64Array(H), look = new Float64Array(H);
  for (let i = 0; i < H; i++) { y[i] = (gates[i] - 1) * LANE * P.GATE_W; path[i] = y[i]; v[i] = 1.5; look[i] = 2.5 + 2.5 * rand(); }

  const tab = tables(course);
  const checks = course.cornerChecks();
  const corners = checks.map(() => new Int16Array(H));
  let nextCheck = 0;
  const splits = {};
  const marks = [1000, 2000, D - 600];
  let nextMark = 0;

  const trace = opts.trace ? { dt: DT, s: [], y: [], v: [], e: [], k: [] } : null;
  const kicking = new Uint8Array(H);
  const idx = Array.from({ length: H }, (_, i) => i);
  const rank = new Int16Array(H);
  let t = 0, finished = 0;

  let after = opts.trace ? 4 : 0;   // seconds of galloping out shown after the last horse finishes
  while ((finished < H || (after -= DT) > 0) && t < 420) {
    for (let a = 1; a < H; a++) {             // insertion sort: the order barely changes per step
      const x = idx[a], sx = s[x];
      let b = a - 1;
      while (b >= 0 && s[idx[b]] < sx) { idx[b + 1] = idx[b]; b--; }
      idx[b + 1] = x;
    }
    for (let r = 0; r < H; r++) rank[idx[r]] = r;
    const leadS = s[idx[0]];

    while (nextMark < marks.length && leadS >= marks[nextMark]) { splits[marks[nextMark]] = t; nextMark++; }
    while (nextCheck < checks.length && s[idx[H - 1]] >= checks[nextCheck].s) {
      // passing order once the whole field is past the corner's midpoint:
      // order by time is approximated by order of distance run now
      for (let r = 0; r < H; r++) corners[nextCheck][idx[r]] = r + 1;
      nextCheck++;
    }

    for (let r = 0; r < H; r++) {
      const i = idx[r];
      if (done[i]) {               // past the post: ease down, out of everyone's way
        v[i] = Math.max(4, v[i] - 1.2 * DT);
        s[i] += v[i] * DT;
        vy[i] *= 0.7; y[i] = Math.max(0, y[i] + vy[i] * DT);
        continue;
      }
      if (t < delay[i]) { v[i] = 0; continue; }
      const rem = D - s[i];
      const m = s[i] | 0, grade = tab.grade[m];
      const straight = tab.home[m] === 1 && rem < 600;

      // where it wants to be: a gap behind the leader set by its style,
      // closed up from moveAt by horses that like to make ground
      const cruise = pace * prof.at(s[i]);
      let target = cruise;
      const spurting = rem < spurtAt[i];
      kicking[i] = spurting ? 1 : 0;
      if (spurting) {
        target = cap[i] + kickV[i];
      } else {
        let gapWant = want[i] * P.SPREAD * (H - 1);
        const move = horses[i].move ?? 0;
        if (rem < moveAt[i]) {
          const f = clamp((moveAt[i] - rem) / Math.max(moveAt[i] - spurtAt[i], 1), 0, 1);
          gapWant *= 1 - f * clamp(0.8 + P.MOVE_GAP * move, 0.3, 0.95);
        }
        const push = s[i] < 700 ? 1.0 : rem < moveAt[i] ? 0.7 : 0.35;
        target += clamp((rem < moveAt[i] ? 0.12 : 0.07) * (leadS - s[i] - gapWant), s[i] < 700 ? -1.2 : -0.5, push);
      }
      // top speed; before the spurt a horse can still go a little above the
      // race's pace to take its position (early pace on dirt sprints is
      // faster than the closing speed)
      target = Math.min(target, spurting ? cap[i] + kickV[i] : Math.max(cap[i] + kickV[i], cruise + 0.8));
      target -= 22 * grade;

      // an empty tank caps the speed
      const ef = e[i] / e0[i];
      if (ef < 0.2) target = Math.min(target, cap[i] * (0.88 + 0.12 * Math.max(ef, 0) / 0.2));

      // traffic: nearest horse just ahead on the same path
      let block = -1, gapAhead = Infinity, drafting = false;
      for (let k = r - 1; k >= 0; k--) {
        const j = idx[k];
        const ds = s[j] - s[i];
        if (ds > 8) break;
        const dy = Math.abs(y[j] - y[i]);
        if (dy < BODY * 0.9 && ds < gapAhead) { gapAhead = ds; block = j; }
        if (dy < LANE * 1.5 && ds > 0.5 && ds < 6) drafting = true;
      }
      const free = target;                                   // the speed it would run with nobody in the way
      if (block >= 0 && gapAhead < 2 * LENGTH && v[block] < target) target = Math.min(target, v[block] + 0.6 * (gapAhead - LENGTH * 1.05));
      // well out of the first five in the straight: the jockey stops asking
      // (those still in the first five keep riding, however far the winner is)
      const fifth = s[idx[Math.min(4, H - 1)]];
      if (rem < 400 && fifth - s[i] > P.EASE_AT) target -= Math.min(P.EASE_MAX * longish, P.EASE * (fifth - s[i] - P.EASE_AT));

      // sideways: look around every few seconds, make for the chosen path, never through another horse
      const inside = roomIn(i, s, y, idx, r), out = roomOut(i, s, y, idx, r);
      let tuckEase = 0;
      if (t >= look[i]) {
        const inW = straight ? 0 : t < 25 ? P.IN_EARLY : tab.bend[Math.min(m + 120, tab.bend.length - 1)] || tab.bend[m] ? P.IN_BEND : P.IN_BACK;
        path[i] = choosePath(i, r, s, y, v, idx, path[i], free, inW, spurting, course.width - 2);
        look[i] = t + (spurting ? 1.2 : 2.2) + 1.3 * ((i * 7 + 3) % H) / H;
      }
      // stuck wide with someone on the inside: a horse that does not need the
      // lead eases a little to drop in behind (P.TUCK m/s)
      if (P.TUCK > 0 && !straight && t > 4 && y[i] > LANE * 1.2 && inside < 0.4 && want[i] > 0.2 && rem > 700) tuckEase = P.TUCK * Math.min(1, y[i] / (3 * LANE));
      let vWant = clamp(0.9 * (path[i] - y[i]), -P.LAT_V, P.LAT_V);
      vWant = out < 0 ? Math.min(0.8, -1.5 * out) : clamp(vWant, -Math.max(0, inside) * 1.2, out * 1.2);   // bumped: the outer horse gives way
      vy[i] += clamp(vWant - vy[i], -P.LAT_A * DT, P.LAT_A * DT);
      if (vy[i] < 0 && -vy[i] * DT > inside) vy[i] = -Math.max(0, inside) / DT;
      if (vy[i] > 0 && out >= 0 && vy[i] * DT > out) vy[i] = out / DT;
      y[i] = clamp(y[i] + vy[i] * DT, 0, course.width - 2);
      // the ground by the rail is the most used (P.WEAR m/s slower at the rail)
      if (P.WEAR) target -= P.WEAR * Math.exp(-y[i] / P.WEAR_W);

      const accel = t < 4 ? 6.0 : 0.9;
      const decel = block >= 0 && gapAhead < LENGTH * 1.05 ? 3 : 0.7;   // checked hard when running up on heels
      v[i] += clamp(target - tuckEase - v[i], -decel * DT, accel * DT);

      let cost = (v[i] / 16) ** 3 * (1 + 35 * Math.max(grade, 0)) * DT;
      if (drafting && !spurting) cost *= P.DRAFT;
      e[i] -= cost;

      let step = v[i] * DT;
      if (tab.bend[m]) step *= course.radius / (course.radius + P.WIDE * y[i]);
      const ns = s[i] + step;
      if (s[i] < D - 600 && ns >= D - 600) t600[i] = t + (D - 600 - s[i]) / step * DT;
      if (ns >= D) {
        tFin[i] = t + (D - s[i]) / step * DT;
        done[i] = 1; finished++;
      }
      s[i] = ns;
    }
    t += DT;
    if (trace) {
      trace.s.push(Float32Array.from(s)); trace.y.push(Float32Array.from(y));
      trace.v.push(Float32Array.from(v)); trace.k.push(Uint8Array.from(kicking));
      trace.e.push(Float32Array.from(e, (x, i) => Math.max(0, x / e0[i])));
    }
  }

  const order = Array.from({ length: H }, (_, i) => i).sort((a, b) => tFin[a] - tFin[b]);
  return {
    order, time: Array.from(tFin), last3f: Array.from(tFin, (x, i) => x - t600[i]),
    corners: corners.map(c => Array.from(c)), cornerNames: checks.map(c => c.corner),
    splits, gates, pace, goingSpeed, trace, course,
  };
}

// Per-metre lookups of the course, built once per course object.
function tables(course) {
  if (course._tables) return course._tables;
  const n = Math.ceil(course.distance) + 2;
  const t = { grade: new Float32Array(n), bend: new Uint8Array(n), home: new Uint8Array(n) };
  for (let m = 0; m < n; m++) {
    t.grade[m] = course.grade(m + 0.5);
    t.bend[m] = course.inBend(m + 0.5) ? 1 : 0;
    t.home[m] = course.inHomeStraight(m + 0.5) ? 1 : 0;
  }
  course._tables = t;
  return t;
}

// The path (metres from the rail) horse i makes for next. Each path within
// reach is weighed by what stands in it (how much a slower horse ahead would
// cost), how far from the rail it is, and the trouble of getting there.
function choosePath(i, r, s, y, v, idx, now, free, inW, spurting, width) {
  const H = idx.length, view = spurting ? 26 : 12;
  // how far it can go either way before crossing a horse alongside
  let lo = 0, hi = width;
  for (let d = -1; d < 2; d += 2) for (let k = r + d; k >= 0 && k < H; k += d) {
    const j = idx[k];
    if (Math.abs(s[j] - s[i]) >= CLEAR) break;
    if (y[j] < y[i]) lo = Math.max(lo, y[j] + BODY + 0.15); else hi = Math.min(hi, y[j] - BODY - 0.15);
  }
  const cost = (c) => {
    let block = 0;
    for (let k = r - 1; k >= 0; k--) {
      const j = idx[k], ds = s[j] - s[i];
      if (ds > view) break;
      if (Math.abs(y[j] - c) < BODY * 0.95) block = Math.max(block, (free - v[j]) * (1 - ds / view));
    }
    return block + inW * c + P.WEAR * Math.exp(-c / P.WEAR_W) + P.TURN_OUT * Math.abs(c - y[i]);
  };
  now = Math.min(Math.max(now, Math.min(lo, y[i])), Math.max(hi, y[i]));
  let best = now, bc = cost(now) - (spurting ? P.STAY_RUN : P.STAY);
  for (let q = -4; q <= 4; q++) {
    const c = q ? y[i] + q * 0.65 * (Math.abs(q) > 2 ? 1.5 : 1) : lo;
    if (c < lo - 1e-9 || c > hi || c < 0) continue;
    const x = cost(c);
    if (x < bc) { bc = x; best = c; }
  }
  return best;
}

// Free ground inside horse i: how far it can move toward the rail (m) before
// touching a horse alongside. Negative room outside means someone on its
// inside is already too close and it has to give way.
function roomIn(i, s, y, idx, r) {
  let room = y[i];
  for (let d = -1; d < 2; d += 2) for (let k = r + d; k >= 0 && k < idx.length; k += d) {
    const j = idx[k];
    if (Math.abs(s[j] - s[i]) >= LENGTH) break;
    if (y[j] < y[i] || (y[j] === y[i] && j < i)) room = Math.min(room, y[i] - y[j] - BODY);
  }
  return room;
}
function roomOut(i, s, y, idx, r) {
  let room = 9;
  for (let d = -1; d < 2; d += 2) for (let k = r + d; k >= 0 && k < idx.length; k += d) {
    const j = idx[k];
    if (Math.abs(s[j] - s[i]) >= LENGTH) break;
    if (y[j] < y[i] || (y[j] === y[i] && j < i)) { if (y[i] - y[j] < BODY * 0.95) return y[i] - y[j] - BODY; }
    else room = Math.min(room, y[j] - y[i] - BODY);
  }
  return Math.max(0, room);
}

// Run the race n times and tally win, top-3 and average position.
// onProgress(done, n) is called every `chunk` races when given; the work is
// split with setTimeout in the browser so the page stays responsive.
export function tally(field, n, opts = {}) {
  const H = field.horses.length;
  const win = new Float64Array(H), place = new Float64Array(H), rankSum = new Float64Array(H),
    c4 = new Float64Array(H), c1 = new Float64Array(H), l3 = new Float64Array(H), behind = new Float64Array(H);
  const winTimes = [];
  const seed0 = opts.seed ?? 1000;
  const course = courseOf(field);
  for (let k = 0; k < n; k++) {
    const res = runRace(field, { ...opts, course, seed: seed0 + k * 7919, trace: false });
    const t0 = res.time[res.order[0]];
    winTimes.push(t0);
    res.order.forEach((h, pos) => {
      if (pos === 0) win[h]++;
      if (pos < 3) place[h]++;
      rankSum[h] += pos + 1;
      l3[h] += res.last3f[h];
      behind[h] += res.time[h] - t0;
    });
    const nc = res.corners.length;
    for (let h = 0; h < H; h++) { c1[h] += res.corners[0][h]; c4[h] += res.corners[nc - 1][h]; }
  }
  const avg = a => Array.from(a, x => x / n);
  return {
    n, win: avg(win), place: avg(place), meanRank: avg(rankSum), firstCorner: avg(c1), lastCorner: avg(c4),
    last3f: avg(l3), behind: avg(behind), winTimes,
  };
}

export const TALLY_KEYS = ["win", "place", "meanRank", "firstCorner", "lastCorner", "last3f", "behind"];

// Combine tallies of separate batches of races into one.
export function mergeTallies(parts) {
  const n = parts.reduce((a, p) => a + p.n, 0), H = parts[0].win.length;
  const out = { n, winTimes: parts.flatMap(p => p.winTimes).sort((a, b) => a - b) };
  for (const key of TALLY_KEYS) out[key] = Array.from({ length: H }, (_, h) => parts.reduce((a, p) => a + p[key][h] * p.n, 0) / n);
  return out;
}

// Same as tally but yields to the browser between chunks.
export async function tallyAsync(field, n, opts = {}, onProgress) {
  const chunk = 50, parts = [];
  for (let k = 0; k < n; k += chunk) {
    const m = Math.min(chunk, n - k);
    parts.push(tally(field, m, { ...opts, seed: (opts.seed ?? 1000) + k * 7919 }));
    onProgress?.(k + m, n);
    await new Promise(r => setTimeout(r, 0));
  }
  return mergeTallies(parts);
}
