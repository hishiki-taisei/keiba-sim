// <pixel-race>: a side-on, TV-style pixel-art race view.
//
//   <script type="module" src="pixel-race.js"></script>
//   <pixel-race src="data/arima2026.json"></pixel-race>
//
// The field JSON is the race theater's format (theater/tools/build_field.py
// + calibrate.mjs): each horse's features and calibrated ability. Or set
// element.field = {...}. The race itself comes from engine.js, so what is
// shown is exactly what the 1000-race tally counts.

import { runRace, courseOf, DT } from "./engine.js";
import { drawFrame, lookFor, FRAME_COLORS, SW, SH, FRAMES, GROUND, DIGITS } from "./sprites.js";
import { buildScene, PALETTES, canvas } from "./scene.js";

const PXM = 14;         // pixels per metre along the course (a horse is about 2.5 m)
const STRIDE = 6.8;     // metres per gallop stride
const PRE_ROLL = 2.2;   // seconds in the gate before the start
const EXAG = 4;         // hill height exaggeration (px per metre of rise)

const STYLE = `
:host{display:block;--ink:#f3efe6;--paper:#15131c;--panel:#201d2a;--line:#3a3548;--accent:#ffcc4d;--muted:#a9a3b8;
  font-family:system-ui,-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif;color:var(--ink)}
*{box-sizing:border-box}
.wrap{background:var(--paper);border-radius:14px;overflow:hidden;border:2px solid var(--line)}
.top{display:flex;align-items:baseline;gap:8px;padding:10px 12px 6px;flex-wrap:wrap}
.top h2{margin:0;font-size:17px;letter-spacing:.02em}
.top .sub{font-size:12px;color:var(--muted)}
.stage{position:relative;line-height:0;background:#000;touch-action:manipulation}
canvas{display:block;image-rendering:pixelated;image-rendering:crisp-edges;width:100%}
.hud{position:absolute;inset:0;pointer-events:none;font-variant-numeric:tabular-nums;line-height:1.2}
.chip{position:absolute;background:rgba(10,8,16,.78);border:2px solid #000;box-shadow:inset 0 0 0 1px rgba(255,255,255,.18);
  padding:3px 7px;font-weight:700;font-size:13px;border-radius:3px}
.chip.rem{left:6px;top:6px}.chip.lead{left:6px;top:38px;font-size:12px;max-width:62%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.chip.lead:empty{display:none}.chip.gauge{left:6px;top:66px;width:96px;height:12px;padding:2px}.chip.gauge i{display:block;height:100%;background:linear-gradient(90deg,#ff6a4d,#ffcc4d 40%,#7ee07a);border-radius:1px}.chip.gauge::after{content:'余力';white-space:nowrap;position:absolute;left:100px;top:-2px;font-size:10px;color:#fff;text-shadow:0 0 2px #000}.chip[hidden]{display:none}.chip.clock{right:6px;top:6px}
.chip small{font-size:10px;color:var(--muted);font-weight:600;margin-right:3px}
.flash{position:absolute;inset:0;background:#fff;opacity:0;transition:opacity .25s}
.call{min-height:44px;padding:8px 12px;font-size:15px;font-weight:700;background:#0c0b11;border-top:2px solid var(--line);
  display:flex;align-items:center;gap:8px}
.call .mic{flex:none;font-size:10px;background:var(--accent);color:#000;padding:2px 5px;border-radius:3px}
.ctrl{display:flex;gap:6px;padding:8px 10px;flex-wrap:wrap;background:var(--panel)}
button,select{font:inherit;font-size:14px;font-weight:700;color:var(--ink);background:#2e2a3c;border:2px solid #000;border-radius:6px;
  padding:8px 11px;box-shadow:inset 0 -3px 0 rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.12);min-height:40px}
button.main{background:var(--accent);color:#1a1300}
button[aria-pressed=true]{background:#4b4466}
button:active{transform:translateY(1px)}
.ctrl .grow{flex:1}
.sec{padding:10px 12px;border-top:2px solid var(--line)}
.sec h3{margin:0 0 6px;font-size:14px}
.note{font-size:12px;color:var(--muted);line-height:1.5}
table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
td,th{padding:5px 4px;border-bottom:1px solid var(--line);text-align:left;white-space:nowrap}
th{font-size:11px;color:var(--muted);font-weight:600}
td.r,th.r{text-align:right}
.num{display:inline-block;min-width:22px;text-align:center;border-radius:3px;font-weight:800;padding:1px 3px;border:1px solid #000}
tr.sel{background:rgba(255,204,77,.14)}
tr[data-i]{cursor:pointer}
.nm{max-width:9.5em;overflow:hidden;text-overflow:ellipsis;display:inline-block;vertical-align:bottom}
.bar{height:6px;background:#3a3548;border-radius:3px;overflow:hidden;min-width:50px}
.bar i{display:block;height:100%;background:var(--accent)}
.combo{white-space:normal;line-height:1.5}
@media (max-width:420px){.wide{display:none}}
.res{display:none}.res.on{display:block}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
@media (max-width:520px){.grid2{grid-template-columns:1fr}}
.prog{height:4px;background:#2e2a3c}.prog i{display:block;height:100%;width:0;background:var(--accent);transition:width .2s}
`;

const fmtTime = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
const frameOf = (h, H) => h.frame || frameFromGate(h.gate, H);
// JRA frame numbers from post position and field size
export function frameFromGate(g, H) {
  if (!g) return 1;
  if (H <= 8) return g;
  const doubles = H - 8;                    // frames 8, 7, ... get two horses
  const singles = 8 - doubles;
  return g <= singles ? g : singles + Math.ceil((g - singles) / 2);
}

class PixelRace extends HTMLElement {
  static get observedAttributes() { return ["src"]; }
  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });
    this.speed = 2; this.follow = -1; this.playing = false; this.paceSel = "auto"; this.goingSel = null;
    this.seed = (Date.now() % 100000) | 0;
  }
  attributeChangedCallback(n, o, v) { if (n === "src" && v) fetch(v).then(r => r.json()).then(f => { this.field = f; }); }
  set field(f) { this._field = f; this.setup(); }
  get field() { return this._field; }
  disconnectedCallback() { cancelAnimationFrame(this.raf); this.ro?.disconnect(); }

  setup() {
    const f = this._field, H = f.horses.length;
    this.course = courseOf(f);
    this.runDir = this.course.direction === "左" ? 1 : -1;      // screen direction of running
    this.fixedGates = f.horses.every(h => h.gate);
    f.horses.forEach(h => { h._num = h.gate; h._frame = frameOf(h, H); h._look = { ...lookFor(h.name, h.coat), ...(h.silks ? { silks: h.silks } : {}) }; });
    this.root.innerHTML = `<style>${STYLE}</style>
    <div class="wrap">
      <div class="top"><h2></h2><span class="sub"></span></div>
      <div class="stage"><canvas></canvas><div class="hud">
        <div class="chip rem"><small>残り</small><span class="remv">—</span></div>
        <div class="chip clock"><span class="clk">0:00.0</span></div>
        <div class="chip lead"></div><div class="chip gauge" hidden><i></i></div><div class="flash"></div></div></div>
      <div class="call"><span class="mic">実況</span><span class="callv">スタートを待っています</span></div>
      <div class="ctrl">
        <button class="main play">▶ スタート</button>
        <button class="again">もう一回</button>
        <button class="spd">×2</button>
        <button class="skip">直線へ</button>
        <button class="replay" hidden>直線をもう一度</button>
        <span class="grow"></span>
        <select class="pace" aria-label="ペース"><option value="auto">ペース おまかせ</option><option value="slow">スロー</option><option value="mid">平均</option><option value="fast">ハイ</option></select>
        <select class="going" aria-label="馬場"><option>良</option><option>稍重</option><option>重</option><option>不良</option></select>
        <button class="snd" aria-pressed="false">🔈</button>
      </div>
      <div class="sec res"><h3>このレースの結果</h3><table class="restab"></table></div>
      <div class="sec"><h3>出走馬　<span class="note">行か画面の馬をタップするとカメラがその馬を追います</span></h3><table class="card"></table></div>
      <div class="sec"><h3>まとめて走らせる</h3>
        <div class="ctrl" style="padding:0 0 8px;background:none"><button class="tal">1000回走らせる</button><span class="note tnote" style="align-self:center"></span></div>
        <div class="prog"><i></i></div><div class="tout"></div></div>
    </div>`;
    const $ = (s) => this.root.querySelector(s);
    this.$ = $;
    $("h2").textContent = f.title || "レース";
    const c = this.course;
    $(".going").value = this.goingSel || f.going || "良";
    $(".sub").textContent = `${f.course?.venue || ""} ${c.surface === "ダ" ? "ダート" : "芝"}${c.distance}m・${c.direction === "左" ? "左回り" : c.direction === "直線" ? "直線" : "右回り"}・${H}頭`;
    $(".play").onclick = () => this.togglePlay();
    $(".again").onclick = () => { this.seed = (this.seed * 7 + 13) % 1e6; this.newRace(true); };
    $(".spd").onclick = () => { this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 4 : 1; $(".spd").textContent = "×" + this.speed; };
    $(".skip").onclick = () => this.skipToStraight();
    $(".replay").onclick = () => { this.events.forEach(e => { e.done = e.t < this.tNow - 99; }); this.freezeUntil = 0; this.skipToStraight(); };
    $(".pace").onchange = (e) => { this.paceSel = e.target.value; this.newRace(false); };
    $(".going").onchange = (e) => { this.goingSel = e.target.value; this.newRace(false); };
    $(".snd").onclick = () => { this.sound = !this.sound; $(".snd").setAttribute("aria-pressed", this.sound); $(".snd").textContent = this.sound ? "🔊" : "🔈"; if (this.sound) this.audio(); };
    $(".tal").onclick = () => this.runTally();
    this.canvas = $("canvas");
    this.ctx = this.canvas.getContext("2d");
    // tap a horse on screen to follow it; tap empty turf to go back to the leaders
    this.canvas.addEventListener("click", (ev) => {
      const r = this.canvas.getBoundingClientRect();
      const x = (ev.clientX - r.left) * this.W / r.width, y = (ev.clientY - r.top) * this.H / r.height;
      let best = -1, bd = 1e9;
      for (const [i, sx, sy] of this.onScreen || []) {
        const d = Math.hypot(sx - x, sy - y);
        if (d < bd) { bd = d; best = i; }
      }
      this.follow = bd < SW * 0.7 && best !== this.follow ? best : -1;
      this.renderCard();
      this.say(this.follow >= 0 ? `カメラは${this._field.horses[this.follow].name}を追います` : "カメラは先頭集団を追います");
    });
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe($(".stage"));
    this.renderCard();
    this.newRace(false);
  }

  resize() {
    const css = this.$(".stage").clientWidth || 360, dpr = window.devicePixelRatio || 1;
    const k = Math.max(1, Math.round(css * dpr / 300));
    const W = Math.max(220, Math.round(css * dpr / k));
    const H = Math.round(W * (css < 600 ? 0.72 : 0.56));
    if (W === this.W && H === this.H) return;
    this.W = W; this.H = H;
    this.canvas.width = W; this.canvas.height = H;
    this.ctx.imageSmoothingEnabled = false;
    const late = /12-2|12-1/.test(this._field.date || "") || (this._field.title || "").includes("有馬");
    this.pal = this.rain ? PALETTES.rain : this._field.palette ? PALETTES[this._field.palette] : late ? PALETTES.dusk : PALETTES.day;
    this.scene = buildScene(W, H, this.pal, { seed: 11 });
    this.trackTop = this.scene.railY + 4;
    this.trackBot = H - Math.round(H * 0.11) - 16;
    this.LANE_PX = (this.trackBot - this.trackTop - 8) / 9;   // about 9 m of track width on screen
    this.draw(this.tNow ?? -PRE_ROLL);
  }

  // sprites for every horse: FRAMES frames, plain and riding hard, facing the running direction
  makeSprites() {
    const f = this._field;
    this.sprites = f.horses.map((h) => {
      const fc = FRAME_COLORS[h._frame] || FRAME_COLORS[1];
      const mk = (whip) => Array.from({ length: FRAMES }, (_, k) => {
        const px = drawFrame({ ...h._look, cap: fc, number: h._num || "", phase: k / FRAMES, whip, mirror: this.runDir < 0 });
        const c = canvas(SW, SH), cx = c.getContext("2d");
        const img = cx.createImageData(SW, SH); img.data.set(px); cx.putImageData(img, 0, 0);
        return c;
      });
      return { run: mk(false), whip: mk(true) };
    });
  }

  newRace(autoplay) {
    const f = this._field;
    const opts = { seed: this.seed, trace: true, pace: this.paceSel, going: this.goingSel || f.going };
    this.race = runRace(f, opts);
    const wet = ['重', '不良'].includes(opts.going); if (wet !== this.rain) { this.rain = wet; if (this.W) { this.W = 0; this.resize(); } }
    if (!this.fixedGates) {
      // no draw yet: each race draws its own post positions
      f.horses.forEach((h, i) => { h._num = this.race.gates[i]; h._frame = frameFromGate(h._num, f.horses.length); });
      this.sprites = null; this.renderCard();
    }
    if (!this.sprites) this.makeSprites();
    this.tNow = -PRE_ROLL; this.phase = new Float64Array(f.horses.length).map(() => Math.random());
    this.camS = 0; this.calls = []; this.lastCall = -99; this.events = this.makeEvents(); this.flashDone = false;
    this.particles = []; this.photo = false; this.freezeUntil = 0;
    this.$(".res").classList.remove("on"); this.$(".replay").hidden = true;
    this.say("各馬ゲートに収まりました");
    this.playing = autoplay;
    this.$(".play").textContent = autoplay ? "❚❚ 一時停止" : "▶ スタート";
    if (!this.W) this.resize();
    cancelAnimationFrame(this.raf);
    this.last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
      if (this.playing) this.step(dt * this.speed * this.slowmo());
      // hoofbeats while the race is on
      if (this.sound && this.ac && this.playing && this.tNow > 0 && this.tNow < this.race.time[this.race.order[0]] + 2) {
        this._hoof = (this._hoof || 0) + dt;
        if (this._hoof > 0.09) { this._hoof = 0; this.noise(this.ac.currentTime, 0.05, 0.05 + 0.04 * Math.random(), 140 + 60 * Math.random()); }
      }
      this.draw(this.tNow);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  togglePlay() {
    if (this.finishedShown && this.tNow > this.endT - 0.1) { this.seed = (this.seed * 7 + 13) % 1e6; this.newRace(true); return; }
    this.playing = !this.playing;
    this.$(".play").textContent = this.playing ? "❚❚ 一時停止" : "▶ 再開";
    if (this.playing && this.tNow <= -PRE_ROLL + 0.01) this.fanfare();
  }

  skipToStraight() {
    const tr = this.race.trace, D = this.course.distance;
    for (let k = 0; k < tr.s.length; k++) {
      const lead = Math.max(...tr.s[k]);
      if (D - lead < 420) {
        this.tNow = k * DT; this.events = this.events.filter(e => e.t > this.tNow - 0.5);
        this.camS = this.targetCam(this.tNow);
        this.playing = true; this.$(".play").textContent = "❚❚ 一時停止"; return;
      }
    }
  }

  get endT() { return this.race.trace.s.length * DT; }

  // the last few seconds before the winner hits the line run at normal speed
  // (or slower for a close finish), like a broadcast slow-motion
  slowmo() {
    const r = this.race, tw = r.time[r.order[0]], close = r.time[r.order[1]] - tw < 0.12;
    if (this.tNow > tw - (close ? 2.5 : 1.5) && this.tNow < tw + 0.3) return (close ? 0.45 : 1) / this.speed;
    if (this.freezeUntil && performance.now() < this.freezeUntil) return 0;
    return 1;
  }

  step(dt) {
    const prev = this.tNow;
    this.tNow = Math.min(this.endT - DT, this.tNow + dt);
    for (const e of this.events) if (!e.done && e.t <= this.tNow && e.t > prev - 1) { e.done = true; e.fn(); }
    if (this.tNow >= this.endT - DT - 1e-6) {
      this.playing = false;
      this.$(".play").textContent = "▶ もう一回";
      this.finishedShown = true;
      this.$(".replay").hidden = false;
    }
  }

  // positions at time t, interpolated between engine steps
  stateAt(t) {
    const tr = this.race.trace, H = this._field.horses.length;
    if (t <= 0) return { s: new Float64Array(H), y: Float64Array.from(this.race.gates, g => (g - 1) * 1.25 * 0.9), v: new Float64Array(H), k: new Uint8Array(H), e: new Float64Array(H).fill(1) };
    const x = t / DT, k0 = Math.min(tr.s.length - 1, Math.floor(x)), k1 = Math.min(tr.s.length - 1, k0 + 1), f = x - k0;
    const L = (a) => Float64Array.from(a[k0], (v, i) => v + (a[k1][i] - v) * f);
    return { s: L(tr.s), y: L(tr.y), v: L(tr.v), k: tr.k[k0], e: L(tr.e) };
  }

  targetCam(t) {
    const st = this.stateAt(t), H = st.s.length;
    const order = Array.from({ length: H }, (_, i) => i).sort((a, b) => st.s[b] - st.s[a]);
    const viewM = this.W / PXM, D = this.course.distance;
    if (this.follow >= 0) return st.s[this.follow] + viewM * 0.08;
    const lead = st.s[order[0]];
    if (t <= 0.5) return viewM * 0.25;
    if (D - lead < 450) {
      // the straight: the leader about three quarters of the way to the front
      // edge, the next two in view; after the line, follow the winner out
      const top = (st.s[order[0]] + st.s[order[1]] + st.s[order[2]]) / 3;
      return Math.max(top, lead - viewM * 0.27);
    }
    const mid = st.s[order[Math.min(H - 1, 5)]];
    return Math.max(lead - viewM * 0.3, (lead + mid) / 2);
  }

  // screen rows below the inside rail for y metres off it: the inner few metres, where most of
  // the running is, get the most room; the outside of a full gate still fits
  latY(y) { return (this.trackBot - this.trackTop - 6) * (1 - Math.exp(-y / 4.5)) / (1 - Math.exp(-18 / 4.5)); }
  // ground offset in pixels at distance s: the hills, and in a bend the
  // track curving away from the camera at both sides of the screen
  gOff(s, groundAt) {
    const u = (this.sx(s) - this.W / 2) / (this.W / 2);
    return this.groundY(s) - groundAt * 0.6 - (this.bendAmt || 0) * 9 * u * u;
  }
  sx(s) { return Math.round(this.W / 2 + this.runDir * (s - this.camS) * PXM); }
  groundY(s) { return -EXAG * this.course.elevation(Math.max(0, Math.min(this.course.distance + 300, s))); }

  draw(t) {
    if (!this.W || !this.race || !this.sprites || !this.phase || this.phase.length !== this._field.horses.length) return;
    const ctx = this.ctx, W = this.W, H = this.H, f = this._field, sc = this.scene, pal = this.pal;
    const st = this.stateAt(t);
    const N = f.horses.length, D = this.course.distance;
    // camera
    const tgt = this.targetCam(t);
    const dtc = Math.max(0, (t - (this._lastT ?? t)));
    this._lastT = t;
    this.camS += (tgt - this.camS) * (dtc > 0 ? 1 - Math.exp(-dtc * 2.5) : 0);
    if (t <= -PRE_ROLL + 0.01 || Math.abs(tgt - this.camS) > 200) this.camS = tgt;
    const cam = this.camS;
    const scroll = (layer, par, y) => {
      const off = (((this.runDir * -cam * PXM * par) % sc.TW) + sc.TW) % sc.TW;
      for (let x = -off; x < W; x += sc.TW) ctx.drawImage(layer, Math.round(x), y);
    };
    const groundAt = this.groundY(cam);
    const inBend = this.course.inBend(Math.min(D - 1, Math.max(0, cam))) ? 1 : 0;
    this.bendAmt = (this.bendAmt ?? 0) + (inBend - (this.bendAmt ?? 0)) * Math.min(1, dtc * 1.5);
    // sky and scenery
    ctx.drawImage(sc.sky, 0, 0);
    scroll(sc.clouds, 0.02, 0);
    scroll(sc.far, 0.06, 0);
    // the stand-side straight shows the infield; elsewhere the far side
    const homeView = this.course.inHomeStraight(Math.min(D - 1, Math.max(0, cam))) || (cam < 60 && this.course.inHomeStraight(60));
    if (homeView !== this._homeView) { this._homeView = homeView; this._wipe = t; }
    scroll(homeView ? sc.mid : sc.back, 0.35, sc.horizon - 10);
    // inside rail band and turf, following the ground's rise
    const top = this.trackTop, bot = this.trackBot;
    for (let x = 0; x < W; x++) {
      const s = cam + this.runDir * (x - W / 2) / PXM;
      const g = Math.round(this.gOff(s, groundAt));
      const stripe = Math.floor(((s % 12) + 12) % 12 / 6);
      ctx.fillStyle = pal.turf[stripe];
      ctx.fillRect(x, top - 4 + g, 1, bot - top + 14 - g);
      ctx.fillStyle = pal.turfDark;
      ctx.fillRect(x, top - 4 + g, 1, 2);
    }
    // finish line
    if (Math.abs(D - cam) * PXM < W) {
      const x = this.sx(D), g = Math.round(this.gOff(D, groundAt));
      ctx.fillStyle = "#ffffff"; ctx.fillRect(x, top + g - 2, 1, bot - top + 12);
    }
    // inside rail and its posts, furlong poles
    this.drawRail(top - 7, cam, groundAt, true);
    // goal post on the inside
    if (Math.abs(D - cam) * PXM < W + 30) this.drawGoal(D, top - 7, groundAt);

    // horses, far (inside) first
    const ord = Array.from({ length: N }, (_, i) => i).sort((a, b) => st.y[a] - st.y[b]);
    const dtA = Math.max(0, t - (this._animT ?? t)); this._animT = t;
    const shadows = []; this.onScreen = [];
    for (const i of ord) {
      const s = st.s[i], x = this.sx(s);
      if (x < -SW || x > W + SW) continue;
      const gy = Math.round(top + 3 + this.latY(st.y[i]) + this.gOff(s, groundAt));
      shadows.push([x, gy]);
    }
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    for (const [x, gy] of shadows) { ctx.fillRect(x - 12, gy + 1, 24, 2); ctx.fillRect(x - 9, gy + 3, 18, 1); }
    for (const i of ord) {
      const s = st.s[i], x = this.sx(s);
      if (x < -SW || x > W + SW) continue;
      const v = st.v[i];
      this.phase[i] = (this.phase[i] + v * dtA / STRIDE) % 1;
      const fr = t <= 0 ? 0 : Math.floor(this.phase[i] * FRAMES) % FRAMES;
      const gy = Math.round(top + 3 + this.latY(st.y[i]) + this.gOff(s, groundAt));
      const D2 = D - s;
      const whip = st.k[i] && D2 < 420 && D2 > -5;
      const set = whip ? this.sprites[i].whip : this.sprites[i].run;
      ctx.drawImage(set[t <= 0 ? 0 : fr], x - SW / 2, gy - GROUND);
      this.onScreen.push([i, x, gy - GROUND + SH / 2]);
      if (i === this.follow) this.drawMarker(x, gy - GROUND - 4);
      // kicked-up turf
      if (v > 12 && Math.random() < 0.25 * dtA * 60) this.particles.push({ x: s - this.runDir * 0, y: gy, s: s - 2.2, h: 0, vh: 20 + Math.random() * 25, vs: -2 - Math.random() * 3, life: 0.5, c: this.rain ? (Math.random() < 0.5 ? "#c8d8f0" : "#6a7a8a") : Math.random() < 0.5 ? pal.turfDark : "#6b4a2a" });
    }
    if (t < 8 && Math.abs(cam) * PXM < W + 40) this.drawGate(t, groundAt);
    // particles
    for (const p of this.particles) {
      p.life -= dtA; p.vh -= 120 * dtA; p.h += p.vh * dtA; p.s += p.vs * dtA;
      if (p.h < 0) p.life = 0;
      if (p.life > 0) { ctx.fillStyle = p.c; ctx.fillRect(this.sx(p.s), Math.round(p.y - p.h), 1, 1); }
    }
    this.particles = this.particles.filter(p => p.life > 0).slice(-240);

    // outside rail and crowd in the foreground
    this.drawRail(bot + 8, cam, groundAt, false);
    const cy = bot + 14;
    const off = (((this.runDir * -cam * PXM * 1.4) % sc.TW) + sc.TW) % sc.TW;
    for (let x = -off; x < W; x += sc.TW) ctx.drawImage(sc.crowd, Math.round(x), cy + (this.excite(t) && (Math.floor(t * 6) & 1) ? -1 : 0));
    // a quick wipe when the camera switches
    if (this._wipe != null && t >= this._wipe && t - this._wipe < 0.35 && t > 0.5) {
      const k = (t - this._wipe) / 0.35;
      ctx.fillStyle = "#000"; for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, Math.round(4 * (1 - k)));
    }
    // rain on soft ground
    if (this.rain) {
      ctx.fillStyle = "rgba(200,210,230,0.55)";
      for (let k = 0; k < 70; k++) { const x = (k * 53 + Math.floor(t * 300) * (k % 3 + 1)) % W, y = (k * 97 + Math.floor(t * 900)) % H; ctx.fillRect(x, y, 1, 4); }
    }
    // title card in the gate, winner banner after the finish
    if (t <= 0) {
      const a = pixText(f.title || "", Math.max(12, Math.round(W / 18)), "#ffe9a0", "#2a1a10");
      const b = pixText(`${f.course?.venue || ""} ${this.course.surface === "ダ" ? "ダート" : "芝"}${D}m  ${N}頭`, Math.max(9, Math.round(W / 30)), "#ffffff");
      ctx.fillStyle = "rgba(10,8,16,.55)"; ctx.fillRect(0, Math.round(H * 0.2) - 4, W, a.height + b.height + 10);
      ctx.drawImage(a, Math.round((W - a.width) / 2), Math.round(H * 0.2));
      ctx.drawImage(b, Math.round((W - b.width) / 2), Math.round(H * 0.2) + a.height + 2);
    }
    const tw = this.race.time[this.race.order[0]];
    if (this.photo && this.freezeUntil && performance.now() < this.freezeUntil) {
      const a = pixText("写真判定", Math.max(12, Math.round(W / 16)), "#ffffff", "#000000");
      ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fillRect(0, 0, W, H);
      ctx.drawImage(a, Math.round((W - a.width) / 2), Math.round(H * 0.3));
      ctx.fillStyle = "#ffffff"; ctx.fillRect(this.sx(D), 0, 1, H);
    } else if (t > tw + 0.6) {
      const w = this.race.order[0], h = f.horses[w];
      const a = pixText("1着", Math.max(10, Math.round(W / 26)), "#ffcc4d");
      const b = pixText(`${h._num ? h._num + " " : ""}${h.name}`, Math.max(13, Math.round(W / 16)), "#ffffff", "#2a1a10");
      const y0 = Math.round(H * 0.15), bw = Math.max(a.width + b.width + 16, Math.round(W * 0.6));
      ctx.fillStyle = "rgba(10,8,16,.7)"; ctx.fillRect(Math.round((W - bw) / 2), y0 - 4, bw, b.height + 8);
      ctx.drawImage(a, Math.round((W - bw) / 2) + 6, y0 + Math.round((b.height - a.height) / 2));
      ctx.drawImage(b, Math.round((W - bw) / 2) + 10 + a.width, y0);
    }
    // running order strip
    this.drawOrder(st, t);
    this.updateHud(st, t);
  }

  excite(t) {
    const tr = this.race.trace; if (t <= 0) return false;
    const k = Math.min(tr.s.length - 1, Math.floor(t / DT));
    return this.course.distance - Math.max(...tr.s[k]) < 400;
  }

  drawRail(y0, cam, groundAt, inside) {
    const ctx = this.ctx, W = this.W, pal = this.pal, D = this.course.distance;
    const par = inside ? 1 : 1.12;
    for (let x = 0; x < W; x++) {
      const s = cam + this.runDir * (x - W / 2) / (PXM * par);
      const g = Math.round(this.gOff(s, groundAt));
      ctx.fillStyle = pal.rail; ctx.fillRect(x, y0 + g, 1, 2);
      ctx.fillStyle = pal.railShade; ctx.fillRect(x, y0 + 2 + g, 1, 1);
      if (Math.abs(((s % 4) + 4) % 4) < 1 / (PXM * par)) { ctx.fillStyle = pal.rail; ctx.fillRect(x, y0 + g, 1, 5); }
    }
    if (!inside) return;
    // furlong poles every 200 m to go, labelled in hundreds of metres
    const first = Math.ceil((cam - W / PXM) / 200) * 200;
    for (let s = first; s < cam + W / PXM; s += 200) {
      const rem = D - s;
      if (rem <= 0 || rem % 200 || rem > D) continue;
      const x = this.sx(s), g = Math.round(this.gOff(s, groundAt));
      for (let k = 0; k < 12; k++) { ctx.fillStyle = (k >> 1) & 1 ? "#d02828" : "#ffffff"; ctx.fillRect(x, y0 - 12 + k + g, 2, 1); }
      this.digits(String(rem / 100), x - 2, y0 - 19 + g, "#fff", "#000");
    }
  }

  drawGoal(D, y0, groundAt) {
    const ctx = this.ctx, x = this.sx(D), g = Math.round(this.gOff(D, groundAt));
    ctx.fillStyle = "#ffffff"; ctx.fillRect(x, y0 - 26 + g, 2, 30);
    ctx.fillStyle = "#d02828"; ctx.fillRect(x - 5, y0 - 34 + g, 12, 10);
    ctx.fillStyle = "#ffffff"; ctx.fillRect(x - 3, y0 - 32 + g, 8, 6);
    ctx.fillStyle = "#d02828"; ctx.fillRect(x, y0 - 31 + g, 2, 4);
  }

  // the starting gate: one stall per horse, stepped out across the track;
  // posts and the roof beam are drawn over the horses, the front doors
  // are shut until the off and then fold back
  drawGate(t, groundAt) {
    const ctx = this.ctx, N = this._field.horses.length, d = this.runDir;
    const x0 = this.sx(0), xf = x0 + d * 19, xb = x0 - d * 17;
    for (let g = 1; g <= N; g++) {
      const gy = Math.round(this.trackTop + 3 + this.latY((g - 1) * 1.25 * 0.9) - groundAt * 0.6);
      ctx.fillStyle = "#1f5a33"; ctx.fillRect(Math.min(xb, xf), gy - 28, Math.abs(xf - xb) + 2, 3);
      ctx.fillStyle = "#3f9a5a"; ctx.fillRect(Math.min(xb, xf), gy - 28, Math.abs(xf - xb) + 2, 1);
      ctx.fillStyle = "#2f7a46"; ctx.fillRect(xf, gy - 27, 2, 27); ctx.fillRect(xb, gy - 27, 2, 27);
      if (t <= 0) { ctx.fillStyle = "#d8dcd4"; ctx.fillRect(xf - d * 2, gy - 20, 2, 14); ctx.fillStyle = "#8a908a"; ctx.fillRect(xf - d * 2, gy - 13, 2, 1); }
      else if (t < 1.2) { ctx.fillStyle = "#d8dcd4"; ctx.fillRect(xf + d * 2, gy - 20, d * Math.round(8 * Math.min(1, t * 3)), 2); }
    }
  }

  drawMarker(x, y) {
    const ctx = this.ctx;
    ctx.fillStyle = "#ffcc4d";
    for (let k = 0; k < 4; k++) ctx.fillRect(x - 3 + k, y - 4 + k, 7 - 2 * k, 1);
  }

  digits(str, x, y, fg, bg) {
    const ctx = this.ctx;
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(x - 1, y - 1, str.length * 4 + 1, 7); }
    ctx.fillStyle = fg;
    for (let d = 0; d < str.length; d++) {
      const gph = DIGITS[+str[d]]; if (!gph) continue;
      for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (gph[r * 3 + c] === "1") ctx.fillRect(x + d * 4 + c, y + r, 1, 1);
    }
  }

  drawOrder(st, t) {
    const ctx = this.ctx, W = this.W, H = this.H, N = st.s.length, f = this._field;
    const order = Array.from({ length: N }, (_, i) => i).sort((a, b) => t <= 0 ? f.horses[a]._num - f.horses[b]._num : st.s[b] - st.s[a]);
    const bw = Math.min(14, Math.floor((W - 4) / N)), y = H - 10;
    ctx.fillStyle = "#0c0b11"; ctx.fillRect(0, y - 3, W, 13);
    order.forEach((i, k) => {
      const fc = FRAME_COLORS[f.horses[i]._frame] || FRAME_COLORS[1];
      const x = 2 + (this.runDir < 0 ? k : k) * bw;
      ctx.fillStyle = "#000"; ctx.fillRect(x, y - 1, bw - 1, 9);
      ctx.fillStyle = fc[0]; ctx.fillRect(x + 1, y, bw - 3, 7);
      const n = String(f.horses[i]._num || i + 1);
      this.digits(n, x + Math.floor((bw - 1 - n.length * 4 + 1) / 2), y + 1, fc[1]);
      if (i === this.follow) { ctx.fillStyle = "#ffcc4d"; ctx.fillRect(x, y - 3, bw - 1, 1); }
    });
    // progress line: the whole field along the course
    const D = this.course.distance, px = (s) => 4 + Math.round((W - 8) * Math.min(1, s / D));
    ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.fillRect(2, 2, W - 4, 4);
    ctx.fillStyle = "#777"; ctx.fillRect(4, 3, W - 8, 1);
    for (const c of this.course.cornerChecks()) { ctx.fillStyle = "#aaa"; ctx.fillRect(px(c.s), 2, 1, 3); }
    for (let i = N - 1; i >= 0; i--) { const fc = FRAME_COLORS[f.horses[order[i]]._frame] || FRAME_COLORS[1]; ctx.fillStyle = fc[0]; ctx.fillRect(px(st.s[order[i]]) - 1, 2, 2, 3); }
  }

  updateHud(st, t) {
    const D = this.course.distance, lead = Math.max(...st.s);
    const rem = Math.max(0, D - lead);
    const remEl = this.$(".remv"), clk = this.$(".clk");
    const txt = t <= 0 ? `${D}m` : rem > 0 ? `${Math.ceil(rem / 10) * 10}m` : "ゴール";
    if (remEl.textContent !== txt) remEl.textContent = txt;
    const f = this._field, li = st.s.indexOf(lead), fo = this.follow;
    const show = t > 0 && t < this.race.time[this.race.order[0]] ? (fo >= 0 ? fo : li) : -1;
    const rank = show < 0 ? 0 : 1 + Array.from(st.s).filter(x => x > st.s[show]).length;
    const lt = show < 0 ? "" : `${fo >= 0 ? rank + "番手" : "先頭"} ${f.horses[show]._num ? f.horses[show]._num + " " : ""}${f.horses[show].name}`;
    const le = this.$(".lead"); if (le.firstChild?.textContent !== lt) le.innerHTML = lt ? `<span>${esc(lt)}</span>` : "";
    const g = this.$(".gauge");
    g.hidden = !(fo >= 0 && show >= 0);
    if (!g.hidden) g.firstChild.style.width = `${Math.round(100 * st.e[show])}%`;
    const ct = fmtTime(Math.max(0, Math.min(t, this.race.time[this.race.order[0]])));
    if (clk.textContent !== ct) clk.textContent = ct;
  }

  say(text) { const el = this.$(".callv"); if (el) el.textContent = text; }

  // commentary: events in race time
  makeEvents() {
    const f = this._field, r = this.race, tr = r.trace, H = f.horses.length, D = this.course.distance, c = this.course;
    const nm = (i) => `${f.horses[i]._num ? f.horses[i]._num + " " : ""}${f.horses[i].name}`;
    const ev = [];
    const at = (t, fn) => ev.push({ t, fn });
    const orderAt = (k) => Array.from({ length: H }, (_, i) => i).sort((a, b) => tr.s[k][b] - tr.s[k][a]);
    at(0, () => { this.say("スタートしました！"); this.sfx("gate"); });
    const kLen = tr.s.length;
    // slow starters: well behind after 4 s
    const k4 = Math.min(kLen - 1, Math.round(4 / DT));
    const o4 = orderAt(k4);
    const lastGap = tr.s[k4][o4[H - 2]] - tr.s[k4][o4[H - 1]];
    if (lastGap > 3) at(4, () => this.say(`${nm(o4[H - 1])}は出遅れたか、後方から`));
    // the early leader and the order, every ~25 s
    let lastLeader = -1;
    for (let tt = 12; tt < r.time[r.order[0]] - 25; tt += 22) {
      const k = Math.round(tt / DT), o = orderAt(k);
      const gap = (tr.s[k][o[0]] - tr.s[k][o[1]]) / 2.4;
      const lead = o[0];
      at(tt, () => {
        const g = gap > 1.5 ? `${Math.round(gap)}馬身のリード` : "";
        this.say(lead === lastLeader ? `先頭は変わらず${nm(lead)}${g ? "、" + g : ""}。${nm(o[1])}、${nm(o[2])}と続きます`
          : `ハナを切ったのは${nm(lead)}。2番手に${nm(o[1])}、その後ろ${nm(o[2])}`);
        lastLeader = lead;
      });
      const tail = o[H - 1];
      at(tt + 9, () => this.say(`最後方は${nm(tail)}。先頭から最後方まで約${Math.round((tr.s[k][o[0]] - tr.s[k][tail]) / 2.4)}馬身`));
    }
    // 1000 m split
    if (r.splits[1000]) at(r.splits[1000], () => {
      const tm = r.splits[1000], par = (f.pace?.early ? 1000 / f.pace.early : null);
      const word = par ? (tm < par - 0.8 ? "速いペース" : tm > par + 0.8 ? "ゆったりとしたペース" : "平均的なペース") : "";
      this.say(`1000m通過は${tm.toFixed(1)}秒、${word}`);
    });
    // corners and the straight, by where the leader is
    const lead = (k) => Math.max(...tr.s[k]);
    let inStr = false, bendSaid = new Set();
    for (let k = 0; k < kLen; k++) {
      const s = lead(k), t = k * DT;
      if (s >= D) break;
      if (c.inBend && c.inBend(s) && !bendSaid.has(Math.floor(s / 300)) && D - s < 900 && D - s > 350) {
        bendSaid.add(Math.floor(s / 300));
        if (bendSaid.size === 1) { const o = orderAt(k); at(t, () => this.say(`3コーナーから4コーナーへ。${nm(o[0])}先頭、外から${nm(o[Math.min(4, H - 1)])}も上がってくる`)); }
      }
      if (!inStr && c.inHomeStraight(s) && D - s < 600) {
        inStr = true; const o = orderAt(k);
        at(t, () => { this.say(`4コーナーを回って最後の直線！ 先頭は${nm(o[0])}！`); this.sfx("roar"); });
      }
    }
    // the hill and the last 200 m, the finish
    const k200 = tr.s.findIndex(a => Math.max(...a) >= D - 200);
    if (k200 > 0) { const o = orderAt(k200); at(k200 * DT, () => this.say(`残り200m！ ${nm(o[0])}、${nm(o[1])}、${nm(o[2])}！${this.course.hills?.length ? "急坂を駆け上がる！" : ""}`)); }
    const kOv = tr.s.findIndex(a => Math.max(...a) >= D - 600);
    let prevLead = -1;
    for (let k = Math.max(0, kOv); k > 0 && k < kLen; k++) {
      if (lead(k) >= D - 60) break;
      const o = orderAt(k);
      if (prevLead >= 0 && o[0] !== prevLead && (k - (this._lc || 0)) * DT > 2.5) { this._lc = k; const nl = o[0]; at(k * DT, () => this.say(`${nm(nl)}が先頭に立った！`)); }
      prevLead = o[0];
    }
    this._lc = 0;
    const w = r.order[0], s2 = r.order[1];
    const marg = r.time[s2] - r.time[w];
    at(r.time[w], () => {
      this.say(marg < 0.05 ? `${nm(w)}と${nm(s2)}、並んでゴール！ 写真判定…` : `${nm(w)}、ゴールイン！`);
      this.flash(); this.sfx("finish");
      if (marg < 0.12) { this.freezeUntil = performance.now() + 1600; this.photo = true; }
    });
    at(r.time[w] + 1.6, () => { this.say(`1着 ${nm(w)}　2着 ${nm(s2)}　3着 ${nm(r.order[2])}`); this.showResult(); });
    ev.sort((a, b) => a.t - b.t);
    return ev;
  }

  flash() { const fl = this.$(".flash"); fl.style.opacity = 0.7; setTimeout(() => { fl.style.opacity = 0; }, 90); }

  showResult() {
    const f = this._field, r = this.race, el = this.$(".restab");
    const w = r.time[r.order[0]];
    const margin = (d) => d < 0.05 ? "ハナ" : d < 0.1 ? "クビ" : d < 0.2 ? "1/2" : d < 0.35 ? "1" : d < 0.5 ? "2" : d < 1.0 ? `${Math.round(d * 5)}` : "大差";
    const rows = r.order.map((i, k) => {
      const h = f.horses[i], fc = FRAME_COLORS[h._frame] || FRAME_COLORS[1];
      const prev = k ? r.time[r.order[k - 1]] : null;
      return `<tr><td class="r">${k + 1}</td><td><span class="num" style="background:${fc[0]};color:${fc[1]}">${h._num || ""}</span> <span class="nm">${esc(h.name)}</span></td>
        <td class="r">${k === 0 ? fmtTime(w) : margin(r.time[i] - prev)}</td><td class="r">${r.last3f[i].toFixed(1)}</td>
        <td class="r">${r.corners.map(c => c[i]).join("-")}</td></tr>`;
    }).join("");
    el.innerHTML = `<tr><th class="r">着</th><th>馬</th><th class="r">タイム/着差</th><th class="r">上がり</th><th class="r">通過</th></tr>${rows}`;
    this.$(".res").classList.add("on");
  }

  renderCard() {
    const f = this._field, el = this.$(".card");
    const style = (x) => x == null ? "" : x < 0.18 ? "逃げ" : x < 0.4 ? "先行" : x < 0.7 ? "差し" : "追込";
    const rows = f.horses.map((h, i) => ({ h, i })).sort((a, b) => (a.h._num || 99) - (b.h._num || 99)).map(({ h, i }) => {
      const fc = FRAME_COLORS[h._frame] || FRAME_COLORS[1];
      const p = h.p_model ?? null;
      return `<tr data-i="${i}" class="${i === this.follow ? "sel" : ""}"><td><span class="num" style="background:${fc[0]};color:${fc[1]}">${h._num || "-"}</span></td>
        <td><span class="nm">${esc(h.name)}</span><br><span class="note">${esc(h.jockey || "")}</span></td>
        <td>${style(h.style)}</td><td class="r">${p != null ? (100 * p).toFixed(1) + "%" : ""}</td></tr>`;
    }).join("");
    el.innerHTML = `<tr><th>${this.fixedGates ? "番" : "番<br><span class=note>抽選</span>"}</th><th>馬・騎手</th><th>脚質</th><th class="r">AI勝率</th></tr>${rows}`;
    el.querySelectorAll("tr[data-i]").forEach(tr => tr.onclick = () => {
      const i = +tr.dataset.i; this.follow = this.follow === i ? -1 : i; this.renderCard();
      this.say(this.follow >= 0 ? `カメラは${f.horses[i].name}を追います` : "カメラは先頭集団を追います");
      this.$(".stage").scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  async runTally() {
    const f = this._field, H = f.horses.length, n = 1000, btn = this.$(".tal");
    btn.disabled = true;
    const course = this.course;
    const win = new Float64Array(H), top2 = new Float64Array(H), top3 = new Float64Array(H), rk = new Float64Array(H), c4 = new Float64Array(H);
    let frontWins = 0;
    const opts = { pace: this.paceSel, going: this.goingSel || f.going, course };
    const bar = this.$(".prog i");
    for (let k = 0; k < n; k += 25) {
      for (let j = k; j < Math.min(n, k + 25); j++) {
        const r = runRace(f, { ...opts, seed: 777 + j * 7919 });
        const [a, b, c] = r.order;
        win[a]++; top2[a]++; top2[b]++; top3[a]++; top3[b]++; top3[c]++;
        r.order.forEach((h, p) => { rk[h] += p + 1; });
        const last = r.corners[r.corners.length - 1];
        for (let h = 0; h < H; h++) c4[h] += last[h];
        if (last[a] <= 3) frontWins++;
      }
      bar.style.width = `${100 * Math.min(n, k + 25) / n}%`;
      await new Promise(r => setTimeout(r, 0));
    }
    btn.disabled = false;
    const nmi = (i) => { const h = f.horses[i], fc = FRAME_COLORS[h._frame] || FRAME_COLORS[1];
      return this.fixedGates ? `<span class="num" style="background:${fc[0]};color:${fc[1]}">${h._num}</span>` : esc(h.name); };
    const idx = Array.from({ length: H }, (_, i) => i).sort((a, b) => win[b] - win[a]);
    const maxW = Math.max(...win) / n;
    const rows = idx.map(i => `<tr><td>${this.fixedGates ? nmi(i) + " " : ""}<span class="nm">${esc(f.horses[i].name)}</span></td>
      <td class="r">${(100 * win[i] / n).toFixed(1)}%</td><td class="wide"><div class="bar"><i style="width:${100 * win[i] / n / maxW}%"></i></div></td>
      <td class="r">${(100 * top3[i] / n).toFixed(0)}%</td><td class="r">${(rk[i] / n).toFixed(1)}</td><td class="r wide">${(c4[i] / n).toFixed(1)}</td>
      <td class="r">${f.horses[i].p_model != null ? (100 * f.horses[i].p_model).toFixed(1) + "%" : ""}${f.horses[i].p_top3_model != null ? `<br><span class="note">${(100 * f.horses[i].p_top3_model).toFixed(0)}%</span>` : ""}</td></tr>`).join("");
    // exacta and trifecta chances from a smooth model fitted to the runs:
    // the win chances, then separate strengths for the 2nd and 3rd picks set
    // so each horse's top-2 and top-3 rates match the runs (counting single
    // combinations of 1000 races is too noisy; checked on 241 past races)
    const { exacta, trifecta } = orderModel(win, top2, top3, n);
    const topList = (list, k, sep) => list.slice(0, k).map(([key, pr]) =>
      `<tr><td class="combo">${key.map(nmi).join(sep)}</td><td class="r">${(100 * pr).toFixed(1)}%</td><td class="r">${(1 / pr).toFixed(0)}倍</td></tr>`).join("");
    this.$(".tout").innerHTML = `<table><tr><th>馬</th><th class="r">勝率</th><th class="wide"></th><th class="r">3着内</th><th class="r">平均着順</th><th class="r wide">4角</th><th class="r">AI勝率${f.horses.some(h => h.p_top3_model != null) ? "<br>3着内" : ""}</th></tr>${rows}</table>
      <div class="grid2" style="margin-top:10px">
      <div><h3>馬単 上位</h3><table><tr><th>1着→2着</th><th class="r">確率</th><th class="r">目安</th></tr>${topList(exacta, 8, " → ")}</table></div>
      <div><h3>3連単 上位</h3><table><tr><th>1→2→3着</th><th class="r">確率</th><th class="r">目安</th></tr>${topList(trifecta, 8, " → ")}</table></div></div>
      <p class="note">勝ち馬が4コーナーで3番手以内にいた割合：${(100 * frontWins / n).toFixed(0)}%。「目安」はこの確率なら損をしないオッズ（1÷確率）。勝率はAIの勝率に合わせてあり、2・3着の並びは展開の再現から出ています。</p>`;
    this.$(".tnote").textContent = `${n}回・ペース${{ auto: "おまかせ", slow: "スロー", mid: "平均", fast: "ハイ" }[this.paceSel]}・${opts.going}`;
  }

  // --- sound: small original chiptune cues, off until the user turns it on
  audio() { if (!this.ac) this.ac = new (window.AudioContext || window.webkitAudioContext)(); return this.ac; }
  tone(freq, t0, dur, type = "square", vol = 0.06) {
    const ac = this.ac, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + dur + 0.02);
  }
  noise(t0, dur, vol = 0.05, freq = 900) {
    const ac = this.ac, len = Math.ceil(ac.sampleRate * dur), b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain();
    fl.type = "bandpass"; fl.frequency.value = freq; g.gain.value = vol; src.buffer = b;
    src.connect(fl).connect(g).connect(ac.destination); src.start(t0);
  }
  fanfare() {
    if (!this.sound) return;
    const ac = this.audio(), t = ac.currentTime + 0.05;
    // an original 8-bit flourish (not any real race's fanfare)
    const notes = [[523, 0, .12], [659, .12, .12], [784, .24, .12], [1047, .36, .3], [784, .72, .12], [1047, .84, .5]];
    for (const [f0, dt, d] of notes) { this.tone(f0, t + dt, d); this.tone(f0 / 2, t + dt, d, "triangle", 0.05); }
  }
  sfx(kind) {
    if (!this.sound || !this.ac) return;
    const t = this.ac.currentTime;
    if (kind === "gate") { this.noise(t, 0.15, 0.12, 300); }
    if (kind === "roar") { this.noise(t, 2.5, 0.07, 700); }
    if (kind === "finish") { [784, 988, 1175, 1568].forEach((f0, k) => this.tone(f0, t + k * 0.09, 0.2)); this.noise(t, 3, 0.08, 600); }
  }
}

// Text drawn small and snapped to whole pixels (alpha thresholded), so
// Japanese reads as pixel lettering inside the canvas. Cached per string.
const TEXT_CACHE = new Map();
function pixText(str, size, color, outline = "#000") {
  const key = str + size + color + outline;
  if (TEXT_CACHE.has(key)) return TEXT_CACHE.get(key);
  const font = `bold ${size}px "Hiragino Sans","Noto Sans JP",system-ui,sans-serif`;
  const m = canvas(4, 4).getContext("2d"); m.font = font;
  const w = Math.ceil(m.measureText(str).width) + 4, h = size + 6;
  const c = canvas(w, h), x = c.getContext("2d");
  x.font = font; x.textBaseline = "top"; x.fillStyle = "#fff"; x.fillText(str, 2, 2);
  const img = x.getImageData(0, 0, w, h), d = img.data, on = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) on[i] = d[i * 4 + 3] > 110 ? 1 : 0;
  const fg = [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];
  const ol = [parseInt(outline.slice(1, 3), 16), parseInt(outline.slice(3, 5), 16), parseInt(outline.slice(5, 7), 16)];
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const i = yy * w + xx;
    let rgb = null;
    if (on[i]) rgb = fg;
    else if ((xx > 0 && on[i - 1]) || (xx < w - 1 && on[i + 1]) || (yy > 0 && on[i - w]) || (yy < h - 1 && on[i + w])) rgb = ol;
    if (rgb) d.set([...rgb, 255], i * 4); else d[i * 4 + 3] = 0;
  }
  x.putImageData(img, 0, 0);
  TEXT_CACHE.set(key, c);
  return c;
}

// Plackett-Luce with stage strengths: P(a, b, c) = w_a * q2_b / (1 - q2_a) * q3_c / (1 - q3_a - q3_b),
// with q2, q3 fitted so the top-2 and top-3 rates match the simulated ones.
export function orderModel(win, top2, top3, n) {
  const H = win.length;
  const sm = (a, k) => { const x = Array.from(a, v => (v + k / H) / (n + 1)); const s = x.reduce((u, v) => u + v, 0); return x.map(v => v / s * k); };
  const w = sm(win, 1), t2 = sm(top2, 2), t3 = sm(top3, 3);
  let q2 = w.slice(), q3 = w.slice();
  const norm = (q) => { const s = q.reduce((a, b) => a + b, 0); return q.map(v => v / s); };
  for (let it = 0; it < 120; it++) {
    const S = w.reduce((a, wa, k) => a + wa / (1 - q2[k]), 0);
    const pt2 = w.map((wa, i) => wa + q2[i] * (S - wa / (1 - q2[i])));
    q2 = norm(q2.map((q, i) => q * Math.sqrt(Math.min(2, Math.max(0.5, t2[i] / pt2[i])))));
  }
  const tri3 = () => {
    const t = w.slice();
    for (let a = 0; a < H; a++) for (let b = 0; b < H; b++) {
      if (b === a) continue;
      const pab = w[a] * q2[b] / (1 - q2[a]);
      t[b] += pab;
      const den = 1 - q3[a] - q3[b];
      for (let c = 0; c < H; c++) if (c !== a && c !== b) t[c] += pab * q3[c] / den;
    }
    return t;
  };
  for (let it = 0; it < 40; it++) { const pt3 = tri3(); q3 = norm(q3.map((q, i) => q * Math.sqrt(Math.min(2, Math.max(0.5, t3[i] / pt3[i]))))); }
  const exacta = [], trifecta = [];
  for (let a = 0; a < H; a++) for (let b = 0; b < H; b++) {
    if (a === b) continue;
    const pab = w[a] * q2[b] / (1 - q2[a]);
    exacta.push([[a, b], pab]);
    const den = 1 - q3[a] - q3[b];
    for (let c = 0; c < H; c++) if (c !== a && c !== b) trifecta.push([[a, b, c], pab * q3[c] / den]);
  }
  exacta.sort((x, y) => y[1] - x[1]); trifecta.sort((x, y) => y[1] - x[1]);
  return { exacta, trifecta, q2, q3 };
}

function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

if (!customElements.get("pixel-race")) customElements.define("pixel-race", PixelRace);
export { PixelRace };
