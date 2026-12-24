"""Collect arima_pre.py's runs on good, yielding and soft ground into portal/arima_sim.csv.

    python3 portal/arima_sim.py <dir holding 良/ 稍重/ 重/ (one PIPE_OUT each)>
"""
import sys
from pathlib import Path

import pandas as pd

src = Path(sys.argv[1])
good, soft, heavy = (pd.read_csv(src / g / "2026-12-27.csv").set_index("horse_name") for g in ("良", "稍重", "重"))
out = pd.DataFrame({"勝率(シミュ)": good.win, "複勝率(シミュ)": good.top3, "勝率(稍重)": soft.win, "勝率(重)": heavy.win,
                    "複勝率(稍重)": soft.top3, "複勝率(重)": heavy.top3, "平均着順(シミュ)": None})
out.index.name = "馬"
out.to_csv(Path(__file__).resolve().parent / "arima_sim.csv")
print(out.iloc[:, :4].round(3).sort_values("勝率(シミュ)", ascending=False).to_string())
