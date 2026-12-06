"""Backtest with real days: replan every 15 min, execute against the measurements (private data)."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from itertools import pairwise

import pytest

from backtest.measurement import all_days
from backtest.run import backtest, latest_recording, load, load_recordings
from ems.core.model import Battery, Tariff

DAYS = all_days()


@pytest.mark.skipif(len(DAYS) < 2, reason="zu wenig Messdaten")
def test_planner_saves_with_realistic_forecast():
    """Two days with the load forecast from the profile (as live): must save and must not toggle."""
    measurements = load(["2026-11-07", "2026-11-08"])
    battery, tariff = Battery(), Tariff()
    without = backtest(measurements, "none", battery, tariff)
    profile = backtest(measurements, "profile", battery, tariff)
    saved = without.valuation_ct - profile.valuation_ct
    assert saved > 50, f"only {saved:.0f} ct"
    a = "n" + profile.actions()
    switches = sum(1 for x, y in pairwise(a) if y != "n" and x != y)
    assert switches <= 6


@pytest.mark.skipif(len(DAYS) < 2, reason="zu wenig Messdaten")
def test_saves_at_least_as_much_as_manual_hold():
    """On that day a manual hold saved ≈ 0.55 €. The planner must save at least as much."""
    measurements = load(["2026-11-07", "2026-11-08"])
    battery, tariff = Battery(), Tariff()
    without = backtest(measurements, "none", battery, tariff).per_day()["2026-11-08"]
    profile = backtest(measurements, "profile", battery, tariff).per_day()["2026-11-08"]
    assert without - profile >= 55


def _recording(folder, at: str, start_ms: int, pv: float, load: float, **meta) -> None:
    line = {"zeit": at, "slots": [[start_ms, 30.0, pv, load, 0.0, 50]], "aktionen": "n", **meta}
    with (folder / f"{at[:10]}.jsonl").open("a") as f:
        f.write(json.dumps(line) + "\n")


def test_recorded_forecast_undoes_the_live_conversion(tmp_path):
    """Recordings hold AC PV and consumption × the live factor; the backtest gets DC and the bare profile
    back, and recordings without metadata are the old ones (0.964, × 1.1)."""
    start = datetime(2026, 11, 20, 12, 0, tzinfo=UTC)
    ms = int(start.timestamp() * 1000)
    _recording(tmp_path, "2026-11-20T12:05:00+01:00", ms, pv=0.964, load=1.1)
    _recording(
        tmp_path, "2026-11-20T14:05:00+01:00", ms, pv=0.995, load=1.0, pv_wirkungsgrad=0.995, last_faktor=1.0
    )
    old, new = load_recordings(tmp_path)
    assert old.pv_dc_kw[start] == pytest.approx(1.0) and old.load_kw[start] == pytest.approx(1.0)
    assert new.pv_dc_kw[start] == pytest.approx(1.0) and new.load_kw[start] == pytest.approx(1.0)


def test_latest_recording_is_the_one_the_ems_had(tmp_path):
    start = datetime(2026, 11, 20, 11, 0, tzinfo=UTC)
    ms = int(start.timestamp() * 1000)
    _recording(tmp_path, "2026-11-20T12:05:00+01:00", ms, pv=1.0, load=1.0)  # 11:05 UTC
    recs = load_recordings(tmp_path)
    assert latest_recording(recs, start) is recs[0]  # recorded within the quarter hour
    assert latest_recording(recs, start - timedelta(minutes=15)) is None  # not yet recorded
    assert latest_recording(recs, start + timedelta(hours=2)) is recs[0]
    assert latest_recording(recs, start + timedelta(hours=3)) is None  # too old
