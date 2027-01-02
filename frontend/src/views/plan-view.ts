import { LitElement, css, html, nothing } from "lit";
import { property, state } from "lit/decorators.js";
import { define, type ChartOption } from "../chart";
import { ct, eur, num, time, toMs, when } from "../format";
import { available, configured, sensor } from "../ha";
import { QUARTER_MS, planOption, priceLevel } from "../options";
import {
  CUSTOM_START,
  PRESETS,
  durationLabel,
  endLabel,
  remainingMinutes,
  runningStop,
  stepDuration,
  stopData,
} from "../stop";
import { plainState, plainText } from "../texts";
import { ACTIONS, COLORS, NAME_TO_CODE, cardStyles, cssVar, pillColor } from "../theme";
import type { AppConfig, HassEntity, HomeAssistant, PlanBlock, SlotRow } from "../types";

const MIN_SAVING = 0.05;
const FEEDBACK_MS = 120_000;

interface Feedback {
  kind: "ok" | "error";
  text: string;
  at: number;
  place: "approval" | "stop" | "hp";
}

/** What the plan does in a block, as a sentence for people who do not know the terms. */
export function blockSentence(b: PlanBlock): string {
  return b.was === "l"
    ? `Der Akku lädt ${num(b.kwh, 1)} kWh aus dem Netz`
    : "Der Akku hält seine Ladung und entlädt nicht";
}

/** How long the battery lasts by the plan: until a time, or empty now and charging again from a time,
 * or beyond the end of the plan. Empty = at or below 1 % of the usable range. */
export function batteryLasts(slots: SlotRow[], level: number | null): { label: string; value: string } {
  if (!slots.length) return { label: "Akku reicht", value: "–" };
  const EMPTY = 1;
  if (level != null && level <= EMPTY) {
    const refill = slots.find((s) => s[4] > EMPTY);
    return refill
      ? { label: "Akku ist leer, lädt wieder ab", value: when(refill[0]) }
      : { label: "Akku ist leer", value: "im ganzen Plan" };
  }
  const out = slots.find((s) => s[4] <= EMPTY);
  if (!out) return { label: "Akku reicht", value: "bis Planende" };
  return { label: "Akku reicht bis", value: when(out[0]) };
}

/** Lowest planned state of charge and when it is reached. */
export function lowPoint(slots: SlotRow[]): { soc: number; at: number } | null {
  if (!slots.length) return null;
  const s = slots.reduce((lowest, x) => (x[4] < lowest[4] ? x : lowest));
  return { soc: s[4], at: s[0] + QUARTER_MS };
}

/** One sentence that summarizes the plan chart for screen readers. */
export function chartSummary(slots: SlotRow[]): string {
  if (!slots.length) return "Kein Plan.";
  const hours = (code: string) => (slots.filter((s) => s[5] === code).length * QUARTER_MS) / 3_600_000;
  const soc = slots.map((s) => s[4]);
  const parts = [
    `Plan bis ${when(slots[slots.length - 1][0] + QUARTER_MS)}`,
    hours("h") ? `${num(hours("h"), 1)} Stunden Entladung gesperrt` : "",
    hours("l") ? `${num(hours("l"), 1)} Stunden Laden aus dem Netz` : "",
    `Akku zwischen ${Math.min(...soc)} und ${Math.max(...soc)} %`,
    `Preis zwischen ${ct(Math.min(...slots.map((s) => s[1])))} und ${ct(Math.max(...slots.map((s) => s[1])))}`,
  ];
  return `${parts.filter(Boolean).join(", ")}.`;
}

/** Plain-German explanation comparing current grid price against the marginal value of 1 kWh in the battery. */
function valueComparisonNote(code: string, price: number | undefined, valueCt: number | null, byHand: boolean): string {
  if (valueCt == null || price == null) return "Nach Verlusten und Verschleiß";
  const diff = Math.round(valueCt - price);
  if (byHand) return "Nach Verlusten & Verschleiß · gerade von Hand gesperrt";
  if (code === "l") return `Nach Verlusten & Verschleiß günstiger als später (${ct(valueCt)})`;
  if (code === "h") {
    return diff > 0
      ? `${ct(diff)} höher als Strom jetzt → Ladung aufheben`
      : "Für teurere Stunden im Plan reserviert";
  }
  if (diff < -1) return `${ct(Math.abs(diff))} unter Strom jetzt → Akku deckt Verbrauch`;
  return "Nach Verlusten und Verschleiß";
}

export class EmsPlanView extends LitElement {
  @property({ attribute: false }) hass!: HomeAssistant;
  @property({ attribute: false }) config!: AppConfig;
  @property({ type: Boolean }) narrow = false;
  @property({ type: Boolean }) dark = false;
  @state() private busy = false;
  @state() private feedback?: Feedback;
  /** Minutes chosen for a custom stop; undefined while the choice is closed. */
  @state() private customMinutes?: number;
  private ticker?: number;

  private chartFor?: unknown;
  private chartCompact?: boolean;
  private chartDark?: boolean;
  private chartManualKey?: string;
  private chartOption?: ChartOption;

  static styles = [
    cardStyles,
    css`
      .stack {
        display: grid;
        gap: 16px;
      }

      .top-status:not(:has(.warn)) {
        display: none;
      }

      .top-status .warn {
        margin: 0;
      }

      .bottom-row {
        display: grid;
        gap: 16px;
        grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
        align-items: start;
      }

      @media (max-width: 940px) {
        .bottom-row {
          grid-template-columns: minmax(0, 1fr);
        }
      }

      /* 1. Urgent Banners: Pending Freigabe, Active Approval, or Running Manual Stop */
      .approval {
        background: color-mix(in srgb, var(--tone) 8%, var(--ems-surface, #fcfbf8));
        border: 1.5px solid color-mix(in srgb, var(--tone) 42%, var(--ems-rule, #d7d3c7));
        padding: 18px 20px;
      }

      .approval-head {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 8px 16px;
        margin-bottom: 14px;
      }

      .approval-head h2 {
        margin: 0;
        font-size: 1.2rem;
      }

      .approval-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 12px;
      }

      .approval-item {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        gap: 12px 16px;
        align-items: start;
        padding-top: 12px;
        border-top: 1px solid color-mix(in srgb, var(--tone) 22%, var(--ems-rule, #d7d3c7));
      }

      .approval-icon {
        width: 42px;
        height: 42px;
        border-radius: 10px;
        display: grid;
        place-items: center;
        color: #ffffff;
        flex: none;
      }

      .approval-what {
        font-size: 1.05rem;
        font-weight: 700;
        line-height: 1.35;
        margin-bottom: 4px;
      }

      .approval-why {
        font-size: 0.92rem;
        line-height: 1.48;
        color: var(--ems-ink);
        max-width: 72ch;
      }

      .approval-calc {
        margin-top: 5px;
        font-size: 0.87rem;
        line-height: 1.45;
        color: var(--ems-ink-muted);
        font-variant-numeric: tabular-nums;
        max-width: 72ch;
      }

      .approval-net {
        text-align: right;
        padding-left: 16px;
        border-left: 1px solid color-mix(in srgb, var(--tone) 22%, var(--ems-rule, #d7d3c7));
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        align-self: center;
      }

      .approval-net-label {
        font-size: 0.82rem;
        color: var(--ems-ink-muted);
      }

      .approval-net-val {
        font-size: 1.65rem;
        font-weight: 800;
        letter-spacing: -0.02em;
        color: var(--ems-earned, #1b7a4c);
      }

      .approval-foot {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 12px 20px;
        margin-top: 14px;
        padding-top: 12px;
        border-top: 1px solid color-mix(in srgb, var(--tone) 22%, var(--ems-rule, #d7d3c7));
      }

      .approval-scope {
        margin: 0;
        font-size: 0.9rem;
        color: var(--ems-ink-muted);
        max-width: 65ch;
      }

      .approval-scope b {
        color: var(--ems-ink);
      }

      .approval-buttons {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }

      .approved {
        background: color-mix(in srgb, var(--tone) 7%, var(--ems-surface, #fcfbf8));
        border: 1.5px solid color-mix(in srgb, var(--tone) 38%, var(--ems-rule, #d7d3c7));
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px 24px;
        padding: 14px 20px;
      }

      .approved-body {
        flex: 1 1 320px;
        min-width: 0;
      }

      .approved h2 {
        font-size: 1.06rem;
        margin: 0 0 6px;
      }

      .approved ul {
        list-style: none;
        margin: 0 0 4px;
        padding: 0;
        display: grid;
        gap: 5px;
      }

      .approved li {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 10px;
        font-variant-numeric: tabular-nums;
      }

      /* Active Manual Stop Banner (shown at top only while discharging is stopped by hand) */
      .stop-banner {
        background: color-mix(in srgb, var(--ems-color-hold, #23649e) 8%, var(--ems-surface));
        border: 1.5px solid color-mix(in srgb, var(--ems-color-hold, #23649e) 42%, var(--ems-rule));
        padding: 16px 20px;
      }

      .stop-banner-grid {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 14px 24px;
      }

      .stop-main {
        flex: 1 1 300px;
        min-width: 0;
      }

      .stop-main h2 {
        margin: 0 0 6px;
        font-size: 1.1rem;
      }

      .stop-countdown {
        font-size: 2.1rem;
        font-weight: 800;
        line-height: 1.1;
        letter-spacing: -0.02em;
        font-variant-numeric: tabular-nums;
      }

      .stop-countdown small {
        font-size: 0.98rem;
        font-weight: 600;
        color: var(--ems-ink-muted);
        margin-left: 3px;
      }

      .stop-bar {
        position: relative;
        height: 10px;
        border-radius: 5px;
        margin: 8px 0 6px;
        max-width: 420px;
        background: color-mix(in srgb, var(--ems-ink) 12%, transparent);
      }

      .stop-bar .fill {
        position: absolute;
        inset: 0 auto 0 0;
        border-radius: 5px;
        background: var(--ems-color-hold, #23649e);
      }

      .stop-controls {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 10px;
      }

      /* 2. Unified Full-Width Live Balance Sheet (Automatisch-first steady state) */
      .now-head {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px 20px;
        margin-bottom: 12px;
      }

      .now-lead {
        display: flex;
        gap: 14px;
        align-items: flex-start;
        min-width: 0;
        flex: 1 1 320px;
      }

      .now-badge {
        width: 50px;
        height: 50px;
        border-radius: 12px;
        display: grid;
        place-items: center;
        flex: none;
        color: #ffffff;
      }

      .now-badge ha-icon {
        --mdc-icon-size: 27px;
      }

      /* Plan voice: outline only, the battery is not (yet) doing this */
      .now-badge.planned {
        color: var(--badge);
        border: 1.5px dashed var(--badge);
        box-sizing: border-box;
      }

      .now h2 {
        font-size: 1.72rem;
        font-weight: 800;
        margin: 0 0 6px;
        line-height: 1.16;
        letter-spacing: -0.02em;
        text-wrap: balance;
      }

      .now-meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 8px;
        font-size: 0.88rem;
      }

      .plan-total-pill {
        text-align: right;
        font-variant-numeric: tabular-nums;
        flex: none;
      }

      .plan-total-label {
        font-size: 0.82rem;
        color: var(--ems-ink-muted);
      }

      .plan-total-value {
        font-size: 1.6rem;
        font-weight: 800;
        letter-spacing: -0.02em;
        color: var(--ems-earned, #1b7a4c);
      }

      .now-reason {
        margin: 0 0 16px;
        font-size: 1rem;
        line-height: 1.5;
        max-width: 74ch;
        text-wrap: pretty;
      }

      /* Open 3-column decision equation — flush hairline rules across the full sheet */
      .equation-ledger {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        border-top: 1px solid var(--ems-rule);
        border-bottom: 1px solid var(--ems-rule);
        margin: 0 0 14px;
        font-variant-numeric: tabular-nums;
      }

      .eq-col {
        padding: 14px 20px 14px 0;
        border-right: 1px solid var(--ems-rule);
        min-width: 0;
      }

      .eq-col + .eq-col {
        padding-left: 20px;
      }

      .eq-col:last-child {
        border-right: none;
        padding-right: 0;
      }

      .eq-col.value-highlight {
        background: linear-gradient(
          180deg,
          color-mix(in srgb, var(--ems-color-value, #12786c) 8%, transparent),
          color-mix(in srgb, var(--ems-color-value, #12786c) 4%, transparent)
        );
        padding-right: 20px;
      }

      .eq-label {
        font-size: 0.84rem;
        font-weight: 600;
        color: var(--ems-ink-muted);
        margin-bottom: 4px;
      }

      .eq-big {
        font-size: 2.2rem;
        font-weight: 800;
        line-height: 1.1;
        letter-spacing: -0.025em;
      }

      .eq-big.teal {
        color: var(--ems-color-value, #12786c);
      }

      .eq-big small {
        font-size: 0.98rem;
        font-weight: 600;
        letter-spacing: 0;
        margin-left: 3px;
        color: var(--ems-ink-muted);
      }

      .eq-note {
        font-size: 0.85rem;
        line-height: 1.4;
        color: var(--ems-ink-muted);
        margin-top: 7px;
      }

      .eq-note b {
        color: var(--ems-ink);
      }

      .bar {
        position: relative;
        height: 10px;
        border-radius: 5px;
        margin-top: 9px;
        background: color-mix(in srgb, var(--ems-ink) 11%, transparent);
      }

      .bar .fill {
        position: absolute;
        inset: 0 auto 0 0;
        border-radius: 5px;
        background: var(--ems-color-soc, #158578);
      }

      .bar .mark {
        position: absolute;
        top: -3px;
        bottom: -3px;
        width: 3px;
        margin-left: -1.5px;
        border-radius: 2px;
        background: var(--ems-ink);
      }

      .scale {
        position: relative;
        height: 10px;
        border-radius: 5px;
        margin-top: 9px;
        background: linear-gradient(
          90deg,
          var(--ems-color-cheap, rgb(40, 132, 86)),
          var(--ems-color-middle, rgb(214, 148, 22)),
          var(--ems-color-expensive, rgb(200, 70, 50))
        );
      }

      .scale .mark {
        position: absolute;
        top: -3px;
        bottom: -3px;
        width: 4px;
        margin-left: -2px;
        border-radius: 2px;
        background: var(--ems-ink);
        outline: 2px solid var(--ems-surface);
      }

      /* Unified Footer Bar: Next automatic switch on left + quick 1-tap manual stop & quiet settings jump on right */
      .now-footer {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 10px 20px;
      }

      .now-next {
        display: flex;
        gap: 6px 10px;
        align-items: center;
        flex-wrap: wrap;
        font-size: 0.92rem;
      }

      .quick-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }

      .quick-label {
        font-size: 0.85rem;
        font-weight: 600;
        color: var(--ems-ink-muted);
        margin-right: 2px;
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }

      .quick-label ha-icon {
        --mdc-icon-size: 17px;
      }

      .presets {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .chip {
        font: inherit;
        font-size: 0.86rem;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        min-height: 44px;
        min-width: 52px;
        padding: 0 12px;
        border-radius: var(--ems-radius-control, 8px);
        border: 1px solid var(--ems-rule-strong);
        background: var(--ems-surface-subtle);
        color: var(--ems-ink);
        cursor: pointer;
        transition:
          background-color 150ms cubic-bezier(0.16, 1, 0.3, 1),
          border-color 150ms cubic-bezier(0.16, 1, 0.3, 1);
      }

      .chip:hover:not(:disabled) {
        background: color-mix(in srgb, var(--ems-color-hold, #23649e) 14%, var(--ems-surface));
        border-color: var(--ems-color-hold, #23649e);
      }

      .chip[aria-expanded="true"] {
        border-color: var(--ems-color-hold, #23649e);
        background: color-mix(in srgb, var(--ems-color-hold, #23649e) 15%, var(--ems-surface));
      }

      .chip:disabled {
        opacity: 0.48;
        cursor: default;
      }

      .mode-jump {
        font: inherit;
        font-size: 0.84rem;
        font-weight: 600;
        min-height: 44px;
        padding: 0 12px;
        border-radius: var(--ems-radius-control, 8px);
        border: 1px solid var(--ems-rule);
        background: transparent;
        color: var(--ems-ink-muted);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        transition:
          background-color 150ms cubic-bezier(0.16, 1, 0.3, 1),
          color 150ms cubic-bezier(0.16, 1, 0.3, 1),
          border-color 150ms cubic-bezier(0.16, 1, 0.3, 1);
      }

      .mode-jump:hover {
        background: var(--ems-surface-subtle);
        color: var(--ems-ink);
        border-color: var(--ems-rule-strong);
      }

      .mode-jump ha-icon {
        --mdc-icon-size: 17px;
      }

      .custom-stop {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: 8px 12px;
        margin-top: 12px;
        padding-top: 12px;
        border-top: 1px solid var(--ems-rule);
      }

      .stepper {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .stepper button {
        width: 44px;
        height: 44px;
        border-radius: var(--ems-radius-control, 8px);
        border: 1px solid var(--ems-rule-strong);
        background: var(--ems-surface);
        color: var(--ems-ink);
        cursor: pointer;
        display: grid;
        place-items: center;
      }

      .stepper button ha-icon {
        --mdc-icon-size: 18px;
      }

      .stepper button:disabled {
        opacity: 0.4;
        cursor: default;
      }

      .stepper output {
        min-width: 84px;
        text-align: center;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }

      /* 3. Schedule Chart Sheet */
      .chart-header {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: baseline;
        gap: 6px 16px;
        margin-bottom: 8px;
      }

      .chart-header h2 {
        margin: 0;
      }


      /* 4. Planned Actions Accounting Ledger & Heat Pump Sheet */
      .blocks-ledger {
        list-style: none;
        margin: 0;
        padding: 0;
      }

      .blocks-ledger li {
        padding: 12px 0;
        border-bottom: 1px solid var(--ems-rule);
        display: grid;
        gap: 5px;
      }

      .blocks-ledger li:first-child {
        padding-top: 4px;
      }

      .block-head {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 8px 12px;
        align-items: baseline;
      }

      .block-tags {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 10px;
        align-items: center;
      }

      .block-time {
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }

      .block-save {
        white-space: nowrap;
        font-weight: 800;
        font-size: 1.02rem;
        font-variant-numeric: tabular-nums;
        color: var(--ems-earned);
      }

      .block-save.negative {
        color: var(--ems-ink-muted);
      }

      /* statement total: a double rule closes the column of amounts */
      .blocks-ledger:has(+ .ledger-total) li:last-child {
        border-bottom: none;
      }

      .ledger-total {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 12px;
        padding: 12px 0 0;
        border-top: 3px double var(--ems-rule-strong);
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }

      .ledger-total-val {
        font-size: 1.15rem;
        font-weight: 800;
        color: var(--ems-earned);
        white-space: nowrap;
      }

      .sync-facts {
        display: grid;
        grid-template-columns: auto 1fr;
        gap: 4px 12px;
        margin: 0;
        padding-top: 8px;
        border-top: 1px solid var(--ems-rule);
        font-size: 0.86rem;
      }

      .sync-facts dt {
        color: var(--ems-ink-muted);
      }

      .sync-facts dd {
        margin: 0;
        font-weight: 600;
        text-align: right;
      }

      @media (max-width: 720px) {
        .approval-item {
          grid-template-columns: auto minmax(0, 1fr);
        }
        .approval-net {
          grid-column: 2;
          text-align: left;
          padding-left: 0;
          border-left: none;
          display: flex;
          align-items: baseline;
          gap: 8px;
        }
        .approval-buttons {
          width: 100%;
        }
        .approval-buttons button {
          flex: 1 1 140px;
        }
        .stop-controls {
          align-items: flex-start;
          width: 100%;
        }
        /* phones: next switch + 1-tap stop come right after the reason (one reach), the numbers follow */
        .now {
          display: flex;
          flex-direction: column;
        }
        .now-footer,
        .now > .custom-stop {
          order: 1;
        }
        .now-footer {
          padding-bottom: 14px;
        }
        .now > .custom-stop {
          margin: -2px 0 14px;
        }
        .equation-ledger {
          order: 2;
          margin-bottom: 0;
        }
        /* headline beside a smaller badge, status chips across the full width below */
        .now-lead {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr);
          align-items: center;
          gap: 8px 12px;
          flex-basis: 100%;
        }
        .now-lead > div:last-child {
          display: contents;
        }
        .now-meta {
          grid-column: 1 / -1;
        }
        .now-badge {
          width: 42px;
          height: 42px;
          border-radius: 10px;
        }
        .now-badge ha-icon {
          --mdc-icon-size: 23px;
        }
        .now h2 {
          margin: 0;
        }
        /* phones: the equation stays side by side (price | value), battery level below across both */
        .equation-ledger {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .eq-col {
          padding: 12px 12px 12px 0 !important;
        }
        .eq-col + .eq-col {
          padding-left: 12px !important;
        }
        .eq-col:last-child {
          grid-column: 1 / -1;
          border-top: 1px solid var(--ems-rule);
          padding-left: 0 !important;
        }
        .eq-col.value-highlight {
          border-right: none;
        }
        .now h2 {
          font-size: 1.4rem;
        }
        .eq-big {
          font-size: 1.7rem;
        }
        .now-reason {
          margin-bottom: 12px;
        }
        .plan-total-pill {
          text-align: left;
          display: flex;
          align-items: baseline;
          gap: 8px;
        }
        .plan-total-value {
          font-size: 1.05rem;
        }
        .custom-stop {
          justify-content: flex-start;
        }
      }
    `,
  ];

  connectedCallback() {
    super.connectedCallback();
    this.ticker = window.setInterval(() => {
      if (this.customMinutes != null || runningStop(configured(this.hass, this.config, "entladestopp")))
        this.requestUpdate();
    }, 20_000);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.clearInterval(this.ticker);
  }

  private goSettings() {
    this.dispatchEvent(new CustomEvent("ems-navigate", { detail: "einstellungen", bubbles: true, composed: true }));
  }

  private option(slots: SlotRow[], blocks: PlanBlock[]): ChartOption {
    const compact = this.narrow || this.offsetWidth < 640;
    const manual = blocks.filter((b) => b.von_hand).map((b): [number, number] => [b.von, b.bis]);
    const manualKey = manual.map(([a, b]) => `${a}-${b}`).join(",");
    if (
      this.chartFor !== slots ||
      this.chartCompact !== compact ||
      this.chartDark !== this.dark ||
      this.chartManualKey !== manualKey
    ) {
      this.chartFor = slots;
      this.chartCompact = compact;
      this.chartDark = this.dark;
      this.chartManualKey = manualKey;
      this.chartOption = planOption(
        slots,
        Date.now(),
        cssVar(this, "--ems-focus", "#1b6ca8"),
        cssVar(this, "--ems-ink", "#16221e"),
        compact,
        manual,
      );
    }
    return this.chartOption!;
  }

  private pending(): PlanBlock[] {
    const approval = configured(this.hass, this.config, "freigabe");
    return approval?.state === "on" ? (approval.attributes.aktionen ?? []) : [];
  }

  private approvedUntil(): number | null {
    const approval = configured(this.hass, this.config, "freigabe");
    const ms = toMs(approval?.attributes.freigegeben_bis);
    return ms && ms > Date.now() ? ms : null;
  }

  /** Plan blocks an existing approval covers that have not ended yet. */
  private approvedBlocks(until: number): PlanBlock[] {
    const approval = configured(this.hass, this.config, "freigabe");
    const codes: string[] = approval?.attributes.freigegeben ?? [];
    const plan = sensor(this.hass, this.config, "plan");
    const blocks: PlanBlock[] = plan?.attributes.aktionen ?? [];
    return blocks.filter((b) => codes.includes(b.was) && b.bis > Date.now() && b.von < until);
  }

  private visibleFeedback(place: Feedback["place"]): Feedback | undefined {
    const f = this.feedback;
    if (!f || Date.now() - f.at >= FEEDBACK_MS) return undefined;
    return f.place === place ? f : undefined;
  }

  private async call(
    domain: string,
    service: string,
    data: Record<string, unknown>,
    done: string,
    place: Feedback["place"],
  ) {
    this.busy = true;
    try {
      await this.hass.callService(domain, service, data);
      this.feedback = { kind: "ok", text: done, at: Date.now(), place };
    } catch (e) {
      const message = (e as { message?: string }).message ?? String(e);
      this.feedback = {
        kind: "error",
        text: `Hat nicht geklappt: ${plainText(message)}. Bitte noch einmal versuchen.`,
        at: Date.now(),
        place,
      };
    } finally {
      this.busy = false;
    }
  }

  render() {
    const plan = sensor(this.hass, this.config, "plan");
    const pending = this.pending();
    const until = this.approvedUntil();
    const approved = !pending.length && until ? this.approvedBlocks(until) : [];
    const stopEntity = configured(this.hass, this.config, "entladestopp");
    const activeStop = runningStop(stopEntity);
    const topFeedback = this.visibleFeedback("approval");
    const slots: SlotRow[] = plan?.attributes.slots ?? [];
    const blocks: PlanBlock[] = plan?.attributes.aktionen ?? [];

    return html`<div class="stack">
      <div role="status" aria-live="polite" class="top-status">
        ${topFeedback
          ? html`<div class="warn ${topFeedback.kind === "error" ? "error" : "ok"}">${topFeedback.text}</div>`
          : nothing}
      </div>
      ${pending.length
        ? this.renderApproval(pending)
        : approved.length
          ? this.renderApproved(approved, until!)
          : nothing}
      ${activeStop && stopEntity ? this.renderRunningStopBanner(stopEntity, activeStop) : nothing}
      ${this.renderNow(stopEntity, !!activeStop)}
      <section class="card" aria-labelledby="chart-title">
        ${this.renderChart(slots, blocks)}
      </section>
      <div class="bottom-row">
        ${this.renderBlocks(pending, approved)}
      </div>
    </div>`;
  }

  // ---- 1. Urgent overrides: Pending Freigabe, Approved state, or Active Manual Stop ----

  private renderApproval(pending: PlanBlock[]) {
    const color = ACTIONS[pending[0].was]?.color ?? ACTIONS.h.color;
    const approval = configured(this.hass, this.config, "freigabe");
    const holds = toMs(approval?.attributes.gilt_bis_bei_freigabe);
    return html`<section class="card approval" style="--tone:${color}" aria-labelledby="approval-title">
      <div class="approval-head">
        <h2 id="approval-title">
          <ha-icon icon="mdi:account-question-outline"></ha-icon>
          ${pending.length === 1
            ? "Deine Freigabe ist gefragt"
            : `${pending.length} Aktionen warten auf deine Freigabe`}
        </h2>
        <span class="origin-tag pending">Modus: Mit Freigabe</span>
      </div>
      <ul class="approval-list">
        ${pending.map(
          (b) =>
            html`<li class="approval-item">
              <span class="approval-icon" style="background:${ACTIONS[b.was]?.color}" aria-hidden="true">
                <ha-icon icon=${ACTIONS[b.was]?.icon ?? "mdi:battery-sync"}></ha-icon>
              </span>
              <div>
                <div class="approval-what">
                  <span class="num-tab">${when(b.von)}–${time(b.bis)}</span>: ${blockSentence(b)}
                </div>
                ${b.grund ? html`<div class="approval-why">${plainText(b.grund)}.</div>` : nothing}
                ${b.rechnung ? html`<div class="approval-calc">Rechnung: ${plainText(b.rechnung)}.</div>` : nothing}
              </div>
              <div class="approval-net">
                <div class="approval-net-label">Spart ca.</div>
                <div class="approval-net-val">${eur(b.spart)}</div>
              </div>
            </li>`,
        )}
      </ul>
      <div class="approval-foot">
        <p class="approval-scope">
          ${holds ? html`Die Freigabe gilt bis <b>${when(holds)}</b>. ` : nothing}Ohne Freigabe läuft der Akku normal
          weiter (Eigenverbrauch).
        </p>
        <div class="approval-buttons">
          <button
            class="action"
            ?disabled=${this.busy}
            @click=${() =>
              this.call(
                "ems",
                "freigeben",
                {},
                pending.length === 1
                  ? "Freigegeben. Das EMS schaltet zur geplanten Zeit."
                  : `${pending.length} Aktionen freigegeben. Das EMS schaltet zur geplanten Zeit.`,
                "approval",
              )}
          >
            <ha-icon icon="mdi:check"></ha-icon>${pending.length === 1 ? "Freigeben" : "Alle freigeben"}
          </button>
          <button
            class="action secondary"
            ?disabled=${this.busy}
            @click=${() =>
              this.call("ems", "ablehnen", {}, "Abgelehnt. Der Akku läuft normal weiter.", "approval")}
          >
            <ha-icon icon="mdi:close"></ha-icon>Ablehnen
          </button>
        </div>
      </div>
    </section>`;
  }

  private renderApproved(blocks: PlanBlock[], until: number) {
    const color = ACTIONS[blocks[0].was]?.color ?? ACTIONS.h.color;
    return html`<section class="card approved" style="--tone:${color}" aria-labelledby="approved-title">
      <div class="approved-body">
        <h2 id="approved-title"><ha-icon icon="mdi:check-circle-outline"></ha-icon>Freigegeben</h2>
        <ul>
          ${blocks.map(
            (b) =>
              html`<li>
                <span class="num-tab"><b>${when(b.von)}–${time(b.bis)}</b></span>
                <span class="pill" style=${pillColor(b.was)}>${ACTIONS[b.was].name}</span>
                <span class="muted">spart ca. ${eur(b.spart)}</span>
              </li>`,
          )}
        </ul>
        <div class="muted small">Gilt bis ${when(until)}. Das EMS schaltet zur geplanten Zeit.</div>
      </div>
      <button
        class="action secondary"
        ?disabled=${this.busy}
        @click=${() =>
          this.call(
            "ems",
            "freigabe_zuruecknehmen",
            {},
            "Freigabe zurückgenommen. Der Akku läuft normal weiter.",
            "approval",
          )}
      >
        <ha-icon icon="mdi:undo"></ha-icon>Freigabe zurücknehmen
      </button>
    </section>`;
  }

  private startStop(minutes: number, running: boolean) {
    this.customMinutes = undefined;
    const until = endLabel(Date.now() + minutes * 60_000);
    this.call(
      "ems",
      "entladung_stoppen",
      stopData(minutes),
      running
        ? `Geändert: Der Akku hält seine Ladung jetzt bis ${until}.`
        : `Der Akku hält seine Ladung bis ${until}. Danach gilt wieder der Plan.`,
      "stop",
    );
  }

  private openCustom() {
    this.customMinutes = CUSTOM_START;
    this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>(".custom-stop .action")?.focus());
  }

  private renderPresets(running: boolean) {
    const custom = this.customMinutes;
    return html`<div class="presets" role="group" aria-label=${running ? "Neue Dauer ab jetzt" : "Entladung stoppen für"}>
      ${PRESETS.map(
        (m) =>
          html`<button class="chip" ?disabled=${this.busy} @click=${() => this.startStop(m, running)}>
            ${durationLabel(m)}
          </button>`,
      )}
      <button
        class="chip"
        aria-expanded=${custom != null}
        ?disabled=${this.busy}
        @click=${() => (custom != null ? (this.customMinutes = undefined) : this.openCustom())}
      >
        Andere …
      </button>
    </div>`;
  }

  private renderCustomStopStepper(running: boolean) {
    const custom = this.customMinutes;
    if (custom == null) return nothing;
    return html`<div class="custom-stop">
      <div class="stepper" role="group" aria-label="Eigene Dauer">
        <button
          aria-label="Kürzer"
          ?disabled=${custom <= 15}
          @click=${() => (this.customMinutes = stepDuration(custom, -1))}
        >
          <ha-icon icon="mdi:minus"></ha-icon>
        </button>
        <output aria-live="polite">${durationLabel(custom)}</output>
        <button
          aria-label="Länger"
          ?disabled=${custom >= 24 * 60}
          @click=${() => (this.customMinutes = stepDuration(custom, 1))}
        >
          <ha-icon icon="mdi:plus"></ha-icon>
        </button>
      </div>
      <button class="action" ?disabled=${this.busy} @click=${() => this.startStop(custom, running)}>
        <ha-icon icon="mdi:battery-lock"></ha-icon>Bis ${endLabel(Date.now() + custom * 60_000)} stoppen
      </button>
    </div>`;
  }

  private renderRunningStopBanner(_entity: HassEntity, stop: { since: number; until: number }) {
    const target = configured(this.hass, this.config, "soll");
    const ist: string | undefined = target?.attributes.ist;
    const feedback = this.visibleFeedback("stop");
    const left = remainingMinutes(stop.until);
    const share = Math.min(1, Math.max(0, (Date.now() - stop.since) / (stop.until - stop.since)));
    const charging = target?.state === ACTIONS.l.name;
    const holding = ist === ACTIONS.h.name || ist?.startsWith(ACTIONS.h.name) || ist === ACTIONS.l.name;

    return html`<section class="card stop-banner" aria-labelledby="stop-title">
      <div role="status" aria-live="polite">
        ${feedback
          ? html`<div class="warn ${feedback.kind === "error" ? "error" : "ok"}" style="margin-top:0">
              ${feedback.text}
            </div>`
          : nothing}
      </div>
      <div class="stop-banner-grid">
        <div class="stop-main">
          <h2 id="stop-title"><ha-icon icon="mdi:battery-lock"></ha-icon>Entladung von Hand gestoppt</h2>
          <div class="stop-countdown" aria-label="Noch ${durationLabel(left)}, bis ${endLabel(stop.until)}">
            ${durationLabel(left)
              .split(" ")
              .map((part, i) => (i % 2 ? html`<small>${part}</small> ` : part))}
          </div>
          <div class="stop-bar" aria-hidden="true">
            <div class="fill" style="width:${(1 - share) * 100}%"></div>
          </div>
          <div class="muted small">
            Der Akku hält seine Ladung bis <b>${endLabel(stop.until)}</b>, danach übernimmt wieder der Plan.
          </div>
          ${charging
            ? html`<div class="warn ok">
                <span>
                  Gerade lädt der Akku planmäßig aus dem Netz. Danach hält er seine Ladung bis
                  ${endLabel(stop.until)}.
                </span>
              </div>`
            : nothing}
          ${!ist?.startsWith("Anders") && ist !== "Nicht erreichbar" && !holding
            ? html`<div class="warn"><span>Wird am Wechselrichter eingestellt …</span></div>`
            : nothing}
        </div>
        <div class="stop-controls">
          <button
            class="action secondary"
            ?disabled=${this.busy}
            @click=${() =>
              this.call("ems", "entladestopp_beenden", {}, "Stopp beendet. Es gilt wieder der Plan.", "stop")}
          >
            <ha-icon icon="mdi:stop-circle-outline"></ha-icon>Jetzt beenden
          </button>
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px">
            <span class="muted small">Verlängern:</span>
            ${this.renderPresets(true)}
          </div>
        </div>
      </div>
      ${this.renderCustomStopStepper(true)}
    </section>`;
  }

  // ---- 2. Unified Live Status & Open Decision Equation ("Jetzt & Warum") ----

  private renderNow(stopEntity: HassEntity | undefined, stopActive: boolean) {
    const plan = sensor(this.hass, this.config, "plan");
    const soc = configured(this.hass, this.config, "soc");
    const wertSensor = sensor(this.hass, this.config, "wert");
    if (!available(plan)) {
      return html`<section class="card">
        <h2><ha-icon icon="mdi:battery-alert"></ha-icon>Planer nicht verfügbar</h2>
        <div class="warn error">
          Es fehlen Preise oder der Akkustand. Solange es keinen Plan gibt, läuft der Akku normal (Eigenverbrauch).
          Welche Eingabe fehlt, steht unter Protokoll → Diagnose.
        </div>
      </section>`;
    }

    const a = plan.attributes;
    const slots: SlotRow[] = a.slots ?? [];
    const target = configured(this.hass, this.config, "soll");
    const mode = configured(this.hass, this.config, "modus");
    const inverter = configured(this.hass, this.config, "ems_modus");
    const stop = runningStop(stopEntity);
    const away = configured(this.hass, this.config, "abwesend");
    const stopFeedback = !stopActive ? this.visibleFeedback("stop") : undefined;

    const byHand = !!stop && target?.attributes.von_hand === true;
    const ist: string | undefined = target?.attributes.ist;
    const externalOverride = !!ist && ist.startsWith("Anders");
    const unreachable = ist === "Nicht erreichbar";
    const stalePlan = target?.attributes.plan_aktuell === false;

    const code = byHand ? "h" : (NAME_TO_CODE[plan.state] ?? "n");
    const action = ACTIONS[code];
    const computed = toMs(a.berechnet);
    const blocks: PlanBlock[] = a.aktionen ?? [];
    const next = blocks.find((b) => b.bis > Date.now() && !(b.von <= Date.now() && code === b.was));
    const charge = Number(a.netzladen_kwh) || 0;
    const level = available(soc) ? Math.round(Number(soc.state)) : null;
    const low = lowPoint(slots);
    const lasts = batteryLasts(slots, level);

    const prices = slots.map((s) => s[1]);
    const price = prices[0];
    const min = prices.length ? Math.min(...prices) : 0;
    const max = prices.length ? Math.max(...prices) : 0;

    const rawWert = available(wertSensor) ? Number(wertSensor.state) : slots[0]?.[8];
    const valueCt = rawWert != null && Number.isFinite(rawWert) ? rawWert : null;

    // Actor & inverter sync status pill
    let actorLabel = "nur geplant";
    let actorClass = "";
    if (byHand) {
      actorLabel = "von Hand gestoppt";
      actorClass = "manual";
    } else if (externalOverride) {
      actorLabel = "von außen übersteuert";
      actorClass = "external";
    } else if (unreachable) {
      actorLabel = "Wechselrichter offline";
      actorClass = "external";
    } else if (mode) {
      if (mode.state === "Nur planen") {
        actorLabel = "Nur planen";
      } else if (mode.state === "Automatisch") {
        if (!inverter) {
          actorLabel = "Automatisch";
        } else if (plainState(inverter.state) === plainState(target?.state ?? plan.state)) {
          actorLabel = "Automatisch · synchron";
        } else {
          // the inverter does not (yet) show what the EMS wants: say so instead of dropping the word
          actorLabel = "Automatisch · wird umgestellt";
          actorClass = "external";
        }
      } else {
        actorLabel = "Mit Freigabe";
      }
    }

    const isAuto = mode?.state === "Automatisch";
    // Is the battery really doing what the plan says? Only then may the headline say so as a fact.
    const executed =
      code === "n" ||
      byHand ||
      isAuto ||
      (mode?.state === "Mit Freigabe" && (ist === action.name || ist?.startsWith(action.name) === true));
    const headline = executed ? action.sentence : `Laut Plan: ${action.sentence}`;

    return html`<section class="card now" aria-labelledby="now-title">
      <div role="status" aria-live="polite">
        ${stopFeedback
          ? html`<div class="warn ${stopFeedback.kind === "error" ? "error" : "ok"}" style="margin-top:0">
              ${stopFeedback.text}
            </div>`
          : nothing}
      </div>

      <div class="now-head">
        <div class="now-lead">
          <div
            class="now-badge ${executed ? "" : "planned"}"
            style="--badge:${action.color};background:${executed ? action.color : "transparent"}"
            aria-hidden="true"
          >
            <ha-icon icon=${action.icon}></ha-icon>
          </div>
          <div>
            <h2 id="now-title">${headline}</h2>
            <div class="now-meta">
              <span class="pill" style=${pillColor(code)}>${action.name}</span>
              <span class="origin-tag ${actorClass}">${actorLabel}</span>
              <span class="muted num-tab">berechnet ${computed ? time(computed) : "–"}</span>
            </div>
          </div>
        </div>
        <div class="plan-total-pill">
          <div class="plan-total-label">Plan spart bis ${a.bis ? when(toMs(a.bis)!) : "–"}</div>
          <div class="plan-total-value">${eur(a.ersparnis_eur)}</div>
        </div>
      </div>

      ${byHand
        ? html`<p class="now-reason">
            Du hast die Entladung bis <b>${endLabel(stop!.until)}</b> von Hand gestoppt. Danach übernimmt wieder der
            Plan.
          </p>`
        : a.grund && plainText(a.grund).replace(/^Der /, "") !== action.sentence.replace(/^Der /, "")
          ? html`<p class="now-reason">${plainText(a.grund)}.</p>`
          : html`<p class="now-reason muted">
              Im Moment lohnt sich kein Eingriff. Der Akku deckt den Hausverbrauch, solange Ladung vorhanden ist.
            </p>`}

      ${unreachable
        ? html`<div class="warn error" style="margin:0 0 14px">
            <span>Der Wechselrichter meldet keinen Zustand. Das EMS schaltet erst wieder, wenn er erreichbar ist.</span>
          </div>`
        : nothing}
      ${externalOverride
        ? html`<div class="warn" style="margin:0 0 14px">
            <span>
              Am Wechselrichter ist etwas anderes eingestellt (${plainText(ist)}). Das EMS greift nicht ein, bis das
              zurückgestellt ist.
            </span>
          </div>`
        : nothing}
      ${stalePlan
        ? html`<div class="warn error" style="margin:0 0 14px">
            <span>Der Plan ist veraltet. Bis zum nächsten Plan läuft der Akku normal (Eigenverbrauch).</span>
          </div>`
        : nothing}
      ${away?.state === "on"
        ? html`<div class="warn" style="margin:0 0 14px">
            <span>
              Abwesend aktiv: Der Plan rechnet mit <b>${away.attributes.rechnet_mit_w ?? "–"} W</b> statt mit dem
              Lastprofil. Ausschalten unter Einstellungen.
            </span>
          </div>`
        : nothing}

      <div class="equation-ledger">
        <div class="eq-col">
          <div class="eq-label">Strom jetzt</div>
          <div class="eq-big">${price != null ? Math.round(price) : "–"}<small>ct/kWh</small></div>
          ${price != null
            ? html`<div
                  class="scale"
                  role="img"
                  aria-label="Der Preis ist ${priceLevel(price, min, max)}, zwischen ${ct(min)} und ${ct(max)} im Plan"
                >
                  <div
                    class="mark"
                    style="left:${max > min ? ((price - min) / (max - min)) * 100 : 50}%"
                  ></div>
                </div>
                <div class="eq-note">
                  Gerade <b>${priceLevel(price, min, max)}</b> · Spanne ${ct(min)} bis ${ct(max)}
                </div>`
            : html`<div class="eq-note">Kein aktueller Tarifwert</div>`}
        </div>

        <div class="eq-col value-highlight">
          <div class="eq-label">Wert einer kWh im Akku</div>
          <div class="eq-big teal">${valueCt != null ? Math.round(valueCt) : "–"}<small>ct/kWh</small></div>
          <div class="eq-note">${valueComparisonNote(code, price, valueCt, byHand)}</div>
        </div>

        <div class="eq-col">
          <div class="eq-label">Akkustand · ${lasts.label} ${lasts.value}</div>
          <div class="eq-big">${level ?? "–"}<small>%</small></div>
          <div class="bar" role="img" aria-label="Akkustand ${level ?? "unbekannt"} Prozent">
            <div class="fill" style="width:${level ?? 0}%"></div>
            ${low ? html`<div class="mark" style="left:${low.soc}%"></div>` : nothing}
          </div>
          <div class="eq-note">
            ${low && (level ?? 0) > 1
              ? html`Tiefster Stand laut Plan: <b>${low.soc} %</b> ${when(low.at)}`
              : html`${lasts.label}: <b>${lasts.value}</b>`}
          </div>
        </div>
      </div>

      <div class="now-footer">
        <div class="now-next">
          ${next
            ? html`<b>${isAuto ? "Schaltet automatisch:" : "Als Nächstes:"}</b>
                <span class="num-tab">${when(next.von)}–${time(next.bis)}</span>
                <span class="pill" style=${pillColor(next.was)}>${ACTIONS[next.was].name}</span>
                <span class="muted num-tab"
                  >spart ${eur(next.spart)}${charge > 0 && next.was === "l"
                    ? ` · ${num(charge, 1)} kWh aus dem Netz`
                    : ""}</span
                >`
            : html`<span class="muted">Keine weiteren Eingriffe geplant. Der Akku läuft im Eigenverbrauch.</span>`}
        </div>

        ${(!stopActive && stopEntity) || mode
          ? html`<div class="quick-actions">
              ${!stopActive && stopEntity
                ? html`<span class="quick-label">
                      <ha-icon icon="mdi:battery-lock" aria-hidden="true"></ha-icon>Entladung stoppen:
                    </span>
                    ${this.renderPresets(false)}`
                : nothing}
              ${mode
                ? html`<button
                    type="button"
                    class="mode-jump"
                    @click=${this.goSettings}
                    aria-label="Steuerungsmodus (${mode.state}) in den Einstellungen öffnen"
                  >
                    <ha-icon icon="mdi:tune" aria-hidden="true"></ha-icon>
                    <span>Modus: ${mode.state}</span>
                  </button>`
                : nothing}
            </div>`
          : nothing}
      </div>

      ${!stopActive && stopEntity ? this.renderCustomStopStepper(false) : nothing}
    </section>`;
  }

  // ---- 3. Synchronized 36-Hour Schedule & Threshold Chart ----

  private renderChart(slots: SlotRow[], blocks: PlanBlock[]) {
    const compact = this.narrow || this.offsetWidth < 640;
    const hasManual = blocks.some((b) => b.von_hand);
    const legend: [string, string, string?][] = [
      ["Strompreis: günstig", COLORS.cheap],
      ["mittel", COLORS.middle],
      ["teuer", COLORS.expensive],
      ["Wert einer kWh im Akku", COLORS.value, "dash"],
      ["Eigenverbrauch", ACTIONS.n.color],
      ["Entladung gesperrt", ACTIONS.h.color],
      ...(hasManual ? ([["von Hand gestoppt", ACTIONS.h.color, "hatch"]] as [string, string, string][]) : []),
      ["Laden aus dem Netz", ACTIONS.l.color],
      ["Akku mit Plan", COLORS.soc, "line"],
      ["ohne Plan", COLORS.socWithout, "dash"],
      ["PV", COLORS.pv],
      ["Verbrauch", COLORS.load, "line"],
      ["PV-Boost", COLORS.boost],
      ["Jetzt", cssVar(this, "--ems-focus", "#1b6ca8"), "dash"],
    ];

    return html`<div class="chart-header">
        <h2 id="chart-title"><ha-icon icon="mdi:chart-timeline-variant"></ha-icon>Zeitplan &amp; Preisschwelle</h2>
        ${slots.length
          ? html`<span class="muted small">Ziehen zum Zoomen · Antippen für Viertelstunden-Werte</span>`
          : nothing}
      </div>
      ${slots.length
        ? html`<ems-chart
              .option=${this.option(slots, blocks)}
              .height=${compact ? 470 : 520}
              .dark=${this.dark}
              .label=${chartSummary(slots)}
            ></ems-chart>
            <ul class="legend-groups" aria-label="Legende">
              ${legend.map(
                ([n, c, kind]) =>
                  html`<li><i class="sw ${kind ?? ""}" style="background:${c};border-color:${c}"></i>${n}</li>`,
              )}
            </ul>`
        : html`<div class="muted">Kein Plan verfügbar.</div>`}`;
  }

  // ---- 4. Planned Actions Ledger & Heat Pump PV-Boost ----

  private renderHeatPumpControl(hp: HassEntity | undefined) {
    const target = configured(this.hass, this.config, "wp_soll");
    const mode = configured(this.hass, this.config, "wp_modus");
    const hpFeedback = this.visibleFeedback("hp");
    if (!available(target) || !mode) {
      return html`<p style="margin:0 0 10px">
        ${available(hp) && hp.state === "PV-Boost"
          ? html`Laut Plan gerade <b>PV-Boost</b>.`
          : html`Laut Plan gerade Normalbetrieb.`}
      </p>`;
    }
    const ist: string = target.attributes.ist;
    const automatic = mode.state === "Automatisch";
    const now: Record<string, unknown> = {
      "PV-Boost": html`Läuft gerade im <b>PV-Boost</b>.`,
      Normal: html`Läuft gerade im Normalbetrieb.`,
      Gesperrt: html`<b>Ist gesperrt</b> (SG Ready „Sperre“, nicht vom EMS).`,
      "Nicht erreichbar": html`Meldet gerade keinen Zustand.`,
    };
    return html`<div role="status" aria-live="polite">
        ${hpFeedback
          ? html`<div class="warn ${hpFeedback.kind === "error" ? "error" : "ok"}" style="margin-top:0">
              ${hpFeedback.text}
            </div>`
          : nothing}
      </div>
      <p style="margin:0 0 8px">${now[ist] ?? ist}</p>
      <dl class="sync-facts" style="margin-bottom:10px">
        <dt>EMS will</dt>
        <dd>${target.state}: ${target.attributes.grund}</dd>
        <dt>Modus</dt>
        <dd>${automatic ? "Automatisch (EMS schaltet)" : "Nur planen (kein Schalten)"}</dd>
      </dl>
      ${target.attributes.alte_automation_aktiv && automatic
        ? html`<div class="warn">
            <span>Die alte PV-Boost-Automation ist noch an. Solange schaltet das EMS nicht.</span>
          </div>`
        : nothing}
      <button
        type="button"
        class="mode-jump"
        style="margin:0 0 12px"
        @click=${this.goSettings}
        aria-label="Modus der Wärmepumpe (${mode.state}) in den Einstellungen öffnen"
      >
        <ha-icon icon="mdi:tune" aria-hidden="true"></ha-icon>
        <span>Modus: ${mode.state}</span>
      </button>`;
  }

  private blockOriginTag(b: PlanBlock, pending: PlanBlock[], approved: PlanBlock[], modeState: string | undefined) {
    const now = Date.now();
    if (b.von_hand) return html`<span class="origin-tag manual">von Hand</span>`;
    if (pending.some((p) => p.von === b.von && p.was === b.was))
      return html`<span class="origin-tag pending">Freigabe offen</span>`;
    if (approved.some((p) => p.von === b.von && p.was === b.was))
      return html`<span class="origin-tag approved">Freigegeben</span>`;
    if (b.von <= now && now < b.bis) return html`<span class="origin-tag">Gerade aktiv</span>`;
    if (modeState === "Automatisch") return html`<span class="origin-tag">Automatisch</span>`;
    if (modeState === "Mit Freigabe" && b.spart < MIN_SAVING)
      return html`<span class="origin-tag">unter 5 ct · ohne Anfrage</span>`;
    return nothing;
  }

  private renderBlocks(pending: PlanBlock[], approved: PlanBlock[]) {
    const plan = sensor(this.hass, this.config, "plan");
    const hp = sensor(this.hass, this.config, "waermepumpe");
    const modeState = configured(this.hass, this.config, "modus")?.state;
    const blocks: PlanBlock[] = plan?.attributes.aktionen ?? [];
    const boost: { von: number; bis: number }[] = plan?.attributes.wp_aktionen ?? [];
    const total = Number(plan?.attributes.ersparnis_eur) || 0;
    const feedIn = Number(this.config.einstellungen.einspeisung_ct ?? 7);

    return html`<section class="card" aria-labelledby="blocks-title">
        <h2 id="blocks-title"><ha-icon icon="mdi:format-list-checks"></ha-icon>Geplante Aktionen</h2>
        ${blocks.length
          ? html`<ul class="blocks-ledger">
                ${blocks.map(
                  (b) =>
                    html`<li>
                      <div class="block-head">
                        <div class="block-tags">
                          <span class="block-time">${when(b.von)}–${time(b.bis)}</span>
                          <span class="pill" style=${pillColor(b.was)}>${ACTIONS[b.was].name}</span>
                          ${this.blockOriginTag(b, pending, approved, modeState)}
                          <span class="muted small num-tab"
                            >${b.was === "l" ? `${num(b.kwh, 1)} kWh · ` : ""}Ø Strom ${ct(b.ct)}</span
                          >
                        </div>
                        <span class="block-save ${b.spart < 0 ? "negative" : ""}">${eur(b.spart)}</span>
                      </div>
                      <div class="small">
                        ${plainText(b.grund)}${b.grund ? "." : ""}
                      </div>
                      ${b.rechnung
                        ? html`<div class="muted small num-tab">Rechnung: ${plainText(b.rechnung)}.</div>`
                        : modeState === "Mit Freigabe" && b.spart < MIN_SAVING && !b.von_hand
                          ? html`<div class="muted small">Spart weniger als 5 ct, deshalb wird nicht extra angefragt.</div>`
                          : nothing}
                    </li>`,
                )}
              </ul>
              <div class="ledger-total">
                <span>Ganzer Plan, nach Verlusten und Verschleiß</span>
                <span class="ledger-total-val">${eur(total)}</span>
              </div>
              ${blocks.length > 1
                ? html`<p class="muted small" style="margin:6px 0 0">
                    Die Beträge der einzelnen Aktionen hängen zusammen und ergeben addiert mehr als der ganze Plan.
                  </p>`
                : nothing}`
          : html`<p class="muted" style="margin:0">Keine Eingriffe nötig. Der Akku läuft im Eigenverbrauch.</p>`}
      </section>

      <section class="card" aria-labelledby="hp-title">
        <h2 id="hp-title"><ha-icon icon="mdi:heat-pump-outline"></ha-icon>Wärmepumpe</h2>
        ${this.renderHeatPumpControl(hp)}
        ${boost.length
          ? html`<ul class="blocks-ledger">
              ${boost.map(
                (b) =>
                  html`<li>
                    <div class="block-tags">
                      <span class="block-time">${when(b.von)}–${time(b.bis)}</span>
                      <span class="pill" style="--pill:${COLORS.boost}">PV-Boost</span>
                    </div>
                  </li>`,
              )}
            </ul>`
          : html`<p class="muted" style="margin:0">
              Kein PV-Boost geplant: nicht genug Überschuss erwartet, oder der Akku braucht ihn selbst.
            </p>`}
        <p class="muted small" style="margin:10px 0 0">
          PV-Boost heißt: Die Wärmepumpe heizt etwas mehr vor, ausschließlich mit PV-Überschuss, der sonst für
          ${num(feedIn, 0)} ct eingespeist würde – nie mit Netz- oder Akkustrom.
        </p>
      </section>`;
  }
}
define("ems-plan-view", EmsPlanView);
