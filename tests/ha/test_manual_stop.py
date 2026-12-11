"""Stopping the discharge by hand for a set time (ems.entladung_stoppen) in a test Home Assistant."""

from __future__ import annotations

from dataclasses import replace
from datetime import timedelta

import pytest
import voluptuous as vol
from homeassistant.core import ServiceCall
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import async_fire_time_changed
from test_executor import block_now, with_plan

from conftest import DISCHARGE, FORCED, MODE, POWER
from custom_components.ems import control as c
from custom_components.ems import switching as sw
from custom_components.ems.adapter import PlanBlock

HOLD_NO_PV = [(FORCED, c.FORCED_STOP), (MODE, c.FORCED_MODE), (DISCHARGE, 5900)]
BACK_TO_NORMAL = [(FORCED, c.FORCED_STOP), (MODE, c.SELF_CONSUMPTION), (DISCHARGE, 5900)]


def night(hass) -> None:
    hass.states.async_set("sensor.total_dc_power", "0", {"unit_of_measurement": "W"})
    hass.states.async_set("sensor.load_power", "2000", {"unit_of_measurement": "W"})  # washing machine


def pushes(hass, ex) -> list[dict]:
    sent: list[dict] = []

    async def notify(call: ServiceCall) -> None:
        sent.append(dict(call.data))

    hass.services.async_register("notify", "phone_test", notify)
    ex.conf["benachrichtigung"] = "notify.phone_test"
    return sent


async def test_stop_holds_for_the_duration_then_the_plan_runs_again(
    hass, ems, inverter, monkeypatch, freezer
):
    night(hass)
    sent = pushes(hass, ems)
    with_plan(ems, monkeypatch, [])
    ems.state["mode"] = c.AUTOMATIC
    await hass.services.async_call("ems", "entladung_stoppen", {"dauer": {"hours": 1}}, blocking=True)
    await hass.async_block_till_done()
    assert inverter["calls"] == HOLD_NO_PV
    assert ems.target == c.HOLD
    stopped = hass.states.get("binary_sensor.ems_entladestopp")
    assert stopped.state == "on" and stopped.attributes["dauer_min"] == 60
    assert hass.states.get("sensor.ems_akku_soll").attributes["von_hand"] is True
    texts = [(e["art"], e["text"]) for e in ems.state["log"]]
    assert texts[-1][0] == "Stopp" and texts[-1][1].startswith("Entladung von Hand gestoppt: bis ")
    assert texts[-1][1].endswith("(1 h)")
    assert texts[0][0] == "Geschaltet" and "(von Hand bis " in texts[0][1]
    assert sent == []  # the user did it: no push about it
    assert ems.state["running_block"]["von_hand"] is True

    # the plan's 15-min replans do not end it
    freezer.tick(timedelta(minutes=30))
    with_plan(ems, monkeypatch, [])
    inverter["calls"].clear()
    ems.evaluate()
    await ems.apply("pruefen")
    await hass.async_block_till_done()
    assert inverter["calls"] == []

    # on time: back to normal operation, booked as a stop by hand
    hass.states.async_set("sensor.total_imported_energy", "500.5")
    freezer.tick(timedelta(minutes=30))
    with_plan(ems, monkeypatch, [])
    async_fire_time_changed(hass, dt_util.utcnow())
    await hass.async_block_till_done()
    assert inverter["calls"] == BACK_TO_NORMAL
    assert hass.states.get("binary_sensor.ems_entladestopp").state == "off"
    assert ems.state["manual_stop"] is None
    item = ems.state["savings"]["items"][0]
    assert item["was"] == "h" and item["von_hand"] is True and item["betrag"] == 0
    arts = [e["art"] for e in ems.state["log"][:3]]
    assert "Stopp" in arts and "Abgerechnet" in arts
    assert any(e["text"] == "Entladestopp abgelaufen, der Plan läuft weiter" for e in ems.state["log"])


async def test_stop_works_in_plan_only_and_gives_the_battery_back(hass, ems, inverter, monkeypatch):
    night(hass)
    with_plan(ems, monkeypatch, [block_now("h")])  # the plan is not run in "Nur planen"
    assert ems.mode == c.PLAN_ONLY
    await hass.services.async_call("ems", "entladung_stoppen", {"dauer": "00:30"}, blocking=True)
    await hass.async_block_till_done()
    assert inverter["calls"] == HOLD_NO_PV
    assert ems.state["set_by_ems"] == c.HOLD_NO_PV

    inverter["calls"].clear()
    await hass.services.async_call("ems", "entladestopp_beenden", blocking=True)
    await hass.async_block_till_done()
    assert inverter["calls"] == BACK_TO_NORMAL
    assert ems.target == c.NORMAL
    texts = [e["text"] for e in ems.state["log"] if e["art"] == "Stopp"]
    assert texts[0] == "Entladestopp vorzeitig beendet, der Plan läuft weiter"
    # ending without a stop changes nothing
    assert await ems.end_stop() is False


async def test_a_planned_grid_charge_runs_during_a_stop(hass, ems, inverter, monkeypatch):
    night(hass)
    with_plan(ems, monkeypatch, [block_now("l", kwh=4.0, spart=0.8)])
    ems.state["mode"] = c.AUTOMATIC
    await ems.stop_discharge(3600)
    await hass.async_block_till_done()
    assert ems.target == c.CHARGE
    assert inverter["calls"][:3] == [(POWER, 5000), (FORCED, c.FORCED_CHARGE), (MODE, c.FORCED_MODE)]

    # the charge block ends, the stop goes on: hold
    with_plan(ems, monkeypatch, [])
    inverter["calls"].clear()
    ems.evaluate()
    await hass.async_block_till_done()
    assert ems.target == c.HOLD
    assert inverter["calls"] == HOLD_NO_PV


async def test_a_stop_ending_into_the_plans_hold_books_both_parts(hass, ems, inverter, monkeypatch, freezer):
    """The hold goes on without a switch when the stop ends where the plan's own hold begins, but the
    booking is split: the part by hand, then the plan's block with its savings."""
    night(hass)
    sent = pushes(hass, ems)
    ems.state["mode"] = c.AUTOMATIC
    with_plan(ems, monkeypatch, [])
    await ems.stop_discharge(1800)
    await hass.async_block_till_done()
    stop = ems.manual_stop
    by_hand = replace(block_now("h", minutes_ago=0, length=30, spart=None), manual=True)
    plans = PlanBlock(
        start_ms=stop.until_ms, end_ms=stop.until_ms + 3600_000, code="h", kwh=0.0, ct=40.0,
        saves_eur=0.5, grid_kwh=1.0, reason="Test",
    )  # fmt: skip
    with_plan(ems, monkeypatch, [by_hand, plans])
    ems.evaluate()
    await hass.async_block_till_done()
    assert ems.state["running_block"]["von_hand"] is True
    inverter["calls"].clear()

    hass.states.async_set("sensor.total_imported_energy", "500.5")
    freezer.tick(timedelta(minutes=30))
    with_plan(ems, monkeypatch, [by_hand, plans])  # the 15-min replan keeps the plan fresh
    async_fire_time_changed(hass, dt_util.utcnow())
    await hass.async_block_till_done()
    assert inverter["calls"] == []  # the same hold runs on
    assert ems.target == c.HOLD and not ems.stop_active()
    item = ems.state["savings"]["items"][0]
    assert item["was"] == "h" and item["von_hand"] is True and item["betrag"] == 0
    running = ems.state["running_block"]
    assert running["action"] == "h" and "von_hand" not in running and running["saves_eur"] == 0.5
    assert hass.states.get("sensor.ems_akku_soll").attributes["von_hand"] is False
    texts = [e["text"] for e in ems.state["log"]]
    assert any(t.startswith("Entladung gesperrt läuft jetzt nach Plan weiter") for t in texts)
    assert sent == []


async def test_stop_never_overrides_a_foreign_setting(hass, ems, inverter, monkeypatch, freezer):
    inverter["init"](mode="VPP")
    freezer.tick(timedelta(minutes=6))
    with_plan(ems, monkeypatch, [])
    await ems.stop_discharge(1800)
    await hass.async_block_till_done()
    assert inverter["calls"] == []
    assert ems.state["log"][0]["art"] == "Manuell"


async def test_stop_survives_a_restart(hass, ems, inverter, monkeypatch, freezer):
    night(hass)
    with_plan(ems, monkeypatch, [])
    ems.state["mode"] = c.AUTOMATIC
    await ems.stop_discharge(2 * 3600)
    await hass.async_block_till_done()
    await ems.store.async_save(ems.state)

    ems.stop()
    ems.hold = sw.HoldVariant()
    ems.target = c.NORMAL
    monkeypatch.setattr(ems.coordinator, "data", None)
    await ems.async_load()  # as after a restart
    inverter["calls"].clear()
    ems.start()
    await hass.async_block_till_done()
    assert ems.stop_active() and ems.target == c.HOLD
    assert inverter["calls"] == []
    # the run goes on as the user's: no booking split by the restart
    assert ems.state["running_block"]["von_hand"] is True and ems.state["savings"]["items"] == []

    # it ends on time after the restart, too
    with_plan(ems, monkeypatch, [])
    freezer.tick(timedelta(hours=2))
    async_fire_time_changed(hass, dt_util.utcnow())
    await hass.async_block_till_done()
    assert inverter["calls"] == BACK_TO_NORMAL
    assert not ems.stop_active()


async def test_stop_from_a_push_action_and_a_new_stop_replaces_the_old(hass, ems, inverter, monkeypatch):
    night(hass)
    with_plan(ems, monkeypatch, [])
    hass.bus.async_fire("mobile_app_notification_action", {"action": "EMS_ENTLADUNG_STOPPEN_90"})
    await hass.async_block_till_done()
    stop = ems.manual_stop
    assert stop and stop.until_ms - stop.since_ms == 90 * 60_000
    await ems.stop_discharge(1800)
    assert ems.manual_stop.until_ms - ems.manual_stop.since_ms == 30 * 60_000
    assert ems.state["log"][0]["text"].startswith("Entladestopp geändert: bis ")
    hass.bus.async_fire("mobile_app_notification_action", {"action": "EMS_ENTLADESTOPP_BEENDEN"})
    await hass.async_block_till_done()
    assert not ems.stop_active()


async def test_service_rejects_durations_outside_one_minute_to_one_day(hass, ems):
    for bad in ({"seconds": 30}, {"hours": 25}):
        with pytest.raises(vol.Invalid):
            await hass.services.async_call("ems", "entladung_stoppen", {"dauer": bad}, blocking=True)


async def test_the_plan_holds_during_the_stop_and_marks_it(hass, freezer, set_states, now, tmp_path):
    """With the example inputs (a real plan): a stop makes the plan hold in its quarter hours, as the
    user's block ("von Hand"), which is neither offered for approval nor run as a plan block."""
    from homeassistant.setup import async_setup_component
    from test_integration import ENTITIES

    hass.config.config_dir = str(tmp_path)
    freezer.move_to(now)
    await hass.config.async_set_time_zone("Europe/Berlin")
    set_states(**{"sensor.battery_level": "45.0"})
    assert await async_setup_component(hass, "ems", {"ems": {**ENTITIES, "aufzeichnung": False}})
    await hass.async_block_till_done()
    (entry,) = hass.config_entries.async_entries("ems")
    ex = entry.runtime_data.executor
    ex.state["mode"] = c.WITH_APPROVAL

    def plan():
        return hass.states.get("sensor.ems_plan_akku").attributes

    assert not any(b["von_hand"] for b in plan()["aktionen"])
    await ex.stop_discharge(2 * 3600)
    await hass.async_block_till_done()
    stop_end = ex.manual_stop.until_ms
    manual = [b for b in plan()["aktionen"] if b["von_hand"]]
    assert manual and manual[0]["was"] == "h" and manual[0]["von"] <= ex.manual_stop.since_ms
    assert manual[-1]["bis"] >= stop_end and manual[-1]["grund"].startswith("Von Hand gestoppt")
    in_stop = [s for s in plan()["slots"] if s[0] < stop_end]
    assert len(in_stop) >= 8 and all(s[5] != "n" for s in in_stop)
    assert not any(b.manual for b in ex.offered())

    await ex.end_stop()
    freezer.tick(timedelta(seconds=11))  # the coordinator's refresh cooldown
    async_fire_time_changed(hass, dt_util.utcnow())
    await hass.async_block_till_done()
    assert not any(b["von_hand"] for b in plan()["aktionen"])
