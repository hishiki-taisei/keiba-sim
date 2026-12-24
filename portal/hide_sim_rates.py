"""Take the simulated win rates out of うまミル's copy of the pixel race (taisei, 12/24: not shown on the site).

Does nothing to parts the shared version no longer has; fails if a rate would still be shown.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).parent / "www/pixel-race"
js = ROOT / "pixel-race.js"
s = js.read_text()
s = s.replace('<div class="sec"><h3>まとめて走らせる</h3>', '<div class="sec" style="display:none"><h3>まとめて走らせる</h3>')
s = s.replace('<th class="r">能力</th><th class="r">勝率</th>', '<th class="r">能力</th>')
s = re.sub(r'<td class="r">\$\{h\.sim_win != null \?.*?: ""\}</td>', "", s)
s = re.sub(r"勝率は、この能力で\$\{f\.sim_runs.*?です。", "", s)
s = s.replace("f.sim_runs ? `能力は", "f.horses.some((h) => h.power != null) ? `能力は")
assert "h.sim_win" not in s and "sim_runs" not in s, "a simulated win rate is still shown"
js.write_text(s)

data = ROOT / "data/arima2026.json"
f = json.loads(data.read_text())
f.pop("sim_runs", None)
for h in f["horses"]:
    h.pop("sim_win", None)
    h.pop("sim_top3", None)
data.write_text(json.dumps(f, ensure_ascii=False, separators=(",", ":")))
