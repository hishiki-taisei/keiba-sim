import unittest

import numpy as np
import pandas as pd

from model import losses


def runs():
    """Three races a week apart; A wins, B a nose behind, C far back. The last has no result yet."""
    rows = []
    for r, day in enumerate(("2026-01-03", "2026-01-10", "2026-01-17")):
        for i, (h, gap, sec) in enumerate((("A", None, 96.0), ("B", "ハナ", 96.0), ("C", "8", 97.4))):
            done = r < 2
            rows.append({"race_id": f"r{r}", "date": pd.Timestamp(day), "number": i + 1, "horse_id": h, "distance": 1600,
                         "finish": i + 1 if done else np.nan, "time_sec": sec if done else np.nan,
                         "margin": gap if done else None})
    return pd.DataFrame(rows)


class LossesTest(unittest.TestCase):
    def test_lengths(self):
        self.assertEqual([losses.lengths(x) for x in ("1.1/4", "3/4", "2", "大", "1/2+ハナ", None)],
                         [1.25, 0.75, 2.0, 12.0, 0.55, 0.0])

    def test_close_loser_rates_above_beaten_horse(self):
        X = losses.features(runs()).query("race_id == 'r2'").set_index("horse_id")
        self.assertGreater(X.loc["A", "m_last"], X.loc["B", "m_last"])
        self.assertGreater(X.loc["B", "pr"], X.loc["C", "pr"])
        self.assertEqual(X.loc["B", "close5"], 1.0)
        self.assertFalse(X.isna().any().any())

    def test_a_race_does_not_see_its_own_result(self):
        a, b = runs(), runs()
        last = b["race_id"] == "r1"
        b.loc[last, "finish"] = [3, 2, 1]
        b.loc[last, "time_sec"] = [99.0, 97.0, 95.0]
        pick = lambda d: losses.features(d).query("race_id == 'r1'").sort_values("horse_id")[losses.LOSS_FEATURES]
        np.testing.assert_allclose(pick(a).to_numpy(float), pick(b).to_numpy(float))


if __name__ == "__main__":
    unittest.main()
