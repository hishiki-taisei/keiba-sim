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

    def _post(self, cname: str, keep: bool = False) -> str:
        if keep and cname in self._pages:
            return self._pages[cname]
        pause = INTERVAL + random.uniform(0, 0.5) - (time.monotonic() - self._last)
        if pause > 0:
            time.sleep(pause)
        self._last = time.monotonic()
        r = self.session.post(URL, data={"cname": cname}, timeout=20)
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
