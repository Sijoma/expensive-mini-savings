# expensive-mini-savings

A home battery planner for Home Assistant: it decides every 15 minutes whether the battery should run
normally, **hold** its charge for later, or **charge from the grid**, based on a dynamic electricity tariff
(15-minute prices), a PV forecast and the expected consumption. It also plans a heat pump **PV boost**
with surplus that would otherwise be exported.

The name is honest: on a 10 kWh battery with a dynamic tariff the savings are real but small
(in the author's house about 13 % of the energy cost over the first ten days in the backtest).

> **Status: early, built for one house.** Tested with a Sungrow SH15T hybrid inverter and SBH100
> battery (via the [mkaiser Modbus integration](https://github.com/mkaiser/Sungrow-SHx-Inverter-Modbus-Home-Assistant)),
> Tibber 15-minute prices and the Helios PV forecast. Other setups work if they provide the [inputs](#inputs)
> in the same format.

- **Plans, and switches only if you let it.** Three modes: *Nur planen* (default: nothing is written to your
  devices), *Mit Freigabe* (each planned intervention needs your approval, by push or in the app) and
  *Automatisch*. Switching uses the Sungrow Modbus entities; settings that did not come from the EMS (vendor
  app, VPP, by hand) are never overridden.
- **German names.** Configuration keys (`preise`, `soc`, …), attribute names and the states and reasons
  shown in Home Assistant are German, because the author's automations and dashboard depend on them.
  The setup dialog is translated (English, German).
- **Comes with an app**: an *EMS* page in the sidebar, see [App](#app).
- Issues and pull requests for other inverters, price sources or forecasts are welcome.

## How it works

1. **Slots.** One quarter hour each, from now to the end of the known prices: price, PV forecast
   (85 % mean + 15 % P10, converted DC → AC at 99.5 %), expected consumption (learned hourly profile × 0.95; while [away](#away) the mean of the last
   hours instead) and a
   **spike**: power that flows back and forth within the quarter hour (heat pump starting, cooking,
   clouds, forecast errors).
2. **Simulation** (`core/simulation.py`). Battery physics with gross flows, measured efficiencies
   (PV → battery 98 %, grid → battery 96.1 %, battery → house 97.5 %) and the inverter's standby draw
   (98 W while discharging without PV; 62 W from the grid while the battery is held, or full during grid
   charging, without PV; with PV the same 98 W come out of the PV first, then from the battery or grid, which
   matters with weak winter PV). *Hold* lets PV keep charging; without PV it runs as forced mode + stop.
3. **Optimizer** (`core/optimizer.py`). Dynamic programming over battery content × time: per quarter hour
   the cheapest of *normal*, *hold*, *grid charge*, including wear (ct per kWh taken out), a residual value
   for the energy left at the end, a 30-minute minimum hold and a small fee per switch against toggling.
   Runs in ~10–20 ms on a laptop, ~0.2 s on a Raspberry Pi 4.
4. **Explanation** (`core/explanation.py`). Action blocks with savings (recomputed against the same plan
   without the block), the time the stored energy is used, and the **value of one kWh in the battery**
   (slope of the value function). The battery holds when that value is higher than what the kWh yields now.
5. **Heat pump** (`core/heat_pump.py`). PV boost only with surplus that the battery plan would export.

6. **Executor** (`control.py` rules, `executor.py`). Runs the plan at the inverter depending on the mode, asks
   for approval by push, measures the savings, keeps a log and learns the load profile.
7. **Heat pump PV boost** (`heat_pump_control.py` rules, `heat_pump_executor.py`), optional. Switches SG Ready
   "boosted" on live PV surplus: export > 1.2 kW or battery charging > 2.5 kW for 10 min, 09:00–16:30,
   battery > 80 %; off after 1 min of import or battery discharge, at 17:00 at the latest, 30 min pause.
   Own mode (`Nur planen` / `Automatisch`), never touches a block or a boost it did not set.

## Layout

```
custom_components/ems/        the Home Assistant integration (copy this folder to /config/custom_components/)
  core/                       plain Python, no Home Assistant
    model.py                  Battery, Slot, Tariff, Action, minimum hold
    simulation.py             physics and cost per quarter hour and per plan, energy flows
    optimizer.py              dynamic programming
    explanation.py            blocks, savings, reasons
    forecast.py               DC → AC, spikes
    heat_pump.py              PV boost (plan)
  adapter.py                  HA states → slots, plan → attributes (no HA import, testable)
  integration.py              setup from configuration.yaml, triggers
  coordinator.py              reads inputs, plans in a worker thread, hourly recording of inputs
  recorder.py, measurement.py measurements per quarter hour → savings ledger, /config/ems/messung/
  shadow.py                   savings ledger: measured against the same battery without control
  sensor.py                   plan, value of one kWh, heat pump plan; executor sensors
  control.py, executor.py     executor: rules (no HA) and the part that switches, asks, measures, logs
  select.py, binary_sensor.py, number.py, button.py   mode, approval pending, settings, approve/reject
  panel.py, history.py        the app: sidebar panel, websocket commands, plan against reality
backtest/                     not part of the integration
  export.py                   fetch raw history from HA and aggregate per quarter hour
  fetch.py                    fetch the integration's recordings
  run.py                      backtest: replan every 15 min, execute against measurements
  variants.py                 load forecast variants and wear values compared in the backtest
  ledger.py                   replay the savings ledger from measurements, split by action
examples/inputs.yaml          template sensors for prices and load profile
frontend/                     the app (TypeScript, Lit, ECharts) → custom_components/ems/frontend/
tests/                        pytest + hypothesis; tests/ha runs in a test Home Assistant
  example/                    made-up example inputs (generate.py)
```

## Installation

In Home Assistant: **Settings → Marketplace → Add from link** (HACS: *Custom repositories*, type
*Integration*) with `https://github.com/Sijoma/expensive-mini-savings`, install *Expensive Mini Savings*,
add the configuration below and restart. New releases then show up as an update.

Manually: copy `custom_components/ems` to `/config/custom_components/ems`.

Releases: bump `version` in `custom_components/ems/manifest.json` and push a tag `vX.Y.Z`
(`vX.Y.Z-beta.N` for a pre-release); the release workflow runs the tests and creates the release.

## Setup

Either in the UI: **Settings → Devices & services → Add integration → Expensive Mini Savings**. The dialog
asks for the input entities (only the state of charge is required) and the recording options;
change them later with *Configure*.

Or in `configuration.yaml` (imported into the same entry on every start; YAML then takes precedence and
*Configure* only shows the settings):

```yaml
ems:
  # preise: sensor.electricity_prices     # optional: without it the prices come from the Tibber integration
  pv_prognose: sensor.solar_forecast_power_now
  einspeisung_ct: 7                       # feed-in compensation in ct/kWh
  benachrichtigung: notify.my_phone   # push for approvals and alerts (optional)
  verschleiss_ct: 10                      # optional: fixed wear, not changeable in the app
  netzladeleistung_kw: 5                  # optional: fixed grid charge power
  # the Sungrow entities below have defaults and can be overridden the same way
```

### Inputs

Only `soc` is required; every other input falls back to the value in the last column.
Defaults exist only for the entities the mkaiser Sungrow integration creates.

| Key | What | Format | Default entity | Without it |
|---|---|---|---|---|
| `preise` | prices per quarter hour, today and (from ~13:00) tomorrow; the plan reaches as far as the prices | attribute `preise` = `[[start in ms since epoch, ct/kWh], …]`, gross price incl. all fees | – | prices from the Tibber integration (action `tibber.get_prices`, first home); without Tibber no plan |
| `soc` | battery state of charge | state in %, **usable range** (0 % = the inverter's min SoC) | `sensor.battery_level` | no plan |
| `pv_prognose` | PV forecast | attribute `forecast` = `[{"datetime": ISO time, "watts": W, "p10": W}, …]` per 15 min, DC (as Helios provides it); `p10` optional | – | no PV |
| `lastprofil` | expected house consumption per hour of day | attribute `profil` = 24 values in W, index = local hour | – | 500 W flat |
| `kapazitaet` | usable battery capacity | state in kWh | `sensor.battery_capacity_high_precision` | 10.13 kWh |
| `reserve` | backup reserve, lower bound for the plan | state in % (same scale as `soc`) | `number.battery_reserved_soc_for_backup` | 0 % |
| `verschleiss` | battery wear | state in ct per kWh taken out | – | 10 ct |
| `netzladeleistung` | power when charging from the grid | state in kW (max. 5) | – | 5 kW |
| `soll` | what your automation currently applies, so a running hold is not toggled | state `Eigenverbrauch`, `Entladung gesperrt` or `Laden aus dem Netz` | – | assumes normal |
| `einspeisung_ct` | feed-in compensation | number in ct/kWh | – | 7 |

With the Tibber integration set up, leave `preise` empty: the planner calls `tibber.get_prices` on every
replan (Tibber keeps the prices and only fetches when today's or, from 13:00, tomorrow's are missing).
For other providers, [`examples/inputs.yaml`](examples/inputs.yaml) shows a template sensor for `preise`
(built from Tibber as an example) and one for `lastprofil` (learned from a total energy meter).

Measurements (always taken per quarter hour for the savings; `messung: true` also writes them to
`/config/ems/messung/` for backtests):
`last_leistung` (`sensor.load_power`), `pv_leistung` (`sensor.total_dc_power`), `akku_leistung`
(`sensor.battery_power`, + discharging), `netz_leistung` (`sensor.meter_active_power`, + import), all in W;
`preis_jetzt` (current price in €/kWh; without it the quarter hour's price from `preise`/Tibber); `ems_modus`, `erzwungen`, `entladen_max` (inverter mode,
forced mode, discharge limit; Sungrow defaults).

Heat pump (optional, no defaults; the EMS switches the PV boost only with `wp_verstaerkt`): `wp_verstaerkt`
(SG Ready input for boosted operation, Stiebel ISG: input 1), `wp_sperre` (block input, Stiebel: input 2, only
ever switched off), `wp_sg_ready` (switch enabling SG Ready), `wp_betriebsart` (operating mode select; a boost
starts only while it is `wp_betriebsart_normal`, default `program`). With `wp_verstaerkt` each measured quarter
hour also has `wp_boost_s`, the seconds the boost input was on. `aufzeichnung: true` additionally stores the inputs and the
plan once per hour in `/config/ems/aufzeichnung/`.

The executor keeps only the latest entries in its store (50 log entries, 100 booked actions, 100 forecast
days) and appends every entry permanently to an archive (always on, a few KB per month):
`/config/ems/protokoll/YYYY-MM.jsonl` (log), `/config/ems/abrechnung/YYYY.jsonl` (booked actions),
`/config/ems/prognose/YYYY.jsonl` (daily forecast). On the first start with the archive, the entries already
in the store are written once.

### Entities

| Entity | State | Main attributes |
|---|---|---|
| `sensor.ems_plan_akku` | what the plan wants now (`Eigenverbrauch`, `Entladung gesperrt`, `Laden aus dem Netz`) | `grund` (reason), `aktionen` (blocks with time, kWh, price, savings, reason), `slots` (table per quarter hour, see `adapter.plan_attributes`), `ersparnis_eur`, `ersparnis_24h`, `berechnet`, `rechenzeit_ms` |
| `sensor.ems_wert_akku` | value of one kWh in the battery now, ct | – |
| `sensor.ems_plan_warmepumpe` | `Normal` or `PV-Boost` | `aktionen` (boost periods) |
| `select.ems_modus_akku` | `Nur planen` / `Mit Freigabe` / `Automatisch` | – |
| `select.ems_modus_waermepumpe` | heat pump PV boost: `Nur planen` / `Automatisch` (only with `wp_verstaerkt`) | – |
| `sensor.ems_waermepumpe_soll` | what the boost rules want now (`PV-Boost` / `Normal`) | `ist` (`PV-Boost`, `Normal`, `Gesperrt`, `Nicht erreichbar`), `gesetzt`, `grund`, `modus`, `alte_automation_aktiv` |
| `sensor.ems_akku_soll` | what runs at the battery now (after mode and approval) | `ist` (inverter), `gesetzt` (last set by the EMS), `plan_aktuell`, `von_hand` (the hold comes from a manual stop) |
| `binary_sensor.ems_akku_freigabe_offen` | something waits for approval | `aktionen`, `freigegeben_bis`, `freigegeben`, `freigegeben_kwh` |
| `button.ems_akku_freigeben`, `button.ems_akku_ablehnen` | approve / reject the next 24 h | services `ems.freigeben`, `ems.ablehnen`, `ems.freigabe_zuruecknehmen` |
| `binary_sensor.ems_entladestopp` | discharging stopped by hand (see [Stop discharging](#stop-discharging)) | `seit`, `bis`, `dauer_min` |
| `sensor.ems_ersparnis` | savings measured against the same battery without control, EUR (`total`, can fall) | `kasse` (money saved so far), `im_akku` (value of the `akku_mehr_kwh` the battery holds more than without control), `tage` (finished days), `aktionen` (blocks that ran), `seit` |
| `sensor.ems_prognose_ersparnis` | what the plan expected to save per calendar day, noted the afternoon before | `tage` (per day), `letzter_tag` |
| `sensor.ems_protokoll` | last decision | `eintraege` (newest first) |
| `sensor.ems_lastprofil` | mean consumption, W | `profil` (24 values, learned hourly from the energy meter; set by hand with `ems.lastprofil_setzen`) |
| `switch.ems_abwesend` | nobody at home (see [Away](#away)) | `rechnet_mit_w` (the load the plan uses while away), `seit` |
| `number.ems_akku_verschleiss`, `number.ems_netzladeleistung` | wear (ct/kWh), grid charge power (kW) | `fest_in_yaml` |

**How it switches** (Sungrow Modbus entities): hold = self-consumption with the discharge limit at 10 W (PV
keeps charging), or forced mode + stop while there is no PV surplus (about 40 W less from the grid on the
author's SH15T; PV minus consumption below 50 W, back from 150 W, at least 15 min each, needs `pv_leistung`
and `last_leistung`; decided on the median of the last 5 minutes, so a single reading does not switch it); grid charge = forced mode, forced charge at the grid charge power; normal = self-consumption
with the discharge limit back at its maximum. Every command is checked after 120 s. Blocks are run from 30 min
(hold) / 15 min (grid charge) and 5 ct savings, grid charging stops at 98 %, a plan older than 30 min means
normal operation.

### Stop discharging

`ems.entladung_stoppen` with `dauer` (1 min to 24 h, e.g. `{hours: 1}` or `"00:30"`) holds the battery for that
long, e.g. while the washing machine runs, so its energy is kept for later; `ems.entladestopp_beenden` ends it
early. In the app: Plan → *Entladung stoppen* (30 min, 1 h, 2 h, 3 h or any duration, remaining time, end
now). It works in every mode, also *Nur planen*, and needs no approval; it runs as a hold (with or without PV,
as above). A grid charge of the plan still runs (it does not use the stored energy); settings that did not come
from the EMS are not overridden. A new stop replaces a running one; afterwards the plan applies again. The stop
is stored and survives a restart, is logged (kind `Stopp`) and booked as "von Hand". The plan knows it: it is
recomputed at once without normal operation in the stop's quarter hours (`stop_slots` in the optimizer), so the
chart and the state of charge show the hold; that part is its own block with `von_hand: true` and what the stop
costs or saves against normal operation, never offered for approval or run as a plan block. A push notification can
carry the actions `EMS_ENTLADUNG_STOPPEN_<minutes>` (e.g. `EMS_ENTLADUNG_STOPPEN_60`) and
`EMS_ENTLADESTOPP_BEENDEN`; the EMS handles them without an automation:

```yaml
action: notify.my_phone
data:
  message: Waschmaschine läuft. Akku für später aufheben?
  data:
    actions:
      - action: EMS_ENTLADUNG_STOPPEN_120
        title: 2 h stoppen
```

### Away

The learned profile expects a normal day at home. With nobody there (a weekend away, heating off) it
overestimates the load several times: the plan holds the battery for an evening that never comes, may even
charge from the grid, and the PV is exported. Turn on `switch.ems_abwesend` (app: Einstellungen → Lastprofil →
*Abwesend*) while away: the plan then expects the mean consumption of the last 12 measured hours for every hour
(at least 100 W; without measured hours the profile's lowest hour), and the profile does not learn, so the
empty house does not teach it a week of too little consumption. Turning it off plans with the profile again.
Both are logged (kind `Abwesend`); the state survives a restart. A holiday mode can switch it, e.g.:

```yaml
- triggers:
    - trigger: state
      entity_id: input_boolean.urlaubsmodus
      to: [ "on", "off" ]
  actions:
    - action: "switch.turn_{{ trigger.to_state.state }}"
      target:
        entity_id: switch.ems_abwesend
```

`ems.lastprofil_setzen` with `profil` (24 values in W, index = local hour) replaces the learned profile, e.g.
with the values from before a holiday out of the history of `sensor.ems_lastprofil`.

**How savings are measured** (`shadow.py`). Next to the real battery the integration keeps a shadow battery:
the same battery without control. Every quarter hour it compares what the energy cost with either one, from
the measured load and PV. In quarter hours with a hold or a grid charge the real side is what the meters
say, so forecast errors and everything the model does not know count. Energy the real battery holds more
than the shadow (after a night charge) is valued with the planner's own cost-to-go until it is used. The
plan's expectation for the next calendar day is noted every afternoon in the same terms, so promise and
measurement compare day by day. Finished blocks are listed with what the plan expected of each; those
amounts overlap (a charge and the hold after it share one gain) and are not the savings.

### App

The integration adds an **EMS** page to the Home Assistant sidebar (also in the companion app). Nothing to
install or configure; it updates with the integration.

| Tab | Shows |
|---|---|
| Plan | what the battery does now and why, how long it lasts, approvals, stop discharging, mode; one chart with price (colored by level), the planned actions of battery and heat pump as strips, SoC with and without plan, PV and load; planned actions with savings and reasons |
| Ersparnis | measured savings today / week / month, per day against the plan's promise, the blocks that ran |
| Verlauf | plan against reality per day: planned and executed action, measured SoC, grid import and its cost |
| Protokoll | decisions with who acted; logbook of mode, target, inverter and approvals (inverter changes without an EMS action shortly before are marked as external, e.g. VPP); state of every entity |
| Einstellungen | wear and grid charge power, load profile and away, how the planner calculates, the configuration |

The app is TypeScript with [Lit](https://lit.dev) and [ECharts](https://echarts.apache.org) in `frontend/`,
built into `custom_components/ems/frontend/ems-panel.js` (`npm ci && npm run build`; CI checks that the
shipped file matches the source).

## Tests

```bash
uv sync
uv run pytest                                    # core, adapter, measurement, properties
uv run --group ha pytest tests/ha -o addopts=""  # the integration inside a test Home Assistant
uv run pytest --hypothesis-profile=thorough      # property tests with 2000 examples each
```

The test pyramid:

| Level | What | Where |
|---|---|---|
| physics | single quarter hours with hand-computed numbers | `test_simulation.py` |
| properties | hypothesis: energy balance, SoC bounds, hold never discharges, vector = scalar | `test_simulation.py` |
| scenarios | small days with an obvious right answer (hold or not, charge or not) | `test_optimizer.py` |
| optimality | for ≤ 6 quarter hours compare with brute force over all 3ⁿ plans; never worse than no control | `test_optimizer.py` |
| contract | attribute keys and `slots` format the dashboard and YAML depend on | `test_adapter.py` |
| integration | setup, sensors, replanning on new prices, recording, missing inputs | `tests/ha/` |
| reality, backtest | replay measured days, compare simulated and measured SoC; savings per day | `test_reality.py`, `test_backtest.py` |

The reality and backtest tests and a few real-case tests need measurement data from a house. That data
is private and not in this repository, so those tests are skipped here.

## Calibrating to your own system

`backtest/export.py` aggregates the raw HA history per quarter hour (gross import and surplus, battery
and grid flows, SoC, price, inverter mode). With a few days of data, `tests/test_reality.py` shows how
well the simulation follows the measured SoC, and `backtest/run.py` how much the planner would have saved.
The efficiencies in `core/model.py` were fitted this way; yours will differ.

## Licence

MIT, see [LICENSE](LICENSE).
