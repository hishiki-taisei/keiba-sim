# うまミル 有馬記念 2026 版

公開先：https://claude.ai/artifact/2Z5PcZzdtBLifGUjvwGXJe

1. 登録馬：JRA「出走馬決定順一覧」PDF＋netkeiba 出馬表 → /mnt/project-files/keiba-sim/arima2026/entries.csv
2. AI勝率（暫定）：`CARD_HTML=portal/cache/202606050811/shutuba.html KEEP=<16頭> PIPE_OUT=<scratch> python3 portal/arima_pre.py 2026-12-27 202606050811 --sims 50000`
   （共有の pipeline/predict.py を、出走見込みの馬だけ・保存済みの出馬表で動かす。PIPE_GOING_FORCE=稍重/重 で馬場別）
   → portal/arima_field_preds.csv（勝率）、portal/arima_sim.csv（馬場別）
3. `theater/tools/build_field.py --predictions portal/arima_field_preds.csv --date 2026-12-27 --venue 中山 --surface 芝 --distance 2500 --past 有馬記念 --out theater/data/arima2026.field.json`
   → `node theater/tools/calibrate.mjs theater/data/arima2026.field.json theater/data/arima2026.json`
4. `python3 portal/arima_trends.py`（過去の傾向タブ）
5. `python3 portal/build.py --featured theater/data/arima2026.json --sim portal/arima_sim.csv --wet /nonexistent --today /nonexistent --days 0 --ai-note "..."`（約5分）
6. ドット絵レース：/mnt/project-files/keiba-sim/pixel-race/web/*.js を portal/www/pixel-race/ にコピー。
   能力値は pixel-race/tools の build_race.py（--predictions portal/arima_field_preds.csv）→ calibrate.mjs → trim.py で
   portal/www/pixel-race/data/arima2026.json（AI勝率と同じ勝率に合わせる）。build_race.py の sys.path はこのリポジトリの theater/tools に直す。
