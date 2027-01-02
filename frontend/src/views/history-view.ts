import { LitElement, html, nothing, type PropertyValues } from "lit";
import { property, state } from "lit/decorators.js";
import { define, type ChartOption } from "../chart";
import { eur, num, toMs } from "../format";
import { configured, isoDay } from "../ha";
import { historyOption } from "../options";
import { ACTIONS, COLORS, cardStyles } from "../theme";
import type { AppConfig, HistoryDay, HistoryRow, HomeAssistant } from "../types";

/** Measured codes that count as the planned one (old-style Stop is a hold too). */
const SAME: Record<string, string> = { f: "h" };

export function summary(rows: HistoryRow[]) {
  const withPlan = rows.filter((r) => r.plan_aktion && r.aktion);
  const same = withPlan.filter((r) => (SAME[r.aktion!] ?? r.aktion) === r.plan_aktion).length;
  const importKwh = rows.reduce((s, r) => s + (r.bezug_kwh ?? 0), 0);
  const cost = rows.reduce((s, r) => s + ((r.bezug_kwh ?? 0) * (r.preis_ct ?? 0)) / 100, 0);
  const avg = importKwh > 0 ? (cost * 100) / importKwh : null;
  return { quarters: rows.length, withPlan: withPlan.length, same, importKwh, cost, avg };
}

export class EmsHistoryView extends LitElement {
  @property({ attribute: false }) hass!: HomeAssistant;
  @property({ attribute: false }) config!: AppConfig;
  @state() private day = isoDay(new Date());
  @state() private data?: HistoryDay;
  @state() private error?: string;
  @state() private chart?: ChartOption;
  @property({ type: Boolean }) dark = false;

  static styles = [cardStyles];

  connectedCallback(): void {
    super.connectedCallback();
    this.load();
  }

  private async load(): Promise<void> {
    this.error = undefined;
    try {
      this.data = await this.hass.callWS<HistoryDay>({ type: "ems/history", tag: this.day });
      this.chart = historyOption(this.data.viertelstunden, this.manualStops());
    } catch (e) {
      this.error = (e as { message?: string }).message ?? String(e);
    }
  }

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has("dark") && changed.get("dark") !== undefined && this.data)
      this.chart = historyOption(this.data.viertelstunden, this.manualStops());
  }

  /** Manual stops as [from, to) windows, from the savings ledger (the executor books them with von_hand). */
  private manualStops(): [number, number][] {
    const booked: { start: string; ende: string; von_hand?: boolean }[] =
      configured(this.hass, this.config, "ersparnis")?.attributes.aktionen ?? [];
    return booked
      .filter((b) => b.von_hand)
      .map((b) => [toMs(b.start), toMs(b.ende)] as const)
      .filter((w): w is readonly [number, number] => !!w[0] && !!w[1])
      .map(([a, b]) => [a, b]);
  }

  private move(days: number): void {
    const d = new Date(`${this.day}T12:00:00`);
    d.setDate(d.getDate() + days);
    this.day = isoDay(d);
    this.load();
  }

  render() {
    const rows = this.data?.viertelstunden ?? [];
    const s = summary(rows);
    const today = isoDay(new Date());
    const first = this.data?.tage?.[0];
    const label = new Date(`${this.day}T12:00:00`).toLocaleDateString("de-DE", {
      weekday: "long",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    const manual = this.manualStops();
    const share = s.withPlan ? Math.round((s.same / s.withPlan) * 100) : null;
    return html`<style>
        .day-nav {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .day-nav .day {
          min-width: 15rem;
          text-align: center;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
        }
        @media (max-width: 600px) {
          .day-nav {
            width: 100%;
          }
          .day-nav .day {
            flex: 1;
            min-width: 0;
          }
        }
      </style>
      <section class="card" aria-labelledby="hist-title">
        <div class="sheet-head">
          <h2 id="hist-title"><ha-icon icon="mdi:history"></ha-icon>Plan und Wirklichkeit</h2>
          <div class="day-nav">
            <button
              class="icon-btn"
              aria-label="Tag zurück"
              ?disabled=${!!first && this.day <= first}
              @click=${() => this.move(-1)}
            >
              <ha-icon icon="mdi:chevron-left"></ha-icon>
            </button>
            <span class="day" aria-live="polite">${label}</span>
            <button class="icon-btn" aria-label="Tag vor" ?disabled=${this.day >= today} @click=${() => this.move(1)}>
              <ha-icon icon="mdi:chevron-right"></ha-icon>
            </button>
          </div>
        </div>
        ${this.error ? html`<div class="warn error">${this.error}</div>` : nothing}
        ${rows.length
          ? html`<div class="ledger">
                <div class="ledger-cell highlight">
                  <p class="ledger-label">Wie geplant</p>
                  <div class="ledger-big lead">${share == null ? "–" : html`${share}<small>%</small>`}</div>
                  <p class="ledger-note">${s.same} von ${s.withPlan} Viertelstunden</p>
                </div>
                <div class="ledger-cell">
                  <p class="ledger-label">Netzbezug</p>
                  <div class="ledger-big">${num(s.importKwh, 1)}<small>kWh</small></div>
                </div>
                <div class="ledger-cell">
                  <p class="ledger-label">Kosten Netzbezug</p>
                  <div class="ledger-big">${eur(s.cost)}</div>
                </div>
                <div class="ledger-cell">
                  <p class="ledger-label">Ø Preis bezogen</p>
                  <div class="ledger-big">${s.avg == null ? "–" : html`${num(s.avg, 0)}<small>ct/kWh</small>`}</div>
                </div>
              </div>
              <ems-chart
                .option=${this.chart}
                .height=${360}
                .dark=${this.dark}
                .label=${`Plan und Wirklichkeit am ${label}: ${s.same} von ${s.withPlan} Viertelstunden liefen wie geplant, Netzbezug ${num(s.importKwh, 1)} kWh.`}
              ></ems-chart>
              <ul class="legend-groups" aria-label="Legende">
                ${["n", "h", "l", "f", "e", "v", "x", "a"]
                  .filter((c) => rows.some((r) => r.aktion === c || r.plan_aktion === c))
                  .map((c) => html`<li><i class="sw" style="background:${ACTIONS[c].color}"></i>${ACTIONS[c].name}</li>`)}
                ${rows.some((r) => r.aktion === "h" && manual.some(([a, b]) => r.start >= a && r.start < b))
                  ? html`<li><i class="sw hatch"></i>von Hand gestoppt</li>`
                  : nothing}
                <li><i class="sw line" style="background:${COLORS.soc}"></i>Akku gemessen</li>
                ${rows.some((r) => r.plan_soc != null)
                  ? html`<li><i class="sw dash" style="border-color:${COLORS.soc}"></i>Akku laut Plan</li>`
                  : nothing}
                <li><i class="sw scale"></i>Preis von günstig bis teuer</li>
              </ul>
              <p class="muted small" style="margin:12px 0 0;max-width:78ch">
                „Geplant“ ist, was der gerade gültige Plan in der Mitte der Viertelstunde vorsah. Der Plan wird jede
                Viertelstunde neu gerechnet, das EMS schaltet nach dem neuesten. Abweichungen sind normal, wenn du
                anders entschieden hast (Freigabe, Modus), der Wechselrichter nicht erreichbar war oder etwas anderes
                den Akku gesteuert hat. Bei älteren Tagen kann „Geplant“ ungenau sein, dort wurde der Plan nur stündlich
                gespeichert.
              </p>`
          : html`<p class="muted" style="margin:0">
              Für diesen Tag gibt es keine Messung. Die Integration zeichnet jede Viertelstunde auf, wenn
              <code>messung</code> eingeschaltet ist.
            </p>`}
      </section>`;
  }
}
define("ems-history-view", EmsHistoryView);
