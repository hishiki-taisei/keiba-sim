"""Run the shared pipeline (pipeline/predict.py) for the 有馬記念 on the shared entries list.

    CARD_HTML=portal/cache/202606050811/shutuba.html PIPE_OUT=<dir> [PIPE_GOING_FORCE=重] \
        python3 portal/arima_pre.py 2026-12-27 202606050811 --sims 100000

Runners, gates and frames come from arima2026/entries.csv; the saved card supplies the rest.
Before the draw (no numbers in the list) every horse is treated as drawn in the middle.
"""
import os, sys
import pandas as pd
sys.path.insert(0, "/mnt/project-files/keiba-sim/pipeline")
os.environ.setdefault("PIPE_NO_DRAW", "1")
import card, predict
ENT = pd.read_csv("/mnt/project-files/keiba-sim/arima2026/entries.csv", dtype={"horse_id": str})
ENT = ENT[ENT["status"].str.startswith("出走")].set_index("horse_id")
_get = card.get_card
def get_card(rid, date):
    if os.environ.get("CARD_HTML"):
        race, r = card.parse_card(open(os.environ["CARD_HTML"]).read(), rid, date)
    else:
        race, r = _get(rid, date)
    r = r[r.horse_id.isin(ENT.index)].reset_index(drop=True)
    if ENT["number"].notna().all():
        r["number"] = r.horse_id.map(ENT["number"]).astype(int)
        r["frame"] = r.horse_id.map(ENT["frame"]).astype(int)
    print("runners", len(r), file=sys.stderr)
    return race, r
card.get_card = get_card
predict.card.get_card = get_card
sys.argv = ["predict.py"] + sys.argv[1:]
predict.main()
