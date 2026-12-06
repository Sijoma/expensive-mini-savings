"""Backtest: let the optimizer replan every 15 min and execute against the real measurements.

    cd ems && uv run python -m backtest.run                  # all stored days
    uv run python -m backtest.run --share 0.1 --wear 5

Forecast modes (what the optimizer knows):
- perfect:  real consumption, real PV, real spikes. Upper bound, not achievable.
- profile:  consumption = hourly profile of the other days × factor, PV real (perfect PV forecast),
            spikes = share × min(PV, consumption).
- recorded: the forecast the live EMS really had: per quarter hour the latest hourly recording
            (/config/ems/aufzeichnung, mirrored by backtest.fetch), consumption rescaled to × factor,
            PV × pv_factor; spikes as in profile. Falls back to profile where no recording covers the
            quarter hour. The realistic mode: it includes the PV forecast's errors.
- none:     never control (baseline).

Execution is always against reality: real consumption, real PV, real spikes.
Prices are known as with Tibber: before 13:00 until midnight, afterwards until the end of tomorrow.
"""

from __future__ import annotations

import argparse
import json
import os
from bisect import bisect_right
from collections import defaultdict
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from pathlib import Path

from backtest.measurement import Measurement, all_days, has_gaps, load_day
from ems.adapter import LOAD_FACTOR
from ems.core.forecast import PV_EFFICIENCY, SPIKE_SHARE, with_spikes
from ems.core.model import Action, Battery, Slot, Step, Tariff
from ems.core.optimizer import plan_actions
from ems.core.simulation import residual_per_kwh, step

NEW_PRICES_AT = 13
RECORDINGS = Path(os.environ.get("EMS_MIRROR", Path(__file__).parent / "ha")) / "aufzeichnung"
OLD_PV_EFFICIENCY = 0.964
"""PV DC → AC in recordings that do not say (before the recordings carried pv_wirkungsgrad)."""
OLD_LOAD_FACTOR = 1.1
"""Factor on the load profile in recordings that do not say."""


@dataclass(frozen=True)
class Run:
    name: str
    steps: list[Step]
    times: list[datetime]
    residual_ct: float

    @property
    def cost_ct(self) -> float:
        return sum(s.cost_ct for s in self.steps)

    @property
    def valuation_ct(self) -> float:
        return self.cost_ct - self.residual_ct

    def per_day(self) -> dict[str, float]:
        total_sum: dict[str, float] = defaultdict(float)
        for t, s in zip(self.times, self.steps, strict=True):
            total_sum[t.date().isoformat()] += s.cost_ct
        return dict(total_sum)

    def actions(self) -> str:
        return "".join(s.action for s in self.steps)


def load_profile(measurements: list[Measurement], exclude_day: str | None = None) -> list[float]:
    """Mean consumption per hour (kW), excluding the day itself (else the forecast would know too much)."""
    total_sum, count = [0.0] * 24, [0] * 24
    for m in measurements:
        if m.start.date().isoformat() == exclude_day:
            continue
        total_sum[m.start.hour] += m.load_kw
        count[m.start.hour] += 1
    return [total_sum[h] / count[h] if count[h] else 0.5 for h in range(24)]


def horizon_end(t: datetime, last_start: datetime) -> datetime:
    day = t.replace(hour=0, minute=0, second=0, microsecond=0)
    end = day + timedelta(days=1 if t.hour < NEW_PRICES_AT else 2)
    return min(end, last_start + timedelta(minutes=15))


def forecast(
    horizon: list[Measurement], mode: str, profile: list[float], share: float, factor: float
) -> list[Slot]:
    if mode == "perfect":
        return [m.as_slot() for m in horizon]
    slots = []
    for m in horizon:
        real = m.as_slot()
        load = profile[m.start.hour] * factor
        slots.append(replace(real, load_kw=load, spike_kw=share * min(real.pv_kw, load)))
    return slots


@dataclass(frozen=True)
class Recording:
    """One hourly recording: the forecast per quarter-hour start (UTC), as DC PV and unscaled consumption."""

    at: datetime
    pv_dc_kw: dict[datetime, float]
    load_kw: dict[datetime, float]


def load_recordings(folder: Path = RECORDINGS) -> list[Recording]:
    out = []
    for f in sorted(folder.glob("*.jsonl")):
        for line in f.read_text().splitlines():
            r = json.loads(line)
            eta = r.get("pv_wirkungsgrad", OLD_PV_EFFICIENCY)
            factor = r.get("last_faktor", OLD_LOAD_FACTOR)
            pv, load = {}, {}
            for s in r["slots"]:
                t = datetime.fromtimestamp(s[0] / 1000, UTC)
                pv[t] = s[2] / eta
                load[t] = s[3] / factor
            out.append(Recording(datetime.fromisoformat(r["zeit"]).astimezone(UTC), pv, load))
    return sorted(out, key=lambda r: r.at)


def latest_recording(recordings: list[Recording], t: datetime) -> Recording | None:
    """The forecast the EMS had when it decided quarter hour t (recorded within the quarter hour at the
    latest, at most 2 h old)."""
    i = bisect_right([r.at for r in recordings], t + timedelta(minutes=15))
    if i == 0 or recordings[i - 1].at < t - timedelta(hours=2):
        return None
    return recordings[i - 1]


def recorded_forecast(
    horizon: list[Measurement], rec: Recording, share: float, factor: float, pv_factor: float
) -> list[Slot]:
    """The recorded forecast for the horizon, cut where the recording ends."""
    slots = []
    for m in horizon:
        t = m.start.astimezone(UTC)
        if t not in rec.load_kw:
            break
        real = m.as_slot()
        slots.append(
            replace(real, pv_kw=rec.pv_dc_kw[t] * PV_EFFICIENCY * pv_factor, load_kw=rec.load_kw[t] * factor)
        )
    return with_spikes(slots, share)


def backtest(
    measurements: list[Measurement],
    mode: str,
    battery: Battery,
    tariff: Tariff,
    share: float = SPIKE_SHARE,
    factor: float = LOAD_FACTOR,
    pv_factor: float = 1.0,
    recordings: list[Recording] | None = None,
) -> Run:
    """mode: 'none' (never control), 'perfect', 'profile' or 'recorded'."""
    e = measurements[0].soc_percent / 100 * battery.capacity_kwh
    profiles: dict[str, list[float]] = {}
    steps, times = [], []
    running, since = None, 0
    for i, m in enumerate(measurements):
        if mode == "none":
            action = Action.NORMAL
        else:
            end = horizon_end(m.start, measurements[-1].start)
            horizon = [x for x in measurements[i:] if x.start < end]
            day = m.start.date().isoformat()
            if day not in profiles:
                profiles[day] = load_profile(measurements, exclude_day=day)
            rec = latest_recording(recordings or [], m.start) if mode == "recorded" else None
            if rec is not None:
                slots = recorded_forecast(horizon, rec, share, factor, pv_factor)
            else:
                slots = forecast(
                    horizon, "perfect" if mode == "perfect" else "profile", profiles[day], share, factor
                )
            action = plan_actions(slots, e, battery, tariff, running=running, since=since)[0]
        s = step(e, m.as_slot(), action, battery, tariff)
        steps.append(s)
        times.append(m.start)
        e = s.e_after
        if action is Action.NORMAL:
            running, since = None, 0
        elif action is running:
            since += 1
        else:
            running, since = action, 1
    last_day = [x.as_slot() for x in measurements if x.start.date() == measurements[-1].start.date()]
    residual = max(e - battery.e_min, 0.0) * residual_per_kwh(last_day, battery, tariff)
    return Run(mode, steps, times, residual)


def load(days: list[str]) -> list[Measurement]:
    return [m for day in days for m in load_day(day)]


def report(runs: list[Run], battery: Battery) -> str:
    without = runs[0]
    lines = []
    header = (
        f"{'day':10} "
        + " ".join(f"{run.name:>9}" for run in runs)
        + "   saved (€) "
        + " ".join(f"{run.name:>8}" for run in runs[1:])
    )
    lines.append(header)
    days = without.per_day()
    for day in days:
        values = [run.per_day()[day] for run in runs]
        lines.append(
            f"{day:10} "
            + " ".join(f"{w / 100:8.2f}€" for w in values)
            + "               "
            + " ".join(f"{(values[0] - w) / 100:+8.2f}" for w in values[1:])
        )
    lines.append("")
    for run in runs:
        a = run.actions()
        end = run.steps[-1].e_after / battery.capacity_kwh * 100
        lines.append(
            f"{run.name:8}: cost {run.cost_ct / 100:6.2f} €, residual {run.residual_ct / 100:5.2f} €, "
            f"valuation {run.valuation_ct / 100:6.2f} € "
            f"(saved {(without.valuation_ct - run.valuation_ct) / 100:+.2f} €), "
            f"held {a.count('h') / 4:4.1f} h, grid charging {a.count('l') / 4:4.1f} h, "
            f"switches {sum(1 for x, y in zip('n' + a, a, strict=False) if y != 'n' and x != y)}, "
            f"SoC at the end {end:.0f} %"
        )
    return "\n".join(lines)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--days", nargs="*", help="YYYY-MM-DD (default: all stored without gaps)")
    ap.add_argument("--share", type=float, default=SPIKE_SHARE, help="spike share in the forecast")
    ap.add_argument("--factor", type=float, default=LOAD_FACTOR, help="factor on the load profile")
    ap.add_argument("--wear", type=float, default=None, help="wear in ct per kWh taken from the battery")
    ap.add_argument("--pv-factor", type=float, default=1.0, help="factor on the recorded PV forecast")
    ap.add_argument("--modes", nargs="*", default=["recorded", "profile", "perfect"])
    args = ap.parse_args()
    recordings = load_recordings() if "recorded" in args.modes else []
    battery = Battery() if args.wear is None else Battery(wear_ct=args.wear)
    tariff = Tariff()
    # days with HA-offline gaps would replay made-up consumption, days without a price cannot be valued
    days = args.days or all_days()
    gaps = [d for d in days if has_gaps(d)]
    if gaps:
        print("skipped (HA offline or price missing):", ", ".join(gaps))
    days = [d for d in days if d not in gaps]
    if recordings and not args.days:
        # the recorded forecast exists from the first recording on
        days = [d for d in days if d >= recordings[0].at.date().isoformat()]
    measurements = load(days)
    if recordings:
        covered = sum(latest_recording(recordings, m.start) is not None for m in measurements)
        print(f"recorded forecast for {covered / len(measurements):.0%} of the quarter hours")
    runs = [
        backtest(measurements, m, battery, tariff, args.share, args.factor, args.pv_factor, recordings)
        for m in ["none", *args.modes]
    ]
    print(report(runs, battery))


if __name__ == "__main__":
    main()
