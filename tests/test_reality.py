"""Simulation against reality: replay real days (backtest/data) with the real actions.

Checks the battery model (efficiencies, standby, spikes) against measured SoC curves. Quarter hours in
which the inverter did something HA does not show (app schedule, VPP) are skipped: there the simulated
SoC is set to the measured one. Skipped if no private measurement data is present.
"""

from __future__ import annotations

from dataclasses import replace
from itertools import pairwise

import pytest

from backtest.measurement import all_days, load_day
from ems.core.model import DT_H, Action, Battery, Tariff
from ems.core.simulation import step

DAYS = all_days()


RESERVE_UNTIL_11_02 = 0.05
"""Backup reserve of the recorded days: 5 % until 2026-11-02, 0 % afterwards."""


def replay(day: str, battery: Battery) -> tuple[list[float], list[float]]:
    """Returns (simulated SoC, measured SoC) per quarter hour, in %."""
    measurements = load_day(day)
    # days rebuilt from the HA history can start without a SoC: begin at the first known one
    while measurements and measurements[0].soc_percent is None:
        measurements = measurements[1:]
    if day < "2026-11-02" and battery.soc_min == 0:
        battery = replace(battery, soc_min=RESERVE_UNTIL_11_02)
    e = measurements[0].soc_percent / 100 * battery.capacity_kwh
    sim, real = [], []
    for m, following in pairwise(measurements):
        if following.soc_percent is None:
            continue
        if m.foreign:
            e = following.soc_percent / 100 * battery.capacity_kwh
            continue
        a = battery
        if m.ems_action is Action.GRID_CHARGE:  # measured charge power instead of the configured one
            a = replace(battery, grid_charge_kw=m.battery_charged_kwh / battery.efficiency_grid_charge / DT_H)
        slot = m.as_slot(price_ct=0.0 if m.price_ct is None else None)  # the price does not matter here
        e = step(e, slot, m.ems_action, a, Tariff()).e_after
        sim.append(e / battery.capacity_kwh * 100)
        real.append(following.soc_percent)
    return sim, real


KNOWN_DEVIATIONS = {
    "2026-11-02": "grid charge to 100 % at night (03:15-06:00): near full the SoC rises faster than "
    "modelled, mean deviation -2.8 points",
    "2026-11-08": "holds via the discharge limit (before 0.11) with PV about equal to consumption charge "
    "more than modelled, mean deviation -2.2 points",
    "2026-12-10": "since 2026-12-03 the inverter delivers ~0.95 instead of ~0.98 kWh AC per kWh of SoC when "
    "discharging (its own counters, charging unchanged, battery 24-35 °C, no firmware change); unexplained, "
    "watched before refitting efficiency_discharge. Max deviation 6.3 points at 19:15, mean +1.6",
    "2026-12-13": "the same discharge shortfall as 2026-12-10: max 6.4 points (4.1 with efficiency_discharge "
    "0.95)",
    "2026-12-14": "the same discharge shortfall as 2026-12-10: max 7.0 points, mean +2.8 "
    "(4.7 / +1.9 with 0.95)",
    "2026-12-16": "max 6.8 points, not explained by the discharge shortfall (also 6.8 with 0.95)",
    "2026-12-17": "recording with a gap (HA offline), mean -2.4 points",
    "2026-12-31": "the same discharge shortfall as 2026-12-10: max 8.0 points (6.1 with 0.95)",
}
"""2026-11-16 (#57) and the December days drifted because the inverter's ~100 W own draw during the day was
not modelled (simulation.day_draw); fixed."""


@pytest.mark.skipif(not DAYS, reason="keine Messdaten")
@pytest.mark.parametrize(
    "day",
    [
        pytest.param(d, marks=pytest.mark.xfail(reason=KNOWN_DEVIATIONS[d], strict=True))
        if d in KNOWN_DEVIATIONS
        else d
        for d in DAYS
    ],
)
def test_soc_follows_reality(day):
    sim, real = replay(day, Battery())
    deviation = [s - e for s, e in zip(sim, real, strict=True)]
    assert max(map(abs, deviation)) < 6.0, f"max. {max(map(abs, deviation)):.1f} %-Punkte"
    assert abs(sum(deviation) / len(deviation)) < 2.0


@pytest.mark.skipif(not DAYS, reason="keine Messdaten")
def test_measured_model_beats_old_assumption():
    """The measured efficiencies and standby fit better than the old 85 % round trip."""
    from ems.core.model import BATTERY_OLD_PLANNER

    def error(battery):
        total_sum = 0.0
        for day in DAYS:
            sim, real = replay(day, battery)
            total_sum += sum(abs(s - e) for s, e in zip(sim, real, strict=True)) / len(sim)
        return total_sum / len(DAYS)

    assert error(Battery()) < 0.6 * error(BATTERY_OLD_PLANNER)
