import { LitElement, html, nothing } from "lit";
import { property, state } from "lit/decorators.js";
import { focusItem, nextIndex } from "../a11y";
import { define, type ChartOption } from "../chart";
import { num, time, when } from "../format";
import { available, configured, sensor } from "../ha";
import { profileOption } from "../options";
import { plainState } from "../texts";
import { ACTIONS, cardStyles } from "../theme";
import type { AppConfig, HassEntity, HomeAssistant, PlanBlock } from "../types";

interface ModeText {
  name: string;
  text: string;
}

const HP_MODES: ModeText[] = [
  { name: "Nur planen", text: "PV-Boost wird nur geplant und angezeigt, die Wärmepumpe wird nicht geschaltet." },
  { name: "Automatisch", text: "Das EMS schaltet den PV-Boost selbst, ausschließlich mit PV-Überschuss." },
];

const MODES: ModeText[] = [
  { name: "Nur planen", text: "Der Plan wird nur angezeigt, am Akku wird nichts geschaltet." },
  { name: "Mit Freigabe", text: "Vor jedem Eingriff ab 5 ct Ersparnis kommt eine Anfrage; geschaltet wird erst nach deiner Freigabe." },
  { name: "Automatisch", text: "Das EMS schaltet den Akku selbst nach Plan, ohne vorher zu fragen." },
];

/** Wait this long after the last tap before the value is sent (each change makes the planner recompute). */
const SEND_AFTER_MS = 800;

const pct = (v: number): string => `${num(v * 100, v * 100 === Math.round(v * 100) ? 0 : 1)} %`;

export class EmsSettingsView extends LitElement {
  @property({ attribute: false }) hass!: HomeAssistant;
  @property({ attribute: false }) config!: AppConfig;
  /** Values tapped but not yet confirmed by Home Assistant, per entity. */
  @state() private pending: Record<string, number> = {};
  @state() private error?: string;
  @state() private awayError?: string;
  @state() private confirmMode?: { entity: string; option: string };
  @state() private modeFeedback?: { kind: "ok" | "error"; text: string };
  @state() private modeBusy = false;

  private timers: Record<string, number> = {};
  @property({ type: Boolean }) dark = false;
  private profileFor?: unknown;
  private profileDark?: boolean;
  private profileChart?: ChartOption;

  static styles = [cardStyles];

  disconnectedCallback(): void {
    super.disconnectedCallback();
    Object.values(this.timers).forEach((t) => window.clearTimeout(t));
  }

  private change(entity: HassEntity, value: number) {
    const id = entity.entity_id;
    this.pending = { ...this.pending, [id]: value };
    this.error = undefined;
    window.clearTimeout(this.timers[id]);
    this.timers[id] = window.setTimeout(() => this.send(id, value), SEND_AFTER_MS);
  }

  private async send(id: string, value: number) {
    try {
      await this.hass.callService(id.split(".")[0], "set_value", { entity_id: id, value });
    } catch (e) {
      const message = (e as { message?: string }).message ?? String(e);
      this.error = `Der Wert konnte nicht gespeichert werden (${message}). Bitte noch einmal versuchen.`;
    } finally {
      const rest = { ...this.pending };
      delete rest[id];
      this.pending = rest;
    }
  }

  private async setAway(on: boolean) {
    const e = configured(this.hass, this.config, "abwesend");
    if (!e) return;
    this.awayError = undefined;
    try {
      await this.hass.callService("switch", on ? "turn_on" : "turn_off", { entity_id: e.entity_id });
    } catch (err) {
      const message = (err as { message?: string }).message ?? String(err);
      this.awayError = `Konnte nicht umgeschaltet werden (${message}). Bitte noch einmal versuchen.`;
    }
  }

  private away() {
    const e = configured(this.hass, this.config, "abwesend");
    if (!e) return nothing;
    const on = e.state === "on";
    const w = e.attributes.rechnet_mit_w;
    const since = e.attributes.seit ? new Date(e.attributes.seit) : undefined;
    const sinceLabel = since
      ? since.toLocaleString("de-DE", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })
      : undefined;
    return html`<div class="setting">
        <div>
          <b id="set-away">Abwesend</b>
          <div class="muted small">
            ${on
              ? html`An${sinceLabel ? ` seit ${sinceLabel}` : ""}. Der Plan rechnet mit ${w ?? "–"} W (Mittel der letzten
                  Stunden) statt mit dem Lastprofil, und das Lastprofil lernt nicht.`
              : html`Niemand zu Hause oder die Heizung aus? Dann rechnet der Plan mit dem gemessenen Verbrauch der letzten
                  Stunden (gerade ${w ?? "–"} W), und das Lastprofil lernt die leeren Tage nicht mit.`}
          </div>
        </div>
        <button
          class="toggle ${on ? "on" : ""}"
          role="switch"
          aria-checked=${on ? "true" : "false"}
          aria-labelledby="set-away"
          ?disabled=${!available(e)}
          @click=${() => this.setAway(!on)}
        >
          <span class="track" aria-hidden="true"></span>${on ? "An" : "Aus"}
        </button>
      </div>
      ${this.awayError ? html`<div class="warn error">${this.awayError}</div>` : nothing}`;
  }

  private number(key: string, confKey: string, label: string, unit: string, help: string) {
    const e = configured(this.hass, this.config, key);
    if (!e) {
      // no entity (yet): still show a value fixed in configuration.yaml, the planner uses it
      const fixedValue = Number(this.config.einstellungen[confKey]);
      const has = this.config.einstellungen[confKey] != null && Number.isFinite(fixedValue);
      return html`<div class="setting">
        <div>
          <b>${label}</b>
          <div class="muted small">
            ${has ? `${help} · fest in configuration.yaml` : "Nicht gesetzt. Der Planer rechnet mit seinem Standardwert."}
          </div>
        </div>
        ${has ? html`<span class="val">${num(fixedValue, fixedValue % 1 ? 1 : 0)} ${unit}</span>` : nothing}
      </div>`;
    }
    const waiting = e.entity_id in this.pending;
    const v = waiting ? this.pending[e.entity_id] : Number(e.state);
    const step = Number(e.attributes.step ?? 1);
    const min = Number(e.attributes.min ?? 0);
    const max = Number(e.attributes.max ?? 100);
    const fixed = e.attributes.fest_in_yaml === true;
    const editable = !fixed && ["input_number", "number"].includes(e.entity_id.split(".")[0]);
    const digits = step < 1 ? 1 : 0;
    const shown = available(e) || waiting ? `${num(v, digits)} ${unit}` : "–";
    return html`<div class="setting">
      <div>
        <b id="set-${key}">${label}</b>
        <div class="muted small">
          ${help}${waiting ? " · wird übernommen …" : ""}${fixed ? " · fest in configuration.yaml" : ""}
        </div>
      </div>
      <div class="stepper" role="group" aria-labelledby="set-${key}">
        ${editable
          ? html`<button
              class="icon-btn"
              aria-label="${label} verringern"
              ?disabled=${v - step < min - 1e-9}
              @click=${() => this.change(e, Math.max(min, +(v - step).toFixed(3)))}
            >
              <ha-icon icon="mdi:minus"></ha-icon>
            </button>`
          : nothing}
        <span class="val" aria-live="polite">${shown}</span>
        ${editable
          ? html`<button
              class="icon-btn"
              aria-label="${label} erhöhen"
              ?disabled=${v + step > max + 1e-9}
              @click=${() => this.change(e, Math.min(max, +(v + step).toFixed(3)))}
            >
              <ha-icon icon="mdi:plus"></ha-icon>
            </button>`
          : nothing}
      </div>
    </div>`;
  }

  private selectMode(mode: HassEntity, option: string, modes: ModeText[]) {
    if (option === mode.state) return;
    const from = modes.findIndex((m) => m.name === mode.state);
    const to = modes.findIndex((m) => m.name === option);
    if (to > from) {
      // more automation: confirm first
      this.confirmMode = { entity: mode.entity_id, option };
      this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>(".confirm .action")?.focus());
      return;
    }
    this.applyMode(mode, option);
  }

  private async applyMode(mode: HassEntity, option: string) {
    this.confirmMode = undefined;
    this.modeBusy = true;
    const what = mode.entity_id === this.config.entitaeten.wp_modus ? "Wärmepumpe: Modus" : "Modus";
    try {
      await this.hass.callService(mode.entity_id.split(".")[0], "select_option", {
        entity_id: mode.entity_id,
        option,
      });
      this.modeFeedback = { kind: "ok", text: `${what} „${option}“ ist eingestellt.` };
    } catch (err) {
      const message = (err as { message?: string }).message ?? String(err);
      this.modeFeedback = { kind: "error", text: `${what} konnte nicht gewechselt werden (${message}). Bitte noch einmal versuchen.` };
    } finally {
      this.modeBusy = false;
    }
  }

  private onModeKey(ev: KeyboardEvent, mode: HassEntity, options: string[], group: string) {
    const current = Math.max(0, options.indexOf(mode.state));
    const index = nextIndex(ev.key, current, options.length);
    if (index == null) return;
    ev.preventDefault();
    focusItem(this.renderRoot, `.modes[data-group="${group}"] .mode`, index);
  }

  /** One radio group of modes, with the confirmation for more automation right below it. */
  private modeGroup(mode: HassEntity, modes: ModeText[], group: string, label: string, confirmExtra: unknown) {
    const options: string[] = mode.attributes.options ?? modes.map((m) => m.name);
    const confirm = this.confirmMode?.entity === mode.entity_id ? this.confirmMode.option : undefined;
    return html`<div class="modes" data-group=${group} role="radiogroup" aria-label=${label}>
        ${options.map((o) => {
          const m = modes.find((x) => x.name === o);
          const checked = o === mode.state;
          return html`<button
            class="mode"
            role="radio"
            aria-checked=${checked}
            tabindex=${checked ? 0 : -1}
            ?disabled=${this.modeBusy}
            @click=${() => !this.modeBusy && this.selectMode(mode, o, modes)}
            @keydown=${(ev: KeyboardEvent) => this.onModeKey(ev, mode, options, group)}
          >
            <span class="dot" aria-hidden="true"></span>
            <span><b>${o}</b>${m ? html`<br /><span class="desc">${m.text}</span>` : nothing}</span>
          </button>`;
        })}
      </div>
      ${confirm
        ? html`<div class="warn confirm" role="alertdialog" aria-label="Modus wechseln">
            <div>
              <b>„${confirm}“ einschalten?</b>
              <div>${modes.find((m) => m.name === confirm)?.text}</div>
              ${confirmExtra}
              <div class="confirm-actions">
                <button class="action" ?disabled=${this.modeBusy} @click=${() => this.applyMode(mode, confirm)}>
                  Einschalten
                </button>
                <button class="action secondary" @click=${() => (this.confirmMode = undefined)}>Abbrechen</button>
              </div>
            </div>
          </div>`
        : nothing}`;
  }

  private renderControlCard() {
    const mode = configured(this.hass, this.config, "modus");
    const hpMode = configured(this.hass, this.config, "wp_modus");
    if (!mode && !hpMode) return nothing;
    const target = configured(this.hass, this.config, "soll");
    const inverter = configured(this.hass, this.config, "ems_modus");
    const hpTarget = configured(this.hass, this.config, "wp_soll");
    const plan = sensor(this.hass, this.config, "plan");
    const next = ((plan?.attributes.aktionen ?? []) as PlanBlock[]).find((b) => b.bis > Date.now());
    return html`<section class="card" aria-labelledby="control-title">
      <h2 id="control-title"><ha-icon icon="mdi:tune-variant"></ha-icon>Steuerung</h2>
      <div role="status" aria-live="polite">
        ${this.modeFeedback
          ? html`<div class="warn ${this.modeFeedback.kind === "error" ? "error" : "ok"}" style="margin-top:0">
              ${this.modeFeedback.text}
            </div>`
          : nothing}
      </div>
      ${mode
        ? html`<h3 class="group-title">Akku</h3>
            ${this.modeGroup(
              mode,
              MODES,
              "akku",
              "Modus der Akku-Steuerung",
              next
                ? html`<div class="num-tab">
                    Als Nächstes: ${when(next.von)}–${time(next.bis)} ${ACTIONS[next.was].name}.
                  </div>`
                : nothing,
            )}
            ${target || inverter
              ? html`<p class="sync-line">
                  ${target ? html`<span>EMS will: <b>${plainState(target.state)}</b></span>` : nothing}
                  ${inverter ? html`<span>Wechselrichter: <b>${plainState(inverter.state)}</b></span>` : nothing}
                </p>`
              : nothing}`
        : nothing}
      ${hpMode
        ? html`<h3 class="group-title">Wärmepumpe (PV-Boost)</h3>
            ${this.modeGroup(hpMode, HP_MODES, "wp", "Modus der Wärmepumpe", nothing)}
            ${hpTarget
              ? html`<p class="sync-line">
                  <span>EMS will: <b>${hpTarget.state}</b></span>
                  ${hpTarget.attributes.ist ? html`<span>Wärmepumpe: <b>${hpTarget.attributes.ist}</b></span>` : nothing}
                </p>`
              : nothing}`
        : nothing}
    </section>`;
  }

  render() {
    const profile = configured(this.hass, this.config, "lastprofil");
    const values: number[] | undefined = profile?.attributes.profil;
    if (values !== this.profileFor || this.dark !== this.profileDark) {
      this.profileFor = values;
      this.profileDark = this.dark;
      this.profileChart = values?.length === 24 ? profileOption(values, new Date().getHours()) : undefined;
    }
    const p = this.config.planer;
    const feedIn = Number(this.config.einstellungen.einspeisung_ct ?? 7);
    return html`<style>
        .settings-grid {
          display: grid;
          gap: 16px;
          grid-template-columns: repeat(auto-fit, minmax(min(100%, 500px), 1fr));
        }
        .setting {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px 16px;
          padding: 12px 0;
          border-bottom: 1px solid var(--ems-rule);
        }
        .setting {
          flex-wrap: wrap;
        }
        .setting > div:first-child {
          flex: 1 1 14rem;
          min-width: 0;
        }
        .setting:first-of-type {
          border-top: 1px solid var(--ems-rule);
        }
        .setting:last-child {
          border-bottom: none;
          padding-bottom: 0;
        }
        .stepper {
          display: flex;
          align-items: center;
          gap: 6px;
          flex: none;
        }
        .stepper .val,
        .setting > .val {
          min-width: 76px;
          text-align: center;
          font-variant-numeric: tabular-nums;
          font-weight: 800;
          font-size: 1.05rem;
        }
        .toggle {
          font: inherit;
          font-size: 0.9rem;
          font-weight: 700;
          display: inline-flex;
          align-items: center;
          gap: 10px;
          min-height: 44px;
          padding: 0 14px 0 10px;
          border-radius: var(--ems-radius-control, 8px);
          border: 1px solid var(--ems-rule-strong);
          background: var(--ems-surface);
          color: var(--ems-ink);
          cursor: pointer;
          flex: none;
        }
        .toggle .track {
          position: relative;
          width: 34px;
          height: 20px;
          border-radius: 10px;
          background: color-mix(in srgb, var(--ems-ink) 22%, transparent);
          transition: background-color 160ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        .toggle .track::after {
          content: "";
          position: absolute;
          top: 3px;
          left: 3px;
          width: 14px;
          height: 14px;
          border-radius: 50%;
          background: var(--ems-surface);
          transition: transform 160ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        .toggle.on {
          border-color: var(--ems-accent);
          background: color-mix(in srgb, var(--ems-accent) 12%, var(--ems-surface));
        }
        .toggle.on .track {
          background: var(--ems-accent);
        }
        .toggle.on .track::after {
          transform: translateX(14px);
        }
        .toggle:disabled {
          opacity: 0.45;
          cursor: default;
        }
        .modes {
          display: grid;
          gap: 8px;
        }
        .mode {
          font: inherit;
          text-align: left;
          display: grid;
          grid-template-columns: auto 1fr;
          gap: 10px;
          align-items: start;
          padding: 11px 12px;
          min-height: 44px;
          border-radius: var(--ems-radius-control, 8px);
          border: 1px solid var(--ems-rule-strong);
          background: var(--ems-surface);
          color: var(--ems-ink);
          cursor: pointer;
          transition:
            background-color 150ms cubic-bezier(0.16, 1, 0.3, 1),
            border-color 150ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        .mode:hover:not([aria-checked="true"]):not(:disabled) {
          background: var(--ems-surface-subtle);
        }
        .mode:disabled {
          opacity: 0.6;
          cursor: default;
        }
        .mode .dot {
          width: 18px;
          height: 18px;
          margin-top: 2px;
          border-radius: 50%;
          border: 2px solid var(--ems-ink-muted);
          box-sizing: border-box;
          background: var(--ems-surface);
        }
        .mode .desc {
          color: var(--ems-ink-muted);
          font-size: 0.885rem;
        }
        .mode[aria-checked="true"] {
          border-color: var(--ems-accent);
          background: color-mix(in srgb, var(--ems-accent) 10%, var(--ems-surface));
        }
        .mode[aria-checked="true"] .dot {
          border: 5px solid var(--ems-accent);
        }
        .mode[aria-checked="true"] .desc {
          color: var(--ems-ink);
        }
        .sync-line {
          display: flex;
          flex-wrap: wrap;
          gap: 4px 16px;
          margin: 12px 0 0;
          padding-top: 10px;
          border-top: 1px solid var(--ems-rule);
          font-size: 0.86rem;
          color: var(--ems-ink-muted);
        }
        .sync-line b {
          color: var(--ems-ink);
        }
        .group-title {
          margin: 0 0 8px;
          font-size: 0.86rem;
          font-weight: 700;
          color: var(--ems-ink-muted);
        }
        .sync-line + .group-title {
          margin-top: 20px;
        }
        .confirm-actions {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
          margin-top: 10px;
        }
      </style>
      <div class="settings-grid">
        ${this.renderControlCard()}
        <section class="card" aria-labelledby="set-title">
          <h2 id="set-title"><ha-icon icon="mdi:tune"></ha-icon>Werte für den Plan</h2>
          ${this.number("verschleiss", "verschleiss_ct", "Akku-Verschleiß", "ct", "Was es kostet, 1 kWh aus dem Akku zu nehmen")}
          ${this.number(
            "netzladeleistung",
            "netzladeleistung_kw",
            "Netz-Ladeleistung",
            "kW",
            `Wie schnell der Akku aus dem Netz lädt${p ? ` (höchstens ${num(p.netzladen_max_kw, 0)} kW)` : ""}`,
          )}
          ${this.error ? html`<div class="warn error">${this.error}</div>` : nothing}
          <p class="muted small">
            Der Plan rechnet nach jeder Änderung neu. Stehen <code>verschleiss_ct</code> oder
            <code>netzladeleistung_kw</code> unter <code>ems:</code> in configuration.yaml, gelten diese Werte fest und
            lassen sich hier nicht ändern.
          </p>
        </section>
        <section class="card" aria-labelledby="profile-title">
          <h2 id="profile-title"><ha-icon icon="mdi:home-lightning-bolt-outline"></ha-icon>Lastprofil</h2>
          ${this.profileChart
            ? html`<ems-chart
                  .option=${this.profileChart}
                  .height=${180}
                  .dark=${this.dark}
                  .label=${`Erwarteter Hausverbrauch je Stunde, im Mittel ${profile?.state ?? "–"} Watt.`}
                ></ems-chart>
                <p class="muted small">
                  So viel verbraucht das Haus üblicherweise je Stunde${available(profile)
                    ? ` (im Mittel ${profile.state} W)`
                    : ""}. Die aktuelle Stunde ist hervorgehoben.
                </p>`
            : html`<p class="muted">Kein Lastprofil gesetzt. Der Planer rechnet mit 500 W rund um die Uhr.</p>`}
          ${this.away()}
        </section>
        <section class="card" aria-labelledby="calc-title">
          <h2 id="calc-title"><ha-icon icon="mdi:calculator-variant-outline"></ha-icon>So rechnet der Planer</h2>
          ${p
            ? html`<ul class="facts small">
                <li>
                  Verluste: PV → Akku ${pct(1 - p.pv_akku)}, Netz → Akku ${pct(1 - p.netz_akku)}, Akku → Haus
                  ${pct(1 - p.akku_haus)}, dazu ${p.standby_w} W Eigenverbrauch des Wechselrichters: nachts aus dem Akku,
                  tagsüber zuerst aus der PV.
                </li>
                <li>Aus dem Netz laden nur, wenn es nach Verlusten und Verschleiß günstiger ist als später.</li>
                <li>
                  Jede neue Aktion kostet rechnerisch ${num(p.wechsel_ct, 0)} ct (kein Hin und Her), gesperrt wird
                  mindestens ${p.sperren_min} Minuten.
                </li>
                <li>
                  Verbrauch = Lastprofil × ${num(p.last_faktor, 1)}. PV = ${pct(1 - p.pv_p10_anteil)} Prognose +
                  ${pct(p.pv_p10_anteil)} „schlechter Tag“, dazu kurze Spitzen innerhalb der Viertelstunde.
                </li>
                <li>Untergrenze ist die Notstrom-Reserve. Einspeisung bringt ${num(feedIn, 1)} ct je kWh.</li>
              </ul>`
            : html`<p class="muted">Die Rechenwerte sind erst mit einer neueren Version der Integration sichtbar.</p>`}
        </section>
        <section class="card" style="grid-column:1/-1" aria-labelledby="conf-title">
          <h2 id="conf-title"><ha-icon icon="mdi:cog-outline"></ha-icon>Konfiguration</h2>
          ${this.config.yaml
            ? html`<p class="small" style="margin-top:0">
                Die Eingaben stehen in <code>configuration.yaml</code> unter <code>ems:</code>. Zum Ändern dort
                bearbeiten und Home Assistant neu starten.
              </p>`
            : html`<p class="small" style="margin-top:0">
                Ändern unter
                <a href="/config/integrations/integration/ems"
                  >Einstellungen → Geräte & Dienste → Expensive Mini Savings → Konfigurieren</a
                >.
              </p>`}
          <details>
            <summary>Alle Eingaben anzeigen</summary>
            <div class="scroll">
              <table class="small">
                ${Object.entries(this.config.einstellungen).map(
                  ([k, v]) =>
                    html`<tr>
                      <td><code>${k}</code></td>
                      <td>${v === true ? "ja" : v === false ? "nein" : String(v)}</td>
                    </tr>`,
                )}
                ${Object.entries(this.config.entitaeten).map(
                  ([k, v]) =>
                    html`<tr>
                      <td><code>${k}</code></td>
                      <td>${v}</td>
                    </tr>`,
                )}
              </table>
            </div>
          </details>
        </section>
      </div>`;
  }
}
define("ems-settings-view", EmsSettingsView);
