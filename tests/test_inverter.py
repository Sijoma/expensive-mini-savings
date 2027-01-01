"""One classification of the inverter setting: the executor's view and the measured code always agree."""

from __future__ import annotations

from itertools import product

import pytest

from custom_components.ems import control as c
from custom_components.ems.inverter import InverterSetting, canonical, classify, option_for
from custom_components.ems.measurement import action_from

MODES = [c.SELF_CONSUMPTION, c.FORCED_MODE, "VPP", "External EMS mode", None, "unavailable"]
FORCED = [c.FORCED_STOP, c.FORCED_CHARGE, "Forced discharge", None, "unknown"]
DISCHARGE = [5900.0, 101.0, 100.0, 10.0, 0.0, -5.0, None]

EXECUTOR_TERM = {"n": c.NORMAL, "h": c.HOLD, "f": c.HOLD_NO_PV, "l": c.CHARGE, "x": c.UNREACHABLE}


@pytest.mark.parametrize(("mode", "forced", "discharge"), list(product(MODES, FORCED, DISCHARGE)))
def test_executor_view_and_measured_code_agree(mode, forced, discharge):
    code = action_from(mode, forced, discharge)
    state = c.inverter_state(mode, forced, discharge)
    if code in EXECUTOR_TERM:
        assert state == EXECUTOR_TERM[code]
    else:
        assert state.startswith("Anders (")


@pytest.mark.parametrize(
    ("mode", "forced", "discharge", "setting"),
    [
        (c.SELF_CONSUMPTION, c.FORCED_STOP, 5900.0, InverterSetting.NORMAL),
        (c.SELF_CONSUMPTION, c.FORCED_STOP, 100.0, InverterSetting.HOLD),
        (c.SELF_CONSUMPTION, c.FORCED_STOP, 0.0, InverterSetting.HOLD),
        (c.SELF_CONSUMPTION, c.FORCED_STOP, 0.5, InverterSetting.HOLD),
        (c.SELF_CONSUMPTION, c.FORCED_STOP, None, InverterSetting.UNREACHABLE),
        (c.SELF_CONSUMPTION, c.FORCED_CHARGE, 10.0, InverterSetting.OTHER),
        (c.FORCED_MODE, c.FORCED_CHARGE, 5900.0, InverterSetting.CHARGE),
        (c.FORCED_MODE, c.FORCED_STOP, 5900.0, InverterSetting.OLD_HOLD),
        (c.FORCED_MODE, "Forced discharge", 5900.0, InverterSetting.FORCED_DISCHARGE),
        ("VPP", c.FORCED_STOP, 5900.0, InverterSetting.VPP),
        ("unavailable", c.FORCED_STOP, 5900.0, InverterSetting.UNREACHABLE),
    ],
)
def test_classify(mode, forced, discharge, setting):
    assert classify(mode, forced, discharge) is setting


KEYS = {"self_consumption": c.SELF_CONSUMPTION, "forced": c.FORCED_MODE, "vpp": "VPP"}
FORCED_KEYS = {"stop": c.FORCED_STOP, "charge": c.FORCED_CHARGE, "discharge": "Forced discharge"}


@pytest.mark.parametrize(("mode", "forced", "discharge"), list(product(KEYS, FORCED_KEYS, DISCHARGE)))
def test_option_keys_classify_like_the_names(mode, forced, discharge):
    """Sungrow Modbus 1.x (option keys) and the YAML package (names) mean the same setting."""
    assert classify(mode, forced, discharge) == classify(KEYS[mode], FORCED_KEYS[forced], discharge)
    assert action_from(mode, forced, discharge) == action_from(KEYS[mode], FORCED_KEYS[forced], discharge)


def test_canonical_keeps_unknown_values():
    assert canonical("forced") == c.FORCED_MODE
    assert canonical(c.FORCED_MODE) == c.FORCED_MODE
    assert canonical("external_ems") == "external_ems"
    assert canonical(None) is None


def test_foreign_text_shows_the_ems_terms():
    assert (
        c.inverter_state("external_ems", "discharge", 5900)
        == "Anders (external_ems / Forced discharge / 5900 W)"
    )


@pytest.mark.parametrize(
    ("wanted", "options", "written"),
    [
        (c.FORCED_MODE, ["self_consumption", "forced", "external_ems", "vpp"], "forced"),
        (c.FORCED_STOP, ["stop", "charge", "discharge"], "stop"),
        (c.FORCED_MODE, [c.SELF_CONSUMPTION, c.FORCED_MODE], c.FORCED_MODE),
        (c.FORCED_MODE, None, c.FORCED_MODE),
        (c.FORCED_MODE, [], c.FORCED_MODE),
        (c.FORCED_MODE, ["something else"], c.FORCED_MODE),
    ],
)
def test_option_for_writes_what_the_select_offers(wanted, options, written):
    assert option_for(wanted, options) == written
