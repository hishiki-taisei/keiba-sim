import gzip
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

import pandas as pd

from scraper import db, parse

FIX = Path(__file__).parent / "fixtures"


class EntriesTest(unittest.TestCase):
    def test_entries_page(self):
        html = gzip.decompress((FIX / "shutuba_202605040711.html.gz").read_bytes()).decode("utf-8", "replace")
        r = parse.entries(html, "202605040711")
        self.assertEqual((r["surface"], r["distance"], r["post_time"], r["date"]), ("ダ", 2100, "15:20", "2026-10-18"))
        # 13 runners: the horse repeated in a table further down the page is not counted twice.
        self.assertEqual(len(r["horses"]), 13)
        self.assertEqual([h["number"] for h in r["horses"]], list(range(1, 14)))


class JRAOddsTest(unittest.TestCase):
    def test_win_odds_page(self):
        from live.jra import parse_win_odds
        odds = parse_win_odds((FIX / "jra_win_odds.html").read_text(encoding="utf-8"))  # trimmed to the table
        self.assertEqual(len(odds), 18)
        # favourites' odds sit inside <strong>
        self.assertEqual((odds[1], odds[9], odds[10], odds[15]), (205.6, 8.8, 88.4, 2.4))


class JRAEntriesTest(unittest.TestCase):
    def test_entries_page(self):
        from live.jra import parse_entries
        r = parse_entries((FIX / "jra_entries_202607040201.html").read_text(encoding="utf-8"), "202607040201")
        self.assertEqual((r["date"], r["surface"], r["distance"], r["post_time"], r["going"]),
                         ("2026-12-06", "ダ", 1800, "10:00", "稍重"))
        self.assertIn("未勝利", r["class_text"])
        h = r["horses"]
        self.assertEqual(len(h), 11)
        # JRA's registration number and jockey code are netkeiba's ids
        self.assertEqual((h[0]["horse_id"], h[0]["number"], h[0]["frame"], h[0]["jockey_id"], h[0]["weight_carried"]),
                         ("2024103008", 1, 1, "01129", 56.0))
        self.assertEqual([x["frame"] for x in h], [1, 2, 3, 4, 5, 6, 6, 7, 7, 8, 8])


class JRAResultTest(unittest.TestCase):
    def test_result_page(self):
        from live.jra import parse_result
        d = parse_result((FIX / "jra_result_202607040201.html").read_text(encoding="utf-8"), "202607040201")
        self.assertEqual(len(d["results"]), 11)
        self.assertEqual((d["results"][0]["number"], d["results"][0]["finish"]), (6, 1))
        pay = {(p["bet_type"], p["combo"]): p["payout"] for p in d["payouts"]}
        self.assertEqual(pay, {("単勝", "6"): 1330, ("複勝", "6"): 670, ("複勝", "5"): 610, ("複勝", "3"): 480})


class FetcherRefusalTest(unittest.TestCase):
    def test_pauses_host_after_refusals(self):
        from unittest import mock
        from scraper import fetch
        f = fetch.Fetcher(Path(tempfile.mkdtemp()), interval=0)
        refused = mock.Mock(status_code=403)
        with mock.patch.object(f.session, "get", return_value=refused) as get, mock.patch("time.sleep"):
            with self.assertRaises(RuntimeError):
                f.get("https://race.netkeiba.com/a", "a", tries=12, backoff=3)
            self.assertEqual(get.call_count, 2)  # one retry, not twelve
            with self.assertRaises(RuntimeError):
                f.get("https://race.netkeiba.com/b", "b", tries=12)
            self.assertEqual(get.call_count, 2)  # the host is left alone during the pause


class ResultPageTest(unittest.TestCase):
    def test_result_page(self):
        html = (FIX / "result_202605040711.html").read_text(encoding="utf-8")  # trimmed to the tables
        d = parse.result_page(html, "202605040711")
        self.assertEqual(len(d["results"]), 3)  # fixture keeps the first three rows
        self.assertEqual((d["results"][0]["number"], d["results"][0]["finish"], d["results"][0]["odds"]), (9, 1, 4.6))
        self.assertIn({"race_id": "202605040711", "bet_type": "単勝", "combo": "9", "payout": 460}, d["payouts"])
        self.assertEqual(sum(p["bet_type"] == "複勝" for p in d["payouts"]), 3)


class SettleTest(unittest.TestCase):
    def test_win_place_and_scratch(self):
        with tempfile.TemporaryDirectory() as tmp:
            os.environ["KEIBA_SHARED"] = tmp
            import importlib
            import live.__main__ as live
            live = importlib.reload(live)
            live.LOCAL_DB = Path(tmp) / "k.sqlite"
            # No network in tests: the result page "has not been posted" for races missing from the DB.
            live.Fetcher = lambda *a, **k: type("F", (), {"get": lambda self, *a, **k: None})()
            con = db.connect(live.LOCAL_DB)
            db.upsert(con, "results", [
                {"race_id": "R1", "number": 1, "finish": 1, "finish_raw": "1", "odds": 3.0},
                {"race_id": "R1", "number": 2, "finish": 4, "finish_raw": "4", "odds": 5.0},
                {"race_id": "R1", "number": 3, "finish": None, "finish_raw": "取", "odds": None}])
            db.upsert(con, "payouts", [
                {"race_id": "R1", "bet_type": "単勝", "combo": "1", "payout": 300},
                {"race_id": "R1", "bet_type": "複勝", "combo": "1", "payout": 130}])
            con.commit()
            con.close()
            base = {c: None for c in live.BET_COLS}
            rows = [dict(base, date="2026-10-18", race_id="R1", strategy=s, bet_type=k, number=n, stake=100, settled=False)
                    for s, k, n in [("fav_win", "単勝", 1), ("fav_place", "複勝", 1), ("value_win", "単勝", 2),
                                    ("value_win", "単勝", 3)]]
            rows.append(dict(base, date=live.now_jst().date().isoformat(), race_id="R2", strategy="fav_win", bet_type="単勝", number=1,
                             stake=100, settled=False))
            live.write_bets(pd.DataFrame(rows))
            b = live.settle()
            self.assertEqual(b["payout"].tolist()[:4], [300, 130, 0, 100])  # scratched horse is refunded
            self.assertFalse(bool(b["settled"].iloc[4]))  # result not in yet
            os.environ.pop("KEIBA_SHARED")


if __name__ == "__main__":
    unittest.main()
