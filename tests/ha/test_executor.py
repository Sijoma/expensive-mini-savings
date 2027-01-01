"""The executor in a test Home Assistant: modes, switching the inverter, approvals, booking, takeover.

The inverter is simulated: select.select_option / number.set_value set the entity states the way the
Sungrow Modbus integration reports them back."""

from __future__ import annotations

import json
from datetime import timedelta
from types import SimpleNamespace

import pytest
import voluptuous as vol
from homeassistant.core import ServiceCall
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from test_integration import ENTITIES

from conftest import DISCHARGE, FORCED, MODE, POWER
from custom_components.ems import archive
from custom_components.ems import control as c
from custom_components.ems.adapter import PlanBlock


def block_now(was: str, *, minutes_ago=5, length=60, kwh=0.0, spart=0.5, netz=1.0) -> PlanBlock:
    von = int((dt_util.now() - timedelta(minutes=minutes_ago)).timestamp() * 1000)
    return PlanBlock(
        start_ms=von, end_ms=von + length * 60_000, code=was, kwh=kwh, ct=40.0, saves_eur=spart,
        grid_kwh=netz, reason="Test",
    )  # fmt: skip


def with_plan(ex, monkeypatch, blocks):
    """A current plan with these blocks (the example inputs in the test HA are from an earlier day)."""
    attribute = {"aktionen": [b.as_attribute() for b in blocks], "slots": []}
    plan = SimpleNamespace(
        attribute=attribute,
        blocks=blocks,
        computed=dt_util.now(),
        plan=SimpleNamespace(slots=[], actions=[]),  # the measurement asks what the plan wants now
    )

    async def calculate():
        return plan

    # every replan "calculates" this plan; the test HA has no current prices for a real one
    monkeypatch.setattr(ex.coordinator, "_async_update_data", calculate)
    monkeypatch.setattr(ex.coordinator, "data", plan)
    monkeypatch.setattr(ex.coordinator, "last_update_success", True)


async def test_mode_select_entity(hass, ems):
    """The select entity changes the mode (the simulated inverter replaces select.select_option, so call
    the entity directly)."""
    entity = hass.data["entity_components"]["select"].get_entity("select.ems_modus_akku")
    await entity.async_select_option(c.WITH_APPROVAL)
    await hass.async_block_till_done()
    assert ems.mode == c.WITH_APPROVAL
    assert hass.states.get("select.ems_modus_akku").state == c.WITH_APPROVAL
    assert ems.state["log"][0]["text"] == f"Modus {c.PLAN_ONLY} → {c.WITH_APPROVAL}"


async def test_entities_of_the_executor(hass, ems):
    assert hass.states.get("select.ems_modus_akku").state == c.PLAN_ONLY
    assert hass.states.get("sensor.ems_akku_soll").state == c.NORMAL
    assert hass.states.get("sensor.ems_akku_soll").attributes["ist"] == c.NORMAL
    assert hass.states.get("binary_sensor.ems_akku_freigabe_offen").state == "off"
    assert float(hass.states.get("sensor.ems_ersparnis").state) == 0
    assert hass.states.get("number.ems_akku_verschleiss").state == "10.0"
    assert hass.states.get("number.ems_netzladeleistung").state == "5.0"
    assert len(hass.states.get("sensor.ems_lastprofil").attributes["profil"]) == 24
    assert hass.states.get("button.ems_akku_freigeben") is not None
    assert hass.states.get("sensor.ems_plan_akku") is not None


async def test_only_planning_never_switches(hass, ems, inverter, monkeypatch):
    with_plan(ems, monkeypatch, [block_now("h")])
    ems.evaluate()
    await ems.apply("pruefen")
    assert inverter["calls"] == []
    assert hass.states.get("sensor.ems_akku_soll").state == c.NORMAL


async def test_automatic_hold_switches_in_order_and_books(hass, ems, inverter, monkeypatch):
    with_plan(ems, monkeypatch, [block_now("h", spart=0.6, netz=2.0)])
    await ems.set_mode(c.AUTOMATIC)
    await hass.async_block_till_done()
    assert inverter["calls"] == [(DISCHARGE, 10), (FORCED, c.FORCED_STOP), (MODE, c.SELF_CONSUMPTION)]
    assert ems.state["set_by_ems"] == c.HOLD
    assert ems.state["running_block"]["action"] == "h" and ems.state["running_block"]["saves_eur"] == 0.6
    assert ems.state["log"][0]["art"] == "Geschaltet"
    assert hass.states.get("sensor.ems_akku_soll").attributes["ist"] == c.HOLD

    # the block ends: back to normal (discharge limit to the entity maximum), booking of the hold
    hass.states.async_set("sensor.total_imported_energy", "501.0")
    with_plan(ems, monkeypatch, [])
    inverter["calls"].clear()
    ems.evaluate()
    await hass.async_block_till_done()
    assert inverter["calls"] == [(FORCED, c.FORCED_STOP), (MODE, c.SELF_CONSUMPTION), (DISCHARGE, 5900)]
    savings = ems.state["savings"]
    assert savings["items"][0]["was"] == "h" and savings["items"][0]["kwh"] == 1.0
    # what the plan expected of the block: 0.6 € × 1 kWh measured / 2 kWh planned. A note, not the savings
    assert savings["items"][0]["betrag"] == 0.3
    assert float(hass.states.get("sensor.ems_ersparnis").state) == 0


async def test_option_keys_of_the_sungrow_modbus_integration(hass, ems, inverter, monkeypatch):
    """Sungrow Modbus 1.x reports option keys instead of names: recognised, and written as keys."""
    inverter["init"](
        mode="self_consumption",
        forced="stop",
        mode_options=["self_consumption", "forced", "external_ems", "vpp"],
        forced_options=["stop", "charge", "discharge"],
    )
    with_plan(ems, monkeypatch, [block_now("l", spart=0.6, netz=2.0)])
    await ems.set_mode(c.AUTOMATIC)
    await hass.async_block_till_done()
    assert inverter["calls"][-2:] == [(FORCED, "charge"), (MODE, "forced")]
    assert ems.state["set_by_ems"] == c.CHARGE
    assert hass.states.get("sensor.ems_akku_soll").attributes["ist"] == c.CHARGE

    with_plan(ems, monkeypatch, [])
    inverter["calls"].clear()
    ems.evaluate()
    await hass.async_block_till_done()
    assert inverter["calls"] == [(FORCED, "stop"), (MODE, "self_consumption"), (DISCHARGE, 5900)]
    assert hass.states.get("sensor.ems_akku_soll").attributes["ist"] == c.NORMAL


async def test_hold_runs_without_pv_and_follows_the_morning_pv(hass, ems, inverter, monkeypatch, freezer):
    """Night: hold with Forced mode + Stop (about 40 W less from the grid). PV surplus comes up: after the
    minimum time the same block continues as hold with discharge limit (PV charges), without a new booking."""
    hass.states.async_set("sensor.total_dc_power", "0", {"unit_of_measurement": "W"})
    hass.states.async_set("sensor.load_power", "400", {"unit_of_measurement": "W"})
    hold = block_now("h", length=120, spart=0.6, netz=2.0)
    with_plan(ems, monkeypatch, [hold])
    await ems.set_mode(c.AUTOMATIC)
    await hass.async_block_till_done()
    assert inverter["calls"] == [(FORCED, c.FORCED_STOP), (MODE, c.FORCED_MODE), (DISCHARGE, 5900)]
    assert ems.state["set_by_ems"] == c.HOLD_NO_PV
    assert hass.states.get("sensor.ems_akku_soll").state == c.HOLD  # the target stays "hold"
    assert hass.states.get("sensor.ems_akku_soll").attributes["ist"] == c.HOLD_NO_PV
    started = ems.state["running_block"]
    assert started["action"] == "h"

    # PV comes up but does not cover the house (grey winter day): still without PV, also after 20 min
    inverter["calls"].clear()
    hass.states.async_set("sensor.total_dc_power", "300", {"unit_of_measurement": "W"})
    for _ in range(4):
        freezer.tick(timedelta(minutes=5))
        ems.evaluate()
    await hass.async_block_till_done()
    assert inverter["calls"] == []

    # PV surplus (1 kW against 400 W): switches at once, the last change was long ago ...
    hass.states.async_set("sensor.total_dc_power", "1.0", {"unit_of_measurement": "kW"})
    freezer.tick(timedelta(minutes=1))
    ems.evaluate()
    await hass.async_block_till_done()
    assert inverter["calls"] == [(DISCHARGE, 10), (FORCED, c.FORCED_STOP), (MODE, c.SELF_CONSUMPTION)]
    assert ems.state["set_by_ems"] == c.HOLD
    assert ems.state["running_block"] == started  # the same block runs on
    assert ems.state["savings"]["items"] == []

    # ... and a cloud right after it changes nothing for 15 min
    with_plan(ems, monkeypatch, [hold])  # a fresh plan (older than 30 min means normal operation)
    inverter["calls"].clear()
    hass.states.async_set("sensor.total_dc_power", "0.2", {"unit_of_measurement": "kW"})
    freezer.tick(timedelta(minutes=14))
    ems.evaluate()
    await hass.async_block_till_done()
    assert inverter["calls"] == []
    assert ems.state["log"][0]["text"] == f"{c.HOLD_NO_PV} → {c.HOLD} (PV-Überschuss)"

    # the block ends: booked once, back to normal
    hass.states.async_set("sensor.total_imported_energy", "501.0")
    with_plan(ems, monkeypatch, [])
    inverter["calls"].clear()
    ems.evaluate()
    await hass.async_block_till_done()
    assert inverter["calls"] == [(FORCED, c.FORCED_STOP), (MODE, c.SELF_CONSUMPTION), (DISCHARGE, 5900)]
    assert [i["was"] for i in ems.state["savings"]["items"]] == ["h"]


async def test_own_hold_without_pv_survives_a_restart(hass, ems, inverter, monkeypatch):
    """After a restart the stored setting "hold without PV" is the target hold again, not foreign."""
    hass.states.async_set("sensor.total_dc_power", "0", {"unit_of_measurement": "W"})
    hass.states.async_set("sensor.load_power", "300", {"unit_of_measurement": "W"})
    with_plan(ems, monkeypatch, [block_now("h", length=120)])
    await ems.set_mode(c.AUTOMATIC)
    await hass.async_block_till_done()
    assert ems.state["set_by_ems"] == c.HOLD_NO_PV
    await ems.store.async_save(ems.state)
    ems.target = c.NORMAL
    await ems.async_load()  # as after a restart
    assert ems.target == c.HOLD
    inverter["calls"].clear()
    await ems.apply("pruefen")
    ems.evaluate()
    await hass.async_block_till_done()
    assert inverter["calls"] == []
    assert not [e for e in ems.state["log"] if e["art"] == "Manuell"]


async def test_grid_charge_sets_power_and_forced_charge(hass, ems, inverter, monkeypatch):
    with_plan(ems, monkeypatch, [block_now("l", kwh=4.0, spart=0.8)])
    await ems.set_number("grid_charge_kw", 3.5)
    await ems.set_mode(c.AUTOMATIC)
    await hass.async_block_till_done()
    assert inverter["calls"][:3] == [(POWER, 3500), (FORCED, c.FORCED_CHARGE), (MODE, c.FORCED_MODE)]
    assert ems.state["set_by_ems"] == c.CHARGE


async def test_full_battery_holds_during_a_charge_block(hass, ems, inverter, monkeypatch):
    with_plan(ems, monkeypatch, [block_now("l", kwh=4.0)])
    hass.states.async_set("sensor.battery_level", "98")
    await ems.set_mode(c.AUTOMATIC)
    await hass.async_block_till_done()
    assert ems.target == c.HOLD
    assert inverter["calls"] == [(DISCHARGE, 10), (FORCED, c.FORCED_STOP), (MODE, c.SELF_CONSUMPTION)]


async def test_unconfirmed_command_is_logged_as_error(hass, ems, inverter, monkeypatch):
    monkeypatch.setattr("custom_components.ems.executor.CONFIRM_S", 0.05)  # instead of 60 s
    with_plan(ems, monkeypatch, [block_now("h")])
    inverter["sim"]["stuck"] = True
    await ems.set_mode(c.AUTOMATIC)
    await hass.async_block_till_done()
    assert ems.state["log"][0]["art"] == "Fehler"
    assert ems.state["set_by_ems"] == c.NORMAL


async def test_foreign_setting_is_not_overridden(hass, ems, inverter, monkeypatch, freezer):
    inverter["init"](mode="VPP")
    freezer.tick(timedelta(minutes=6))
    with_plan(ems, monkeypatch, [block_now("h")])
    await ems.set_mode(c.AUTOMATIC)
    await hass.async_block_till_done()
    assert inverter["calls"] == []
    assert ems.state["log"][0]["art"] == "Manuell"
    await ems.apply("pruefen")
    assert [e["art"] for e in ems.state["log"]].count("Manuell") == 1  # reported once


async def test_back_to_plan_only_takes_back_own_setting(hass, ems, inverter, monkeypatch):
    with_plan(ems, monkeypatch, [block_now("h")])
    await ems.set_mode(c.AUTOMATIC)
    await hass.async_block_till_done()
    inverter["calls"].clear()
    await ems.set_mode(c.PLAN_ONLY)
    await hass.async_block_till_done()
    assert (DISCHARGE, 5900) in inverter["calls"]
    assert ems.inverter() == c.NORMAL


async def test_approval_by_service_and_by_push(hass, ems, inverter, monkeypatch):
    with_plan(ems, monkeypatch, [block_now("h")])
    await ems.set_mode(c.WITH_APPROVAL)
    await hass.async_block_till_done()
    assert hass.states.get("binary_sensor.ems_akku_freigabe_offen").state == "on"
    assert ems.target == c.NORMAL

    await hass.services.async_call("ems", "freigeben", blocking=True)
    await hass.async_block_till_done()
    assert hass.states.get("binary_sensor.ems_akku_freigabe_offen").state == "off"
    assert ems.target == c.HOLD and ems.state["set_by_ems"] == c.HOLD

    await hass.services.async_call("ems", "freigabe_zuruecknehmen", blocking=True)
    await hass.async_block_till_done()
    assert ems.target == c.NORMAL

    # a new request answered with "Ablehnen" from the push notification
    ems.state["approval"] = c.Approval().as_dict()
    ems.evaluate()
    hass.bus.async_fire("mobile_app_notification_action", {"action": "EMS_AKKU_NEIN"})
    await hass.async_block_till_done()
    assert ems.state["log"][0]["art"] == "Abgelehnt"
    assert hass.states.get("binary_sensor.ems_akku_freigabe_offen").state == "off"


async def test_request_is_pushed_after_five_minutes(hass, ems, monkeypatch, freezer):
    sent: list[dict] = []

    async def notify(call: ServiceCall) -> None:
        sent.append(dict(call.data))

    hass.services.async_register("notify", "phone_test", notify)
    ems.conf["benachrichtigung"] = "notify.phone_test"
    freezer.move_to(dt_util.now().replace(hour=19, minute=0))
    with_plan(ems, monkeypatch, [block_now("h", minutes_ago=-120)])
    await ems.set_mode(c.WITH_APPROVAL)
    freezer.tick(timedelta(minutes=6))
    await ems._maybe_request(dt_util.now())
    await hass.async_block_till_done()
    assert len(sent) == 1 and sent[0]["title"] == "🔋 Akku-Plan freigeben?"
    assert [a["action"] for a in sent[0]["data"]["actions"]] == ["EMS_AKKU_JA", "EMS_AKKU_NEIN"]
    await ems._maybe_request(dt_util.now())
    assert len(sent) == 1  # not again for the same pending request


async def test_settings_change_the_plan_inputs(hass, ems):
    # the simulated inverter replaces number.set_value: call the entity directly
    entity = hass.data["entity_components"]["number"].get_entity("number.ems_akku_verschleiss")
    await entity.async_set_native_value(12.5)
    await hass.async_block_till_done()
    assert ems.settings.wear().value == 12.5


async def test_takeover_of_the_yaml_executor(hass, set_states, tmp_path, inverter):
    hass.config.config_dir = str(tmp_path)
    (tmp_path / "ems").mkdir()
    takeover = {
        "mode": c.WITH_APPROVAL,
        "approval": {"until_ms": 1, "codes": ["l"], "kwh": 10.5, "rejected_until_ms": 0},
        "set_by_ems": c.NORMAL,
        "log": [{"zeit": "2026-11-10T20:10:00+01:00", "art": "Abgerechnet", "text": "Korrektur"}],
        "savings": {"value": 1.021, "items": [{"was": "k", "betrag": 1.109}], "since": "2026-11-09"},
        "forecast": {"value": 3.5, "last_day": 1.5, "since": "2026-11-08"},
        "load_profile": {"values": [500] * 24},
        "wear_ct": 10,
        "grid_charge_kw": 5,
    }
    (tmp_path / "ems" / "uebernahme.json").write_text(json.dumps(takeover))
    registry = er.async_get(hass)
    registry.async_get_or_create("sensor", "template", "ems_ersparnis", suggested_object_id="ems_ersparnis")
    registry.async_get_or_create(
        "sensor", "ems", "ems_neu_plan_akku", suggested_object_id="ems_plan_akku_neu"
    )
    set_states(**{"sensor.battery_level": "45.0"})
    conf = {
        k: v
        for k, v in ENTITIES.items()
        if k not in ("verschleiss", "netzladeleistung", "soll", "lastprofil")
    }
    assert await async_setup_component(
        hass, "ems", {"ems": {**conf, "aufzeichnung": False, "messung": False}}
    )
    await hass.async_block_till_done()

    assert hass.states.get("select.ems_modus_akku").state == c.WITH_APPROVAL
    assert float(hass.states.get("sensor.ems_ersparnis").state) == 0  # measured anew by the ledger
    assert registry.async_get("sensor.ems_ersparnis").platform == "ems"  # same ID: statistics continue
    assert registry.async_get("sensor.ems_plan_akku").unique_id == "ems_neu_plan_akku"
    assert hass.states.get("sensor.ems_lastprofil").state == "500"
    log = hass.states.get("sensor.ems_protokoll").attributes["eintraege"]
    assert "übernommen" in log[0]["text"] and log[1]["text"] == "Korrektur"
    assert not (tmp_path / "ems" / "uebernahme.json").exists()
    assert (tmp_path / "ems" / "uebernahme.json.uebernommen").exists()
    log_archive = archive.read(tmp_path / "ems", archive.LOG)
    assert log_archive[0]["text"] == "Korrektur" and "übernommen" in log_archive[1]["text"]
    assert len(log_archive) == 2  # taken-over entries once, no duplicate from the backfill
    assert archive.read(tmp_path / "ems", archive.SAVINGS) == [{"was": "k", "betrag": 1.109}]


async def test_values_fixed_in_yaml_cannot_be_changed(hass, set_states, tmp_path, inverter):
    from homeassistant.exceptions import HomeAssistantError

    hass.config.config_dir = str(tmp_path)
    set_states(**{"sensor.battery_level": "45.0"})
    conf = {
        k: v
        for k, v in ENTITIES.items()
        if k not in ("verschleiss", "netzladeleistung", "soll", "lastprofil")
    }
    yaml = {**conf, "aufzeichnung": False, "messung": False, "verschleiss_ct": 10, "netzladeleistung_kw": 5}
    assert await async_setup_component(hass, "ems", {"ems": yaml})
    await hass.async_block_till_done()
    (entry,) = hass.config_entries.async_entries("ems")
    ex = entry.runtime_data.executor
    state = hass.states.get("number.ems_akku_verschleiss")
    assert state.state == "10.0" and state.attributes["fest_in_yaml"] is True
    with pytest.raises(HomeAssistantError):
        await ex.set_number("wear_ct", 15)
    assert ex.settings.wear().value == 10


async def test_passive_while_the_yaml_executor_is_loaded(hass, ems, inverter, monkeypatch):
    hass.states.async_set("automation.ems_akku_steuern", "on")
    with_plan(ems, monkeypatch, [block_now("h")])
    await ems.set_mode(c.AUTOMATIC)
    await hass.async_block_till_done()
    assert inverter["calls"] == []
    assert ems.state["log"][0]["art"] == "Hinweis" and "YAML-Steuerung" in ems.state["log"][0]["text"]


async def test_leftover_registry_entry_of_the_yaml_executor_is_ignored(hass, ems, inverter, monkeypatch):
    hass.states.async_set("automation.ems_akku_steuern", "unavailable", {"restored": True})
    with_plan(ems, monkeypatch, [block_now("h")])
    await ems.set_mode(c.AUTOMATIC)
    await hass.async_block_till_done()
    assert ems.state["set_by_ems"] == c.HOLD


async def test_no_switching_before_the_first_plan(hass, ems, inverter, monkeypatch):
    """During a restart a running hold stays until the first plan is there."""
    inverter["init"](discharge=10)  # hold is set
    ems.state["set_by_ems"] = c.HOLD
    ems.target = c.HOLD
    monkeypatch.setattr(ems.coordinator, "data", None)
    ems.state["mode"] = c.AUTOMATIC
    ems.evaluate()
    await ems.apply("start")
    await hass.async_block_till_done()
    assert ems.target == c.HOLD and inverter["calls"] == []


async def test_restart_during_a_hold_without_pv_does_not_switch_back_and_forth(
    hass, ems, inverter, monkeypatch
):
    """Seen 25.11. and 30.11.2026: after a restart at night the hold without PV was switched to the hold
    with PV and two seconds later back. The hold variant is not stored; it starts from what the EMS set."""
    from custom_components.ems import switching as sw

    hass.states.async_set("sensor.total_dc_power", "0", {"unit_of_measurement": "W"})
    hass.states.async_set("sensor.load_power", "300", {"unit_of_measurement": "W"})
    inverter["init"](mode=c.FORCED_MODE, forced=c.FORCED_STOP)
    ems.state.update(mode=c.AUTOMATIC, set_by_ems=c.HOLD_NO_PV)
    await ems.store.async_save(ems.state)
    ems.hold = sw.HoldVariant()  # as after a restart
    monkeypatch.setattr(ems.coordinator, "data", None)
    await ems.async_load()
    ems.evaluate()
    await ems.apply("start")
    await hass.async_block_till_done()
    assert inverter["calls"] == []

    with_plan(ems, monkeypatch, [block_now("h", length=120)])  # the first plan arrives
    ems.evaluate()
    await ems.apply("pruefen")
    await hass.async_block_till_done()
    assert inverter["calls"] == []
    assert ems.state["set_by_ems"] == c.HOLD_NO_PV


async def test_forecast_is_noted_once_per_day_and_can_be_reset(hass, ems, monkeypatch):
    monkeypatch.setattr(ems.coordinator, "data", SimpleNamespace(promise=None))
    ems._forecast(dt_util.now())  # the plan does not cover tomorrow yet
    monkeypatch.setattr(ems.coordinator, "data", SimpleNamespace(promise={"tag": "2026-11-17", "eur": 1.5}))
    ems._forecast(dt_util.now())
    ems._forecast(dt_util.now())  # the hourly retry: tomorrow is already noted
    monkeypatch.setattr(ems.coordinator, "data", SimpleNamespace(promise={"tag": "2026-11-18", "eur": -0.2}))
    ems._forecast(dt_util.now())
    await hass.async_block_till_done()
    state = hass.states.get("sensor.ems_prognose_ersparnis")
    assert float(state.state) == 1.3
    assert [(d["tag"], d["wert"]) for d in state.attributes["tage"]] == [
        ("2026-11-17", 1.5),
        ("2026-11-18", -0.2),
    ]
    await hass.services.async_call("ems", "prognose_zuruecksetzen", blocking=True)
    await hass.async_block_till_done()
    state = hass.states.get("sensor.ems_prognose_ersparnis")
    assert float(state.state) == 0 and state.attributes["tage"] == []
    assert state.attributes["last_reset"] is not None
    assert ems.state["log"][0]["text"].startswith("Prognose zurückgesetzt (vorher 1,30 €)")


async def test_away_switch_plans_with_the_recent_load_and_pauses_learning(hass, ems, monkeypatch):
    switch = hass.states.get("switch.ems_abwesend")
    assert switch.state == "off" and switch.attributes["seit"] is None
    now = dt_util.now()
    ems.state["load_profile"] = {
        "values": [900.0] * 24, "meter": 2000.0, "at": (now - timedelta(hours=1)).isoformat(),
    }  # fmt: skip
    ems.state["recent_load"] = [[(now - timedelta(hours=h)).isoformat(), 200] for h in (3, 2)]
    refreshed: list[bool] = []

    async def refresh():
        refreshed.append(True)

    monkeypatch.setattr(ems.coordinator, "async_request_refresh", refresh)
    await hass.services.async_call("switch", "turn_on", {"entity_id": "switch.ems_abwesend"}, blocking=True)
    await hass.async_block_till_done()
    switch = hass.states.get("switch.ems_abwesend")
    assert switch.state == "on" and switch.attributes["rechnet_mit_w"] == 200
    assert ems.away and refreshed
    assert ems.state["log"][0]["text"].startswith("Abwesend an: der Plan rechnet mit 200 W")
    assert ems.settings.planned_profile(now) == [200.0] * 24

    # one hour later the house used 0.3 kWh: remembered for the plan, not learned into the profile
    hass.states.async_set("sensor.total_consumed_energy", "2000.3")
    ems._learn(now)
    await hass.async_block_till_done()
    assert ems.state["load_profile"]["values"] == [900.0] * 24
    assert ems.state["recent_load"][-1][1] == 300
    assert hass.states.get("switch.ems_abwesend").attributes["rechnet_mit_w"] == 233

    await hass.services.async_call("switch", "turn_off", {"entity_id": "switch.ems_abwesend"}, blocking=True)
    await hass.async_block_till_done()
    assert hass.states.get("switch.ems_abwesend").state == "off" and not ems.away
    assert ems.state["log"][0]["text"].startswith("Abwesend aus")
    assert ems.settings.planned_profile(now) == [900.0] * 24


async def test_learning_goes_on_when_at_home(hass, ems):
    now = dt_util.now()
    ems.state["load_profile"] = {
        "values": [900.0] * 24, "meter": 2000.0, "at": (now - timedelta(hours=1)).isoformat(),
    }  # fmt: skip
    hass.states.async_set("sensor.total_consumed_energy", "2000.3")
    ems._learn(now)
    before = (now - timedelta(hours=1)).hour
    assert ems.state["load_profile"]["values"][before] < 900
    assert ems.state["recent_load"][-1][1] == 300


async def test_load_profile_can_be_set_by_service(hass, ems, monkeypatch):
    async def refresh():
        return None

    monkeypatch.setattr(ems.coordinator, "async_request_refresh", refresh)
    profile = [500 + h for h in range(24)]
    await hass.services.async_call("ems", "lastprofil_setzen", {"profil": profile}, blocking=True)
    await hass.async_block_till_done()
    assert ems.settings.load_profile() == [float(v) for v in profile]
    assert ems.state["log"][0]["text"].startswith("Lastprofil von Hand gesetzt: im Mittel 512 W")

    with pytest.raises(vol.Invalid):
        await hass.services.async_call("ems", "lastprofil_setzen", {"profil": [500] * 23}, blocking=True)
    with pytest.raises(HomeAssistantError):
        await hass.services.async_call("ems", "lastprofil_setzen", {"profil": [-5] * 24}, blocking=True)
    assert ems.settings.load_profile() == [float(v) for v in profile]


def quarter(start: str, action: str, soc: float, **values) -> dict:
    """A measured night quarter hour (0.4 kW load, 30 ct) as the recorder hands it to the executor."""
    return {
        "start": start, "preis_ct": 30.0, "pv_kw": 0.0, "last_kw": 0.4, "bezug_brutto_kwh": 0.1,
        "ueberschuss_brutto_kwh": 0.0, "akku_entladen_kwh": 0.0, "akku_geladen_kwh": 0.0,
        "netz_bezug_kwh": 0.1, "netz_einspeisung_kwh": 0.0, "soc_prozent": soc, "aktion": action,
        "abgedeckt_s": 900, **values,
    }  # fmt: skip


async def test_savings_are_measured_against_the_battery_without_control(hass, ems, monkeypatch):
    """A hold at night: the house pays the grid now (and the inverter's 25 Wh on top), the battery keeps
    what the shadow battery uses up. Money is down, the content is the position; midnight closes the day."""
    ems.quarter_finished([quarter("2026-11-16T23:30:00+01:00", "h", 45.0, netz_bezug_kwh=0.125)])
    ems.quarter_finished([quarter("2026-11-16T23:45:00+01:00", "h", 45.0, netz_bezug_kwh=0.125)])
    await hass.async_block_till_done()
    ledger = ems.state["ledger"]
    # per quarter hour: 0.125 kWh at 30 ct from the grid; the shadow takes 0.1 kWh from its battery
    # (0.1 / 0.975 + 98 W standby = 0.127 kWh at 10 ct wear)
    assert ledger["cash_ct"] == pytest.approx(2 * (1.27 - 3.75), abs=0.02)
    assert ledger["diff_kwh"] == pytest.approx(2 * 0.127, abs=0.005)
    # the planner values the position on its next run
    with_plan(ems, monkeypatch, [])
    ems.coordinator.data.position_ct = 9.0
    ems._plan_updated()
    ems.quarter_finished([quarter("2026-11-17T00:00:00+01:00", "n", 45.0)])
    await hass.async_block_till_done()
    state = hass.states.get("sensor.ems_ersparnis")
    assert state.attributes["tage"] == [{"tag": "2026-11-16", "wert": 0.04}]  # −4.96 ct + 9 ct
    assert state.attributes["im_akku"] == 0.09 and state.attributes["akku_mehr_kwh"] == 0.25
    assert float(state.state) == pytest.approx(state.attributes["kasse"] + 0.09, abs=0.0011)
    assert state.attributes["last_reset"] is not None


async def test_archive_keeps_everything_the_store_trims(hass, ems, monkeypatch, tmp_path):
    for i in range(60):
        ems.log("Hinweis", f"Eintrag {i}")
    ems._book({"action": "h", "start": "2026-11-11T04:30+01:00"}, 2.3, 0.52, dt_util.now())
    monkeypatch.setattr(ems.coordinator, "data", SimpleNamespace(promise={"tag": "2026-11-17", "eur": 0.3}))
    ems._forecast(dt_util.now())
    await hass.services.async_call("ems", "prognose_zuruecksetzen", blocking=True)
    await hass.async_block_till_done()
    folder = tmp_path / "ems"
    texts = [e["text"] for e in archive.read(folder, archive.LOG)]
    assert len(ems.state["log"]) == 50
    assert "Eintrag 0" in texts and "Eintrag 59" in texts  # trimmed in the store, kept in the archive
    assert texts.index("Eintrag 0") < texts.index("Eintrag 59")
    (booked,) = archive.read(folder, archive.SAVINGS)
    assert booked["was"] == "h" and booked["betrag"] == 0.52
    assert [d["value"] for d in archive.read(folder, archive.FORECAST)] == [0.3]  # survives the reset
    month = f"{dt_util.now():%Y-%m}"
    assert (folder / "protokoll" / f"{month}.jsonl").exists()


async def test_archive_is_backfilled_once_from_an_existing_store(
    hass, hass_storage, set_states, tmp_path, inverter
):
    hass.config.config_dir = str(tmp_path)
    log = [
        {"zeit": "2026-11-11T07:15:07+01:00", "art": "Geschaltet", "text": "zwei"},
        {"zeit": "2026-10-31T23:00:00+01:00", "art": "Modus", "text": "eins"},
    ]
    items = [{"start": "2026-11-11T02:46+01:00", "ende": "2026-11-11T04:30+01:00", "was": "l", "betrag": 1.3}]
    days = [{"at": "2026-11-11T14:05+01:00", "value": 0.283}]
    hass_storage["ems.steuerung"] = {
        "version": 1, "minor_version": 1, "key": "ems.steuerung",
        "data": {
            "mode": c.PLAN_ONLY, "log": log,
            "savings": {"value": 1.3, "items": items, "since": "2026-11-09"},
            "forecast": {"value": 0.283, "last_day": 0.283, "since": "2026-11-11", "days": days},
        },
    }  # fmt: skip
    set_states(**{"sensor.battery_level": "45.0"})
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
    ex = entry.runtime_data.executor
    folder = tmp_path / "ems"
    texts = [e["text"] for e in archive.read(folder, archive.LOG)]
    assert texts[:2] == ["eins", "zwei"]
    # a store from before the ledger: the savings start at zero, measured against the shadow battery, and
    # the forecast starts anew with them (the old one promised something else)
    assert len(texts) == 3 and texts[2].startswith("Ersparnis wird neu gemessen") and "1,30 €" in texts[2]
    assert ex.state["ledger"]["cash_ct"] == 0 and ex.state["forecast"]["days"] == []
    assert float(hass.states.get("sensor.ems_ersparnis").state) == 0
    assert hass.states.get("sensor.ems_ersparnis").attributes["aktionen"] == items
    assert (folder / "protokoll" / "2026-10.jsonl").exists()
    assert (folder / "protokoll" / "2026-11.jsonl").exists()
    assert archive.read(folder, archive.SAVINGS) == items
    assert archive.read(folder, archive.FORECAST) == days
    assert ex.state["archive"]["since"]
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert len(archive.read(folder, archive.LOG)) == 3  # no second backfill, no second start of the ledger


def test_switch_memory_is_derived_once_from_the_old_log():
    """Up to 0.7 the log was the switching memory; the explicit fields start from it."""
    from custom_components.ems.executor import _switch_memory_from_log

    log = [
        {"zeit": "2026-11-13T20:00:00+01:00", "art": "Fehler", "text": "Umschalten … nicht bestätigt"},
        {
            "zeit": "2026-11-13T08:00:00+01:00",
            "art": "Manuell",
            "text": "Wechselrichter steht auf „Anders (VPP / Stop (default) / 0 W)“ (nicht vom EMS).",
        },
    ]
    memory = _switch_memory_from_log({"log": log})
    assert memory["switch_failed"] is True
    assert memory["foreign_reported"]["setting"] == "Anders (VPP / Stop (default) / 0 W)"
    assert memory["foreign_reported"]["at"].startswith("2026-11-13T08:00")
    assert _switch_memory_from_log({"log": log[1:]})["switch_failed"] is False
    assert _switch_memory_from_log({}) == {"switch_failed": False, "foreign_reported": None}


async def test_external_grid_charge_power_is_what_the_inverter_gets(
    hass, set_states, tmp_path, inverter, monkeypatch
):
    """Planner and switching use the same grid charge power: an external entity wins over the app value,
    and the own number shows it."""
    from homeassistant.exceptions import HomeAssistantError

    hass.config.config_dir = str(tmp_path)
    await hass.config.async_set_time_zone("Europe/Berlin")
    set_states(**{"sensor.battery_level": "45.0", "input_number.grid_charge_power": "3.0"})
    conf = {k: v for k, v in ENTITIES.items() if k not in ("verschleiss", "soll", "lastprofil")}
    assert await async_setup_component(
        hass, "ems", {"ems": {**conf, "aufzeichnung": False, "messung": False}}
    )
    await hass.async_block_till_done()
    (entry,) = hass.config_entries.async_entries("ems")
    ex = entry.runtime_data.executor
    inverter["install"]()
    state = hass.states.get("number.ems_netzladeleistung")
    assert state.state == "3.0" and state.attributes["extern"] == "input_number.grid_charge_power"
    with pytest.raises(HomeAssistantError):
        await ex.set_number("grid_charge_kw", 4.0)
    with_plan(ex, monkeypatch, [block_now("l", kwh=4.0, spart=0.8)])
    await ex.set_mode(c.AUTOMATIC)
    await hass.async_block_till_done()
    assert inverter["calls"][0] == (POWER, 3000)
