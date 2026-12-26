"""Download a race's card and current odds for the portal.

    python3 portal/fetch_card.py 202608040911

Writes portal/cache/<race_id>/: shutuba.html (entries, gates, jockeys) and
odds.json (win and place odds with the time netkeiba published them) and
baba.json (JRA's going, moisture and the week's weather for Kyoto). Run it
again on race day to pick up newer odds. Nothing is written to the database.
"""
import argparse
import html
import json
import re
import sys
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent
CARD = "https://race.netkeiba.com/race/shutuba.html?race_id={}"
ODDS = "https://race.netkeiba.com/api/api_get_jra_odds.html?race_id={}&type={}&action=update"
BABA = "https://www.jra.go.jp/keiba/baba/index2.html"  # 京都 (index.html is 東京)
BABA_OF = {"05": "https://www.jra.go.jp/keiba/baba/index.html", "08": "https://www.jra.go.jp/keiba/baba/index2.html"}
HEADERS = {"User-Agent": "Mozilla/5.0 (keiba-sim portal)"}
RESULT = "https://race.netkeiba.com/race/result.html?race_id={}"


def baba(text, src=BABA):
    """JRA's track page -> going, moisture and the week's weather (one dict)."""
    t = re.sub(r"<script.*?</script>|<style.*?</style>", "", text, flags=re.S)
    t = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", t)))
    out = {"source": src}
    m = re.search(r"(第\d+回\S+?競馬第\d+日) （(.+?)） 馬場状態 （(.+?)現在） .*?天候： (\S+) 芝 (\S+) ダート (\S+)", t)
    if m:
        out.update(meeting=m[1], day=m[2], as_of=m[3], weather=m[4], turf=m[5], dirt=m[6])
    m = re.search(r"ゴール前 4コーナー 芝 ([\d.]+) ([\d.]+) ダート ([\d.]+) ([\d.]+)", t)
    if m:
        out["moisture"] = {"turf": [float(m[1]), float(m[2])], "dirt": [float(m[3]), float(m[4])]}
    m = re.search(r"週間情報 .*?（(\S+)） (\d+時)現在 (.*?) 天候 (.*?) 雨量", t)
    if m:
        days = re.findall(r"(\d+)日 （(\S+?)）", m[3])
        weather = m[4].split()
        if len(days) == len(weather):
            out["week"] = [{"day": f"{d}日({w[0]})", "weather": x} for (d, w), x in zip(days, weather)]
    m = re.search(r"使用コース (\S+ コース（.*?）)", t)
    if m:
        out["course"] = m[1]
    m = re.search(r"芝の状態 (.*?) 芝コースの様子", t)
    if m:
        out["turf_note"] = m[1]
    return out


def day_going(race_id, back=1):
    """Weather and going announced for each race of the same meeting, `back`
    days before the race (0 = the same day). JRA's own page can lag a day
    behind; netkeiba's race pages show what the track actually is."""
    prefix = race_id[:8] + f"{int(race_id[8:10]) - back:02d}"
    out = []
    for r in range(1, 13):
        res = requests.get(RESULT.format(f"{prefix}{r:02d}"), headers=HEADERS, timeout=30)
        m = re.search(r'RaceData01.*?</div>', res.content.decode("utf-8", "replace"), re.S)
        if not m:
            continue
        t = re.sub(r"<[^>]+>|&nbsp;|\s+", " ", m[0])
        g = re.search(r"(芝|ダ)(\d+)m.*?天候:(\S+).*?馬場:(\S+)", t)
        if g:
            out.append({"r": r, "surface": g[1], "distance": int(g[2]), "weather": g[3], "going": g[4]})
            continue
        # 2026-11: the header reads "芝2000m 右 B / 稍 / 直線…" with the weather as an icon (Icon_W01..)
        g = re.search(r"(芝|ダ)(\d+)m[^/]*/\s*(予報\s*)?(良|稍重|稍|重|不良|不)\s*/", t)
        w = re.search(r"Icon_W(\d+)", m[0])
        if g and not g[3]:
            out.append({"r": r, "surface": g[1], "distance": int(g[2]),
                        "weather": {"01": "晴", "02": "曇", "03": "小雨", "04": "雨", "05": "小雪", "06": "雪"}.get(w[1] if w else "", "不明"),
                        "going": g[4][:1] if g[4] in ("稍重", "不良") else g[4]})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("race_id")
    ap.add_argument("--no-baba", action="store_true", help="card and odds only")
    ap.add_argument("--odds-only", action="store_true", help="only the odds; keep the saved card")
    args = ap.parse_args()
    out = ROOT / "cache" / args.race_id
    out.mkdir(parents=True, exist_ok=True)

    if not args.odds_only:
        r = requests.get(CARD.format(args.race_id), headers=HEADERS, timeout=30)
        r.raise_for_status()
        m = re.search(rb'charset="?([\w-]+)', r.content[:2000])
        (out / "shutuba.html").write_text(r.content.decode(m[1].decode() if m else "euc-jp", "replace"))

    odds = {}
    for kind, typ in (("win", 1), ("place", 2)):
        r = requests.get(ODDS.format(args.race_id, typ), headers=HEADERS, timeout=30)
        r.raise_for_status()
        d = r.json().get("data") or {}
        odds[kind] = (d.get("odds") or {}).get(str(typ), {})
        odds["time"] = d.get("official_datetime")
    (out / "odds.json").write_text(json.dumps(odds, ensure_ascii=False))

    src = BABA_OF.get(args.race_id[4:6], BABA)
    r = None if args.no_baba or args.odds_only else requests.get(src, headers=HEADERS, timeout=30)
    if r is not None and r.ok:
        b = baba(r.content.decode("shift_jis", "replace"), src)
        b["day_before"] = day_going(args.race_id, 1)
        b["same_day"] = day_going(args.race_id, 0)
        (out / "baba.json").write_text(json.dumps(b, ensure_ascii=False))
    print(out, "odds at", odds.get("time"), file=sys.stderr)


if __name__ == "__main__":
    main()
