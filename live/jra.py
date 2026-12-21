"""JRA's own odds pages (www.jra.go.jp), used when netkeiba refuses us.

The pages are reached by POSTing a "cname" token; each page lists the tokens of the next level:
odds top (pw15oli00/6D) -> one meeting's races (pw15orl00...) -> a race's win/place odds (pw151ou...).
A meeting token holds venue, year, kai and day in the same order as netkeiba's race_id, so
netkeiba race_id {year}{venue}{kai}{day}{R} maps onto them directly.
"""
from __future__ import annotations

import datetime as dt
import random
import re
import time

import requests

URL = "https://www.jra.go.jp/JRADB/accessO.html"
TOP = "pw15oli00/6D"
URL_D = "https://www.jra.go.jp/JRADB/accessD.html"  # entries (出馬表)
TOP_D = "pw01dli00/F3"
URL_S = "https://www.jra.go.jp/JRADB/accessS.html"  # results (レース結果)
TOP_S = "pw01sli00/AF"
INTERVAL = 2.0


class JRAOdds:
    _shared: "JRAOdds | None" = None

    @classmethod
    def shared(cls) -> "JRAOdds":
        """One reader per run, so the top and meeting pages are fetched once."""
        if cls._shared is None:
            cls._shared = cls()
        return cls._shared

    def __init__(self):
        self.session = requests.Session()
        self.session.headers["User-Agent"] = "Mozilla/5.0 (keiba-sim research scraper; low rate)"
        self._last = 0.0
        self._pages: dict[str, str] = {}  # meeting pages and the top page, kept for the run

    def _post(self, cname: str, keep: bool = False, url: str = URL) -> str:
        if keep and cname in self._pages:
            return self._pages[cname]
        pause = INTERVAL + random.uniform(0, 0.5) - (time.monotonic() - self._last)
        if pause > 0:
            time.sleep(pause)
        self._last = time.monotonic()
        r = self.session.post(url, data={"cname": cname}, timeout=20)
        r.raise_for_status()
        html = r.content.decode("cp932", "replace")
        if keep:
            self._pages[cname] = html
        return html

    def meetings(self, day: dt.date) -> list[str]:
        """Tokens of the meetings on ``day`` listed on the odds top page."""
        top = self._post(TOP, keep=True)
        return sorted(set(re.findall(rf"pw15orl00\d{{10}}{day:%Y%m%d}/[0-9A-F]{{2}}", top)))

    def race_ids(self, day: dt.date) -> list[str]:
        """netkeiba-style race ids of every race of ``day`` (12 per meeting)."""
        keys = {m[9:19] for m in self.meetings(day)}  # venue year kai day
        # Before a meeting's sales open the top page leaves it out; a meeting that ran the day before
        # runs again today as the next day of the same kai (Saturday -> Sunday).
        for m in self.meetings(day - dt.timedelta(days=1)):
            keys.add(f"{m[9:17]}{int(m[17:19]) + 1:02d}")
        return sorted(f"{k[2:6]}{k[:2]}{k[6:8]}{k[8:10]}{r:02d}" for k in keys for r in range(1, 13))

    def win_odds(self, race_id: str, day: dt.date) -> dict[int, float]:
        """Win odds by horse number for a netkeiba race_id; {} when JRA does not list the race yet."""
        year, venue, kai, nday, rno = race_id[:4], race_id[4:6], race_id[6:8], race_id[8:10], race_id[10:12]
        meeting = next((m for m in self.meetings(day) if m[9:19] == f"{venue}{year}{kai}{nday}"), None)
        if not meeting:
            return {}
        page = self._post(meeting, keep=True)
        tok = re.search(rf"pw151ou\w\d{venue}{year}{kai}{nday}{rno}{day:%Y%m%d}Z/[0-9A-F]{{2}}", page)
        if not tok:
            # the meeting page was read before this race's sales opened: read it again once
            self._pages.pop(meeting, None)
            page = self._post(meeting, keep=True)
            tok = re.search(rf"pw151ou\w\d{venue}{year}{kai}{nday}{rno}{day:%Y%m%d}Z/[0-9A-F]{{2}}", page)
            if not tok:
                return {}
        return parse_win_odds(self._post(tok.group(0)))


    def entries(self, race_id: str, day: dt.date) -> dict | None:
        """The race and its runners from JRA's entries page, in the shape of scraper.parse.entries.
        JRA's horse registration numbers and jockey codes are the ids netkeiba uses."""
        year, venue, kai, nday, rno = race_id[:4], race_id[4:6], race_id[6:8], race_id[8:10], race_id[10:12]
        top = self._post(TOP_D, keep=True, url=URL_D)
        meeting = re.search(rf"pw01drl\d\d{venue}{year}{kai}{nday}{day:%Y%m%d}/[0-9A-F]{{2}}", top)
        if not meeting:
            return None
        page = self._post(meeting.group(0), keep=True, url=URL_D)
        tok = re.search(rf"pw01dde\d\d{venue}{year}{kai}{nday}{rno}{day:%Y%m%d}/[0-9A-F]{{2}}", page)
        if not tok:
            return None
        return parse_entries(self._post(tok.group(0), url=URL_D), race_id)

    def results(self, race_id: str, day: dt.date) -> dict | None:
        """Finishing order, final win odds and win/place payouts, in the shape of
    scraper.parse.result_page; None until JRA posts the result."""
        year, venue, kai, nday, rno = race_id[:4], race_id[4:6], race_id[6:8], race_id[8:10], race_id[10:12]
        top = self._post(TOP_S, keep=True, url=URL_S)
        meeting = re.search(rf"pw01srl\d\d{venue}{year}{kai}{nday}{day:%Y%m%d}/[0-9A-F]{{2}}", top)
        if not meeting:
            return None
        page = self._post(meeting.group(0), keep=True, url=URL_S)
        tok = re.search(rf"pw01sde\d\d{venue}{year}{kai}{nday}{rno}{day:%Y%m%d}/[0-9A-F]{{2}}", page)
        if not tok:
            self._pages.pop(meeting.group(0), None)  # read before this race was run: once more
            page = self._post(meeting.group(0), keep=True, url=URL_S)
            tok = re.search(rf"pw01sde\d\d{venue}{year}{kai}{nday}{rno}{day:%Y%m%d}/[0-9A-F]{{2}}", page)
            if not tok:
                return None
        d = parse_result(self._post(tok.group(0), url=URL_S), race_id)
        if d:
            odds = self.win_odds(race_id, day)  # final odds once the race is run
            for r in d["results"]:
                r["odds"] = odds.get(r["number"])
        return d


def parse_result(html: str, race_id: str) -> dict | None:
    """JRA result page -> {"results": [...], "payouts": [...]} without odds (they are on the odds page)."""
    body = html[html.find("<tbody"):html.find("</tbody>")] if "<tbody" in html else ""
    results = []
    for row in body.split("<tr")[1:]:
        place = re.search(r'<td class="place">\s*([^<]*?)\s*</td>', row)
        num = re.search(r'<td class="num">\s*(\d+)', row)
        if not place or not num:
            continue
        p = place.group(1)
        fr = p[:1] if p[:1] in ("取", "除", "中", "失") else p  # 取消 -> 取, as in the DB
        results.append({"race_id": race_id, "number": int(num.group(1)), "finish_raw": fr,
                        "finish": int(p) if p.isdigit() else None, "odds": None})
    payouts = []
    refund = html[html.find('class="refund_area'):]
    for cls, kind in (("win", "単勝"), ("place", "複勝")):
        block = re.search(rf'<li class="{cls}">(.*?)</li>', refund, re.S)
        if not block:
            continue
        for n, y in re.findall(r'<div class="num">(\d+)</div>\s*<div class="yen">([\d,]+)', block.group(1)):
            payouts.append({"race_id": race_id, "bet_type": kind, "combo": n, "payout": int(y.replace(",", ""))})
    return {"results": results, "payouts": payouts} if results and payouts else None


def _text(html: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html)).strip()


def parse_entries(html: str, race_id: str) -> dict | None:
    """JRA entries page (出馬表) -> the dict scraper.parse.entries returns for netkeiba's."""
    head = html[html.find('<div class="race_header"'):html.find('<tbody')]
    if not head:
        return None

    def cell(cls):
        m = re.search(rf'class="[^"]*\b{cls}\b[^"]*">(.*?)</div>', head, re.S)
        return _text(m.group(1)) if m else ""

    date = re.search(r"(\d{4})年(\d{1,2})月(\d{1,2})日", head)
    post = re.search(r"発走時刻：\s*<strong>(\d{1,2})時(\d{2})分", head)
    course = re.search(r"コース：</span>([\d,]+)<span class=\"unit\">メートル</span><span class=\"detail\">（([^・）]+)", head)
    surface = {"芝": "芝", "ダート": "ダ", "障害": "障"}.get(course.group(2)[:2] if course else "", None)
    if course and course.group(2).startswith("ダート"):
        surface = "ダ"
    going = re.search(r'<li class="(?:turf|durt)">.*?<span class="txt">([^<]+)</span>', head, re.S)
    name_m = re.search(r'<span class="race_name">(.*?)</span>', head, re.S)
    name = _text(name_m.group(1)) if name_m else ""
    grade = re.search(r'alt="(G[1-3]|GI{1,3}|L|リステッド|OP)', head[head.find('race_title'):])
    grade = {"GI": "G1", "GII": "G2", "GIII": "G3", "リステッド": "L"}.get(grade.group(1), grade.group(1)) if grade else None
    class_text = " ".join(x for x in (cell("class"), cell("rule"), cell("weight")) if x)
    horses, frame = [], None
    body = html[html.find("<tbody"):]
    for row in body.split('<td class="num">')[1:]:
        before = body[:body.find(row)][-400:]
        w = re.search(r'alt="枠(\d)', before)
        frame = int(w.group(1)) if w else frame
        num = re.match(r"\s*(\d+)", row)  # may be followed by an icon (blinkers)
        hid = re.search(r"pw01dud\d\d(\d{10})/", row)
        hname = re.search(r'pw01dud\d{12}/[0-9A-F]{2}">([^<]+)</a>', row)  # the horse's own link
        jock = re.search(r"pw04k\w\w\d(\d{5})/[0-9A-F]{2}'\);\">([^<]+)</a>", row)
        sexage = re.search(r'<p class="age">(牡|牝|せん|セ)(\d+)', row)  # JRA writes geldings せん
        wt = re.search(r'<p class="weight">\s*([\d.]+)', row)
        if not hid or not hname:
            continue
        horses.append({
            "horse_id": hid.group(1), "horse_name": hname.group(1).strip(),
            "sex": {"せん": "セ"}.get(sexage.group(1), sexage.group(1)) if sexage else None, "age": int(sexage.group(2)) if sexage else None,
            "weight_carried": float(wt.group(1)) if wt else None,
            "frame": frame, "number": int(num.group(1)) if num else None,
            "jockey_id": jock.group(1) if jock else None,
            "jockey_name": jock.group(2).replace(" ", "").replace("\u3000", "") if jock else None,
            "odds": None,
            "scratched": bool(re.search(r"取消|除外|競走除外", row[:row.find('<td class="past')] if '<td class="past' in row else row)),
        })
    return {"race_id": race_id, "title": f"{name} 出馬表",
            "date": f"{date.group(1)}-{int(date.group(2)):02d}-{int(date.group(3)):02d}" if date else None,
            "surface": surface, "distance": int(course.group(1).replace(",", "")) if course else None,
            "going": going.group(1).strip() if going else None,
            "post_time": f"{int(post.group(1)):02d}:{post.group(2)}" if post else None,
            "class_text": class_text, "grade": grade, "horses": horses}


def parse_win_odds(html: str) -> dict[int, float]:
    """Win odds by horse number from a JRA win/place odds page."""
    odds = {}
    for row in html.split('<td class="num">')[1:]:
        num = re.match(r"(\d+)</td>", row)
        cell = re.search(r'<td class="odds_tan">(.*?)</td>', row, re.S)
        if not num or not cell:
            continue
        try:  # the favourites' odds are wrapped in <strong>
            v = float(re.sub(r"<[^>]+>", "", cell.group(1)).strip())
        except ValueError:  # scratched ("取消") or not yet on sale
            continue
        if v > 0:
            odds[int(num.group(1))] = v
    return odds
