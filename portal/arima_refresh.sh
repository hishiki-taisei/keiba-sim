#!/bin/sh
# Rebuild うまミル's 有馬記念 page from the shared AI win rates (arima2026/ai_win.csv),
# the pipeline's going-by-going simulation (portal/arima_sim.csv) and the entries list.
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
node theater/tools/calibrate.mjs theater/data/arima2026.field.json theater/data/arima2026.json | tail -2
PR=${PIXEL_TOOLS:-/tmp/pr}
rm -f portal/www/pixel-race/*.js; cp $SH/pixel-race/web/*.js portal/www/pixel-race/; rm -f portal/www/pixel-race/scene.js
rm -rf "$PR"; if true; then cp -r $SH/pixel-race "$PR"; sed -i "s|/home/user/hishiki-taisei/keiba-sim/theater/tools|$PWD/theater/tools|" "$PR/tools/build_race.py"; fi
python3 "$PR/tools/build_race.py" --entries $SH/arima2026/entries.csv --predictions $SH/arima2026/ai_win.csv --out portal/pixel_arima2026.field.json > /dev/null
node "$PR/tools/calibrate.mjs" portal/pixel_arima2026.field.json portal/pixel_arima2026.json 2000 | tail -1
python3 "$PR/tools/trim.py" portal/pixel_arima2026.json portal/www/pixel-race/data/arima2026.json
python3 portal/arima_trends.py
python3 portal/build.py --featured theater/data/arima2026.json --sim portal/arima_sim.csv --wet /nonexistent --today /nonexistent \
  --days 0 ${FULL:---featured-only} --ai-note "$(cat portal/arima_ai_note.txt)"
