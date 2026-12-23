"""Past Arima Kinen (2015-2025) trends and how this year's runners fit them.

    python3 portal/arima_trends.py [--entries /mnt/project-files/keiba-sim/arima2026/entries.csv]

Reads the database read-only. For every past running it groups the runners by
gate, popularity, age, sex, previous race, previous finish and position at the
fourth corner, and counts wins and top-3 finishes. Each of this year's runners
is then placed in the same groups (only from runs before 2026-12-27), so the
page can show which past patterns it matches.

Writes portal/www/data/arima_trends.json.
"""
import argparse
import json
import re
import sqlite3
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "www" / "data" / "arima_trends.json"
DATE = "2026-12-27"

# previous race -> short group name
PREV = [("ジャパンC", "ジャパンC"), ("天皇賞(秋)", "天皇賞(秋)"), ("菊花賞", "菊花賞"), ("エリザベス女王杯", "エリザベス女王杯"),
        ("アルゼンチン共和国杯", "アルゼンチン共和国杯"), ("凱旋門", "海外"), ("香港", "海外"), ("ブリーダーズ", "海外")]


def prev_group(name, grade):
    for k, v in PREV:
        if k in str(name):
            return v
    return "その他G1/G2" if grade in ("G1", "G2") else "その他"


def age_group(a):
    return "3歳" if a == 3 else "4歳" if a == 4 else "5歳" if a == 5 else "6歳以上"


def gate_group(n):
    return "1〜4番" if n <= 4 else "5〜8番" if n <= 8 else "9〜12番" if n <= 12 else "13番〜"


def pop_group(p):
    return "1番人気" if p == 1 else "2〜3番人気" if p <= 3 else "4〜6番人気" if p <= 6 else "7番人気以下"


def fin_group(f):
    if f is None or f != f:
        return "不明"
    return "1着" if f == 1 else "2〜3着" if f <= 3 else "4〜5着" if f <= 5 else "6着以下"


def c4_group(passing, field):
    try:
        c = int(str(passing).split("-")[-1])
    except ValueError:
        return None
    r = (c - 1) / max(field - 1, 1)
    return "4角5番手以内" if c <= 5 else "4角中団" if r <= 0.6 else "4角後方"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default="/mnt/project-files/keiba-sim/data/keiba.sqlite")
    ap.add_argument("--entries", default="/mnt/project-files/keiba-sim/arima2026/entries.csv")
    a = ap.parse_args()
    con = sqlite3.connect(f"file:{a.db}?mode=ro", uri=True)
    runs = pd.read_sql("""select r.race_id, r.date, r.name, r.grade, r.distance, r.n_runners, x.horse_id, x.horse_name,
        x.number, x.frame, x.finish, x.sex, x.age, x.popularity, x.passing, x.odds
        from results x join races r using(race_id) where r.date >= '2014-01-01' order by r.date""", con)
    runs["finish"] = pd.to_numeric(runs["finish"], errors="coerce")
    runs = runs.sort_values(["horse_id", "date"])
    g = runs.groupby("horse_id")
    for c in ("name", "grade", "finish", "date", "distance"):
        runs["prev_" + c] = g[c].shift(1)
    arima = runs[runs["name"].str.contains("有馬記念", na=False)].copy()
    arima["gate"] = arima["number"].map(gate_group)
    arima["popg"] = arima["popularity"].map(lambda p: pop_group(p) if p == p else None)
    arima["ageg"] = arima["age"].map(age_group)
    arima["sexg"] = arima["sex"].map(lambda s: "牝" if s == "牝" else "牡・セン")
    arima["prev"] = [prev_group(n, gr) for n, gr in zip(arima["prev_name"], arima["prev_grade"])]
    arima["prevfin"] = arima["prev_finish"].map(fin_group)
    arima["c4"] = [c4_group(p, n) for p, n in zip(arima["passing"], arima["n_runners"])]
    arima["win"] = (arima["finish"] == 1).astype(int)
    arima["top3"] = (arima["finish"] <= 3).astype(int)
    years = sorted(arima["date"].str[:4].unique())

    facts = [("gate", "馬番"), ("popg", "人気"), ("ageg", "年齢"), ("sexg", "性別"), ("prev", "前走"),
             ("prevfin", "前走着順"), ("c4", "4角の位置")]
    order = {"gate": ["1〜4番", "5〜8番", "9〜12番", "13番〜"], "popg": ["1番人気", "2〜3番人気", "4〜6番人気", "7番人気以下"],
             "ageg": ["3歳", "4歳", "5歳", "6歳以上"], "prevfin": ["1着", "2〜3着", "4〜5着", "6着以下"],
             "c4": ["4角5番手以内", "4角中団", "4角後方"]}
    base3 = arima["top3"].mean()
    tables = []
    for k, label in facts:
        t = arima.dropna(subset=[k]).groupby(k).agg(n=("top3", "size"), win=("win", "sum"), top3=("top3", "sum")).reset_index()
        keys = order.get(k) or list(t.sort_values("n", ascending=False)[k])
        t = t.set_index(k).reindex([x for x in keys if x in set(t[k])]).reset_index()
        tables.append({"key": k, "label": label, "rows": [
            {"key": getattr(r, k), "n": int(r.n), "win": int(r.win), "top3": int(r.top3), "rate3": round(r.top3 / r.n, 3)}
            for r in t.itertuples()]})

    winners = arima[arima["finish"] <= 3].sort_values(["date", "finish"])
    podium = [{"year": d[:4], "going": None, "horses": [
        {"finish": int(x.finish), "name": x.horse_name, "pop": None if x.popularity != x.popularity else int(x.popularity),
         "age": int(x.age), "number": int(x.number), "prev": f"{re.sub(r'^第\d+回', '', str(x.prev_name))} {fin_group(x.prev_finish)}",
         "odds": x.odds} for x in grp.itertuples()]} for d, grp in winners.groupby("date")]
    goings = dict(pd.read_sql("select date, going from races where name like '%有馬記念%'", con).values)
    for p in podium:
        p["going"] = next((v for k, v in goings.items() if k.startswith(p["year"])), None)

    # this year's runners in the same groups
    ent = pd.read_csv(a.entries, dtype={"horse_id": str})
    ent = ent[ent["status"].str.startswith("出走見込み") | ent["number"].notna()]
    last = runs[runs["date"] < DATE].groupby("horse_id").tail(1).set_index("horse_id")
    rate = {t["key"]: {r["key"]: r for r in t["rows"]} for t in tables}
    mine = []
    for e in ent.itertuples():
        l = last.loc[e.horse_id] if e.horse_id in last.index else None
        g = {"ageg": age_group(int(e.age)), "sexg": "牝" if e.sex == "牝" else "牡・セン"}
        if e.number == e.number and e.number:
            g["gate"] = gate_group(int(e.number))
        if l is not None:
            g["prev"] = prev_group(l["name"], l["grade"])
            g["prevfin"] = fin_group(l["finish"])
            c4 = runs[(runs["horse_id"] == e.horse_id) & (runs["date"] < DATE)].tail(5)
            c4 = [c4_group(p, n) for p, n in zip(c4["passing"], c4["n_runners"])]
            c4 = [x for x in c4 if x]
            if c4:
                g["c4"] = max(set(c4), key=c4.count)
        marks = []
        for k, v in g.items():
            r = rate.get(k, {}).get(v)
            if not r or r["n"] < 8:
                continue
            ratio = r["rate3"] / base3
            marks.append({"key": k, "value": v, "rate3": r["rate3"], "n": r["n"],
                          "sign": 1 if ratio >= 1.3 else (-1 if ratio <= 0.7 else 0)})
        mine.append({"horse_id": e.horse_id, "name": e.horse_name, "marks": marks,
                     "prev_race": None if l is None else re.sub(r"^第\d+回", "", str(l["name"])),
                     "score": sum(m["sign"] for m in marks)})
    out = {"years": f"{years[0]}〜{years[-1]}年", "n_races": len(years), "base_top3": round(base3, 3),
           "tables": tables, "podium": podium[::-1], "runners": mine}
    OUT.write_text(json.dumps(out, ensure_ascii=False, default=lambda o: None if o != o else o))
    print("wrote", OUT, len(mine), "runners")


if __name__ == "__main__":
    main()
