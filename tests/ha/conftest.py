"""Tests of the HA integration in a real (test) Home Assistant (pytest-homeassistant-custom-component).

uv run --group ha pytest tests/ha -o addopts=""
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

import pytest

pytest.importorskip("pytest_homeassistant_custom_component")

import custom_components  # package of the HA test package (testing_config/custom_components)

EXAMPLE = Path(__file__).parent.parent / "example"
OURS = str(Path(__file__).resolve().parents[2] / "custom_components")
# HA looks for integrations in custom_components.__path__; the test package ships its own folder
if OURS not in custom_components.__path__:
    custom_components.__path__.append(OURS)

from homeassistant.core import ServiceCall  # noqa: E402
from homeassistant.setup import async_setup_component  # noqa: E402

from custom_components.ems import control as c  # noqa: E402


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    return


@pytest.fixture
def ha_states() -> dict:
    return json.loads((EXAMPLE / "ha_eingaben.json").read_text())["zustaende"]


@pytest.fixture
def set_states(hass, ha_states):
    def apply(**overrides):
        for eid, z in ha_states.items():
            state = overrides.get(eid, z["state"])
            if state is None:
                continue
            hass.states.async_set(eid, state, z["attributes"])

    return apply


@pytest.fixture
def now() -> datetime:
    return datetime.fromisoformat("2026-11-08T22:31:07+01:00")


# ---- the executor with a simulated inverter (test_executor.py, test_manual_stop.py) ----

MODE = "select.ems_mode"
FORCED = "select.battery_forced_charge_discharge"
DISCHARGE = "number.battery_max_discharge_power"
POWER = "number.battery_forced_charge_discharge_power"


@pytest.fixture
def inverter(hass):
    """A simulated Sungrow: records commands, reports new values back (unless `stuck`)."""
    calls: list[tuple[str, object]] = []
    sim = {"stuck": False}

    def init(
        mode=c.SELF_CONSUMPTION, forced=c.FORCED_STOP, discharge=5900, mode_options=None, forced_options=None
    ):
        hass.states.async_set(MODE, mode, {"options": mode_options} if mode_options else None)
        hass.states.async_set(FORCED, forced, {"options": forced_options} if forced_options else None)
        hass.states.async_set(DISCHARGE, str(discharge), {"max": 5900})
        hass.states.async_set(POWER, "5000")

    async def select(call: ServiceCall) -> None:
        calls.append((call.data["entity_id"], call.data["option"]))
        if not sim["stuck"]:
            old = hass.states.get(call.data["entity_id"])
            hass.states.async_set(
                call.data["entity_id"], call.data["option"], old.attributes if old else None
            )

    async def number(call: ServiceCall) -> None:
        calls.append((call.data["entity_id"], call.data["value"]))
        if not sim["stuck"]:
            hass.states.async_set(call.data["entity_id"], str(call.data["value"]), {"max": 5900})

    def install() -> None:
        """Register the simulated services. Must run after the integration is set up: loading the
        select and number components would otherwise replace them with the real ones."""
        hass.services.async_register("select", "select_option", select)
        hass.services.async_register("number", "set_value", number)

    init()
    return {"calls": calls, "init": init, "sim": sim, "install": install}


@pytest.fixture
async def ems(hass, set_states, tmp_path, inverter):
    """The executor of a set-up integration (example inputs, Sungrow defaults)."""
    from test_integration import ENTITIES

    hass.config.config_dir = str(tmp_path)
    await hass.config.async_set_time_zone("Europe/Berlin")
    set_states(**{"sensor.battery_level": "45.0"})
    for eid, value in [
        ("sensor.total_battery_charge", "100.0"),
        ("sensor.total_battery_charge_from_pv", "60.0"),
        ("sensor.total_imported_energy", "500.0"),
        ("sensor.total_consumed_energy", "2000.0"),
    ]:
        hass.states.async_set(eid, value)
    conf = {
        k: v
        for k, v in ENTITIES.items()
        if k not in ("verschleiss", "netzladeleistung", "soll", "lastprofil")
    }
    assert await async_setup_component(
        hass, "ems", {"ems": {**conf, "aufzeichnung": False, "messung": False}}
    )
    await hass.async_block_till_done()
    (entry,) = hass.config_entries.async_entries("ems")
    inverter["install"]()
    return entry.runtime_data.executor
