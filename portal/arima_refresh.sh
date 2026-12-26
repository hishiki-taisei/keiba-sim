#!/bin/sh
# Rebuild うまミル's 有馬記念 page from the shared AI win rates (arima2026/ai_win.csv)
# and the entries list. Simulated win rates are not shown on the site.
set -e
cd "$(dirname "$0")/.."
SH=/mnt/project-files/keiba-sim
python3 - <<'P'
import pandas as pd
a = pd.read_csv("/mnt/project-files/keiba-sim/arima2026/ai_win.csv", dtype={"horse_id": str})
e = pd.read_csv("/mnt/project-files/keiba-sim/arima2026/entries.csv", dtype={"horse_id": str})
a = a.merge(e[["horse_id", "jockey", "number"]].rename(columns={"number": "num"}), on="horse_id", how="left")
out = pd.DataFrame({"馬": a.horse_name, "勝率(モデル)": a.p_win, "騎手": a.jockey})
if a.num.notna().any():
    out["馬番"] = a.num.astype("Int64")
out.to_csv("portal/arima_field_preds.csv", index=False)
print(out.round(3).to_string())
P
python3 theater/tools/build_field.py --predictions portal/arima_field_preds.csv --date 2026-12-27 --venue 中山 --surface 芝 \
  --distance 2500 --title "有馬記念 2026" --past 有馬記念 --out theater/data/arima2026.field.json > /dev/null
# The pixel race and its data are made by its own thread; nothing here ties it to the AI's win rates.
rm -f portal/www/pixel-race/*.js; cp $SH/pixel-race/web/*.js portal/www/pixel-race/
cp $SH/pixel-race/web/data/arima2026.json portal/www/pixel-race/data/arima2026.json
python3 portal/arima_trends.py
python3 portal/build.py --featured theater/data/arima2026.field.json --sim /nonexistent --wet /nonexistent --today /nonexistent \
  --days 0 ${FULL:---featured-only} --ai-note "$(cat portal/arima_ai_note.txt)" --pixel-note "${PIXEL_NOTE-}" \
  --cond-note "$(cat portal/arima_cond_note.txt)"
