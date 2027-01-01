"""What is set at the inverter, classified once. No imports from the integration: used by the executor
(control.inverter_state), the measurements (measurement.action_from) and the backtest export alike, so
the executor's view and the measured action can never disagree."""

from __future__ import annotations

from enum import Enum

SELF_CONSUMPTION = "Self-consumption mode (default)"
FORCED_MODE = "Forced mode"
VPP_MODE = "VPP"
FORCED_STOP = "Stop (default)"
FORCED_CHARGE = "Forced charge"
FORCED_DISCHARGE = "Forced discharge"
"""Option names of select.ems_mode and select.battery_forced_charge_discharge as the Sungrow YAML package
(mkaiser, until 2026) reports them; the EMS's terms."""
OPTION_KEYS = {
    "self_consumption": SELF_CONSUMPTION,
    "forced": FORCED_MODE,
    "vpp": VPP_MODE,
    "stop": FORCED_STOP,
    "charge": FORCED_CHARGE,
    "discharge": FORCED_DISCHARGE,
}
"""The same options as the UI integration "Sungrow Modbus" (from 1.0) reports them: option keys instead of
the YAML package's names. The names above stay the EMS's terms (stored states, log); both are understood
and the executor writes whichever the select offers (option_for)."""


def canonical(option: str | None) -> str | None:
    """An option in the EMS's terms, whichever integration reported it."""
    return OPTION_KEYS.get(option, option) if option is not None else None


def option_for(wanted: str, options: list[str] | None) -> str:
    """The option of a select that means `wanted` (an EMS term): the name itself if the select offers it,
    else its key (Sungrow Modbus 1.x); `wanted` if the select offers neither or lists no options."""
    if not options or wanted in options:
        return wanted
    return next((o for o in options if canonical(o) == wanted), wanted)


HOLD_MAX_W = 100
"""A discharge limit up to this counts as hold."""
NO_VALUE = (None, "unknown", "unavailable")


class InverterSetting(Enum):
    """The setting at the inverter; the value is the measured action code."""

    NORMAL = "n"
    HOLD = "h"
    """Self-consumption with a discharge limit ≤ HOLD_MAX_W: the battery keeps its charge."""
    CHARGE = "l"
    """Forced charge from the grid."""
    OLD_HOLD = "f"
    """Forced mode + Stop: the battery neither charges nor discharges. The hold of the old YAML executor,
    and since 0.10 the EMS's hold while there is no PV (control.HOLD_NO_PV)."""
    FORCED_DISCHARGE = "e"
    VPP = "v"
    """A provider (e.g. Tibber) controls the battery."""
    UNREACHABLE = "x"
    """No value from the inverter (integration down, Modbus timeout); same code as "no data"."""
    OTHER = "a"
    """Any other combination."""


def classify(mode: str | None, forced: str | None, discharge_w: float | None) -> InverterSetting:
    mode, forced = canonical(mode), canonical(forced)
    if mode in NO_VALUE or forced in NO_VALUE:
        return InverterSetting.UNREACHABLE
    if mode == VPP_MODE:
        return InverterSetting.VPP
    if mode == FORCED_MODE:
        return {
            FORCED_CHARGE: InverterSetting.CHARGE,
            FORCED_STOP: InverterSetting.OLD_HOLD,
            FORCED_DISCHARGE: InverterSetting.FORCED_DISCHARGE,
        }.get(forced, InverterSetting.OTHER)
    if mode == SELF_CONSUMPTION and forced == FORCED_STOP:
        if discharge_w is None:
            return InverterSetting.UNREACHABLE
        if discharge_w > HOLD_MAX_W:
            return InverterSetting.NORMAL
        if discharge_w >= 0:
            return InverterSetting.HOLD
    return InverterSetting.OTHER
