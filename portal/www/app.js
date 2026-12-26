// うまミル: race list, race card, past performances, course data, results and bets.
// Reads the JSON written by portal/build.py. Plain DOM, one render function per view.

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = (x, d = 1) => (x == null ? "–" : (x * 100).toFixed(d) + "%");
const store = {
  get(k, d) { try { const v = localStorage.getItem("umamiru:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("umamiru:" + k, JSON.stringify(v)); } catch { /* not available */ } },
};
const WD = "日月火水木金土";
const md = (s) => { const d = new Date(s + "T00:00:00"); return `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})`; };
const ymd = (s) => { const d = new Date(s + "T00:00:00"); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日(${WD[d.getDay()]})`; };

const TERMS = {
  "AI勝率": "過去のレース結果から学習したモデルが出した、1着になる確率。出走馬全員分を足すと100%。当日のオッズは使っていません。計算方法は「AIの仕組み」ページにあります。",
  "3着内率": "3着以内に入る確率、または入った割合。",
  "展開": "各馬の脚質・末脚・スタミナでコース上のレースを再現したもの。走るたびに結果は変わります。",
  "単勝": "1着の馬を当てる馬券。数字は100円が何倍になるか。",
  "複勝": "3着以内に入る馬を当てる馬券。",
  "馬連": "1着と2着の2頭を順不同で当てる馬券。",
  "ワイド": "3着以内の2頭を順不同で当てる馬券。",
  "馬単": "1着と2着を順番通りに当てる馬券。",
  "三連複": "1〜3着の3頭を順不同で当てる馬券。",
  "三連単": "1〜3着を順番通りに当てる馬券。",
  "人気": "単勝の売れている順位。",
  "斤量": "馬が背負う重さ（騎手・鞍など）。",
  "上がり": "ゴールまで最後の600mのタイム。小さいほど最後の脚が速い。カッコ内はそのレースで何番目に速かったか。",
  "通過": "各コーナーを何番手で通ったか。",
  "脚質": "位置取りの傾向。逃げ＝先頭、先行＝前の方、差し＝中団、追込＝後方。",
  "系統": "父の血筋のグループ。得意な距離や馬場が似やすい。",
  "適正オッズ": "AIの見立てで損得なしになる倍率（1÷当たる確率）。実際のオッズがこれより高ければ、AIから見て割のいい馬券。",
  "期待値": "AI勝率×単勝オッズ。1を超えると、AIの見立てでは割のいい馬券。",
  "印": "自分の予想。◎本命 ○対抗 ▲単穴 △連下 ☆穴。押すたびに切り替わります。",
  "馬場": "良→稍重→重→不良の順に水分が多く、時計がかかります。",
  "回収率": "使った金額に対して戻ってきた金額の割合。",
  "着差": "勝ち馬とのタイム差（秒）。",
};
const MARKS = ["", "◎", "○", "▲", "△", "☆"];

const state = { index: null, race: null, tab: "card", open: null, sort: null, bet: store.get("bet", "ワイド"), how: store.get("how", "流し") };

// ---------- small helpers ----------
const term = (w, label) => `<span class="term" data-term="${esc(w)}" tabindex="0">${esc(label ?? w)}</span>`;
const waku = (f, n) => `<span class="waku w${f || 0}">${n ?? ""}</span>`;
const gradeTag = (g) => (g ? `<span class="grade ${esc(g)}">${{ G1: "GⅠ", G2: "GⅡ", G3: "GⅢ" }[g] || esc(g)}</span>` : "");
const lineTag = (l) => `<span class="lg l-${esc(l)}">${esc(l)}</span>`;
const done = (r) => r.horses.some((h) => h.finish);
const marksOf = (id) => store.get("marks:" + id, {});
const pOf = (h) => h.p_ai ?? null;
function aiRank(r) {
  const order = r.horses.filter((h) => h.p_ai != null).sort((a, b) => b.p_ai - a.p_ai);
  return new Map(order.map((h, i) => [h.horse_id, i]));
}
const AIMARK = ["◎", "○", "▲", "△", "△"];
function rec(a) { return a.join("-"); }
const title = (r) => (r.grade ? String(r.name).replace(/\((?:G[IⅠ]+|J・G[IⅠ]+|L|OP)\)$/, "") : r.name);
const short = (n) => String(n ?? "").replace(/^第\d+回/, "");
function fmtTime(t) { return t == null ? "" : `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`; }

async function getJSON(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`データを読み込めませんでした（${r.status}）`);
  return r.json();
}

// ---------- live odds ----------
// Races still to run read data/odds/<date>.json each time they are opened
// (refreshed through the day by portal/fetch_odds.py). Odds, popularity and
// the market's win rates are replaced; the AI win rate keeps the model's
// correction to the market (AI = market × exp(correction), so the ratio of AI
// to market stays as the model set it) and moves with the new odds.
async function liveOdds(r) {
  const day = state.index.days.find((d) => d.upcoming && d.date === r.date) || state.index.featured?.find((f) => f.race_id === r.race_id);
  if (!day || done(r)) return;
  let live;
  try { live = await getJSON(`data/odds/${r.date}.json?t=${Date.now()}`); } catch { return; }
  const g = live.going?.[r.race_id];
  if (r.baba) {
    const venue = Object.entries(live.going || {}).filter(([k]) => k.slice(0, 10) === r.race_id.slice(0, 10)).map(([, x]) => x);
    if (venue.length) r.baba.same_day = venue.sort((a, b) => a.r - b.r);
    const turf = r.baba.same_day.filter((x) => x.surface === "芝").pop();
    if (r.replay && turf) r.replay = r.replay.replace(/going=[^&]*/, `going=${encodeURIComponent(GOING[turf.going] ?? turf.going)}`);
    if (live.jra?.moisture) Object.assign(r.baba, { moisture: live.jra.moisture, as_of: live.jra.as_of });
  } else if (g) {
    r.going = GOING[g.going] ?? g.going; r.weather = g.weather;
  }
  r.going_time = live.fetched?.slice(11);
  const o = live.races?.[r.race_id];
  r.bets = live.bets?.[r.race_id] || [];
  if (!o?.win) return;
  const hs = r.horses.filter((h) => h.number && o.win[String(h.number).padStart(2, "0")]);
  if (!hs.length) return;
  const corr = new Map(hs.map((h) => [h, h.p_ai != null && h.p_market ? Math.log(h.p_ai / h.p_market) : null]));
  for (const h of hs) {
    const k = String(h.number).padStart(2, "0");
    h.odds = o.win[k][0]; h.pop = o.win[k][2];
    if (o.place?.[k]) h.place_odds = [o.place[k][0], o.place[k][1]];
  }
  const inv = hs.reduce((a, h) => a + 1 / h.odds, 0);
  for (const h of hs) h.p_market = 1 / h.odds / inv;
  if (hs.every((h) => corr.get(h) != null)) {
    const raw = hs.map((h) => h.p_market * Math.exp(corr.get(h))), sum = raw.reduce((a, x) => a + x, 0);
    hs.forEach((h, i) => { h.p_ai = raw[i] / sum; });
  }
  r.pairs = { umaren: o.umaren || {}, wide: o.wide || {} };
  try { r.combo = await getJSON(`data/odds/${r.date}/${r.race_id}.json?t=${Date.now()}`); } catch { r.combo = null; }
  r.odds_time = o.time;
  for (const x of r.stage || []) if (x.label === "オッズ") x.done = true;
  r.note = `${r.race_id === state.index.featured[0]?.race_id ? "枠順確定。" : ""}オッズは${o.time.slice(5, 16).replace("-", "/")}時点です（発走までに変わります）。${r.going && !r.baba ? `馬場は${esc(r.going_time ?? "")}時点の発表で${esc(r.going)}です。` : ""}`;
}

// ---------- routing ----------
async function route() {
  hidePop();
  const h = location.hash.slice(1);
  if (!state.index) state.index = await getJSON("data/index.json");
  if (/^r\d+$/.test(h)) {
    const id = h.slice(1);
    if (state.race?.race_id !== id) {
      state.race = await getJSON(`data/race/${id}.json`);
      await liveOdds(state.race);
      state.open = null;
      state.sort = state.race.horses.some((x) => x.number) ? { key: "num", dir: 1 } : { key: "ai", dir: -1 };
      if (!["card", "look", "pp", "ai", "trend", "race", "data", "result", "bet"].includes(state.tab) || (state.tab === "trend" && !state.race.trends_file) || (state.tab === "ai" && !state.race.has_ai) || (state.tab === "race" && !state.race.pixel && !state.race.theater && !state.race.replay) || (state.tab === "result" && !done(state.race))) state.tab = "card";
    }
  } else state.race = null;
  const f = state.index.featured?.[0];
  if (!state.race && !h && f && !state.feat) { try { state.feat = await getJSON(`data/race/${f.race_id}.json`); await liveOdds(state.feat); } catch { state.feat = null; } }
  if (state.race?.trends_file && !state.trends) { try { state.trends = await getJSON(state.race.trends_file); } catch { state.trends = null; } }
  if (h === "strategy" && !state.strat) state.strat = await getJSON("data/strategy.json");
  render();
  window.scrollTo(0, 0);
}

function render() {
  const h = location.hash.slice(1);
  let html;
  if (state.race) html = raceView(state.race);
  else if (h === "glossary") html = glossaryView();
  else if (h === "about") html = aboutView();
  else if (h === "strategy") html = strategyView();
  else html = homeView();
  $("#view").innerHTML = html;
  fitReplay();
  $(".daytabs [aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "end" });
  document.title = state.race ? `${state.race.name.replace(/\(G[IⅠ]+\)/, "")} | うまミル` : "うまミル";
}

// ---------- home ----------
function homeView() {
  const idx = state.index;
  // a day with races still to run opens first; the chosen tab is remembered per build
  const f = idx.featured[0];
  const hist = `<section style="display:grid;gap:6px">
      <h2 class="sec">過去の${esc(idx.featured_label || "")}</h2>
      <div class="history">${idx.history.slice().reverse().map((r) => `<a href="#r${r.race_id}">${r.date.slice(0, 4)}年</a>`).join("")}</div>
    </section>`;
  if (!idx.days.length) return `${f ? heroView(f, state.feat) : ""}${hist}`;
  const up = idx.days.findIndex((d) => d.upcoming);
  const sel = Math.min(store.get("day:" + idx.built, up >= 0 ? up : idx.days.length - 1), idx.days.length - 1);
  const day = idx.days[sel];
  const venues = [...new Set(day.races.map((r) => r.venue))];
  const maxR = Math.max(...day.races.map((r) => r.race_no));
  let rows = "";
  for (let n = 1; n <= maxR; n++) {
    rows += `<tr><td>${n}R</td>${venues.map((v) => {
      const r = day.races.find((x) => x.venue === v && x.race_no === n);
      if (!r) return "<td></td>";
      return `<td><a href="#r${r.race_id}"><div class="rn">${esc(title(r))}${gradeTag(r.grade)}</div>
        <div class="rm">${esc(r.start_time ?? "")} ${r.surface}${r.distance}m ${r.n_runners}頭</div></a></td>`;
    }).join("")}</tr>`;
  }
  return `
    ${f ? `<a class="next" href="#r${f.race_id}"><span class="sub small">${md(f.date)} ${esc(f.venue)}${f.race_no}R</span>
      <b>${esc(title(f))}${gradeTag(f.grade)}</b>
      <span class="small">${f.surface}${f.distance}m　${f.n_runners}頭　AI予想・レース再現あり</span></a>` : ""}
    <div>
      <div class="daytabs" role="tablist">${idx.days.map((d, i) => `<button type="button" role="tab" data-day="${i}" aria-selected="${i === sel}">${md(d.date)}</button>`).join("")}</div>
      <div class="tw" style="border-top:0"><table class="grid-races">
        <thead><tr><th></th>${venues.map((v) => `<th>${esc(v)}</th>`).join("")}</tr></thead>
        <tbody>${rows}</tbody></table></div>
    </div>
    ${hist}`;
}

// Big card for the featured race: countdown, where the card stands, the AI's top five
function heroView(f, r) {
  const start = new Date(`${f.date}T${f.start_time || "15:40"}:00+09:00`);
  const left = start - Date.now();
  const days = Math.floor(left / 864e5), hours = Math.floor((left % 864e5) / 36e5), mins = Math.floor((left % 36e5) / 6e4);
  const when = left > 0 ? (days > 0 ? `発走まで あと${days}日${hours}時間` : `発走まで あと${hours}時間${mins}分`) : r && done(r) ? "レース終了" : "発走時刻を過ぎました";
  const hs = r ? r.horses.filter((h) => h.p_ai != null).sort((a, b) => b.p_ai - a.p_ai) : [];
  const max = hs[0]?.p_ai || 1;
  const top = hs.slice(0, 5).map((h, i) => `<li><span class="hm ${i === 0 ? "ai1" : ""}">${AIMARK[i]}</span>
      <span class="hnm">${h.number ? waku(h.frame, h.number) + " " : ""}${esc(h.name)}<span class="hs"> ${esc(h.jockey ?? "")}</span></span>
      <span class="hbar"><i style="width:${(h.p_ai / max) * 100}%"></i></span><b>${pct(h.p_ai)}</b></li>`).join("");
  const stage = r?.stage || [];
  return `<section class="hero">
    <a class="hero-head" href="#r${f.race_id}">
      <span class="hero-date">${ymd(f.date)} ${esc(f.venue)}${f.race_no}R ${esc(f.start_time ?? "")}発走</span>
      <span class="hero-name">${esc(title(f))}${gradeTag(f.grade)}</span>
      <span class="hero-cond">${f.surface}${f.distance}m（${esc(f.direction ?? "")}）・${f.n_runners}頭</span>
      <span class="hero-cd">${when}</span>
    </a>
    ${stage.length ? `<ol class="stage">${stage.map((x) => `<li class="${x.done ? "done" : ""}"><b>${esc(x.label)}</b><span>${esc(x.when)}</span></li>`).join("")}</ol>` : ""}
    ${top ? `<h3 class="hero-sub">AIの予想（勝つ確率）</h3><ol class="hero-top">${top}</ol>` : ""}
    <div class="hero-links">
      <a class="btn" href="#r${f.race_id}" data-go="ai">AI予想の詳細</a>
      ${r?.trends_file ? `<a class="btn" href="#r${f.race_id}" data-go="trend">過去の傾向</a>` : ""}
      ${r?.pixel || r?.replay || r?.theater ? `<a class="btn" href="#r${f.race_id}" data-go="race">▶ レースを見る</a>` : ""}
      <a class="btn" href="#r${f.race_id}" data-go="card">出馬表・印</a>
    </div>
    ${r?.note ? `<p class="small sub" style="margin:0">${r.note}</p>` : ""}
  </section>`;
}

// ---------- race ----------
function raceNav(r) {
  const day = state.index.days.find((d) => d.races.some((x) => x.race_id === r.race_id));
  if (!day) return `<div class="small"><a href="#">レース一覧</a></div>`;
  const venues = [...new Set(day.races.map((x) => x.venue))];
  const same = day.races.filter((x) => x.venue === r.venue).sort((a, b) => a.race_no - b.race_no);
  return `<div class="rnav">
    <div class="venues"><span class="sub small" style="align-self:center">${md(day.date)}</span>${venues.map((v) => {
      const first = day.races.find((x) => x.venue === v && x.race_no === r.race_no) || day.races.find((x) => x.venue === v);
      return `<a href="#r${first.race_id}" aria-current="${v === r.venue}">${esc(v)}</a>`;
    }).join("")}</div>
    <div class="rstrip">${same.map((x) => `<a href="#r${x.race_id}" aria-current="${x.race_id === r.race_id}">${x.race_no}R</a>`).join("")}</div>
  </div>`;
}

function raceHead(r) {
  return `<div class="rhead">
    <div class="rno">${r.race_no}R</div>
    <h1 class="rname">${esc(title(r))}${gradeTag(r.grade)}</h1>
    <div class="rcond"><span>${ymd(r.date)} ${esc(r.venue)}</span>${r.start_time ? `<span>${esc(r.start_time)}発走</span>` : ""}
      <b>${r.surface}${r.distance}m（${esc(r.direction ?? "")}${r.course_note ? "・" + esc(r.course_note) : ""}）</b>
      <span>${r.horses.length}頭</span>${r.weather ? `<span>天候:${esc(r.weather)}</span>` : ""}${r.going ? `<span>${term("馬場")}:${esc(r.going)}</span>` : r.baba?.turf ? `<span>${term("馬場")}:${(() => { const t = (r.baba.day_before || []).filter((x) => x.surface === "芝").pop(); const d = (r.baba.same_day || []).filter((x) => x.surface === "芝").pop(); return d ? `芝${esc(GOING[d.going] ?? d.going)}（当日発表）` : t ? `前日は芝${esc(GOING[t.going] ?? t.going)}・当日の予報は${esc(r.baba.week?.[r.baba.week.length - 1]?.weather ?? "未発表")}` : `芝${esc(r.baba.turf)}（前日発表）`; })()}</span>` : ""}</div>
    <div class="rclass">${esc(r.class_text ?? "")}</div>
  </div>`;
}

function raceView(r) {
  const tabs = [["card", "出馬表"], ["look", "見どころ"], ["pp", "馬柱"]];
  if (r.has_ai) tabs.push(["ai", "AI予想"]);
  if (r.trends_file) tabs.push(["trend", "過去の傾向"]);
  tabs.push(["data", "データ"]);
  if (done(r)) tabs.push(["result", "結果"]);
  tabs.push(["bet", "買い目"]);
  const view = { card: cardView, look: lookView, pp: ppView, ai: aiView, trend: trendView, race: theaterView, data: dataView, result: resultView, bet: betView }[state.tab](r);
  return `${raceNav(r)}${raceHead(r)}
    ${r.note ? `<p class="notice" style="margin:0">※${esc(r.note)}</p>` : ""}
    ${r.pixel || r.replay || r.theater ? `<div class="racebtn"><button type="button" class="btn${state.tab === "race" ? " on" : ""}" data-tab="race">▶ ${r.pixel ? "ドット絵でレースを見る" : r.replay ? "レース再現" : "展開"}${r.pixel ? "" : "を見る"}</button><span class="small sub">脚質と枠からレースを走らせます</span></div>` : ""}
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${state.tab === k}">${l}</button>`).join("")}</div>
    ${view}`;
}

// --- 独自AI: the model that never sees the day's odds, with a switch for the track condition.
// It has its own table; the marks, bets and every other view keep the odds-corrected p_ai.
function aiSwitch(r) {
  if (!r.pre || !r.ai_odds) return "";
  return `<div class="condbar"><span class="seg">${[["odds", "オッズ込みのAI"], ["pre", "独自AIのみ"]].map(([k, l]) => `<button type="button" data-aikind="${k}" aria-pressed="${k === (state.aikind === "pre" ? "pre" : "odds")}">${l}</button>`).join("")}</span></div>`;
}
function preView(r) {
  const L = r.pre.list, c = L.includes(state.cond) ? state.cond : L.includes(r.going) ? r.going : L[0];
  const col = (k, i) => Object.fromEntries(Object.entries(r.pre.rates[k]).map(([n, v]) => [n, v[i]]));
  const now = col(c, 0), top3 = col(c, 1), base = col(L[0], 0);
  const hs = r.horses.filter((h) => now[h.name] != null).sort((a, b) => now[b.name] - now[a.name]);
  const max = now[hs[0].name], hasOdds = hs.some((h) => h.odds);
  const rec = (x) => (x && x.some((v) => v) ? x.join("-") : "なし");
  const diff = (d) => { const v = (d * 100).toFixed(1); return Number(v) === 0 ? "±0" : d > 0 ? "+" + v : "−" + v.slice(1); };
  return `<p style="margin:0">過去の成績・騎手・枠などだけで出した勝率です。<b>当日のオッズは使っていません</b>（過去のレースでの人気は使います）。</p>
    <div class="condbar"><span class="small"><b>馬場</b></span><span class="seg">${L.map((k) => `<button type="button" data-cond="${esc(k)}" aria-pressed="${k === c}">${esc(k)}</button>`).join("")}</span></div>
    <div class="tw"><table class="aitab pretab"><thead><tr><th class="c">順</th><th class="c">番</th><th>馬名</th>${hasOdds ? `<th class="r">単勝</th>` : ""}<th class="r">独自AI<div class="hs">${esc(c)}${c !== L[0] ? `・${esc(L[0])}比` : ""}</div></th><th class="r">3着内率</th><th class="r">オッズ込み</th></tr></thead><tbody>
    ${hs.map((h, i) => { const d = now[h.name] - base[h.name]; return `<tr><td class="c">${i + 1}</td><td class="wk w${h.frame || 0}">${h.number ?? ""}</td>
      <td><div class="hn">${esc(h.name)}</div><div class="hs">道悪 ${rec(h.records?.heavy)}</div></td>
      ${hasOdds ? `<td class="r nw">${h.odds ?? "–"}<div class="hs">${h.pop ?? "-"}人気</div></td>` : ""}
      <td class="r nw"><div class="pbar"><span class="tr wide"><i style="width:${(now[h.name] / max) * 100}%"></i></span><b>${pct(now[h.name])}</b></div>${c !== L[0] ? `<div class="hs"><span class="${d >= 0.0045 ? "sp" : d <= -0.0045 ? "sm" : ""}">${diff(d)}</span></div>` : ""}</td>
      <td class="r">${pct(top3[h.name], 0)}</td>
      <td class="r">${pct(h.p_ai)}</td></tr>`; }).join("")}
    </tbody></table></div>
    <p class="small sub" style="margin:0">「道悪」は、芝の稍重・重・不良での1着-2着-3着-着外の回数です。参考に載せているもので、道悪成績だけで勝率が上がる効果は、過去のレースでは確認できませんでした。</p>
    <p class="small sub" style="margin:0">道悪で数字が動くのは、主に上位の馬の勝率が少し下がり、その分がほかの馬に回るためです。重と不良はほぼ同じ値です。「荒れた馬場」は、足しても予想が良くならなかったので入れていません。</p>
    <p class="small sub" style="margin:0">過去のレースでは、オッズ込みのAIの方が正確でした。印と買い目は、オッズ込みのAIで出しています。馬場を選んでもそちらは変わりません。<a href="#about">計算方法</a></p>`;
}

// --- 出馬表
function sortVal(h, k, rank) {
  if (k === "num") return h.number ?? 99;
  if (k === "odds") return h.odds ?? 9999;
  if (k === "ai") return h.p_ai ?? -1;
  if (k === "fin") return h.finish ?? 99;
  return 0;
}
function sortHead(k, label, cls = "") {
  const s = state.sort;
  return `<th class="sortable ${cls}" data-sort="${k}" aria-sort="${s.key === k ? (s.dir > 0 ? "ascending" : "descending") : "none"}">${label}</th>`;
}

function cardView(r) {
  const marks = marksOf(r.race_id);
  const rank = aiRank(r);
  const fin = done(r);
  const s = state.sort;
  const hs = r.horses.slice().sort((a, b) => s.dir * (sortVal(a, s.key) - sortVal(b, s.key)) || (a.number ?? 0) - (b.number ?? 0));
  const hasNum = r.horses.some((h) => h.number), hasOdds = r.horses.some((h) => h.odds != null), hasBw = r.horses.some((h) => h.bw);
  const cols = 6 + (hasNum ? 2 : 0) + (hasOdds ? 1 : 0) + (hasBw ? 1 : 0) + (r.has_ai ? 1 : 0) + (fin ? 1 : 0);
  const rows = hs.map((h) => {
    const last = h.past[0];
    const ai = rank.has(h.horse_id) ? rank.get(h.horse_id) : null;
    const open = state.open === h.horse_id;
    const p = pOf(h);
    return `<tr class="h ${open ? "open" : ""}" data-horse="${esc(h.horse_id)}">
      <td class="c"><button type="button" class="mark" data-mark="${esc(h.horse_id)}" aria-label="${esc(h.name)}の印">${marks[h.horse_id] || ""}</button></td>
      ${hasNum ? `<td class="wk w${h.frame || 0}">${h.frame ?? ""}</td><td class="num">${h.number ?? ""}</td>` : ""}
      <td><div class="hn">${esc(h.name)}</div>
        <div class="hs">${esc(h.sex ?? "")}${h.age ?? ""} ${h.carried ?? ""}kg <span class="pc-inline">${esc(h.jockey ?? "騎手未定")}${last ? ` 前走${last.finish ?? esc(last.finish_raw ?? "")}着` : ""}</span></div></td>
      <td class="pc"><div>${esc(h.sire ?? "")}</div><div class="hs">母父 ${esc(h.damsire ?? "")}</div></td>
      <td class="pc nw">${esc(h.jockey ?? "未定")}<div class="hs">${esc(h.trainer ?? "")}${h.stable ? `(${esc(h.stable)})` : ""}</div></td>
      ${hasBw ? `<td class="pc r nw">${h.bw ?? ""}${h.bw_diff != null ? `<div class="hs">${h.bw_diff > 0 ? "+" : ""}${h.bw_diff}</div>` : ""}</td>` : ""}
      ${hasOdds ? `<td class="r nw">${h.odds != null ? `<b>${h.odds.toFixed(1)}</b><div class="hs">${h.pop}人気</div>` : ""}</td>` : ""}
      ${r.has_ai ? `<td class="r nw"><div class="pbar">${ai != null && ai < 5 ? `<span class="${ai === 0 ? "ai1" : ""}">${AIMARK[ai]}</span>` : ""}<span class="tr"><i style="width:${Math.min(100, (p ?? 0) * 200)}%"></i></span><b>${pct(p)}</b></div></td>` : ""}
      <td class="pc nw">${last ? `<span class="fin ${last.finish === 1 ? "f1" : ""}">${last.finish ?? esc(last.finish_raw ?? "")}着</span> <span class="hs">${esc(short(last.name))}</span>` : `<span class="sub">初出走</span>`}</td>
      ${fin ? `<td class="c fin ${h.finish === 1 ? "f1" : ""}">${h.finish ?? esc(h.finish_raw ?? "")}</td>` : ""}
    </tr>${open ? `<tr class="detail"><td colspan="${cols}">${detail(h, r)}</td></tr>` : ""}`;
  }).join("");
  return `<div class="tw"><table class="card${hasOdds ? " hasodds" : ""}">
    <thead><tr><th class="c">${term("印")}</th>${hasNum ? `<th class="c">枠</th>${sortHead("num", "馬番", "c")}` : ""}<th>馬名</th>
      <th class="pc">父 / 母父</th><th class="pc">騎手 / 厩舎</th>${hasBw ? `<th class="pc r">馬体重</th>` : ""}
      ${hasOdds ? sortHead("odds", "単勝", "r") : ""}
      ${r.has_ai ? sortHead("ai", "AI勝率", "r") : ""}
      <th class="pc">前走</th>${fin ? sortHead("fin", "着順", "c") : ""}</tr></thead>
    <tbody>${rows}</tbody></table></div>
    <p class="small sub" style="margin:0">馬の行を押すと、成績・血統・近走が開きます。左の${term("印")}を押すと◎○▲△☆を付けられます。${r.has_ai ? `${term("AI勝率")}は1着になる確率の見積もりで、◎○▲△はその上位5頭です（<a href="#about">計算方法</a>）。` : "AI勝率は、いまは今日のレースだけに出しています。"}</p>
    ${builderView(r)}`;
}

// --- 印から買い目を作る（出馬表の下）
const BET_TYPES = ["単勝", "複勝", "馬連", "ワイド", "馬単", "三連複", "三連単"];
const BET_HOW = { "流し": "◎を軸に、○▲△☆へ流す", "ボックス": "印をつけた馬すべての組み合わせ", "フォーメーション": "1列目 ◎○・2列目 ◎○▲・3列目 印すべて" };
const ORDERED = (t) => t === "馬単" || t === "三連単";
const SIZE = (t) => (t === "単勝" || t === "複勝" ? 1 : t.startsWith("三連") ? 3 : 2);
function tickets(type, how, marks, horses) {
  const by = (ms) => horses.filter((h) => ms.includes(marks[h.horse_id]));
  const all = by(["◎", "○", "▲", "△", "☆"]), axis = by(["◎"]);
  const n = SIZE(type);
  if (n === 1) return all.map((h) => [h]);
  let cols;
  if (how === "ボックス") cols = Array(n).fill(all);
  else if (how === "フォーメーション") cols = n === 2 ? [by(["◎", "○"]), all] : [by(["◎", "○"]), by(["◎", "○", "▲"]), all];
  else cols = [axis, ...Array(n - 1).fill(all)];
  const out = [], seen = new Set();
  const walk = (i, cur) => {
    if (i === n) {
      const k = ORDERED(type) ? cur.map((h) => h.horse_id).join(">") : cur.map((h) => h.horse_id).sort().join("|");
      if (!seen.has(k)) { seen.add(k); out.push(ORDERED(type) ? cur : cur.slice().sort((a, b) => (a.number ?? 99) - (b.number ?? 99))); }
      return;
    }
    for (const h of cols[i]) if (!cur.includes(h)) walk(i + 1, [...cur, h]);
  };
  walk(0, []);
  return out;
}
const COMBO_KEY = { "単勝": "win", "複勝": "place", "馬連": "umaren", "ワイド": "wide", "馬単": "umatan", "三連複": "trio", "三連単": "trifecta" };
function ticketOdds(r, type, c) {
  if (c.some((h) => !h.number)) return null;
  const k = c.map((h) => String(h.number).padStart(2, "0")).join("");
  if (type === "単勝") return c[0].odds != null ? [c[0].odds] : null;
  if (type === "複勝") return c[0].place_odds?.[0] != null ? c[0].place_odds : null;
  const o = r.combo?.[COMBO_KEY[type]]?.[k];
  return o == null ? null : Array.isArray(o) ? o : [o];
}
function builderView(r) {
  const marks = marksOf(r.race_id);
  const type = BET_TYPES.includes(state.bet) ? state.bet : "ワイド";
  const how = BET_HOW[state.how] ? state.how : "流し";
  const list = tickets(type, how, marks, r.horses);
  const fin = done(r);
  let back = 0;
  const odds = list.map((c) => ticketOdds(r, type, c));
  const rows = list.map((c, i) => {
    const k = c[0].number ? key(type, c) : null;
    const hit = fin && k && r.payouts.find((p) => p.type === type && p.combo === k);
    if (hit) back += hit.payout;
    const o = odds[i];
    return `<tr class="${hit ? "hit" : ""}"><td class="nw">${c.map((h) => waku(h.frame, h.number ?? "?")).join(`<span class="sep">${ORDERED(type) ? "→" : "-"}</span>`)}</td>
      <td class="small">${c.map((h) => `${marks[h.horse_id] ?? ""}${esc(h.name)}`).join(" / ")}</td>
      <td class="r nw">${o ? `<b>${o[0].toFixed(1)}</b>${o[1] ? `〜${o[1].toFixed(1)}` : ""}倍` : "<span class='sub'>–</span>"}</td>
      ${fin ? `<td class="r nw">${hit ? `<b class="sm">${hit.payout.toLocaleString()}円</b>` : ""}</td>` : ""}</tr>`;
  }).join("");
  const known = odds.filter(Boolean).map((o) => o[0]);
  const marked = r.horses.filter((h) => marks[h.horse_id]).length;
  const empty = !marked ? "印をつけると買い目が出ます。" : SIZE(type) > 1 && how === "流し" && !r.horses.some((h) => marks[h.horse_id] === "◎") ? "流しは◎が必要です。" : "この買い方では組み合わせができません。印を増やしてください。";
  return `<section class="blk builder"><h3>印から買い目を作る</h3>
    <div class="betform">
      <button type="button" class="btn" id="auto">${r.has_ai ? "AIの予想どおりに印をつける" : "人気順に印をつける"}</button><button type="button" class="btn" id="clear">印をすべて消す</button>
    </div>
    <div class="chips"><span class="lab">券種</span>${BET_TYPES.map((t) => `<button type="button" class="chip" data-bet="${t}" aria-pressed="${t === type}">${t}</button>`).join("")}</div>
    ${SIZE(type) > 1 ? `<div class="chips"><span class="lab">買い方</span>${Object.keys(BET_HOW).map((h) => `<button type="button" class="chip" data-how="${h}" aria-pressed="${h === how}">${h}</button>`).join("")}<span class="small sub">　${esc(type === "三連単" && how === "流し" ? "◎を1着に固定し、○▲△☆から2・3着" : type === "馬単" && how === "流し" ? "◎を1着に固定し、○▲△☆へ" : BET_HOW[how])}</span></div>` : `<p class="small sub" style="margin:0">印をつけた馬を1点ずつ買います。</p>`}
    <div class="tot"><b>${list.length}</b>点　${(list.length * 100).toLocaleString()}円（1点100円）${known.length ? `<span class="small sub">　オッズ ${Math.min(...known).toFixed(1)}〜${Math.max(...known).toFixed(1)}倍${r.combo?.time || r.odds_time ? `（${esc((r.combo?.time || r.odds_time).slice(11, 16))}時点）` : ""}</span>` : ""}</div>
    ${list.length ? `<div class="tw"><table class="tix"><thead><tr><th>組み合わせ</th><th>馬</th><th class="r">オッズ</th>${fin ? `<th class="r">払戻</th>` : ""}</tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="sub" style="margin:0">${empty}</p>`}
    ${fin && list.length ? `<div class="tot">払戻 <b>${back.toLocaleString()}</b>円　${term("回収率")} ${Math.round((back / (list.length * 100)) * 100)}%</div>` : ""}
    ${!fin && list.length && !r.combo && SIZE(type) > 1 ? `<p class="small sub" style="margin:0">この券種のオッズはまだ取得していません。</p>` : ""}
  </section>`;
}

// --- the checks a handicapper runs through, per horse
const top3 = (a) => (a ? a[0] + a[1] + a[2] : 0);
const MARKTXT = { "+": "＋", "-": "－", "": "" };
const markCls = (m) => (m === "+" ? "sp" : m === "-" ? "sm" : "sn");
// One row per point a handicapper checks: the horse's situation, and how every
// horse in the same situation has done (3着内率 against the average, 単勝回収率).
function checkTable(list) {
  if (!list?.length) return `<p class="sub small" style="margin:0">過去の出走がないため、比べられる項目がありません。</p>`;
  const rows = list.map((c) => {
    const ratio = c.base ? Math.min(2, c.top3 / c.base) : 1;
    return `<tr><td><div class="ck">${esc(c.k)}</div><div class="cv">${esc(c.v)}</div>${c.d ? `<div class="hs">${esc(c.d)}</div>` : ""}</td>
      <td class="r nw"><b class="${markCls(c.s)}">${pct(c.top3)}</b><div class="cmp" title="平均を縦線で表示"><i style="width:${ratio * 50}%"></i></div><div class="hs">平均${pct(c.base)}・${c.n.toLocaleString()}頭</div></td>
      <td class="r nw pc">${c.roi ?? "–"}%</td>
      <td class="c ${markCls(c.s)}">${MARKTXT[c.s]}</td></tr>`;
  }).join("");
  return `<div class="tw"><table class="chk"><thead><tr><th>項目とこの馬</th><th class="r">同じ条件の馬の${term("3着内率")}</th><th class="r pc">${term("回収率", "単勝回収率")}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
const CHECK_NOTE = "「同じ条件の馬」は、過去5年に同じ状況で走った全馬の成績です。3着内率が平均の1.2倍以上なら＋、0.8倍以下なら－をつけています（300頭以上の項目のみ。脚質・枠・血統は30頭以上、騎手は50回以上）。";

function detail(h, r) {
  const j = h.jockey_rec;
  const rs = h.past.slice(0, 5).map((x) => `<tr><td class="nw">${esc(x.date.slice(2).replaceAll("-", "/"))}</td><td class="nw">${esc(x.venue)}</td>
      <td class="nw">${esc(short(x.name))}</td><td class="nw">${x.surface}${x.distance} ${esc(x.going ?? "")}</td>
      <td class="r nw">${x.field ?? ""}頭${x.pop ?? "-"}人</td><td class="c fin ${x.finish === 1 ? "f1" : ""}">${x.finish ?? esc(x.finish_raw ?? "")}</td>
      <td class="r nw ${x.l3rank === 1 ? "ai1" : ""}">${x.l3 ?? ""}${x.l3rank ? `(${x.l3rank})` : ""}</td><td class="nw">${esc(x.passing ?? "")}</td><td class="nw">${esc(x.jockey ?? "")}</td></tr>`).join("");
  return `<div class="dgrid wide">
    <div><h4>チェック項目</h4>${checkTable(h.checks)}<p class="small sub" style="margin:4px 0 0">${CHECK_NOTE}</p></div>
    <div>
      ${h.p_ai != null ? `<h4>確率</h4><dl class="kv"><dt>${term("AI勝率")}</dt><dd>${pct(h.p_ai)}</dd>${(h.p_top3 ?? h.p_place) != null ? `<dt>${term("3着内率")}</dt><dd>${pct(h.p_top3 ?? h.p_place)}</dd>` : ""}</dl>` : ""}
      <h4 style="margin-top:8px">成績（1着-2着-3着-着外）</h4><dl class="kv">
      <dt>全成績</dt><dd>${rec(h.records.all)}</dd>
      <dt>獲得賞金</dt><dd>${(h.prize ?? 0).toLocaleString()}万円</dd>
      <dt>父</dt><dd>${esc(h.sire ?? "?")} ${lineTag(h.line)}</dd>
      <dt>母父</dt><dd>${esc(h.damsire ?? "?")}</dd>
      <dt>厩舎</dt><dd>${esc(h.trainer ?? "")}${h.stable ? `（${esc(h.stable)}）` : ""}</dd></dl>
    </div>
  </div>
  ${rs ? `<div class="tw mini"><table><thead><tr><th>日付</th><th>場</th><th>レース</th><th>距離</th><th class="r">頭数/人気</th><th class="c">着</th><th class="r">${term("上がり")}</th><th>${term("通過")}</th><th>騎手</th></tr></thead><tbody>${rs}</tbody></table></div>` : ""}`;
}

// --- 見どころ
function trendFacts(r) {
  const t = r.trends;
  if (!t.runs) return [];
  const best = (rows, min = 8) => rows.filter((x) => x.n >= min).sort((a, b) => b.top3 - a.top3)[0];
  const bs = best(t.style);
  const avg = (xs) => xs.reduce((s, x) => s + x.top3 * x.n, 0) / Math.max(1, xs.reduce((s, x) => s + x.n, 0));
  const inner = avg(t.frame.filter((x) => x.key <= 4)), outer = avg(t.frame.filter((x) => x.key >= 5));
  const p1 = t.popularity.find((x) => x.key === "1");
  return [
    bs && `${term("脚質")}は${bs.key}の3着内率がいちばん高い（${pct(bs.top3, 0)}）。`,
    `内枠（1〜4枠）の3着内率は${pct(inner, 0)}、外枠（5〜8枠）は${pct(outer, 0)}。`,
    p1 && `1番人気は${p1.n}回で${Math.round(p1.win * p1.n)}勝、3着内率${pct(p1.top3, 0)}。`,
    t.winner_l3 && `勝ち馬の${term("上がり")}は平均${t.winner_l3}秒。`,
  ].filter(Boolean);
}

function lookView(r) {
  const rank = aiRank(r);
  const mk = (h) => (rank.has(h.horse_id) && rank.get(h.horse_id) < 5 ? `<span class="${rank.get(h.horse_id) === 0 ? "ai1" : ""}">${AIMARK[rank.get(h.horse_id)]}</span>` : "");
  const st = Object.fromEntries((r.trends.style || []).map((x) => [x.key, x]));
  const lineup = ["逃げ", "先行", "差し", "追込"].map((s) => {
    const hs = r.horses.filter((h) => h.style === s);
    return `<tr><th>${s}<div class="hs">${hs.length}頭</div></th><td>${hs.map((h) => `<span class="lu">${h.number ? `<span class="waku w${h.frame}">${h.number}</span> ` : ""}${esc(h.name)}${mk(h) ? " " + mk(h) : ""}</span>`).join("") || `<span class="sub">なし</span>`}</td>
      <td class="r nw">${st[s] ? `${pct(st[s].top3, 0)}<div class="hs">${st[s].n}頭</div>` : "–"}</td></tr>`;
  }).join("");
  const scored = r.horses.map((h) => ({ h, plus: (h.checks || []).filter((x) => x.s === "+"), minus: (h.checks || []).filter((x) => x.s === "-") }));
  const net = (x) => x.plus.length - x.minus.length;
  const pick = scored.filter((x) => net(x) >= 2).sort((a, b) => net(b) - net(a) || (a.h.pop ?? 99) - (b.h.pop ?? 99)).slice(0, 6);
  const shaky = scored.filter((x) => x.h.pop && x.h.pop <= 3 && x.minus.length >= 2);
  const item = (c) => `<div><span class="${markCls(c.s)}">${MARKTXT[c.s]}</span>${esc(c.k)}「${esc(c.v)}」 3着内率${pct(c.top3, 0)}（平均${pct(c.base, 0)}）</div>`;
  const row = (x) => `<tr><td class="nw">${x.h.number ? `<span class="waku w${x.h.frame}">${x.h.number}</span> ` : ""}<b>${esc(x.h.name)}</b> ${mk(x.h)}
      ${x.h.pop ? `<div class="hs">${x.h.pop}人気</div>` : ""}${x.h.finish ? `<div class="hs">結果 ${x.h.finish}着</div>` : ""}</td>
    <td class="small">${x.plus.map(item).join("")}${x.minus.map(item).join("")}</td></tr>`;
  const facts = trendFacts(r);
  return `${babaBlock(r)}<section class="blk"><h3>脚質ごとの顔ぶれ</h3>
      <div class="tw"><table class="lineup"><thead><tr><th>${term("脚質")}</th><th>出走馬</th><th class="r">このコースの3着内率</th></tr></thead><tbody>${lineup}</tbody></table></div>
      <p class="small sub" style="margin:0">脚質は近5走で最初のコーナーを何番手で回ったかの最多。3着内率は過去5年のこのコースの値です。</p></section>
    ${facts.length ? `<section class="blk"><h3>このコースの傾向（過去5年）</h3><ul class="facts">${facts.map((x) => `<li>${x}</li>`).join("")}</ul></section>` : ""}
    <section class="blk"><h3>データ上の好材料が多い馬</h3>
      ${pick.length ? `<div class="tw"><table class="picks"><tbody>${pick.map(row).join("")}</tbody></table></div>` : `<p class="sub" style="margin:0">＋が－より2つ以上多い馬はいません。</p>`}</section>
    ${shaky.length ? `<section class="blk"><h3>人気でも－が2つ以上ある馬</h3><div class="tw"><table class="picks"><tbody>${shaky.map(row).join("")}</tbody></table></div></section>` : ""}
    <p class="small sub" style="margin:0">${CHECK_NOTE}各馬の全項目は、出馬表で馬の行を押すと見られます。</p>`;
}

// --- 馬柱
function ppView(r) {
  const hs = r.horses.slice().sort((a, b) => (a.number ?? 0) - (b.number ?? 0) || (b.p_ai ?? 0) - (a.p_ai ?? 0));
  const cell = (x) => {
    if (!x) return `<td></td>`;
    const t = x.finish && x.finish <= 3 ? "t" + x.finish : "";
    return `<td class="${t}"><div class="top"><span>${esc(x.date.slice(2).replaceAll("-", "."))} ${esc(x.venue)}</span><span class="rk">${x.finish ?? esc(x.finish_raw ?? "")}</span></div>
      <div class="rc" title="${esc(x.name)}">${esc(short(x.name))}</div>
      <div>${x.surface}${x.distance} ${esc(x.going ?? "")} ${x.field ?? ""}頭 ${x.pop ?? "-"}人</div>
      <div><span class="${x.l3rank === 1 ? "l3a" : ""}">上${x.l3 ?? "-"}(${x.l3rank ?? "-"})</span> ${esc(x.passing ?? "")}</div>
      <div>${esc(x.jockey ?? "")} ${x.carried ?? ""} ${x.behind != null && x.behind > 0 ? `差${x.behind}` : ""}</div></td>`;
  };
  const rows = hs.map((h) => `<tr><td class="wk w${h.frame || 0}">${h.number ?? ""}</td>
    <td class="hcol"><div class="hn">${esc(h.name)}</div><div class="hs">${esc(h.sex ?? "")}${h.age ?? ""} ${h.carried ?? ""} ${esc(h.jockey ?? "")}</div>
      <div class="hs">${esc(h.sire ?? "")} ${lineTag(h.line)}</div>${h.odds != null ? `<div class="hs">${h.odds}倍 ${h.pop}人気</div>` : ""}</td>
    ${[0, 1, 2, 3, 4].map((i) => cell(h.past[i])).join("")}</tr>`).join("");
  return `<div class="tw"><table class="pp"><thead><tr><th>番</th><th>馬名</th><th>前走</th><th>2走前</th><th>3走前</th><th>4走前</th><th>5走前</th></tr></thead>
    <tbody>${rows}</tbody></table></div>
    <p class="small sub" style="margin:0">着順の背景：1着は赤、2着は青、3着は緑。「上」は${term("上がり")}、赤字はメンバー最速。「差」は勝ち馬との${term("着差", "タイム差")}。</p>`;
}

// --- 展開 (the race replay, the same component as theater/)
let theaterLoaded = false;
let pixelLoaded = false;
function theaterView(r) {
  if (r.pixel) {
    if (!pixelLoaded) {
      pixelLoaded = true;
      const s = document.createElement("script");
      s.type = "module"; s.src = "pixel-race/pixel-race.js";
      document.head.appendChild(s);
    }
    const drawn = r.horses.some((h) => h.number);
    return `<p class="small sub" style="margin:0">中継風のドット絵で、このレースを走らせます。カメラは横・正面・後ろ・スタンド・ドローン・騎手目線から選べ、今がカーブか直線かも画面に出ます。馬の能力は、過去の着差・斤量・相手とレースの格に、騎手の成績と馬の年齢を加えて出しています。AIの予想、オッズ、人気は使っていません。走るたびに結果は変わります。${drawn ? "枠は発表どおりです。" : "枠順は未発表なので、毎回くじで決めています。"}${r.pixel_note ? `<b>${esc(r.pixel_note)}</b>` : ""}</p>
    <div class="pixel"><pixel-race src="${esc(r.pixel)}"></pixel-race></div>`;
  }
  if (r.replay) {
    return `<p class="small sub" style="margin:0">各馬の巡航速度・スタミナ・最高速度・脚質と枠順でコースを走らせます。勝率はどこにも入力しておらず、「1000回走らせる」の勝率は走らせた結果を数えたものです（AI予想タブの「展開シミュ」と同じしくみ）。馬場は今日の発表に合わせてあり、再現の中で切り替えられます。</p>
    <iframe class="replay" src="${esc(r.replay)}" title="レース再現" loading="lazy"></iframe>`;
  }
  if (!theaterLoaded) {
    theaterLoaded = true;
    const s = document.createElement("script");
    s.type = "module"; s.src = "theater/player.js";
    document.head.appendChild(s);
  }
  return `<p class="small sub" style="margin:0">各馬の${term("脚質")}・末脚・スタミナでコースを走らせます。「もう一回」で毎回違うレースになり、何千回も走らせるとAI勝率どおりの割合で勝つように合わせてあります。ペースや馬場を変えると、得意不得意で勝率が動きます。</p>
    <div class="theater"><race-theater src="${esc(r.theater)}"></race-theater></div>`;
}

// The replay is its own page in a frame; grow the frame to the page's height.
function fitReplay() {
  const f = document.querySelector("iframe.replay");
  if (!f) return;
  const fit = () => { try { f.style.height = f.contentDocument.documentElement.scrollHeight + "px"; } catch { /* keep the CSS height */ } };
  f.addEventListener("load", () => {
    fit();
    try { new ResizeObserver(fit).observe(f.contentDocument.body); } catch { /* not same-origin */ }
  });
}

// --- AI予想
function aiView(r) {
  if (r.pre && r.ai_odds && state.aikind === "pre") return aiSwitch(r) + preView(r);
  const hs = r.horses.filter((h) => h.p_ai != null).sort((a, b) => b.p_ai - a.p_ai);
  const max = Math.max(...hs.map((h) => Math.max(h.p_ai, h.p_market ?? 0)), 0.01);
  const hasNum = hs.some((h) => h.number), hasOdds = hs.some((h) => h.odds);
  const hasAb = hs.some((h) => h.p_ability != null), hasSim = hs.some((h) => h.sim);
  const simSame = hasSim && hs.every((h) => !h.sim || Math.abs(h.sim.win - h.p_ai) < 0.002);  // the sim is the AI itself: show only the going columns
  const ev = (h) => (h.odds ? h.p_ai * h.odds : null);
  const rows = hs.map((h, i) => {
    const e = ev(h);
    const pm = (h.checks || []).filter((c) => c.s === "+").length, mm = (h.checks || []).filter((c) => c.s === "-").length;
    return `<tr><td class="c ${i === 0 ? "ai1" : ""}">${i < 5 ? AIMARK[i] : ""}</td>
    ${hasNum ? `<td class="wk w${h.frame || 0}">${h.number ?? ""}</td>` : ""}
    <td><div class="hn">${esc(h.name)}</div><div class="hs">${esc(h.jockey ?? "")}</div></td>
    ${hasOdds ? `<td class="r nw">${h.odds ?? "–"}<div class="hs">${h.pop ?? "-"}人気</div></td>` : ""}
    <td class="r nw"><div class="pbar"><span class="tr wide"><i style="width:${(h.p_ai / max) * 100}%"></i></span><b>${pct(h.p_ai)}</b></div>
      ${h.p_market != null ? `<div class="pbar mk"><span class="tr wide"><i style="width:${(h.p_market / max) * 100}%"></i></span><span class="hs">人気 ${pct(h.p_market)}</span></div>` : ""}</td>
    ${hasSim && simSame ? `<td class="r nw">${h.sim?.win_soft != null ? `${pct(h.sim.win_soft)}<div class="hs">重 ${pct(h.sim.win_heavy)}</div>` : "–"}</td>` : ""}
    ${hasSim && !simSame ? `<td class="r nw">${h.sim ? `<b>${pct(h.sim.win)}</b>${h.sim.win_soft != null ? `<div class="hs pc">稍重${pct(h.sim.win_soft, 0)}・重${pct(h.sim.win_heavy, 0)}</div>` : ""}` : "–"}</td>` : ""}
    ${hasAb ? `<td class="r pc">${pct(h.p_ability)}</td>` : ""}
    ${hasOdds ? `<td class="r nw ${e >= 1.1 ? "sp" : ""}">${e != null ? e.toFixed(2) : "–"}</td>` : `<td class="r nw pc">${(1 / h.p_ai).toFixed(1)}<span class="hs">倍</span></td>`}
    <td class="r">${pct(h.p_top3 ?? h.sim?.place ?? h.p_place ?? h.p_sim_place, 0)}</td>
    <td class="c pc nw"><span class="sp">${pm ? "＋" + pm : ""}</span> <span class="sm">${mm ? "－" + mm : ""}</span></td></tr>`;
  }).join("");
  const value = hasOdds ? hs.filter((h) => ev(h) >= 1.1 && h.p_ai >= 0.03) : [];
  const gap = hasAb && hasOdds ? hs.filter((h) => h.p_market >= 0.03 || h.p_ability >= 0.05).sort((a, b) => Math.abs(b.p_ability - b.p_market) - Math.abs(a.p_ability - a.p_market)).slice(0, 2) : [];
  return `${aiSwitch(r)}${hasOdds ? `<p style="margin:0">${value.length ? `AI勝率×単勝オッズが1.1を超えるのは ${value.map((h) => `<b>${h.number ?? ""} ${esc(h.name)}</b>（${ev(h).toFixed(2)}）`).join("、")} です。` : "AI勝率×単勝オッズが1.1を超える馬はいません。"}
    ${gap.length ? `過去の走りだけで見たAIと人気の差が大きいのは ${gap.map((h) => `<b>${esc(h.name)}</b>（走りだけ${pct(h.p_ability, 0)}・人気${pct(h.p_market, 0)}）`).join("、")}。` : ""}
    ${r.odds_time ? `<span class="small sub">オッズは${esc(r.odds_time.slice(5, 16).replace("-", "/"))}時点</span>` : ""}
    ${done(r) ? "" : `<button type="button" class="linkbtn" data-tab="bet">買い目タブ</button>に、オッズとAI勝率から見た券種ごとの買い方があります。`}</p>` : ""}
    <div class="tw"><table class="aitab"><thead><tr><th class="c">印</th>${hasNum ? `<th class="c">番</th>` : ""}<th>馬名</th>${hasOdds ? `<th class="r">単勝</th>` : ""}<th class="r">${term("AI勝率")}<div class="hs pc">下段は人気から見た勝率</div></th>${hasSim && simSame ? `<th class="r">稍重なら<div class="hs">重なら</div></th>` : ""}${hasSim && !simSame ? `<th class="r">${r.ai_note ? "展開シミュ<div class=\"hs\">別のAI</div>" : `展開シミュ<div class="hs">${hs.some((h) => h.sim?.win_soft != null) ? "枠順・道悪込み" : "枠順・ペース込み"}</div>`}</th>` : ""}${hasAb ? `<th class="r pc">走りだけ<div class="hs">オッズなしのAI</div></th>` : ""}${hasOdds ? `<th class="r">${term("期待値")}</th>` : `<th class="r pc">${term("適正オッズ")}</th>`}<th class="r">${term("3着内率")}</th><th class="c pc">データ</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${consensusView(r, hs)}
    ${outlookView(r, hs)}
    ${hasOdds ? "" : fairView(r, hs)}
    <p class="small sub" style="margin:0">${r.ai_note ? r.ai_note + " " : r.pipeline ? `AI勝率は、オッズを使わない新しい予想パイプラインの値です。過去の走りから出した基礎能力に、距離・コース・馬場・騎手などの条件適性と調教評価を足し、枠と脚質からの位置取り、ペース、前日までの馬場傾向を入れて、このレースを重馬場で10万回走らせて数えました。下段の「人気から見た勝率」は単勝オッズの逆数を合計100%に直した値です。「展開シミュ」の下段は、同じ計算を稍重と重でそれぞれ10万回やり直した勝率です（上段と3着内率は重）。${r.theater ? `<button type="button" class="linkbtn" data-tab="race">展開タブ</button>のレース再生は、このAI勝率どおりに勝つよう強さを合わせた別のシミュレーターです。` : ""}` : `AI勝率は、オッズを出発点に、過去の走りやペースの有利不利からオッズのずれを直した値です。「走りだけ」はオッズを使わず過去の走りだけで出した勝率で、人気とどれだけ違う見方をしているかの参考です（こちらは本命の的中率が1番人気より低い）。「人気から見た勝率」は単勝オッズの逆数を合計100%に直した値です。${hasSim ? `「展開シミュ」は勝率を入力に使わず、馬ごとのスタミナ・末脚・脚質と枠順、道悪の得意不得意からレースを稍重と重で各6000回走らせて数えた勝率です（過去350レースの検証で強気すぎた分をならした値）。` : ""}${hasSim ? "3着内率もこのシミュレーションの値です。" : ""}${r.replay ? `<button type="button" class="linkbtn" data-tab="race">レース再現タブ</button>で、このシミュレーションのレースを1回ずつ見られます。` : r.theater ? `<button type="button" class="linkbtn" data-tab="race">展開タブ</button>のレース再生は、AI勝率どおりに勝つよう強さを合わせた別のシミュレーターです${hasSim ? "" : "（3着内率はその結果）"}。` : ""}`}データの＋－は出馬表のチェック項目の数です。<a href="#about">計算方法</a></p>`;
}

// --- 過去の傾向 (featured race): past runnings grouped by gate, popularity, age...
function trendView(r) {
  const T = state.trends;
  if (!T) return `<p class="sub">傾向データを読み込めませんでした。</p>`;
  const base = T.base_top3;
  const tbl = (t) => {
    const max = Math.max(...t.rows.map((x) => x.rate3), 0.01);
    return `<section class="blk"><h3>${esc(t.label)}別</h3><div class="tw"><table class="trend"><thead><tr><th></th><th class="r">3着内</th><th class="r">勝ち</th><th class="r">出走</th></tr></thead><tbody>
    ${t.rows.map((x) => `<tr><td class="nw">${esc(x.key)}</td><td class="r nw"><div class="pbar"><span class="tr wide"><i class="${x.rate3 >= base * 1.3 ? "hi" : x.rate3 <= base * 0.7 ? "lo" : ""}" style="width:${(x.rate3 / max) * 100}%"></i></span><b>${pct(x.rate3, 0)}</b></div></td><td class="r">${x.win}</td><td class="r sub">${x.n}</td></tr>`).join("")}
    </tbody></table></div></section>`;
  };
  const LBL = Object.fromEntries(T.tables.map((t) => [t.key, t.label]));
  const byName = new Map(r.horses.map((h) => [h.name, h]));
  const rows = T.runners.slice().sort((a, b) => b.score - a.score || (byName.get(b.name)?.p_ai ?? 0) - (byName.get(a.name)?.p_ai ?? 0)).map((x) => {
    const h = byName.get(x.name) || {};
    const chips = x.marks.filter((m) => m.sign).map((m) => `<span class="chip ${m.sign > 0 ? "up" : "dn"}">${m.sign > 0 ? "＋" : "－"}${esc(LBL[m.key])} ${esc(m.value)}<small> ${pct(m.rate3, 0)}</small></span>`).join("");
    return `<tr><td class="nw">${h.number ? waku(h.frame, h.number) + " " : ""}<b>${esc(x.name)}</b><div class="hs">前走 ${esc(x.prev_race ?? "–")}</div></td>
      <td class="c nw"><b class="${x.score > 0 ? "sp" : x.score < 0 ? "sm" : ""}">${x.score > 0 ? "+" : ""}${x.score}</b></td><td>${chips || `<span class="sub small">平均的</span>`}</td></tr>`;
  }).join("");
  const pod = T.podium.map((p) => `<tr><td class="nw">${p.year}<div class="hs">${esc(p.going ?? "")}</div></td>${p.horses.map((h) => `<td><b>${esc(h.name)}</b><div class="hs">${h.pop ?? "-"}番人気・${h.age}歳・${h.number}番<br>${esc(h.prev)}</div></td>`).join("")}</tr>`).join("");
  return `<p style="margin:0">${esc(T.years)}の${T.n_races}回の${esc(short(title(r)))}で、3着以内に入った馬の共通点です。全体の3着内率は<b>${pct(base, 0)}</b>で、その1.3倍以上を＋（緑）、0.7倍以下を－（赤）にしています。</p>
    <section class="blk"><h3>今年の出走馬と過去の傾向</h3>
    <div class="tw"><table class="trendfit"><thead><tr><th>馬</th><th class="c">合計</th><th>当てはまる傾向（過去の3着内率）</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="small sub" style="margin:4px 0 0">${r.horses.some((h) => h.number) ? "" : "馬番は枠順の発表後に入ります。"}出走が8頭未満の区分は使っていません。過去11回だけの数なので、偶然の偏りも含みます。AI勝率とは別の、昔ながらの「傾向読み」の参考です。</p></section>
    ${T.tables.map(tbl).join("")}
    <section class="blk"><h3>過去の1〜3着</h3><div class="tw"><table class="podium"><thead><tr><th>年</th><th>1着</th><th>2着</th><th>3着</th></tr></thead><tbody>${pod}</tbody></table></div>
    <p class="small sub" style="margin:4px 0 0">前走は「レース名 着順」です。</p></section>`;
}

// A short read on each of the AI's top six: the numbers, where the yardsticks
// disagree, and the card's strongest plus and minus points.
function outlookView(r, hs) {
  if (done(r) || hs.length < 6) return "";
  const T = state.trends?.runners ? new Map(state.trends.runners.map((x) => [x.name, x])) : new Map();
  const LBL = Object.fromEntries((state.trends?.tables || []).map((t) => [t.key, t.label]));
  const simRank = new Map(hs.filter((h) => h.sim).slice().sort((a, b) => b.sim.win - a.sim.win).map((h, i) => [h, i + 1]));
  const card = (h, i) => {
    const notes = [];
    const sr = simRank.get(h);
    if (sr && Math.abs(sr - (i + 1)) >= 3) notes.push(sr > i + 1 ? `展開シミュでは${sr}位と低め（位置取りやペースで不利と見ています）` : `展開シミュでは${sr}位と高め（位置取りやペースで有利と見ています）`);
    const t = T.get(h.name);
    const up = (t?.marks || []).filter((m) => m.sign > 0).map((m) => `${LBL[m.key] || ""}「${m.value}」`);
    const dn = (t?.marks || []).filter((m) => m.sign < 0).map((m) => `${LBL[m.key] || ""}「${m.value}」`);
    if (up.length) notes.push(`過去の有馬記念でよく来る形：${up.join("・")}`);
    if (dn.length) notes.push(`過去の有馬記念で来にくい形：${dn.join("・")}`);
    const plus = (h.checks || []).filter((c) => c.s === "+").sort((a, b) => b.top3 / b.base - a.top3 / a.base).slice(0, 2);
    const minus = (h.checks || []).filter((c) => c.s === "-").sort((a, b) => a.top3 / a.base - b.top3 / b.base).slice(0, 2);
    const ck = (c, sg) => `<li class="${sg === "+" ? "sp" : "sm"}">${sg === "+" ? "＋" : "－"}${esc(c.k)}：${esc(c.d || c.v)}<span class="sub">（同じ条件の3着内率${pct(c.top3, 0)}）</span></li>`;
    return `<div class="olk"><div class="olk-h"><span class="${i === 0 ? "ai1" : ""}">${AIMARK[i] || ""}</span>${h.number ? waku(h.frame, h.number) : ""}<b>${esc(h.name)}</b>
      <span class="olk-n">勝${pct(h.p_ai, 0)}・3着内${pct(h.p_top3 ?? h.sim?.place, 0)}</span></div>
      <div class="small sub">${esc(h.style ?? "")}・${esc(h.jockey ?? "")}・通算${h.records ? rec(h.records.all) : "–"}・中山芝${h.records ? rec(h.records.course) : "–"}・2500m前後${h.records ? rec(h.records.band) : "–"}</div>
      ${notes.length ? `<ul class="small">${notes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      ${plus.length || minus.length ? `<ul class="small ck">${plus.map((c) => ck(c, "+")).join("")}${minus.map((c) => ck(c, "-")).join("")}</ul>` : ""}</div>`;
  };
  return `<section class="blk"><h3>上位6頭の見立て</h3><div class="olks">${hs.slice(0, 6).map(card).join("")}</div>
    <p class="small sub" style="margin:2px 0 0">成績は1着-2着-3着-着外の回数。「2500m前後」は今回と同じ距離帯の芝。＋－は出馬表のチェック項目のうち、平均との差が大きいものです。</p></section>`;
}

// Several yardsticks side by side: each horse's rank by the AI, the race
// simulation, the market, past-running trends and the card's +/- checks.
function consensusView(r, hs) {
  const T = state.trends?.runners ? new Map(state.trends.runners.map((x) => [x.name, x.score])) : null;
  const cols = [["AI", (h) => h.p_ai], ["シミュ", (h) => h.sim?.win], ["人気", (h) => h.p_market], ["傾向", T && ((h) => T.get(h.name))],
    ["データ", (h) => (h.checks || []).reduce((a, c) => a + (c.s === "+" ? 1 : c.s === "-" ? -1 : 0), 0)]]
    .filter(([, f]) => f && hs.some((h) => f(h) != null) && new Set(hs.map((h) => f(h))).size > 1);
  if (cols.length < 3) return "";
  const rank = cols.map(([, f]) => { const v = hs.map((h) => f(h) ?? -1e9); return v.map((x) => 1 + v.filter((y) => y > x).length); });
  const avg = hs.map((h, i) => rank.reduce((a, rk) => a + rk[i], 0) / cols.length);
  const order = hs.map((h, i) => i).sort((a, b) => avg[a] - avg[b]).slice(0, 8);
  const cell = (k) => `<td class="c"><span class="rk rk${k <= 3 ? k : 0}">${k}</span></td>`;
  return `<section class="blk"><h3>物差しごとの順位（総合の上位8頭）</h3>
    <div class="tw"><table class="mini cons"><thead><tr><th>馬</th>${cols.map(([l]) => `<th class="c">${l}</th>`).join("")}<th class="c">平均</th></tr></thead><tbody>
    ${order.map((i) => `<tr><td class="nw">${hs[i].number ? waku(hs[i].frame, hs[i].number) + " " : ""}${esc(short(hs[i].name))}</td>${rank.map((rk) => cell(rk[i])).join("")}<td class="c"><b>${avg[i].toFixed(1)}</b></td></tr>`).join("")}
    </tbody></table></div>
    <p class="small sub" style="margin:2px 0 0">それぞれの物差しで何番目に高いかです（1〜3位に色）。物差しが違っても上位に来る馬ほど、どの見方でも評価が固い馬です。${hs.some((h) => h.sim) ? "「シミュ」は展開シミュ、" : ""}「傾向」は過去の傾向タブの合計、「データ」は出馬表のチェック項目の＋と－の差です。</p></section>`;
}

// Before the odds are out: the odds at which each bet breaks even on the AI's numbers
function fairView(r, hs) {
  if (hs.length < 3) return "";
  const sum = hs.reduce((a, h) => a + h.p_ai, 0), p = hs.map((h) => h.p_ai / sum), hv = harville(p);
  const nm = (h) => `${h.number ? waku(h.frame, h.number) + " " : ""}${esc(short(h.name))}`;
  const pairs = (prob) => Object.entries(prob).map(([k, q]) => { const [i, j] = k.split("|").map(Number); return { a: hs[i], b: hs[j], q }; })
    .sort((x, y) => y.q - x.q).slice(0, 6);
  const tri = [];
  for (let i = 0; i < Math.min(hs.length, 8); i++) for (let j = i + 1; j < Math.min(hs.length, 8); j++) for (let l = j + 1; l < Math.min(hs.length, 8); l++) {
    let q = 0;
    for (const [a, b, c] of [[i, j, l], [i, l, j], [j, i, l], [j, l, i], [l, i, j], [l, j, i]]) q += p[a] * p[b] / (1 - p[a]) * p[c] / (1 - p[a] - p[b]);
    tri.push({ hs: [hs[i], hs[j], hs[l]], q });
  }
  tri.sort((x, y) => y.q - x.q);
  const row = (label, q) => `<tr><td>${label.replace(" ", "<br>")}</td><td class="r">${pct(q)}</td><td class="r"><b>${(1 / q).toFixed(1)}</b>倍</td></tr>`;
  return `<section class="blk"><h3>オッズが出る前に：この倍率より高ければ買い</h3>
    <p class="small" style="margin:0 0 4px">「適正オッズ」は当たる確率の逆数で、AIの見立てで損得なしになる倍率です。実際のオッズがこれより高ければ、AIから見て割のいい馬券です。</p>
    <div class="tw"><table class="mini fair" style="margin:0"><thead><tr><th>買い目</th><th class="r">確率</th><th class="r">適正オッズ</th></tr></thead><tbody>
    ${pairs(hv.pair2).map((x) => row(`馬連 ${nm(x.a)}・${nm(x.b)}`, x.q)).join("")}
    ${pairs(hv.pair3).slice(0, 4).map((x) => row(`ワイド ${nm(x.a)}・${nm(x.b)}`, x.q)).join("")}
    ${tri.slice(0, 5).map((x) => row(`三連複 ${x.hs.map(nm).join("・")}`, x.q)).join("")}
    </tbody></table></div>
    <p class="small sub" style="margin:2px 0 0">組み合わせの確率はAI勝率から「1着の馬を除いた残りで2着を決める」計算で出した近似です。</p></section>`;
}

// If rain turns the track heavy: horses that gain or lose, from the wet-track study
function wetTable(r) {
  const hs = r.horses.filter((h) => h.wet && h.wet.grade !== "0");
  if (!hs.length) return "";
  const row = (h) => `<tr><td class="c ${h.wet.grade === "+" ? "sp" : "sm"}">${h.wet.grade === "+" ? "＋" : "－"}</td><td class="nw">${h.number ? waku(h.frame, h.number) + " " : ""}${esc(h.name)}</td><td class="small">${esc(h.wet.why)}</td></tr>`;
  const up = hs.filter((h) => h.wet.grade === "+"), down = hs.filter((h) => h.wet.grade === "-");
  return `<h4 style="margin:10px 0 4px">雨で重・不良になった場合</h4>
    <p class="small" style="margin:0 0 4px">稍重までなら良馬場とほぼ同じ結果です（京都芝3000mの2025年・稍重の勝ち時計は良の平均と同じ）。重・不良では時計が大きくかかり、京都の長距離では上がり最速の馬が勝つ割合が45%から61%に上がります。</p>
    <div class="tw"><table class="picks"><tbody>${[...up, ...down].map(row).join("")}</tbody></table></div>
    <p class="small sub" style="margin:0">＋は道悪の実績や血統から重以上で評価を上げられる馬、－は下げる馬です（過去の道悪成績と父・母父の産駒が重・不良で人気よりどれだけ走ったかから判定）。</p>`;
}

const GOING = { "稍": "稍重", "不": "不良" };
function babaBlock(r) {
  const b = r.baba, f = r.forecast;
  if (!b && !f) return "";
  const prev = (b?.day_before || []);
  const turf = prev.filter((x) => x.surface === "芝"), last = prev[prev.length - 1];
  const now = turf.length ? turf[turf.length - 1] : null;
  const day = (b?.same_day || []), dturf = day.filter((x) => x.surface === "芝"), dnow = dturf[dturf.length - 1];
  return `<section class="blk"><h3>馬場と天気</h3>
    <dl class="kv">
      ${dnow ? `<dt>当日（日）の${esc(r.venue)}</dt><dd><b>芝 ${esc(GOING[dnow.going] ?? dnow.going)}</b>・天候 ${esc(day[day.length - 1].weather)}<span class="small sub">（${dnow.reported ? `${esc(dnow.reported)}。` : ""}${r.going_time ? `${esc(r.going_time)}に取得した` : ""}netkeibaの各レースの発表。${dturf.map((x) => `${x.r}R ${GOING[x.going] ?? x.going}`).join("・")}）</span></dd>` : ""}
      ${now ? `<dt>前日（土）の${esc(r.venue)}</dt><dd><b>芝 ${esc(GOING[now.going] ?? now.going)}</b>・天候 ${esc(last.weather)}<span class="small sub">（${last.r}Rの発表。${turf.map((x) => `${x.r}R ${GOING[x.going] ?? x.going}`).join("・")}）</span></dd>` : ""}
      ${f ? `<dt>当日（日）の予報</dt><dd><b>${esc(f.text)}</b><span class="small sub">（${esc(f.as_of)}時点、${f.sources.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}</a>`).join("・")}）</span></dd>` : ""}
      ${b?.moisture ? `<dt>芝の含水率</dt><dd>ゴール前 ${b.moisture.turf[0]}%・4コーナー ${b.moisture.turf[1]}%<span class="small sub">（JRA発表の最新値${b.as_of ? `、${esc(b.as_of)}` : ""}）</span></dd>` : ""}
      ${b?.course ? `<dt>使用コース</dt><dd>${esc(b.course)}</dd>` : ""}
      ${b?.turf_note ? `<dt>芝の様子</dt><dd>${esc(b.turf_note)}</dd>` : ""}
    </dl>
    ${dnow ? `<p style="margin:0">今日の${esc(r.venue)}芝は<b>${esc(GOING[dnow.going] ?? dnow.going)}</b>の発表です（${dnow.r}Rの時点）。${["重", "不"].includes(dnow.going) ? (r.pipeline ? "AI予想タブのAI勝率は重馬場で計算した値なので、そのまま見てください。" : `下の「雨で重・不良になった場合」の表がそのまま当てはまります。${r.horses.some((h) => h.sim) ? "AI予想タブの「展開シミュ」は稍重と重の平均なので、重の列（下段）を重く見てください。" : ""}`) : dnow.going === "良" ? `${r.pipeline ? "AI予想タブのAI勝率は雨で重になる前提で計算しています。良馬場のままなら少し割り引いて見てください。" : (dturf.some((x) => x.going !== "良") ? "朝の道悪から良まで回復しました。" : "良馬場です。")}${!r.pipeline && r.horses.some((h) => h.sim) ? "AI予想タブの「展開シミュ」は稍重と重で計算したもので、良馬場では計算していません。シミュの数字は参考程度に見てください。" : ""}` : dnow.going === "稍" ? `${dturf.some((x) => x.going === "重") ? "朝の重から回復してきています。" : ""}${r.pipeline ? "雨が続く予報なので、AI予想タブのAI勝率は重馬場で計算しています。稍重で計算した勝率も「展開シミュ」の下段にあり、順位はほぼ変わりません。" : r.horses.some((h) => h.sim) ? "AI予想タブの「展開シミュ」は稍重と重の平均なので、稍重の列（上段）を重く見てください。" : ""}` : ""}</p>` : now ? `<p style="margin:0">前日（土）の${esc(r.venue)}芝は<b>${esc(GOING[now.going] ?? now.going)}</b>でした。${b?.turf ? `JRAの発表（${esc(b.as_of || "")}）も芝${esc(b.turf)}です。` : ""}当日の芝のレースが終わると、ここに当日の発表が出ます。</p>` : ""}
    ${wetTable(r)}</section>`;
}

// --- コースデータ
function barRows(rows, label, best) {
  const max = Math.max(0.01, ...rows.map((x) => x.top3 ?? 0));
  return rows.map((x) => `<tr><td class="nw">${label(x)}</td>
    <td class="barcell"><div class="hb"><span class="tr"><i class="${x.key === best ? "hi" : ""}" style="width:${((x.top3 ?? 0) / max) * 100}%"></i></span></div></td>
    <td class="r nw">${pct(x.top3, 0)}</td><td class="r nw">${pct(x.win, 0)}</td><td class="r nw sub">${x.n}</td></tr>`).join("");
}
function dataTable(title, rows, label, best) {
  return `<section class="blk"><h3>${title}</h3><div class="tw"><table><thead><tr><th></th><th></th><th class="r">3着内</th><th class="r">勝率</th><th class="r">頭数</th></tr></thead>
    <tbody>${barRows(rows, label, best)}</tbody></table></div></section>`;
}
function dataView(r) {
  const t = r.trends;
  if (!t.runs) return `<p class="sub">同じコースの過去データがありません。</p>${similarView(r)}`;
  const best = (rows, min = 8) => rows.filter((x) => x.n >= min).sort((a, b) => b.top3 - a.top3)[0];
  const bs = best(t.style), bf = best(t.frame);
  const avg = (xs) => xs.reduce((s, x) => s + x.top3 * x.n, 0) / Math.max(1, xs.reduce((s, x) => s + x.n, 0));
  const inner = avg(t.frame.filter((x) => x.key <= 4)), outer = avg(t.frame.filter((x) => x.key >= 5));
  const p1 = t.popularity.find((x) => x.key === "1");
  const facts = [
    bs && `${term("脚質")}は${bs.key}の3着内率がいちばん高い（${pct(bs.top3, 0)}）。`,
    `内枠（1〜4枠）の3着内率は${pct(inner, 0)}、外枠（5〜8枠）は${pct(outer, 0)}。`,
    p1 && `1番人気は${p1.n}回で${Math.round(p1.win * p1.n)}勝、3着内率${pct(p1.top3, 0)}。`,
    t.winner_l3 && `勝ち馬の${term("上がり")}は平均${t.winner_l3}秒。`,
  ].filter(Boolean);
  const lines = t.line.filter((x) => x.n >= 5);
  return `<p class="small sub" style="margin:0">${esc(r.venue)}${r.surface}${r.distance}m${r.course_note ? "（" + esc(r.course_note) + "）" : ""}、過去5年の${t.races}レース・${t.runs}頭の集計。</p>
    <ul class="facts">${facts.map((x) => `<li>${x}</li>`).join("")}</ul>
    <div class="cols2">
      ${dataTable("枠番別", t.frame, (x) => waku(x.key, x.key), bf?.key)}
      ${dataTable(`${term("脚質")}別`, t.style.filter((x) => x.n), (x) => x.key, bs?.key)}
      ${dataTable(`${term("人気")}別`, t.popularity, (x) => x.key + "番人気", null)}
      ${dataTable(`父の${term("系統")}別`, lines, (x) => lineTag(x.key), best(lines, 10)?.key)}
      ${t.sire.length ? `<section class="blk"><h3>種牡馬別（8走以上）</h3><div class="tw"><table><thead><tr><th>父</th><th class="r">走</th><th class="r">勝率</th><th class="r">3着内</th><th class="r">単勝${term("回収率", "回収")}</th></tr></thead>
        <tbody>${t.sire.map((x) => `<tr><td>${esc(x.key)}</td><td class="r">${x.n}</td><td class="r">${pct(x.win, 0)}</td><td class="r">${pct(x.top3, 0)}</td><td class="r">${x.roi}%</td></tr>`).join("")}</tbody></table></div></section>` : ""}
    </div>
    ${similarView(r)}`;
}

// --- 似た条件の直近レース（3着まで）と、その馬たちの共通点
function simTable(title, rows, label) {
  const ok = rows.filter((x) => x.n);
  if (!ok.length) return "";
  const max = Math.max(0.01, ...ok.map((x) => x.top3 ?? 0));
  const best = ok.filter((x) => x.n >= 8).sort((a, b) => b.top3 - a.top3)[0]?.key;
  return `<section class="blk"><h3>${title}</h3><div class="tw"><table><thead><tr><th></th><th></th><th class="r">3着内</th><th class="r">3着内率</th><th class="r">出走</th></tr></thead><tbody>
    ${ok.map((x) => `<tr><td class="nw">${label(x)}</td><td class="barcell"><div class="hb"><span class="tr"><i class="${x.key === best ? "hi" : ""}" style="width:${((x.top3 ?? 0) / max) * 100}%"></i></span></div></td>
      <td class="r nw"><b>${x.top3n}</b>頭</td><td class="r nw">${pct(x.top3, 0)}</td><td class="r nw sub">${x.n}</td></tr>`).join("")}</tbody></table></div></section>`;
}
function similarView(r) {
  const f1 = (x) => (x == null ? "–" : Number(x).toFixed(1));
  const S = r.similar;
  if (!S || !S.races?.length) return "";
  const m = S.summary;
  const dates = S.races.map((x) => x.date).sort();
  const sireSet = new Map(m.sires.map((x) => [x.key, x.n])), dsSet = new Map(m.damsires.map((x) => [x.key, x.n]));
  const topLine = (rows) => rows.filter((x) => x.n >= 8).sort((a, b) => b.top3 - a.top3)[0];
  const st = topLine(m.style), l3 = m.l3.find((x) => x.key === "1位"), l3b = m.l3.find((x) => x.key === "2〜3位");
  const ln = topLine(m.line), dl = topLine(m.dline), p1 = m.pop.find((x) => x.key === "1番人気");
  const facts = [
    st && `${term("脚質")}は<b>${st.key}</b>の3着内率がいちばん高い（${pct(st.top3, 0)}、平均${pct(m.base, 0)}）。`,
    l3 && l3b && `${term("上がり")}1位の馬は${l3.n}頭中${l3.top3n}頭、2〜3位は${l3b.n}頭中${l3b.top3n}頭が3着内。3着内の馬の上がりは平均${f1(m.top_l3)}秒${m.back3f ? `（レースの後半3Fは平均${f1(m.back3f)}秒${m.front3f ? `、前半3Fは${f1(m.front3f)}秒` : ""}）` : ""}。`,
    ln && `父の${term("系統")}は<b>${esc(ln.key)}</b>が3着内率${pct(ln.top3, 0)}（${ln.n}頭中${ln.top3n}頭）。`,
    dl && `母父の系統は<b>${esc(dl.key)}</b>が3着内率${pct(dl.top3, 0)}（${dl.n}頭中${dl.top3n}頭）。`,
    p1 && `1番人気は${p1.n}レースで3着内${p1.top3n}回。3着内${S.races.length * 3}頭のうち7番人気以下は${m.pop.find((x) => x.key === "7番人気以下")?.top3n ?? 0}頭。`,
  ].filter(Boolean);
  const hit = (h) => (sireSet.has(h.sire) ? 1 : 0) + (dsSet.has(h.damsire) ? 1 : 0);
  const rate = (rows, k) => rows.find((x) => x.key === k);
  const cell = (row) => (row && row.n >= 5 ? `<span class="${row.top3 >= m.base * 1.2 ? "sp" : row.top3 <= m.base * 0.8 ? "sm" : "sn"}">${pct(row.top3, 0)}</span>` : `<span class="sn">–</span>`);
  const all = r.horses.filter((h) => h.number || !r.horses.some((x) => x.number));
  if (!state.simf || state.simf.id !== r.race_id) state.simf = { id: r.race_id, style: [], line: [], dline: [], hit: false };
  const F = state.simf;
  const keep = (h) => (!F.style.length || F.style.includes(h.style ?? "–")) && (!F.line.length || F.line.includes(h.line ?? "–"))
    && (!F.dline.length || F.dline.includes(h.dline ?? "–")) && (!F.hit || sireSet.has(h.sire) || dsSet.has(h.damsire));
  const runners = all.filter(keep);
  const chipRow = (label, kind, rows, order) => {
    const keys = [...new Set(all.map((h) => h[kind] ?? "–"))].sort((a, b) => (order ? order.indexOf(a) - order.indexOf(b) : (rate(rows, b)?.top3 ?? 0) - (rate(rows, a)?.top3 ?? 0)));
    return `<div class="chips"><span class="lab">${label}</span>${keys.map((k) => {
      const row = rate(rows, k), n = all.filter((h) => (h[kind] ?? "–") === k).length;
      return `<button type="button" class="chip" data-simf="${kind}" data-key="${esc(k)}" aria-pressed="${F[kind].includes(k)}">${esc(k)}<small>${n}頭</small> ${row && row.n >= 5 ? cell(row) : ""}</button>`;
    }).join("")}</div>`;
  };
  const filters = `<div style="display:grid;gap:4px;margin:6px 0">
      ${chipRow(term("脚質"), "style", m.style, ["逃げ", "先行", "差し", "追込", "–"])}
      ${chipRow(`父の${term("系統")}`, "line", m.line)}
      ${chipRow("母父の系統", "dline", m.dline)}
      <div class="chips"><span class="lab">血統</span><button type="button" class="chip" data-simf="hit" aria-pressed="${F.hit}">似たレースの3着内にいる父・母父を持つ馬だけ</button>
        ${F.style.length || F.line.length || F.dline.length || F.hit ? `<button type="button" class="chip" data-simf="clear">絞り込みを解除</button>` : ""}
        <span class="sub">　${all.length}頭中<b>${runners.length}</b>頭を表示</span></div>
    </div>`;
  const match = `<div class="tw"><table class="mini" style="margin-top:0"><thead><tr><th>馬</th><th>父（系統）</th><th>母父（系統）</th><th>${term("脚質")}</th><th class="r">父系統の3着内率</th><th class="r">母父系統</th><th class="r">脚質</th></tr></thead><tbody>
    ${runners.map((h) => `<tr><td class="nw">${h.number ? waku(h.frame, h.number) + " " : ""}<b>${esc(h.name)}</b></td>
      <td class="nw">${sireSet.has(h.sire) ? "<b>" : ""}${esc(h.sire ?? "–")}${sireSet.has(h.sire) ? `</b><span class="sp">（3着内${sireSet.get(h.sire)}頭）</span>` : ""} ${h.line ? lineTag(h.line) : ""}</td>
      <td class="nw">${dsSet.has(h.damsire) ? "<b>" : ""}${esc(h.damsire ?? "–")}${dsSet.has(h.damsire) ? `</b><span class="sp">（3着内${dsSet.get(h.damsire)}頭）</span>` : ""} ${h.dline ? lineTag(h.dline) : ""}</td>
      <td class="nw">${esc(h.style ?? "–")}</td>
      <td class="r">${cell(rate(m.line, h.line))}</td><td class="r">${cell(rate(m.dline, h.dline))}</td><td class="r">${cell(rate(m.style, h.style))}</td></tr>`).join("")}
    </tbody></table></div>`;
  const list = S.races.map((x) => `<tr class="h"><td colspan="8" style="background:var(--head)"><b>${x.date.slice(0, 4)}/${md(x.date)} ${esc(short(title(x)))}</b>${gradeTag(x.grade)}
      <span class="small sub">　${esc(x.cls)}・${esc(x.going)}・${x.n}頭${x.front3f || x.back3f ? `・前半3F ${f1(x.front3f)} / 後半3F ${f1(x.back3f)}` : ""}</span></td></tr>
    ${x.top.map((t) => `<tr><td class="c fin f${t.finish}">${t.finish}</td><td class="nw">${t.number ? waku(t.frame, t.number) + " " : ""}${esc(t.name)}</td>
      <td class="r nw">${t.pop ?? "–"}人気<div class="hs">${t.odds ?? ""}倍</div></td>
      <td class="nw">${esc(t.style ?? "–")}<div class="hs">${esc(t.passing ?? "")}</div></td>
      <td class="r nw">${t.l3 != null ? t.l3.toFixed(1) : "–"}<div class="hs">${t.l3rank ? `${t.l3rank}位` : ""}</div></td>
      <td class="nw">${esc(t.sire ?? "–")}<div class="hs">${t.line ? lineTag(t.line) : ""}</div></td>
      <td class="nw">${esc(t.damsire ?? "–")}<div class="hs">${t.dline ? lineTag(t.dline) : ""}</div></td>
      <td class="nw small sub">${esc(t.jockey ?? "")}</td></tr>`).join("")}`).join("");
  return `<h2 class="sec" style="margin-top:18px">似た条件の直近${S.races.length}レース</h2>
    <p class="small sub" style="margin:0">${esc(r.venue)}${r.surface}${r.distance}m${r.course_note ? "（" + esc(r.course_note) + "）" : ""}で、クラスが近い（${esc(S.cls)}${m.class_gap ? "とその前後" : ""}）レースを、${esc(S.going)}馬場を優先して新しい順に選びました（${dates[0].replace(/-/g, "/")}〜${dates[dates.length - 1].replace(/-/g, "/")}）。各レースの3着までと、その馬たちの共通点です。</p>
    <ul class="facts">${facts.map((x) => `<li>${x}</li>`).join("")}</ul>
    <section class="blk"><h3>今回の出走馬と照らし合わせ</h3>
      <p class="small sub" style="margin:0">ボタンで脚質・系統を選ぶと、当てはまる馬だけに絞り込めます（同じ行の中は「または」、行どうしは「かつ」）。ボタンと右の3列の数字は、似たレースでその系統・脚質の馬が3着以内に入った割合（緑は平均${pct(m.base, 0)}の1.2倍以上、赤は0.8倍以下、5頭未満は–）。太字の父・母父は、似たレースの3着内に2頭以上いた種牡馬です。</p>
      ${filters}${runners.length ? match : `<p class="sub">条件に合う馬がいません。</p>`}</section>
    <div class="cols2">
      ${simTable(`父の${term("系統")}`, m.line, (x) => lineTag(x.key))}
      ${simTable("母父の系統", m.dline, (x) => lineTag(x.key))}
      ${simTable(term("脚質"), m.style, (x) => x.key)}
      ${simTable(`${term("上がり")}の順位`, m.l3, (x) => x.key)}
      ${simTable(term("人気"), m.pop, (x) => x.key)}
      ${simTable("枠", m.frame, (x) => x.key)}
      ${m.sires.length || m.damsires.length ? `<section class="blk"><h3>3着内に多い父・母父</h3><div class="tw"><table><thead><tr><th>父</th><th class="r">頭</th><th>母父</th><th class="r">頭</th></tr></thead><tbody>
        ${Array.from({ length: Math.max(m.sires.length, m.damsires.length) }, (_, i) => `<tr><td>${esc(m.sires[i]?.key ?? "")}</td><td class="r">${m.sires[i]?.n ?? ""}</td><td>${esc(m.damsires[i]?.key ?? "")}</td><td class="r">${m.damsires[i]?.n ?? ""}</td></tr>`).join("")}
        </tbody></table></div></section>` : ""}
    </div>
    <section class="blk"><h3>レースごとの3着まで</h3><div class="tw"><table class="simlist"><thead><tr><th>着</th><th>馬</th><th class="r">人気</th><th>脚質<div class="hs">通過順</div></th><th class="r">上がり<div class="hs">順位</div></th><th>父<div class="hs">系統</div></th><th>母父<div class="hs">系統</div></th><th>騎手</th></tr></thead>
      <tbody>${list}</tbody></table></div></section>`;
}

// --- 結果
function lapsSvg(laps) {
  const xs = laps.split("-").map((s) => parseFloat(s)).filter((x) => !isNaN(x));
  if (!xs.length) return "";
  const W = 600, H = 150, L = 6, bw = (W - L * 2) / xs.length;
  const lo = Math.floor(Math.min(...xs) - 0.6), hi = Math.ceil(Math.max(...xs) + 0.2);
  const y = (v) => 18 + ((v - lo) / (hi - lo)) * (H - 46);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="200mごとのラップ">${xs.map((v, i) => {
    const top = y(v);
    const x = L + i * bw;
    return `<rect x="${x + 2}" y="${top}" width="${bw - 4}" height="${H - 24 - top}"></rect>
      <text x="${x + bw / 2}" y="${top - 4}" text-anchor="middle">${v.toFixed(1)}</text>
      <text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle">${(i + 1) * 200}</text>`;
  }).join("")}</svg>`;
}
function resultView(r) {
  const hs = r.horses.slice().sort((a, b) => (a.finish ?? 99) - (b.finish ?? 99));
  const win = hs[0]?.time;
  const rows = hs.map((h) => `<tr><td class="c fin ${h.finish === 1 ? "f1" : ""}">${h.finish ?? esc(h.finish_raw ?? "")}</td>
    <td class="wk w${h.frame || 0}">${h.frame ?? ""}</td><td class="num">${h.number ?? ""}</td>
    <td><div class="hn">${esc(h.name)}</div><div class="hs">${esc(h.jockey ?? "")}</div></td>
    <td class="r nw">${fmtTime(h.time)}${h.time != null && win != null && h.time > win ? `<div class="hs">+${(h.time - win).toFixed(1)}</div>` : ""}</td>
    <td class="r">${h.l3 ?? ""}</td><td class="pc nw">${esc(h.passing ?? "")}</td><td class="r nw">${h.odds ?? ""}<div class="hs">${h.pop ? h.pop + "人気" : ""}</div></td></tr>`).join("");
  const order = ["単勝", "複勝", "枠連", "馬連", "ワイド", "馬単", "三連複", "三連単"];
  const pays = order.map((t) => {
    const ps = r.payouts.filter((p) => p.type === t);
    if (!ps.length) return "";
    return ps.map((p, i) => `<tr>${i === 0 ? `<th rowspan="${ps.length}" style="text-align:left">${TERMS[t] ? term(t) : esc(t)}</th>` : ""}<td>${esc(p.combo)}</td><td class="r">${p.payout.toLocaleString()}円</td><td class="r sub">${p.pop ?? ""}人気</td></tr>`).join("");
  }).join("");
  return `<div class="tw"><table><thead><tr><th class="c">着</th><th class="c">枠</th><th class="c">番</th><th>馬名</th><th class="r">タイム</th><th class="r">${term("上がり")}</th><th class="pc">${term("通過")}</th><th class="r">単勝</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="cols2">
      <section class="blk"><h3>払戻（100円あたり）</h3><div class="tw"><table><tbody>${pays}</tbody></table></div></section>
      ${r.laps ? `<section class="blk laps"><h3>ラップ（200mごと・秒）</h3>${lapsSvg(r.laps)}<p class="small sub" style="margin:0">棒が高いほど速い区間。</p></section>` : ""}
    </div>`;
}

// --- 印・買い目
function combos(type, axis, others) {
  if (type === "単勝" || type === "複勝") return [axis, ...others].filter(Boolean).map((h) => [h]);
  if (!axis) return [];
  if (["馬連", "ワイド", "馬単"].includes(type)) return others.map((o) => [axis, o]);
  const out = [];
  if (type === "三連複") for (let i = 0; i < others.length; i++) for (let j = i + 1; j < others.length; j++) out.push([axis, others[i], others[j]]);
  if (type === "三連単") for (const a of others) for (const b of others) if (a !== b) out.push([axis, a, b]);
  return out;
}
function key(type, hs) {
  const ns = hs.map((h) => h.number);
  if (["馬連", "ワイド", "三連複"].includes(type)) ns.sort((a, b) => a - b);
  return ns.join("-");
}
function betView(r) {
  const g = done(r) ? "" : planView(r) + guideView(r);
  return `${g || `<p class="sub" style="margin:0">このレースはAI勝率がないので、オッズから見た買い方は出していません。</p>`}
    <p class="small" style="margin:0">印と買い目づくりは<button type="button" class="linkbtn" data-tab="card">出馬表タブ</button>に移しました。</p>
    ${r.seg?.surface === "芝" || r.seg?.surface === "ダ" ? `<p class="small" style="margin:0">このレースと同じ条件（${esc([r.seg.surface, r.seg.field, r.seg.cls, r.seg.hande, r.seg.fav].filter(Boolean).join("・"))}）の過去レースで、どの買い方が当たりやすく戻りが多かったかを<a href="#strategy" id="to-strategy">買い方を比べる</a>で見られます。</p>` : ""}`;
}

// --- オッズとAI勝率から見た買い方
// Win probabilities -> top-2 and top-3 probabilities by the Harville formula
// (the chance of finishing 2nd is the win chance among the horses left).
function harville(p) {
  const n = p.length, top3 = new Array(n).fill(0), pair2 = {}, pair3 = {};
  const k = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (j === i) continue;
    const pij = p[i] * p[j] / (1 - p[i]);
    pair2[k(i, j)] = (pair2[k(i, j)] || 0) + pij;
    for (let l = 0; l < n; l++) {
      if (l === i || l === j) continue;
      const pijl = pij * p[l] / (1 - p[i] - p[j]);
      top3[i] += pijl; top3[j] += pijl; top3[l] += pijl;
      for (const [a, b] of [[i, j], [i, l], [j, l]]) pair3[k(a, b)] = (pair3[k(a, b)] || 0) + pijl;
    }
  }
  return { top3, pair2, pair3 };
}

const STRAT = {
  fav_win: "オッズ準拠モデルの本命・単勝", fav_place: "オッズ準拠モデルの本命・複勝", value_win: "期待値1.2以上の単勝",
  indep_win: "独自モデルの本命・単勝", indep_place: "独自モデルの本命・複勝",
  claude_gap_win: "独自モデルが市場の3倍評価（単勝）", claude_dirt_place: "ダート1番人気＋好材料2つ（複勝）", claude_dirt_win: "ダート1番人気＋好材料3つ（単勝）",
};

function guideView(r) {
  const hs = r.horses.filter((h) => h.number && h.p_ai != null && h.odds);
  if (!r.has_ai || hs.length < 3) return "";
  const sum = hs.reduce((a, h) => a + h.p_ai, 0), p = hs.map((h) => h.p_ai / sum);
  const hv = harville(p);
  const place = hs.map((h, i) => h.p_top3 ?? h.sim?.place ?? h.p_place ?? hv.top3[i]);
  const name = (h) => `${waku(h.frame, h.number)} ${esc(h.name)}`;
  const ev = (x) => `<b class="${x >= 1.1 ? "sp" : ""}">${x.toFixed(2)}</b>`;
  const fav = hs.reduce((a, h) => (h.p_ai > a.p_ai ? h : a));
  const win = hs.map((h, i) => ({ h, p: p[i], o: h.odds, e: p[i] * h.odds })).filter((x) => x.p >= 0.03).sort((a, b) => b.e - a.e).slice(0, 4);
  const plc = hs.map((h, i) => ({ h, p: place[i], o: h.place_odds?.[0], e: h.place_odds ? place[i] * h.place_odds[0] : null }))
    .filter((x) => x.e != null && x.p >= 0.15).sort((a, b) => b.e - a.e).slice(0, 4);
  const pairs = (kind, prob) => {
    const odds = r.pairs?.[kind] || {}, out = [];
    for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) {
      const [a, b] = hs[i].number < hs[j].number ? [hs[i], hs[j]] : [hs[j], hs[i]];
      const o = odds[`${String(a.number).padStart(2, "0")}${String(b.number).padStart(2, "0")}`];
      const q = prob[i < j ? `${i}|${j}` : `${j}|${i}`];
      if (o && q >= 0.04) out.push({ a, b, p: q, o: o[0], e: q * o[0] });
    }
    return out.sort((x, y) => y.e - x.e).slice(0, 4);
  };
  const umaren = pairs("umaren", hv.pair2), wide = pairs("wide", hv.pair3);
  const row1 = (x) => `<tr><td class="nw">${name(x.h)}</td><td class="r">${pct(x.p)}</td><td class="r">${x.o ?? "–"}</td><td class="r">${x.e != null ? ev(x.e) : "–"}</td></tr>`;
  const row2 = (x) => `<tr><td class="nw">${waku(x.a.frame, x.a.number)}-${waku(x.b.frame, x.b.number)} <span class="small pc">${esc(short(x.a.name))}・${esc(short(x.b.name))}</span></td><td class="r">${pct(x.p)}</td><td class="r">${x.o}</td><td class="r">${ev(x.e)}</td></tr>`;
  const table = (title, rows, f, note) => rows.length ? `<h4 style="margin:10px 0 4px">${title}</h4><div class="tw"><table class="mini" style="margin:0"><thead><tr><th>買い目</th><th class="r">当たる確率</th><th class="r">オッズ</th><th class="r">期待値</th></tr></thead><tbody>${rows.map(f).join("")}</tbody></table></div>${note ? `<p class="small sub" style="margin:2px 0 0">${note}</p>` : ""}` : "";
  const mine = (r.bets || []).map((b) => `<li>${esc(STRAT[b.strategy] || b.strategy)}：${b.number}番 ${esc(b.name)}（${b.type}、買った時点の単勝${b.odds ?? "–"}倍）</li>`).join("");
  const anyValue = [...win, ...plc, ...umaren, ...wide].some((x) => x.e >= 1.1);
  return `<section class="blk"><h3>オッズとAI勝率から見た買い方</h3>
    <p style="margin:0">期待値は「当たる確率×オッズ」で、100円がAIの見立てで平均いくら戻るかです。JRAの取り分（単勝・複勝20%、馬連・ワイド22.5%）があるので、ふつうの馬券は0.8前後になります。${anyValue ? "<b>1.1を超える買い目（緑）</b>が、AIが人気より高く見ている所です。" : "今のオッズでは1.1を超える買い目はありません。期待値で選ぶなら、このレースは見送りか少額が妥当です。"}</p>
    <dl class="kv" style="margin-top:6px"><dt>基本の一点</dt><dd>${name(fav)}の複勝${fav.place_odds ? `（${fav.place_odds[0]}〜${fav.place_odds[1]}倍）` : ""}。${r.ai_note ? "" : r.pipeline ? "先週末（11/7〜8）の69レースでは、AI本命の複勝は的中39回・回収率78%でした。" : "仮想ベット（10/18〜11/23の288レース）では、AI本命の複勝は的中率62%・回収率84%、単勝は的中率32%・回収率79%でした。"}</dd></dl>
    ${table("単勝", win, row1, "当たる確率はAI勝率。")}
    ${table("複勝", plc, row1, `当たる確率は3着内率${r.horses.some((h) => h.sim) ? "（展開シミュ）" : "（AI勝率から計算）"}、オッズは下限で計算。`)}
    ${table("馬連（期待値の高い組み合わせ）", umaren, row2, "")}
    ${table("ワイド（期待値の高い組み合わせ）", wide, row2, "馬連とワイドの確率は、AI勝率から「1着の馬を除いた残りで2着を決める」計算で出した近似です（人気馬どうしの組み合わせを少し高めに出す傾向があります）。ワイドのオッズは下限で計算。")}
    ${mine ? `<h4 style="margin:10px 0 4px">このレースで仮想ベットしている買い方</h4><ul class="facts small">${mine}</ul>` : ""}
    <p class="small sub" style="margin:6px 0 0">${r.ai_odds ? "AI勝率は、単勝オッズを出発点にしてAIがずれを直した値です。" : r.ai_note ? "AI勝率はオッズを使わない予想なので、人気とずれる所に期待値の高い買い目が出やすい一方、外れる分も含んでいます。" : r.pipeline ? "このAI勝率はオッズを使っていないので、確率の正確さは単勝オッズに届きません（2024年以降の芝4,743レースで対数損失2.078、確定オッズ1.906。本命の勝率は28.0%、1番人気は33.1%）。" : "AI勝率はオッズに近い精度で、オッズを大きく上回るほどではありません（仮想ベットの期待値買い（勝率×オッズ≧1.2）は20点で回収率57%）。"}期待値が1を超えても、モデルの誤差を考えると勝てる保証はありません。買い方ごとの過去の成績は<a href="#strategy">買い方を比べる</a>にあります。</p>
  </section>`;
}

// --- 予算から買い目と金額を決める
// Finishing orders are drawn from the AI win rates (each place goes to one of the
// horses left, in proportion to their win rate), so the chance that at least one
// ticket hits and the spread of returns count overlaps between tickets.
const PLAN_STYLE = { 堅め: { minP: 0.2, n: 4 }, バランス: { minP: 0.07, n: 6 }, 穴狙い: { minP: 0.015, n: 8 } };
function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
function sampleOrders(p, n, k = 3) {
  const rand = rng(12345), out = [];
  for (let s = 0; s < n; s++) {
    const left = p.slice(), o = [];
    for (let j = 0; j < k; j++) {
      let tot = left.reduce((a, x) => a + x, 0), u = rand() * tot, i = 0;
      while (i < left.length - 1 && (u -= left[i]) > 0) i++;
      o.push(i); left[i] = 0;
    }
    out.push(o);
  }
  return out;
}
function planView(r) {
  const hs = r.horses.filter((h) => h.number && h.p_ai != null);
  const C = r.combo || {};
  const pad = (n) => String(n).padStart(2, "0");
  const oddsOf = (type, ns) => {
    const k = (type === "単勝" || type === "複勝") ? pad(ns[0]) : ns.slice().sort((a, b) => a - b).map(pad).join("");
    const v = { 単勝: C.win?.[k] ?? hs.find((h) => h.number === ns[0])?.odds, 複勝: C.place?.[k]?.[0] ?? hs.find((h) => h.number === ns[0])?.place_odds?.[0],
      馬連: C.umaren?.[k] ?? r.pairs?.umaren?.[k]?.[0], ワイド: C.wide?.[k]?.[0] ?? r.pairs?.wide?.[k]?.[0], 三連複: C.trio?.[k] }[type];
    return Array.isArray(v) ? v[0] : v;
  };
  if (hs.length < 3 || !hs.some((h) => h.odds)) {
    return `<section class="blk"><h3>予算から買い目と金額を決める</h3><p class="sub" style="margin:0">オッズが出たら（有馬記念は前日12/26の朝から）、予算を入れるだけでAIが買い目と金額を組みます。それまではAI予想タブの「適正オッズ」が目安です。</p></section>`;
  }
  const budget = state.budget ?? store.get("budget", 3000), style = state.style ?? store.get("style", "バランス");
  const sum = hs.reduce((a, h) => a + h.p_ai, 0), p = hs.map((h) => h.p_ai / sum);
  const orders = state.orders?.key === r.race_id + sum ? state.orders.v : (state.orders = { key: r.race_id + sum, v: sampleOrders(p, 20000) }).v;
  const hit = (t, o) => {
    const [a, b, c] = o, top2 = [a, b], top3 = [a, b, c];
    if (t.type === "単勝") return a === t.ix[0];
    if (t.type === "複勝") return top3.includes(t.ix[0]);
    if (t.type === "馬連") return t.ix.every((i) => top2.includes(i));
    if (t.type === "ワイド") return t.ix.every((i) => top3.includes(i));
    return t.ix.every((i) => top3.includes(i));
  };
  // candidates: every single, pairs and trios among the AI's top 8
  const top = p.map((x, i) => i).sort((a, b) => p[b] - p[a]).slice(0, 8);
  const cand = [];
  for (const i of top) for (const type of ["単勝", "複勝"]) cand.push({ type, ix: [i] });
  for (let a = 0; a < top.length; a++) for (let b = a + 1; b < top.length; b++) {
    for (const type of ["馬連", "ワイド"]) cand.push({ type, ix: [top[a], top[b]] });
    for (let c = b + 1; c < top.length; c++) cand.push({ type: "三連複", ix: [top[a], top[b], top[c]] });
  }
  for (const t of cand) {
    t.odds = oddsOf(t.type, t.ix.map((i) => hs[i].number));
    let n = 0; for (const o of orders) if (hit(t, o)) n++;
    t.p = n / orders.length; t.ev = t.odds ? t.p * t.odds : null;
  }
  const S = PLAN_STYLE[style];
  const pick = cand.filter((t) => t.ev != null && t.p >= S.minP).sort((a, b) => b.ev - a.ev).slice(0, S.n).filter((t, i) => i < 2 || t.ev >= 0.85);
  // stakes: the same return whichever ticket hits (stake ∝ 1/odds), in 100-yen units
  const inv = pick.reduce((a, t) => a + 1 / t.odds, 0);
  for (const t of pick) t.stake = Math.max(100, Math.round(budget / t.odds / inv / 100) * 100);
  const spent = pick.reduce((a, t) => a + t.stake, 0);
  let anyHit = 0, profit = 0, ret = 0;
  const rets = [];
  for (const o of orders) {
    const back = pick.reduce((a, t) => a + (hit(t, o) ? t.stake * t.odds : 0), 0);
    if (back > 0) anyHit++; if (back > spent) profit++; ret += back; rets.push(back);
  }
  rets.sort((a, b) => a - b);
  const N = orders.length, med = rets.filter((x) => x > 0), mid = med.length ? med[Math.floor(med.length / 2)] : 0;
  const name = (t) => { const ix = t.ix.slice().sort((a, b) => hs[a].number - hs[b].number); return ix.map((i) => `${waku(hs[i].frame, hs[i].number)}`).join("-") + `<div class="hs">${ix.map((i) => esc(short(hs[i].name))).join("・")}</div>`; };
  const rows = pick.map((t) => `<tr><td class="nw">${t.type}</td><td>${name(t)}</td><td class="r">${pct(t.p, 0)}</td><td class="r">${t.odds}</td><td class="r"><b>${t.stake.toLocaleString()}</b>円</td></tr>`).join("");
  return `<section class="blk plan"><h3>予算から買い目と金額を決める</h3>
    <div class="planin"><label>予算 <input id="plan-budget" type="number" inputmode="numeric" min="300" step="100" value="${budget}">円</label>
      <span class="seg">${Object.keys(PLAN_STYLE).map((k) => `<button type="button" data-style="${k}" aria-pressed="${k === style}">${k}</button>`).join("")}</span></div>
    ${pick.length ? `<div class="tw"><table class="mini"><thead><tr><th>券種</th><th>買い目</th><th class="r">確率</th><th class="r">オッズ</th><th class="r">金額</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="planres"><div><span>どれか当たる</span><b>${pct(anyHit / N, 0)}</b></div><div><span>当たったときの戻り</span><b>${Math.round(mid / 100) * 100 > 0 ? "約" + (Math.round(mid / 100) * 100).toLocaleString() + "円" : "–"}</b></div>
      <div><span>プラスになる</span><b>${pct(profit / N, 0)}</b></div><div><span>平均の戻り</span><b>${Math.round(ret / N / spent * 100)}%</b></div></div>
    <p class="small sub" style="margin:0">合計${spent.toLocaleString()}円。AI勝率から2万回レースの着順を作り、そのうち何回当たって、いくら戻るかを数えました。金額は、どれが当たってもほぼ同じだけ戻るように配っています。「${style}」は当たる確率が${pct(S.minP, 0)}以上の買い目から、期待値（確率×オッズ）の高い順に最大${S.n}点です。平均の戻りが100%を下回るときは、AIの見立てでも長い目では損になります。</p>`
    : `<p class="sub" style="margin:0">この条件に合う買い目がありません。</p>`}
  </section>`;
}

// --- 買い方を比べる
const SEG_LABEL = { surface: "芝・ダート", field: "頭数", cls: "クラス", hande: "ハンデ", fav: "1番人気のオッズ" };
function segKey(sel, keys) { return keys.map((k) => sel[k] || "").join("|"); }
function strategyRows(cur, all) {
  const base = Object.fromEntries(all.strategies.map((x) => [x.key, x]));
  return cur.strategies.map((x) => {
    const d = x.roi - base[x.key].roi;
    return `<tr><td>${esc(x.label)}<div class="hs">${x.tickets}点</div></td><td class="r">${pct(x.hit, 0)}</td>
      <td class="r"><b>${x.roi}%</b>${cur !== all ? `<div class="hs ${d >= 5 ? "sp" : d <= -5 ? "sm" : ""}">全体比 ${d >= 0 ? "+" : ""}${d}</div>` : ""}</td>
      <td class="r pc">${x.roi_a ?? "–"}%</td><td class="r pc">${x.roi_b ?? "–"}%</td><td class="r pc">${x.avg != null ? x.avg.toLocaleString() + "円" : "–"}</td></tr>`;
  }).join("");
}
function strategyView() {
  const S = state.strat;
  const sel = store.get("seg", {});
  const k = segKey(sel, S.keys);
  const cur = S.table[k], all = S.table[segKey({}, S.keys)];
  const selects = S.keys.map((d) => `<label class="seg"><span>${SEG_LABEL[d]}</span><select data-seg="${d}"><option value="">すべて</option>${S.dims[d].map((v) => `<option ${sel[d] === v ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>`).join("");
  const body = !cur ? `<p>この条件のレースは30未満なので出していません。条件をゆるめてください。</p>` : `
    <div class="facts-row">
      <div><b>${cur.races.toLocaleString()}</b><span>レース</span></div>
      <div><b>${pct(cur.fav_top3, 0)}</b><span>1番人気が3着内</span></div>
      <div><b>${pct(cur.calm, 0)}</b><span>1〜3着がすべて5番人気以内</span></div>
      <div><b>${(cur.trio_med ?? 0).toLocaleString()}円</b><span>3連複の配当（中央値）</span></div>
      <div><b>${pct(cur.big, 0)}</b><span>3連単が10万円以上</span></div>
    </div>
    <section class="blk"><h3>同じ買い方を全レースで続けた結果</h3>
      <div class="tw"><table><thead><tr><th>買い方</th><th class="r">的中率</th><th class="r">${term("回収率")}</th><th class="r pc">${S.split[0]}</th><th class="r pc">${S.split[1]}</th><th class="r pc">当たったときの払戻</th></tr></thead>
      <tbody>${strategyRows(cur, all)}</tbody></table></div>
      <p class="small sub" style="margin:0">100円ずつ買った場合。回収率100%で買った額がそのまま戻ります。JRAの控除があるため、全体ではどの買い方も100%を下回ります。期間の前半と後半で差が大きい買い方は、たまたまの結果の可能性があります。</p></section>
    <section class="blk"><h3>人気ごとの成績</h3>
      <div class="tw"><table><thead><tr><th>人気</th><th class="r">勝率</th><th class="r">3着内率</th><th class="r">単勝回収率</th><th class="r">複勝回収率</th></tr></thead>
      <tbody>${cur.pops.map((x) => `<tr><td>${x.key}番人気</td><td class="r">${pct(x.win)}</td><td class="r">${pct(x.top3)}</td><td class="r">${x.roi}%</td><td class="r">${x.proi}%</td></tr>`).join("")}</tbody></table></div></section>`;
  return `<h1 style="font-size:18px">買い方を比べる</h1>
    <p class="small sub" style="margin:0">${S.years}のJRA平地レースで、人気だけを基準に同じ買い方を続けたら、どれくらい当たってどれくらい戻ったかの集計です。条件を選ぶと、その条件のレースだけで数え直します。</p>
    <div class="segs">${selects}</div>${body}`;
}

// --- glossary / about
function glossaryView() {
  return `<h1 style="font-size:18px">用語</h1>
    <dl class="gl">${Object.entries(TERMS).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`;
}
function aboutView() {
  const rows = [
    ["選ぶのに使った期間（2022〜2024年・芝4,963レース）", "オッズ前の予想 版4", "2.025"], ["", "単勝オッズ", "1.895"],
    ["確認用の期間（2025年1月〜2026年11月・芝3,237レース）", "オッズ前の予想 版3", "2.074"], ["", "オッズ補正モデル", "1.936"], ["", "単勝オッズ", "1.940"],
    ["うちG1・G2の2200m以上（42レース）", "オッズ補正モデル", "2.058"], ["", "単勝オッズ", "2.085"],
  ].map((x) => `<tr><td>${x[0]}</td><td>${x[1]}</td><td class="r">${x[2]}</td></tr>`).join("");
  return `<h1 style="font-size:18px">AI勝率の仕組み</h1>
    <div class="prose"><p>AI勝率は「このメンバーで何度も走ったら、その馬が何回に1回勝つか」の見積もりです。出走馬全員分を足すとちょうど100%になります。オッズが出る前は過去の走りだけから出し、オッズが出たあとは、オッズを出発点にAIがずれを直した値に切り替えます。</p></div>
    <h2 class="sec">計算の手順</h2>
    <ol class="steps">
      <li><b>馬ごとの力を測る</b><p>スピード指数、勝ち馬とのタイム差、上がりの順位、道中の位置取り、重賞での成績などを、近走を中心にまとめます。一緒に走った相手の強さで補正した評価点も使うので、G1での好走と未勝利戦での好走を区別できます。</p></li>
      <li><b>今回の条件に合わせる</b><p>距離・コース・小回り・馬場の向き不向き、休み明け、クラスの上げ下げ、斤量、騎手と調教師の最近の成績を加えます。どれもそのレースより前のデータだけで計算しています。</p></li>
      <li><b>確率に直す</b><p>決定木をたくさん足し合わせるモデル（勾配ブースティング）を、2016年以降の芝の全レースで学習しました。勝ち馬だけでなく、過去のレースの確定オッズもお手本にしています。使う項目の違う2つのモデルの平均がAI勝率です。</p></li>
      <li><b>オッズ補正（オッズが出たあと）</b><p>オッズには大勢の予想が集まっているので、オッズの確率を出発点にして、AIは「オッズのずれ」だけを直します。</p></li>
      <li><b>3着内率を出す</b><p>AI勝率をもとに着順を20万回くじ引きし、3着以内に入った割合を数えます。2着・3着では人気馬が少し来にくくなる傾向も入れています。</p></li>
    </ol>
    <h2 class="sec">テストの成績（対数損失）</h2>
    <p class="small sub" style="margin:0">勝った馬にどれだけ高い確率をつけていたかを測る数字で、低いほど正確です。どのレースも、それより前の年で学習したモデルで予想しています。</p>
    <div class="tw"><table class="about-t"><thead><tr><th>対象</th><th>予想</th><th class="r">対数損失</th></tr></thead><tbody>${rows}</tbody></table></div>
    <h2 class="sec">わかっている弱点</h2>
    <div class="prose">
      <p>オッズ前の予想は、単勝オッズの正確さには届きません。オッズ補正後も、オッズとの差はごくわずかです。「人気より当てる」ためではなく、AIが人気より高く見ている馬（${term("期待値")}が1を超える馬）を探し、レース展開を見る道具として使ってください。</p>
      <p>確認用の期間は、版1〜3の確認で3回見ています。まったくの初見の成績ではないので、少し甘めの可能性があります。版4は、この期間ではまだ確かめていません。</p>
      <p>「ドット絵レース」は、過去の着差・斤量・相手とレースの格に、騎手の成績と馬の年齢を加えた能力で走らせる、見て楽しむためのシミュレーションです。AI勝率とは別のもので、予想の数字には使っていません。海外から来た馬は日本での出走記録が少ないので、評価の材料が足りません。調教とパドックは入っていません。</p>
    </div>`;
}

// ---------- popover ----------
function showPop(el) {
  const w = el.dataset.term, text = TERMS[w], pop = $("#pop");
  if (!text) return;
  pop.innerHTML = `<b>${esc(w)}</b>${esc(text)}`;
  pop.hidden = false;
  const r = el.getBoundingClientRect();
  const maxLeft = window.scrollX + document.documentElement.clientWidth - pop.offsetWidth - 12;
  pop.style.left = Math.max(12, Math.min(window.scrollX + r.left, maxLeft)) + "px";
  pop.style.top = window.scrollY + r.bottom + 4 + "px";
}
function hidePop() { $("#pop").hidden = true; }

// ---------- events ----------
document.addEventListener("click", (ev) => {
  const t = ev.target;
  const tm = t.closest("[data-term]");
  if (tm) { ev.preventDefault(); ev.stopPropagation(); showPop(tm); return; }
  hidePop();
  const bt = t.closest("[data-bet]");
  if (bt) { state.bet = bt.dataset.bet; store.set("bet", state.bet); const y = window.scrollY; render(); window.scrollTo(0, y); return; }
  const hw = t.closest("[data-how]");
  if (hw) { state.how = hw.dataset.how; store.set("how", state.how); const y = window.scrollY; render(); window.scrollTo(0, y); return; }
  const sf = t.closest("[data-simf]");
  if (sf && state.simf) {
    const k = sf.dataset.simf, F = state.simf;
    if (k === "hit") F.hit = !F.hit;
    else if (k === "clear") Object.assign(F, { style: [], line: [], dline: [], hit: false });
    else F[k] = F[k].includes(sf.dataset.key) ? F[k].filter((x) => x !== sf.dataset.key) : [...F[k], sf.dataset.key];
    const y = window.scrollY; render(); window.scrollTo(0, y); return;
  }
  const ak = t.closest("[data-aikind]");
  if (ak) { state.aikind = ak.dataset.aikind; const y = window.scrollY; render(); window.scrollTo(0, y); return; }
  const cd = t.closest("[data-cond]");
  if (cd) { state.cond = cd.dataset.cond; const y = window.scrollY; render(); window.scrollTo(0, y); return; }
  const st = t.closest("[data-style]");
  if (st) { state.style = st.dataset.style; store.set("style", state.style); const y = window.scrollY; render(); window.scrollTo(0, y); return; }
  const go = t.closest("[data-go]");
  if (go) state.tab = go.dataset.go;  // the link then opens the race on that tab
  const day = t.closest("[data-day]");
  if (day) { store.set("day:" + state.index.built, Number(day.dataset.day)); return render(); }
  const tab = t.closest("[data-tab]");
  if (tab) { state.tab = tab.dataset.tab; state.open = null; return render(); }
  const sort = t.closest("th[data-sort]");
  if (sort) {
    const k = sort.dataset.sort;
    state.sort = state.sort.key === k ? { key: k, dir: -state.sort.dir } : { key: k, dir: k === "ai" ? -1 : 1 };
    return render();
  }
  const mk = t.closest("[data-mark]");
  if (mk) {
    const id = state.race.race_id, ms = marksOf(id);
    const next = MARKS[(MARKS.indexOf(ms[mk.dataset.mark] || "") + 1) % MARKS.length];
    if (next === "◎") for (const k in ms) if (ms[k] === "◎") delete ms[k];
    if (next) ms[mk.dataset.mark] = next; else delete ms[mk.dataset.mark];
    store.set("marks:" + id, ms);
    const y = window.scrollY; render(); window.scrollTo(0, y); return;
  }
  if (t.id === "auto") {
    const r = state.race;
    const hs = r.has_ai ? r.horses.filter((h) => h.p_ai != null).sort((a, b) => b.p_ai - a.p_ai) : r.horses.filter((h) => h.pop).sort((a, b) => a.pop - b.pop);
    const ms = {};
    hs.slice(0, 5).forEach((h, i) => { ms[h.horse_id] = MARKS[i + 1]; });
    store.set("marks:" + r.race_id, ms);
    const y = window.scrollY; render(); window.scrollTo(0, y); return;
  }
  if (t.id === "to-strategy") { const g = state.race.seg; store.set("seg", { surface: g.surface, field: g.field, cls: g.cls, hande: g.hande, fav: g.fav || undefined }); return; }
  if (t.id === "clear") { store.set("marks:" + state.race.race_id, {}); const y = window.scrollY; render(); window.scrollTo(0, y); return; }
  if (t.closest("button, a, select, input")) return;
  const row = t.closest("tr.h[data-horse]");
  if (row) { state.open = state.open === row.dataset.horse ? null : row.dataset.horse; render(); }
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") hidePop();
  if (ev.key === "Enter" && ev.target.matches?.(".term")) showPop(ev.target);
});
document.addEventListener("change", (ev) => {
  if (ev.target.id === "bet-type") { state.bet = ev.target.value; store.set("bet", state.bet); render(); }
  const sg = ev.target.dataset?.seg;
  if (sg) { const sel = store.get("seg", {}); sel[sg] = ev.target.value || undefined; store.set("seg", sel); render(); }
});
window.addEventListener("hashchange", () => route().catch(fail));
function fail(e) { $("#view").innerHTML = `<p>${esc(e.message)}。再読み込みしてください。</p>`; }
route().catch(fail);

document.addEventListener("change", (ev) => {
  if (ev.target.id === "plan-budget") {
    state.budget = Math.max(300, Math.round(Number(ev.target.value) / 100) * 100 || 3000); store.set("budget", state.budget);
    const y = window.scrollY; render(); window.scrollTo(0, y);
  }
});
