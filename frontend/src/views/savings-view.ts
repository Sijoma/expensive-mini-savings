import { LitElement, html, nothing, type PropertyValues } from "lit";
import { property, state } from "lit/decorators.js";
import { define, type ChartOption } from "../chart";
import { day, eur, num, time, toMs } from "../format";
import { configured, dailyChanges, statisticChange } from "../ha";
import { savingsOption } from "../options";
import { ACTIONS, COLORS, cardStyles, pillColor } from "../theme";
import type { AppConfig, HomeAssistant } from "../types";

const REFRESH_MS = 10 * 60_000;
const DAYS = 30;
const DAY_MS = 86_400_000;

export interface Booked {
  start: string;
  ende: string;
  was: string;
  kwh: number;
  betrag: number;
  /** A manual stop (ems.entladung_stoppen), not a block of the plan. */
  von_hand?: boolean;
}

/** What the plan expected to save on a calendar day, noted the afternoon before. */
export interface Promise24h {
  zeit: string;
  tag?: string | null;
  wert: number;
}

/** A finished day of the savings ledger. */
export interface DayValue {
  tag: string;
  wert: number;
}

export interface PromiseCheck {
  promised: number;
  measured: number;
  days: number;
  from: string;
  to: string;
  /** measured / promised, or null when that share says nothing: a day promised nothing or a loss, or the
   * promises add up to almost zero (a few cents promised and 1 € measured would read 1000 %). */
  ratio: number | null;
}

/** Below this promised sum (EUR) a share in percent is noise. */
const MIN_PROMISED = 0.5;

/** Promised against measured, day by day: only days that are over and have both a promise and a
 * measurement. Both are the same quantity (savings against the battery without control), so they compare. */
export function promiseCheck(promises: Promise24h[], measured: DayValue[]): PromiseCheck | null {
  const byDay = new Map(measured.map((d) => [d.tag, d.wert]));
  const done = promises
    .filter((p): p is Promise24h & { tag: string } => !!p.tag && byDay.has(p.tag))
    .sort((a, b) => a.tag.localeCompare(b.tag));
  if (!done.length) return null;
  const promised = done.reduce((s, p) => s + p.wert, 0);
  const sum = done.reduce((s, p) => s + (byDay.get(p.tag) ?? 0), 0);
  const meaningful = promised >= MIN_PROMISED && done.every((p) => p.wert > 0);
  return {
    promised,
    measured: sum,
    days: done.length,
    from: done[0].tag,
    to: done[done.length - 1].tag,
    ratio: meaningful ? sum / promised : null,
  };
}

/** Days since the start of counting (inclusive), at least 1. */
export function daysSince(since: string | undefined, now: number): number {
  const start = since ? Date.parse(`${since}T00:00:00`) : Number.NaN;
  if (Number.isNaN(start)) return 1;
  return Math.max(1, Math.floor((now - start) / DAY_MS) + 1);
}

export class EmsSavingsView extends LitElement {
  @property({ attribute: false }) hass!: HomeAssistant;
  @property({ attribute: false }) config!: AppConfig;
  @state() private periods: Record<string, number | null> = {};
  @state() private chart?: ChartOption;
  @state() private loaded = false;
  @property({ type: Boolean }) dark = false;
  private chartData?: { days: string[]; measured: (number | null)[]; promised: (number | null)[] };

  private timer?: number;

  static styles = [cardStyles];

  connectedCallback(): void {
    super.connectedCallback();
    this.load();
    this.timer = window.setInterval(() => this.load(), REFRESH_MS);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.timer);
  }

  private async load(): Promise<void> {
    const measured = this.config.entitaeten.ersparnis;
    if (!measured) return;
    const [today, week, month] = await Promise.all([
      statisticChange(this.hass, measured, "day"),
      statisticChange(this.hass, measured, "week"),
      statisticChange(this.hass, measured, "month"),
    ]);
    this.periods = { today, week, month };
    const daily = await dailyChanges(this.hass, [measured], DAYS);
    // promised per day from the forecast's own list (starts again after a reset)
    const forecast = configured(this.hass, this.config, "ersparnis_prognose");
    const promises: Promise24h[] = forecast?.attributes.tage ?? [];
    const byDay = new Map<string, number>();
    for (const p of promises) if (p.tag) byDay.set(p.tag, p.wert);
    const promised = daily.days.map((d) => byDay.get(d) ?? null);
    const any = [...daily.values[measured], ...promised].some((v) => v != null);
    this.chartData = any ? { days: daily.days, measured: daily.values[measured], promised } : undefined;
    this.buildChart();
    this.loaded = true;
  }

  private buildChart(): void {
    const d = this.chartData;
    this.chart = d ? savingsOption(d.days, d.measured, d.promised) : undefined;
  }

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has("dark") && changed.get("dark") !== undefined) this.buildChart();
  }

  render() {
    const savings = configured(this.hass, this.config, "ersparnis");
    if (!this.config.entitaeten.ersparnis) {
      return html`<section class="card">
        <h2><ha-icon icon="mdi:piggy-bank"></ha-icon>Ersparnis</h2>
        <p class="muted">Keine Abrechnung eingerichtet.</p>
      </section>`;
    }
    const now = Date.now();
    const total = savings ? Number(savings.state) : 0;
    const since: string | undefined = savings?.attributes.seit;
    const days = daysSince(since, now);
    const booked: Booked[] = ((savings?.attributes.aktionen ?? []) as Booked[]).filter(
      (b) => Math.abs(b.kwh) >= 0.05 || Math.abs(b.betrag) >= 0.005,
    );
    const forecast = configured(this.hass, this.config, "ersparnis_prognose");
    const check = promiseCheck(forecast?.attributes.tage ?? [], savings?.attributes.tage ?? []);
    const inBattery = Number(savings?.attributes.im_akku) || 0;
    const moreKwh = Number(savings?.attributes.akku_mehr_kwh) || 0;
    const p = this.periods;
    const period = (v: number | null | undefined) => (v == null ? "–" : eur(v));
    return html`<style>
        .day-chart {
          margin-top: 6px;
        }
        .chart-title {
          margin: 0 0 2px;
          font-size: 0.92rem;
          font-weight: 700;
        }
        td.neg {
          color: var(--ems-ink-muted);
        }
        .when {
          white-space: nowrap;
          font-weight: 600;
        }
        .what-cell {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          align-items: center;
        }
        /* Phones: each booking becomes a two-line ledger row (when + amount, then action + quantity) */
        @media (max-width: 600px) {
          .booked thead {
            display: none;
          }
          .booked tr {
            display: grid;
            grid-template-columns: minmax(0, 1fr) auto;
            gap: 6px 12px;
            padding: 10px 0;
            border-bottom: 1px solid var(--ems-rule);
          }
          .booked td {
            padding: 0;
            border: none;
          }
          .booked td.when {
            grid-column: 1;
            grid-row: 1;
          }
          .booked td.amount {
            grid-column: 2;
            grid-row: 1;
            font-weight: 700;
          }
          .booked td.kwh {
            grid-column: 2;
            grid-row: 2;
            color: var(--ems-ink-muted);
          }
        }
      </style>
      <div class="grid">
        <section class="card wide" aria-labelledby="sav-title">
          <div class="sheet-head">
            <h2 id="sav-title"><ha-icon icon="mdi:piggy-bank"></ha-icon>Gespart</h2>
            <span class="muted small num-tab">${days} ${days === 1 ? "Tag" : "Tage"} gezählt</span>
          </div>
          <div class="ledger">
            <div class="ledger-cell highlight" style="--hl:var(--ems-earned)">
              <p class="ledger-label">Seit ${since ? day(since) : "Start"}</p>
              <div class="ledger-big lead earned">${eur(total)}</div>
              <p class="ledger-note">Ø <b>${eur(total / days)}</b> pro Tag</p>
            </div>
            <div class="ledger-cell">
              <p class="ledger-label">Heute</p>
              <div class="ledger-big">${period(p.today)}</div>
            </div>
            <div class="ledger-cell">
              <p class="ledger-label">Diese Woche</p>
              <div class="ledger-big">${period(p.week)}</div>
            </div>
            <div class="ledger-cell">
              <p class="ledger-label">Dieser Monat</p>
              <div class="ledger-big">${period(p.month)}</div>
            </div>
          </div>
          <p class="muted small" style="margin:0;max-width:78ch">
            Gemessen, Viertelstunde für Viertelstunde, gegen denselben Akku ohne Steuerung. Nach Verlusten und
            Verschleiß; kann auch negativ sein.
            ${Math.abs(moreKwh) >= 0.1
              ? html`Davon stecken <b>${eur(inBattery)}</b> noch im Akku: Er hat gerade
                  ${num(Math.abs(moreKwh), 1)} kWh ${moreKwh > 0 ? "mehr" : "weniger"} als ohne Steuerung. Dieser
                  Teil schwankt, bis die Energie verbraucht ist.`
              : nothing}
          </p>
        </section>

        <section class="card wide" aria-labelledby="promise-title">
          <h2 id="promise-title"><ha-icon icon="mdi:scale-balance"></ha-icon>Hält der Plan, was er verspricht?</h2>
          ${check
            ? html`<p class="lead-text">
                  ${check.days === 1
                    ? html`Am ${day(check.from)}`
                    : html`An ${check.days} Tagen (${day(check.from)} bis ${day(check.to)})`}
                  hat der Plan <b>${eur(check.promised)}</b> versprochen,
                  gemessen wurden <b>${eur(check.measured)}</b>${check.ratio != null
                    ? html` (<b>${Math.round(check.ratio * 100)} %</b>)`
                    : html`, also <b>${eur(Math.abs(check.measured - check.promised))}</b>
                        ${check.measured >= check.promised ? "mehr" : "weniger"} als versprochen`}.
                </p>
                <div class="ledger">
                  <div class="ledger-cell">
                    <p class="ledger-label">Versprochen</p>
                    <div class="ledger-big">${eur(check.promised)}</div>
                    <p class="ledger-note">am Nachmittag davor</p>
                  </div>
                  <div class="ledger-cell highlight" style="--hl:var(--ems-earned)">
                    <p class="ledger-label">Gemessen</p>
                    <div class="ledger-big earned">${eur(check.measured)}</div>
                    <p class="ledger-note">gegen den Akku ohne Steuerung</p>
                  </div>
                  ${check.ratio != null
                    ? html`<div class="ledger-cell">
                        <p class="ledger-label">Eingehalten</p>
                        <div class="ledger-big">${Math.round(check.ratio * 100)}<small>%</small></div>
                        <div
                          class="meter"
                          role="img"
                          aria-label="${Math.round(check.ratio * 100)} Prozent des Versprochenen"
                        >
                          <div class="fill" style="width:${Math.min(100, check.ratio * 100)}%"></div>
                        </div>
                      </div>`
                    : html`<div class="ledger-cell">
                        <p class="ledger-label">Unterschied</p>
                        <div class="ledger-big">${eur(check.measured - check.promised)}</div>
                        <p class="ledger-note">
                          Kein Prozentwert: An mindestens einem Tag hat der Plan nichts oder einen Verlust versprochen,
                          oder die Summe ist zu klein, als dass ein Anteil etwas aussagt.
                        </p>
                      </div>`}
                </div>`
            : html`<p class="lead-text">
                Der Vergleich beginnt mit dem ersten Tag, der vorbei ist und für den es beides gibt: die Prognose
                vom Nachmittag davor und die Messung.
              </p>`}
          <div class="day-chart">
            <p class="chart-title" id="day-title">Pro Tag</p>
            ${this.chart
              ? html`<ems-chart
                    .option=${this.chart}
                    .height=${240}
                    .dark=${this.dark}
                    .label=${"Ersparnis pro Tag in Euro: gemessen und vom Plan versprochen."}
                  ></ems-chart>
                  <ul class="legend-groups" aria-label="Legende">
                    <li><i class="sw" style="background:${COLORS.measured}"></i>Gemessen</li>
                    <li>
                      <i class="sw" style="background:${COLORS.forecast}"></i>Vom Plan versprochen (am Nachmittag davor)
                    </li>
                  </ul>`
              : html`<p class="muted" style="margin:4px 0 0">
                  ${this.loaded ? "Noch keine Tageswerte. Sie erscheinen nach dem ersten gemessenen Tag." : "Lädt …"}
                </p>`}
          </div>
          ${check
            ? html`<p class="muted small" style="margin:12px 0 0;max-width:78ch">
                Liegt das über Wochen nahe 100 %, rechnet der Planer realistisch. Deutlich darunter heißt: Er ist zu
                optimistisch (z. B. Verbrauch oder PV anders als erwartet, oder Aktionen wurden abgelehnt).
              </p>`
            : nothing}
        </section>

        <section class="card wide" aria-labelledby="booked-title">
          <h2 id="booked-title"><ha-icon icon="mdi:receipt-text-check"></ha-icon>Ausgeführte Aktionen</h2>
          ${booked.length
            ? html`<div class="scroll">
                <table class="booked">
                  <thead>
                    <tr>
                      <th>Wann</th>
                      <th>Was</th>
                      <th class="num">Menge</th>
                      <th class="num">Laut Plan</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${booked.map((b) => {
                      const a = ACTIONS[b.was] ?? ACTIONS.n;
                      const start = toMs(b.start);
                      const end = toMs(b.ende);
                      return html`<tr>
                        <td class="when">
                          ${start
                            ? new Date(start).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })
                            : ""}
                          ${b.was === "k" ? "" : html`${start ? time(start) : ""}–${end ? time(end) : ""}`}
                        </td>
                        <td>
                          <span class="what-cell">
                            ${b.was === "k"
                              ? html`<span class="origin-tag">Korrektur</span>`
                              : html`<span class="pill" style=${pillColor(b.was)}>${a.name}</span>${b.von_hand
                                    ? html`<span class="origin-tag manual">von Hand</span>`
                                    : nothing}`}
                          </span>
                        </td>
                        <td class="num kwh">${b.was === "k" ? "" : `${num(b.kwh, 1)} kWh`}</td>
                        <td class="num amount ${b.betrag < 0 ? "neg" : ""}">${eur(b.betrag)}</td>
                      </tr>`;
                    })}
                  </tbody>
                </table>
              </div>`
            : html`<p class="muted">Noch keine ausgeführte Aktion.</p>`}
          <details>
            <summary>So wird gerechnet</summary>
            <ul class="facts small">
              <li>
                Neben dem echten Akku läuft ein gedachter mit: derselbe Akku, aber ohne Steuerung. Jede Viertelstunde
                wird verglichen, was der Strom mit dem einen und mit dem anderen gekostet hat.
              </li>
              <li>
                Wenn das EMS sperrt oder aus dem Netz lädt, zählt für den echten Akku, was die Zähler gemessen haben.
                So ist auch drin, was der Plan nicht weiß oder falsch erwartet hat.
              </li>
              <li>
                Hat der echte Akku mehr Energie als der gedachte (etwa nach dem Laden in der Nacht), zählt sie mit
                dem Wert, den der Plan ihr gibt. Sie ist weder Verlust noch Gewinn, bis sie verbraucht ist.
              </li>
              <li>
                „Laut Plan“ in der Liste ist die Erwartung des Plans für die einzelne Aktion, keine Messung. Die
                Beträge überschneiden sich und ergeben zusammen nicht die Ersparnis.
              </li>
              <li>
                Versprochen: was der Plan am Nachmittag für den nächsten Kalendertag erwartet, in derselben Rechnung.
              </li>
            </ul>
          </details>
        </section>
      </div>`;
  }
}
define("ems-savings-view", EmsSavingsView);
