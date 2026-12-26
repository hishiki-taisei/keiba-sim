"""How each horse lost its earlier races: by how much, and to whom.

Uses previous runs only, and neither odds nor popularity, so it fits the odds-free model.
Checked against that model in the shared folder's keiba-sim/experiments/loss_detail.

    MARGIN  lengths and time behind the winner (a winner gets minus its winning margin)
    OPP     a rating of each run's time gap adjusted for the strength of the opponents
    WHO     the horses that beat it (rated then, and as of today), the gap to the runner-up (so one
            exceptional winner does not count against the rest), and runs better than the rating
"""
from __future__ import annotations

import numpy as np
import pandas as pd

LENGTHS = {"同着": 0.0, "ハナ": 0.05, "アタマ": 0.12, "クビ": 0.25, "大": 12.0}
MARGIN = ["m_last", "m5", "m_best3", "m5_rel", "m_last_rel", "close5", "t_last", "t5", "t_best3", "t5_rel"]
OPP = ["pr", "pr_rel", "pr_gap", "pr_lp", "pr_field"]
WHO = ["m2_last", "win_str_last", "ahead_str_last", "ahead_now_last", "win_now_last",
       "surprise_last", "surprise3", "ahead_now3"]
LOSS_FEATURES = MARGIN + OPP + WHO
GAIN = 0.25  # smallest share of a new run in the rating


def _one(s: str) -> float:
    if s in LENGTHS:
        return LENGTHS[s]
    whole, _, frac = s.rpartition(".")  # "1.1/4" is one and a quarter lengths
    v = float(whole) if whole else 0.0
    if "/" in frac:
        a, b = frac.split("/")
        return v + float(a) / float(b)
    return v + float(frac)


def lengths(margin) -> float:
    """Lengths behind the horse in front, from the result page's margin column."""
    return sum(_one(x) for x in margin.split("+")) if isinstance(margin, str) and margin else 0.0


def _ratings(d: pd.DataFrame) -> pd.DataFrame:
    """One pass over the races in date order. A race changes the ratings only once its day is over."""
    n = len(d)
    out = {c: np.full(n, np.nan) for c in ("pr", "win_str", "ahead_str", "surprise",
                                           "ahead_now_last", "win_now_last", "ahead_now3")}
    horse, t, fin = d["horse_id"].to_numpy(), d["t"].to_numpy(), d["finish"].to_numpy()
    race, date = d["race_id"].to_numpy(), d["date"].to_numpy()
    start = np.flatnonzero(np.r_[True, race[1:] != race[:-1]])
    now, runs, beaten_by = {}, {}, {}
    pending, day = [], None
    for s, e in zip(start, np.r_[start[1:], n]):
        if date[s] != day:
            for h, v, ahead in pending:
                now[h] = v
                runs[h] = runs.get(h, 0) + 1
                beaten_by.setdefault(h, []).append(ahead)
            pending, day = [], date[s]
        H, f = horse[s:e], fin[s:e]
        p = np.array([now.get(h, np.nan) for h in H])
        out["pr"][s:e] = p
        for i, h in enumerate(H):  # who beat it before, rated as of today
            z, win = [], np.nan
            for ahead, winner in beaten_by.get(h, [])[-3:]:
                z.append(np.mean([now[o] for o in ahead]) if ahead else np.nan)
                win = now[winner] if winner else np.nan
            if z:
                out["ahead_now_last"][s + i], out["win_now_last"][s + i] = z[-1], win
                if not np.all(np.isnan(z)):
                    out["ahead_now3"][s + i] = np.nanmean(z)
        known = ~np.isnan(p)
        x = t[s:e]
        shift = (x[known] - p[known]).mean() if known.any() else x.mean()  # the field's level
        mean = p[known].mean() if known.any() else 0.0
        rel = np.where(known, p, mean) - mean
        for i, h in enumerate(H):
            obs, k = x[i] - shift, runs.get(h, 0)
            v = obs if k == 0 else p[i] + max(GAIN, 1 / (k + 1)) * (obs - p[i])
            out["surprise"][s + i] = obs - (p[i] if known[i] else mean)
            ahead, won = f < f[i], f == 1
            lost = f[i] > 1 and won.any()
            if lost:
                out["win_str"][s + i] = rel[won].max()
            if ahead.any():
                out["ahead_str"][s + i] = rel[ahead].mean()
            pending.append((h, v, (list(H[ahead]), H[won][0] if lost else None)))
    return pd.DataFrame(out, index=d.index)


def features(df: pd.DataFrame) -> pd.DataFrame:
    """LOSS_FEATURES for every run in ``df`` (load_runs() of one surface, plus upcoming runners with
    no finish or time), keyed by race_id and horse_id."""
    d = df[["race_id", "date", "number", "horse_id", "finish", "time_sec", "distance", "margin"]]
    d = d.sort_values(["date", "race_id", "finish", "number"], kind="stable").reset_index(drop=True)
    race = d["race_id"]
    behind = d["margin"].map(lengths).where(d["finish"] > 1, 0.0).groupby(race).cumsum()
    second = behind.where(d["finish"] > 1).groupby(race).transform("min")
    gap = behind.where(d["finish"] > 1, -second.fillna(0)).clip(-10, 20)
    d["m"] = -np.sign(gap) * np.log1p(gap.abs())
    d["m2"] = -np.log1p((behind - second).clip(0, 20)).where(d["finish"] > 1, 0.0)
    best = d.groupby("race_id")["time_sec"].transform("min")
    d["t"] = -((d["time_sec"] - best) / d["distance"] * 1000).clip(upper=3.0)  # seconds per 1000m
    d["close"] = ((d["finish"] > 1) & (behind <= 0.5)).astype(float)
    d = d.join(_ratings(d))

    g = d.groupby("horse_id", sort=False)

    def roll(c, k, fn):
        r = g[c].shift().groupby(d["horse_id"]).rolling(k, min_periods=1)
        return getattr(r, fn)().reset_index(level=0, drop=True).reindex(d.index)

    for c in "mt":
        d[c + "_last"], d[c + "5"], d[c + "_best3"] = g[c].shift(), roll(c, 5, "mean"), roll(c, 3, "max")
    d["close5"], d["surprise3"] = roll("close", 5, "mean"), roll("surprise", 3, "mean")
    for new, c in (("m2_last", "m2"), ("win_str_last", "win_str"), ("ahead_str_last", "ahead_str"),
                   ("surprise_last", "surprise")):
        d[new] = g[c].shift()

    def field_mean(c):
        return d.groupby("race_id")[c].transform("mean")

    for c in ("m_last", "m5", "m_best3", "t_last", "t5", "t_best3", "m2_last", "pr"):
        d[c] = d[c].fillna(field_mean(c)).fillna(0.0)  # debut: the field's average
    for c in ("m5", "m_last", "t5", "pr"):
        d[c + "_rel"] = d[c] - field_mean(c)
    d["pr_field"] = field_mean("pr")
    d["pr_gap"] = d["pr"] - d.groupby("race_id")["pr"].transform("max")
    w = np.exp(d["pr_gap"])
    d["pr_lp"] = np.log(w / w.groupby(race).transform("sum"))
    for c in ("ahead_now_last", "win_now_last", "ahead_now3"):
        d[c] = (d[c] - d["pr_field"]).fillna(0.0)
    for c in ("close5", "win_str_last", "ahead_str_last", "surprise_last", "surprise3"):
        d[c] = d[c].fillna(0.0)
    return d[["race_id", "horse_id"] + LOSS_FEATURES]


def add(F: pd.DataFrame, df: pd.DataFrame) -> pd.DataFrame:
    """``F`` (features.build() rows of ``df``) with LOSS_FEATURES joined on."""
    return F.merge(features(df), on=["race_id", "horse_id"], how="left")
