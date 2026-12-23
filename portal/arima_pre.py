import os, sys
sys.path.insert(0, "/mnt/project-files/keiba-sim/pipeline")
os.environ.setdefault("PIPE_NO_DRAW", "1")
import card, predict
KEEP = set(os.environ["KEEP"].split(","))
_get = card.get_card
def get_card(rid, date):
    if os.environ.get("CARD_HTML"):
        race, r = card.parse_card(open(os.environ["CARD_HTML"]).read(), rid, date)
    else:
        race, r = _get(rid, date)
    r = r[r.horse_name.isin(KEEP)].reset_index(drop=True)
    print("runners", len(r), file=sys.stderr)
    return race, r
card.get_card = get_card
predict.card.get_card = get_card
sys.argv = ["predict.py"] + sys.argv[1:]
predict.main()
