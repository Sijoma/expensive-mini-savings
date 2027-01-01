"""Backtest load forecast variants and wear values against each other.

    cd ems && uv run python -m backtest.variants                         # default variants, wear 10
    uv run python -m backtest.variants --variants rec0.95 ema0.15x0.95 oracle --wear 6 8 10 --eval-wear 0 5 10
    uv run python -m backtest.variants --variants away12x0.95 --away 2026-01-10T08:00/2026-01-12T18:00

Same loop as backtest.run (replan every 15 min, execute against the measurements). The PV forecast is the
recorded one (what the live EMS had), only the load forecast differs. Every variant is causal: it only
knows the consumption measured before the decision.

Variants (load forecast per quarter hour, `x<f>` = factor on it):
- none            never control (baseline)
- actual          the actions the live EMS ran (measured), to check the backtest against reality
- oracle          real load and real PV (upper bound)
- perfect         real load, recorded PV
- rec<f>          the recorded load forecast × f (rec0.95 = the live forecast)
- ema<s>x<f>      hourly profile learned like the integration (share s per hour and day)
- med<n>x<f>      median of the last n days per hour
- lvl<h>x<f>      ema0.15 profile scaled by measured / expected over the last h hours (0.3…1.5)
- lvlmed<h>x<f>   7-day median scaled like lvl
- away<l>x<f>     ema0.15, but the away switch is on from l hours before each --away period until its end

Wear: the planner plans with each `--wear`; every run is then valued with each `--eval-wear`, so runs
planned with different wear can be compared (wear changes both the decisions and the cost).
"""

from __future__ import annotations

import argparse
import re
import statistics
from collections.abc import Sequence
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime, timedelta

from backtest.measurement import Measurement, all_days, has_gaps
from backtest.run import Recording, horizon_end, latest_recording, load, load_recordings
from ems.control import START_PROFILE
from ems.core.forecast import PV_EFFICIENCY, SPIKE_SHARE, with_spikes
from ems.core.model import Action, Battery, Slot, Tariff
from ems.core.optimizer import plan_actions
from ems.core.simulation import residual_per_kwh, step

DEFAULT_VARIANTS = [
    "actual",
    "rec0.95",
    "ema0.15x0.95",
    "med7x1",
    "lvl6x0.95",
    "rec0.85",
    "perfect",
    "oracle",
]
EMA_SHARE = 0.15
LEVEL_RANGE = (0.3, 1.5)
HISTORY_DAYS = 14
_PATTERN = re.compile(r"^(none|actual|oracle|perfect|rec|ema|med|lvlmed|lvl|away)([0-9.]*)(?:x([0-9.]+))?$")


@dataclass(frozen=True)
class Variant:
    kind: str
    arg: float | None = None
    factor: float = 1.0


def parse(name: str) -> Variant:
    """'ema0.15x0.95' → Variant('ema', 0.15, 0.95)."""
    m = _PATTERN.match(name)
    if not m:
        raise ValueError(f"unknown variant {name!r}")
    kind, arg, factor = m.groups()
    if kind in ("none", "actual", "oracle", "perfect"):
        if arg or factor:
            raise ValueError(f"{kind} takes no arguments")
        return Variant(kind)
    if not arg:
        raise ValueError(f"{name!r}: {kind} needs a number")
    return Variant(kind, float(arg), float(factor) if factor else 1.0)


@dataclass
class Learner:
    """Causal per-hour statistics of the measured load (kW), fed quarter hour by quarter hour."""

    share: float = EMA_SHARE
    ema: list[float] = field(default_factory=lambda: [w / 1000 for w in START_PROFILE])
    history: list[list[float]] = field(default_factory=lambda: [[] for _ in range(24)])
    recent: list[tuple[float, float]] = field(default_factory=list)
    """(measured, expected before learning) of the last 24 finished hours."""
    _hour: datetime | None = None
    _values: list[float] = field(default_factory=list)

    def feed(self, start: datetime, load_kw: float) -> None:
        hour = start.replace(minute=0, second=0, microsecond=0)
        if self._hour is not None and hour != self._hour:
            self._close()
        self._hour = hour
        self._values.append(load_kw)

    def _close(self) -> None:
        if not self._values or self._hour is None:
            return
        w = sum(self._values) / len(self._values)
        h = self._hour.hour
        self.recent = [*self.recent, (w, self.ema[h])][-24:]
        self.ema[h] = self.ema[h] * (1 - self.share) + w * self.share
        self.history[h] = [*self.history[h], w][-HISTORY_DAYS:]
        self._values = []

    def level(self, hours: int) -> float:
        """Measured / expected over the last `hours` finished hours, clipped to LEVEL_RANGE."""
        last = self.recent[-hours:]
        if len(last) < hours:
            return 1.0
        expected = sum(e for _, e in last)
        if expected <= 0:
            return 1.0
        return min(max(sum(w for w, _ in last) / expected, LEVEL_RANGE[0]), LEVEL_RANGE[1])

    def median(self, hour: int, days: int) -> float:
        values = self.history[hour][-days:]
        return statistics.median(values) if values else self.ema[hour]


@dataclass(frozen=True)
class Result:
    name: str
    wear_ct: float
    cash_ct: dict[str, float]
    """Cost per day without wear."""
    discharged_kwh: dict[str, float]
    e_end: float
    residual_ct: dict[float, float]
    """Value of the content at the end, per evaluation wear."""
    actions: dict[str, str]
    """Actions per day (n, h, l per quarter hour)."""


def _load_kw(
    v: Variant, learner: Learner, x: Measurement, rec_load: float | None, now: datetime, away: Sequence
) -> float:
    h = x.start.hour
    if v.kind == "perfect":
        return x.load_kw
    if v.kind == "rec":
        return (rec_load if rec_load is not None else learner.ema[h]) * (v.arg or 1.0)
    if v.kind == "med":
        return learner.median(h, int(v.arg or 7)) * v.factor
    if v.kind == "lvl":
        return learner.ema[h] * learner.level(int(v.arg or 24)) * v.factor
    if v.kind == "lvlmed":
        return learner.median(h, 7) * learner.level(int(v.arg or 24)) * v.factor
    if v.kind == "away":
        lead = timedelta(hours=v.arg or 0)
        for begin, end, watts in away:
            if begin - lead <= now < end and begin <= x.start < end:
                return watts / 1000
        return learner.ema[h] * v.factor
    return learner.ema[h] * v.factor  # ema


def run_variant(
    measurements: list[Measurement],
    recordings: list[Recording],
    name: str,
    wear_ct: float,
    eval_wear: Sequence[float],
    away: Sequence[tuple[datetime, datetime, float]] = (),
) -> Result:
    v = parse(name)
    battery, tariff = Battery(wear_ct=wear_ct), Tariff()
    learner = Learner(v.arg if v.kind == "ema" and v.arg else EMA_SHARE)
    e = measurements[0].soc_percent / 100 * battery.capacity_kwh
    running, since = None, 0
    cash: dict[str, float] = {}
    discharged: dict[str, float] = {}
    actions: dict[str, str] = {}
    for i, m in enumerate(measurements):
        if v.kind == "none":
            action = Action.NORMAL
        elif v.kind == "actual":
            action = m.ems_action or Action.NORMAL
        else:
            end = horizon_end(m.start, measurements[-1].start)
            horizon = [x for x in measurements[i:] if x.start < end]
            rec = latest_recording(recordings, m.start)
            slots: list[Slot] = []
            for x in horizon:
                real = x.as_slot()
                if v.kind == "oracle":
                    slots.append(real)
                    continue
                t = x.start.astimezone(UTC)
                if rec is not None:
                    if t not in rec.pv_dc_kw:
                        break
                    pv, rec_load = rec.pv_dc_kw[t] * PV_EFFICIENCY, rec.load_kw[t]
                else:
                    pv, rec_load = real.pv_kw, None
                load_kw = _load_kw(v, learner, x, rec_load, m.start, away)
                slots.append(replace(real, pv_kw=pv, load_kw=load_kw))
            if v.kind not in ("perfect", "oracle"):
                slots = with_spikes(slots, SPIKE_SHARE)
            action = plan_actions(slots, e, battery, tariff, running=running, since=since)[0]
        s = step(e, m.as_slot(), action, battery, tariff)
        learner.feed(m.start, m.load_kw)
        day = m.start.date().isoformat()
        cash[day] = cash.get(day, 0.0) + s.cost_ct - s.discharged_kwh * wear_ct
        discharged[day] = discharged.get(day, 0.0) + s.discharged_kwh
        actions[day] = actions.get(day, "") + s.action.value
        e = s.e_after
        if action is Action.NORMAL:
            running, since = None, 0
        elif action is running:
            since += 1
        else:
            running, since = action, 1
    last_day = [x.as_slot() for x in measurements if x.start.date() == measurements[-1].start.date()]
    residual = {
        w: max(e - battery.e_min, 0.0) * residual_per_kwh(last_day, Battery(wear_ct=w), tariff)
        for w in eval_wear
    }
    return Result(name, wear_ct, cash, discharged, e, residual, actions)


def saved_eur(run: Result, baseline: Result, days: Sequence[str], wear_ct: float) -> float:
    """Saved against the baseline over `days`, every kWh taken from the battery valued with `wear_ct`."""
    total = sum(
        baseline.cash_ct[d]
        + baseline.discharged_kwh[d] * wear_ct
        - run.cash_ct[d]
        - run.discharged_kwh[d] * wear_ct
        for d in days
    )
    return (total + run.residual_ct[wear_ct] - baseline.residual_ct[wear_ct]) / 100


def report(results: list[Result], baseline: Result, days: Sequence[str], eval_wear: Sequence[float]) -> str:
    lines = [
        f"{len(days)} days, {days[0]} – {days[-1]}; saved (€) valued with wear "
        + ", ".join(f"{w:g}" for w in eval_wear)
        + " ct/kWh",
        f"{'variant':16} {'wear':>5} "
        + " ".join(f"{f'@{w:g}':>8}" for w in eval_wear)
        + f" {'extra kWh':>10} {'charge h':>9} {'hold h':>7}",
    ]
    rows = []
    for r in results:
        extra = sum(r.discharged_kwh[d] - baseline.discharged_kwh[d] for d in days)
        acts = "".join(r.actions[d] for d in days)
        values = [saved_eur(r, baseline, days, w) for w in eval_wear]
        rows.append((values, r, extra, acts))
    rows.sort(key=lambda row: -row[0][-1])  # by the last evaluation wear
    for values, r, extra, acts in rows:
        lines.append(
            f"{r.name:16} {r.wear_ct:5g} "
            + " ".join(f"{v:8.2f}" for v in values)
            + f" {extra:10.0f} {acts.count('l') / 4:9.1f} {acts.count('h') / 4:7.1f}"
        )
    return "\n".join(lines)


def _parse_away(text: str, watts: float) -> tuple[datetime, datetime, float]:
    begin, end = (datetime.fromisoformat(p).astimezone() for p in text.split("/"))
    return begin, end, watts


def _job(args: tuple) -> Result:
    days, name, wear, eval_wear, away = args
    return run_variant(load(days), load_recordings(), name, wear, eval_wear, away)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--variants", nargs="*", default=DEFAULT_VARIANTS)
    ap.add_argument(
        "--wear", nargs="*", type=float, default=[10.0], help="wear the planner plans with (ct/kWh)"
    )
    ap.add_argument(
        "--eval-wear", nargs="*", type=float, default=[10.0], help="wear the runs are valued with"
    )
    ap.add_argument(
        "--since", help="score from this day on (YYYY-MM-DD); earlier days only warm up the profile"
    )
    ap.add_argument("--away", action="append", default=[], help="START/END (ISO) of a time nobody was home")
    ap.add_argument("--away-w", type=float, default=270.0, help="load the plan expects while away (W)")
    ap.add_argument("--jobs", type=int, default=None, help="parallel runs (default: CPU count)")
    args = ap.parse_args()
    for name in args.variants:
        parse(name)  # fail early
    days = [d for d in all_days() if not has_gaps(d)]
    scored = [d for d in days if not args.since or d >= args.since]
    if not scored:
        raise SystemExit("no complete days to score")
    away = [_parse_away(a, args.away_w) for a in args.away]
    jobs = [(days, "none", 10.0, args.eval_wear, away)]
    jobs += [(days, n, w, args.eval_wear, away) for n in args.variants for w in args.wear if n != "none"]
    with ProcessPoolExecutor(max_workers=args.jobs) as pool:
        results = list(pool.map(_job, jobs))
    print(report(results[1:], results[0], scored, args.eval_wear))


if __name__ == "__main__":
    main()
