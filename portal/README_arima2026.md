# うまミル 有馬記念 2026 版

公開先：https://claude.ai/artifact/2Z5PcZzdtBLifGUjvwGXJe

1. 登録馬：JRA「出走馬決定順一覧」PDF＋netkeiba 出馬表 → /mnt/project-files/keiba-sim/arima2026/entries.csv
2. AI勝率：arima2026/ai_win.csv（AIモデルのスレッドが更新）。展開シミュ：良・稍重・重の3回
   `CARD_HTML=portal/cache/202606050811/shutuba.html PIPE_GOING_FORCE=良 PIPE_OUT=<dir>/良 python3 portal/arima_pre.py 2026-12-27 202606050811 --sims 100000`
   → `python3 portal/arima_sim.py <dir>` で portal/arima_sim.csv。馬番・枠は entries.csv から入る
3. `theater/tools/build_field.py --predictions portal/arima_field_preds.csv --date 2026-12-27 --venue 中山 --surface 芝 --distance 2500 --past 有馬記念 --out theater/data/arima2026.field.json`
   （脚質・騎手などを build.py に渡すためだけに使う。AI勝率への合わせ込みはしない）
4. `python3 portal/arima_trends.py`（過去の傾向タブ）
5. まとめて：`./portal/arima_refresh.sh`（ai_win.csv → ドット絵レースのコピー → 傾向 → build.py。約1.5分）
6. ドット絵レース：/mnt/project-files/keiba-sim/pixel-race/web/*.js（course, engine, sprites, horse3d, view3d, pixel-race）を portal/www/pixel-race/ にコピー（scene.js は廃止）。
   能力値 pixel-race/web/data/arima2026.json もドット絵のスレッドが作ったものをそのままコピーする。
   シミュレーションの勝率をAI勝率に合わせる調整はしない（12/24 taiseiさんの指示）。注意書きは PIXEL_NOTE="…" ./portal/arima_refresh.sh で出す。
7. シミュの勝率（ドット絵・展開シミュ）はうまミルに載せない（12/24 taiseiさんの希望）。ドット絵の部品にも勝率の表示はない。arima_sim.csv は残してあるが使っていない。
8. AI予想タブの「独自AIのみ」：ai_win_cond.csv（horse_name, cond, p_preodds）を馬場ごとに表示。馬場の切り替えはこの表だけ。印・買い目はオッズ込みのAI。
