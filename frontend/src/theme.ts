import { css } from "lit";

/** Battery action codes: plan (n/h/l) and measured (also f/e/v). Names follow the fixed terms in
 * PRODUCT.md; `sentence` says what the battery does, for headlines. */
export const ACTIONS: Record<
  string,
  { name: string; sentence: string; icon: string; color: string }
> = {
  n: {
    name: "Eigenverbrauch",
    sentence: "Der Akku läuft normal",
    icon: "mdi:battery-sync",
    color: "#78827e",
  },
  h: {
    name: "Entladung gesperrt",
    sentence: "Der Akku hält seine Ladung",
    icon: "mdi:battery-lock",
    color: "#23649e",
  },
  l: {
    name: "Laden aus dem Netz",
    sentence: "Der Akku lädt aus dem Netz",
    icon: "mdi:transmission-tower-import",
    color: "#bf3465",
  },
  f: {
    name: "Angehalten",
    sentence: "Der Akku ist angehalten",
    icon: "mdi:battery-lock",
    color: "#4d88c4",
  },
  e: {
    name: "Erzwungenes Entladen",
    sentence: "Der Akku wird entladen",
    icon: "mdi:battery-arrow-down",
    color: "#7c43a8",
  },
  v: {
    name: "Anbieter steuert",
    sentence: "Ein Anbieter steuert den Akku",
    icon: "mdi:cloud-sync",
    color: "#b33a2c",
  },
  x: {
    name: "Keine Daten",
    sentence: "Vom Wechselrichter kam nichts",
    icon: "mdi:help-circle-outline",
    color: "#b4bcb8",
  },
  a: {
    name: "Anders eingestellt",
    sentence: "Am Wechselrichter ist etwas anderes eingestellt",
    icon: "mdi:hand-back-right",
    color: "#b88719",
  },
};

export const NAME_TO_CODE: Record<string, string> = Object.fromEntries(
  Object.entries(ACTIONS).map(([code, a]) => [a.name, code]),
);

/** Semantic data series inks for the Household Balance Sheet visual system:
 * pine-teal battery reserve & kWh value, marigold PV, iris PV-Boost, and mineral-sage → ochre → terracotta prices. */
export const COLORS = {
  value: "#12786c",
  soc: "#158578",
  socWithout: "#7d8783",
  pv: "#d68418",
  load: "#51666e",
  boost: "#6d49b8",
  measured: "#1b7a4c",
  forecast: "#99a39f",
  cheap: "rgb(40,132,86)",
  middle: "rgb(214,148,22)",
  expensive: "rgb(200,70,50)",
};

const LIGHT_INKS = {
  colors: { ...COLORS },
  actions: Object.fromEntries(Object.entries(ACTIONS).map(([k, a]) => [k, a.color])),
};

/** Dark-theme inks: lifted so lines, lanes and swatches keep ≥3:1 on the dark panel (#181f1d). */
const DARK_INKS = {
  colors: {
    value: "#36baa9",
    soc: "#2cb0a0",
    socWithout: "#8f9a96",
    pv: "#eb9b2f",
    load: "#8ea3ab",
    boost: "#9472de",
    measured: "#38b273",
    forecast: "#7b8581",
  },
  actions: {
    n: "#8b9692",
    h: "#4d8fca",
    l: "#e05383",
    f: "#6fa6dc",
    e: "#a577cf",
    v: "#e0695b",
    x: "#56605c",
    a: "#d9a53a",
  } as Record<string, string>,
};

/** Switch the shared chart/pill inks to the light or dark set. Options built afterwards use them; the panel
 * calls this before passing `dark` down, and views rebuild their charts when `dark` changes. */
export function applyPalette(dark: boolean): void {
  Object.assign(COLORS, LIGHT_INKS.colors, dark ? DARK_INKS.colors : {});
  for (const [k, a] of Object.entries(ACTIONS)) {
    a.color = (dark ? DARK_INKS.actions[k] : undefined) ?? LIGHT_INKS.actions[k];
  }
}

/** Root token definitions applied on `ems-panel` (light default + `:host([dark])`) and inherited across shadow roots. */
export const surfaceTokens = css`
  :host {
    --ems-canvas: #f4f3ee;
    --ems-surface: #fcfbf8;
    --ems-surface-subtle: #eceae1;
    --ems-surface-tint: #eef5f3;
    --ems-header-bg: #163f36;
    --ems-header-fg: #f3f7f5;
    --ems-header-muted: #bfd8d0;
    --ems-header-border: #0e2a24;
    --ems-ink: #16221e;
    --ems-ink-muted: #4a5b54;
    --ems-rule: #d7d3c7;
    --ems-rule-strong: #b6b1a2;
    --ems-accent: #165a4c;
    --ems-accent-hover: #10453a;
    --ems-focus: #1b6ca8;
    --ems-earned: #1b7a4c;
    --ems-badge-urgent: #b82d5c;
    --ems-warning: #b86e00;
    --ems-warning-bg: #fdf4e4;
    --ems-error: #c2352b;
    --ems-error-bg: #fdf0ee;
    --ems-ok: #1b7a4c;
    --ems-ok-bg: #ebf6f0;
    --ems-shadow: 0 1px 2px rgba(22, 34, 30, 0.05);
    --ems-radius-card: 10px;
    --ems-radius-control: 8px;
    --ems-radius-inner: 6px;
    --ems-color-value: #12786c;
    --ems-color-soc: #158578;
    --ems-color-hold: #23649e;
    --ems-color-charge: #bf3465;
    --ems-color-boost: #6d49b8;
    --ems-color-pv: #d68418;
    --ems-color-cheap: rgb(40, 132, 86);
    --ems-color-middle: rgb(214, 148, 22);
    --ems-color-expensive: rgb(200, 70, 50);

    /* Bridge legacy HA theme variables so all views share the world automatically */
    --primary-background-color: var(--ems-canvas);
    --ha-card-background: var(--ems-surface);
    --card-background-color: var(--ems-surface);
    --primary-text-color: var(--ems-ink);
    --secondary-text-color: var(--ems-ink-muted);
    --divider-color: var(--ems-rule);
    --primary-color: var(--ems-accent);
  }

  :host([dark]) {
    --ems-canvas: #111615;
    --ems-surface: #181f1d;
    --ems-surface-subtle: #212a27;
    --ems-surface-tint: #192925;
    --ems-header-bg: #122923;
    --ems-header-fg: #edf4f1;
    --ems-header-muted: #a9c8be;
    --ems-header-border: #233c35;
    --ems-ink: #e7efec;
    --ems-ink-muted: #9eb0a9;
    --ems-rule: #2a3532;
    --ems-rule-strong: #3c4b47;
    --ems-accent: #1f7a68;
    --ems-accent-hover: #258f7a;
    --ems-focus: #58a6e8;
    --ems-earned: #38b273;
    --ems-badge-urgent: #cf3d6e;
    --ems-warning: #f0a830;
    --ems-warning-bg: #2a2214;
    --ems-error: #f06b62;
    --ems-error-bg: #2b1918;
    --ems-ok: #38b273;
    --ems-ok-bg: #162820;
    --ems-shadow: 0 2px 6px rgba(0, 0, 0, 0.26);
    --ems-color-value: #36baa9;
    --ems-color-soc: #2cb0a0;
    --ems-color-hold: #4d8fca;
    --ems-color-charge: #e05383;
    --ems-color-boost: #9472de;
    --ems-color-pv: #eb9b2f;
  }
`;

/** Shared component & balance-sheet primitives across EMS views. */
export const cardStyles = css`
  :host {
    display: block;
    font-size: 1rem;
    line-height: 1.45;
    color: var(--ems-ink, var(--primary-text-color, #16221e));
    caret-color: var(--ems-accent, #165a4c);
    scrollbar-color: var(--ems-rule-strong, #b6b1a2) transparent;
  }

  .card {
    background: var(--ems-surface, var(--ha-card-background, #fcfbf8));
    border-radius: var(--ems-radius-card, 10px);
    border: 1px solid var(--ems-rule, var(--divider-color, #d7d3c7));
    box-shadow: var(--ems-shadow, 0 1px 2px rgba(22, 34, 30, 0.05));
    --pad: 20px;
    padding: var(--pad);
    box-sizing: border-box;
    min-width: 0;
  }

  h2 {
    margin: 0 0 12px;
    font-size: 1.18rem;
    font-weight: 700;
    line-height: 1.25;
    display: flex;
    align-items: center;
    gap: 8px;
    letter-spacing: -0.01em;
    color: var(--ems-ink, var(--primary-text-color));
  }

  h2 ha-icon {
    --mdc-icon-size: 22px;
    color: var(--ems-ink-muted, var(--secondary-text-color));
    flex: none;
  }

  .muted {
    color: var(--ems-ink-muted, var(--secondary-text-color));
  }

  .small {
    font-size: 0.885rem;
    line-height: 1.45;
  }

  .num-tab {
    font-variant-numeric: tabular-nums;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
    border: 0;
  }

  .grid {
    display: grid;
    gap: 16px;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
  }

  .wide {
    grid-column: 1 / -1;
  }

  /* Notice: full uniform border + tinted surface + leading dot (never a one-sided bar) */
  .warn {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 10px 13px;
    background: var(--ems-warning-bg, color-mix(in srgb, var(--warning-color, #ffa600) 13%, transparent));
    border: 1px solid color-mix(in srgb, var(--ems-warning, #b86e00) 36%, transparent);
    border-radius: var(--ems-radius-control, 8px);
    margin: 10px 0;
    font-size: 0.9rem;
    line-height: 1.45;
    color: var(--ems-ink, var(--primary-text-color));
  }

  .warn::before {
    content: "";
    flex: none;
    width: 8px;
    height: 8px;
    margin-top: 0.44em;
    border-radius: 50%;
    background: var(--ems-warning, var(--warning-color, #b86e00));
  }

  .warn.error {
    background: var(--ems-error-bg, color-mix(in srgb, var(--error-color, #db4437) 13%, transparent));
    border-color: color-mix(in srgb, var(--ems-error, #c2352b) 40%, transparent);
  }

  .warn.error::before {
    background: var(--ems-error, var(--error-color, #c2352b));
  }

  .warn.ok {
    background: var(--ems-ok-bg, color-mix(in srgb, var(--success-color, #43a047) 13%, transparent));
    border-color: color-mix(in srgb, var(--ems-ok, #1b7a4c) 38%, transparent);
  }

  .warn.ok::before {
    background: var(--ems-ok, var(--success-color, #1b7a4c));
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.94rem;
    font-variant-numeric: tabular-nums;
  }

  th,
  td {
    text-align: left;
    padding: 9px 8px;
    border-bottom: 1px solid var(--ems-rule, var(--divider-color, #d7d3c7));
    vertical-align: top;
  }

  th {
    font-weight: 600;
    font-size: 0.85rem;
    color: var(--ems-ink-muted, var(--secondary-text-color));
  }

  td.num,
  th.num {
    text-align: right;
    white-space: nowrap;
  }

  .scroll {
    overflow-x: auto;
  }

  /* Semantic battery/heat-pump action pill: tinted surface, full hairline border, solid meaning dot */
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 10px 2px 8px;
    border-radius: 999px;
    font-size: 0.86rem;
    font-weight: 600;
    line-height: 1.35;
    white-space: nowrap;
    color: var(--ems-ink, var(--primary-text-color));
    background: color-mix(in srgb, var(--pill, #78827e) 15%, var(--ems-surface, transparent));
    border: 1px solid color-mix(in srgb, var(--pill, #78827e) 36%, transparent);
  }

  .pill::before {
    content: "";
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--pill, #78827e);
    flex: none;
  }

  /* Actor/origin tag distinguishing planner, executor, user (von Hand), and external overrides */
  .origin-tag {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 9px;
    border-radius: var(--ems-radius-inner, 6px);
    font-size: 0.82rem;
    font-weight: 600;
    line-height: 1.35;
    white-space: nowrap;
    background: var(--ems-surface-subtle, #eceae1);
    color: var(--ems-ink-muted, #4a5b54);
    border: 1px solid var(--ems-rule, #d7d3c7);
  }

  .origin-tag.manual {
    background: color-mix(in srgb, var(--ems-color-hold, #23649e) 14%, var(--ems-surface, transparent));
    color: var(--ems-ink);
    border-color: color-mix(in srgb, var(--ems-color-hold, #23649e) 40%, transparent);
  }

  .origin-tag.external {
    background: var(--ems-warning-bg);
    color: var(--ems-ink);
    border-color: color-mix(in srgb, var(--ems-warning, #b86e00) 45%, transparent);
  }

  .origin-tag.pending {
    background: color-mix(in srgb, var(--ems-color-charge, #bf3465) 13%, var(--ems-surface, transparent));
    color: var(--ems-ink);
    border-color: color-mix(in srgb, var(--ems-color-charge, #bf3465) 40%, transparent);
  }

  .origin-tag.approved {
    background: var(--ems-ok-bg);
    color: var(--ems-ink);
    border-color: color-mix(in srgb, var(--ems-ok, #1b7a4c) 38%, transparent);
  }

  button.action {
    font: inherit;
    font-size: 0.94rem;
    font-weight: 600;
    border: 1px solid var(--ems-accent, #165a4c);
    border-radius: var(--ems-radius-control, 8px);
    min-height: 44px;
    padding: 0 18px;
    cursor: pointer;
    background: var(--ems-accent, #165a4c);
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    transition:
      background-color 160ms cubic-bezier(0.16, 1, 0.3, 1),
      border-color 160ms cubic-bezier(0.16, 1, 0.3, 1),
      transform 120ms ease-out;
  }

  button.action:hover:not(:disabled) {
    background: var(--ems-accent-hover, #10453a);
    border-color: var(--ems-accent-hover, #10453a);
  }

  button.action:active:not(:disabled) {
    transform: translateY(1px);
  }

  button.action ha-icon {
    --mdc-icon-size: 19px;
  }

  button.action.secondary {
    background: var(--ems-surface, transparent);
    color: var(--ems-ink, var(--primary-text-color));
    border: 1px solid var(--ems-rule-strong, var(--divider-color));
  }

  button.action.secondary:hover:not(:disabled) {
    background: var(--ems-surface-subtle, rgba(128, 128, 128, 0.1));
    border-color: var(--ems-ink-muted, #4a5b54);
  }

  button.action:disabled {
    opacity: 0.48;
    cursor: default;
  }

  button:focus-visible,
  [role="tab"]:focus-visible,
  [role="radio"]:focus-visible,
  summary:focus-visible,
  a:focus-visible {
    outline: 2px solid var(--ems-focus, #1b6ca8);
    outline-offset: 2px;
  }

  a {
    color: var(--ems-accent, var(--primary-color));
    text-underline-offset: 3px;
  }

  .kpis {
    display: grid;
    gap: 14px;
    grid-template-columns: repeat(auto-fit, minmax(136px, 1fr));
  }

  .kpi {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .kpi .value {
    font-size: 1.7rem;
    font-weight: 700;
    letter-spacing: -0.015em;
    font-variant-numeric: tabular-nums;
  }

  .kpi .label {
    color: var(--ems-ink-muted, var(--secondary-text-color));
    font-size: 0.92rem;
  }

  details summary {
    cursor: pointer;
    color: var(--ems-ink-muted, var(--secondary-text-color));
    font-weight: 600;
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    list-style: none;
  }

  details summary::-webkit-details-marker {
    display: none;
  }

  details summary::before {
    content: "";
    width: 6px;
    height: 6px;
    border-right: 2px solid currentColor;
    border-bottom: 2px solid currentColor;
    transform: rotate(-45deg);
    transition: transform 160ms cubic-bezier(0.16, 1, 0.3, 1);
    margin-right: 2px;
  }

  details[open] summary::before {
    transform: rotate(45deg);
  }

  ::selection {
    background: color-mix(in srgb, var(--ems-accent, #165a4c) 24%, transparent);
  }

  /* Balance-sheet ledger: flush columns between full-width hairline rules (same grammar as the Plan equation) */
  .ledger {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr));
    border-top: 1px solid var(--ems-rule);
    border-bottom: 1px solid var(--ems-rule);
    /* full-bleed: rules run edge to edge of the card, first column aligns with the card text */
    margin: 0 calc(-1 * var(--pad, 20px)) 14px;
    overflow: hidden;
    font-variant-numeric: tabular-nums;
  }

  .ledger-cell {
    padding: 14px var(--pad, 20px);
    min-width: 0;
    box-shadow:
      -1px 0 0 var(--ems-rule),
      0 -1px 0 var(--ems-rule);
  }

  .ledger-cell.highlight {
    background: color-mix(in srgb, var(--hl, var(--ems-color-value, #12786c)) 7%, transparent);
  }

  .ledger-label {
    font-size: 0.84rem;
    font-weight: 600;
    color: var(--ems-ink-muted);
    margin: 0 0 4px;
  }

  .ledger-big {
    font-size: 1.75rem;
    font-weight: 800;
    line-height: 1.15;
    letter-spacing: -0.02em;
    white-space: nowrap;
  }

  .ledger-big.lead {
    font-size: 2.2rem;
    letter-spacing: -0.025em;
  }

  .ledger-big.earned {
    color: var(--ems-earned);
  }

  .ledger-big small {
    font-size: 0.95rem;
    font-weight: 600;
    letter-spacing: 0;
    margin-left: 3px;
    color: var(--ems-ink-muted);
  }

  .ledger-note {
    font-size: 0.85rem;
    line-height: 1.4;
    color: var(--ems-ink-muted);
    margin: 6px 0 0;
  }

  .ledger-note b {
    color: var(--ems-ink);
  }

  .meter {
    position: relative;
    height: 10px;
    border-radius: 5px;
    margin-top: 9px;
    background: color-mix(in srgb, var(--ems-ink) 11%, transparent);
    overflow: hidden;
  }

  .meter .fill {
    position: absolute;
    inset: 0 auto 0 0;
    border-radius: 5px;
    background: var(--ems-earned);
  }

  /* Sheet head: title left, quiet context or controls right */
  .sheet-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 8px 16px;
    margin-bottom: 12px;
  }

  .sheet-head h2 {
    margin: 0;
  }

  .lead-text {
    margin: 0 0 14px;
    font-size: 1rem;
    line-height: 1.5;
    max-width: 74ch;
    text-wrap: pretty;
  }

  /* Segmented filter: one pressed option among rectangular chips */
  .segmented {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin: 0 0 10px;
  }

  .segmented button {
    font: inherit;
    font-size: 0.86rem;
    font-weight: 600;
    min-height: 44px;
    padding: 0 14px;
    border-radius: var(--ems-radius-control, 8px);
    border: 1px solid var(--ems-rule-strong);
    background: var(--ems-surface);
    color: var(--ems-ink);
    cursor: pointer;
    transition:
      background-color 150ms cubic-bezier(0.16, 1, 0.3, 1),
      border-color 150ms cubic-bezier(0.16, 1, 0.3, 1);
  }

  .segmented button:hover:not([aria-pressed="true"]) {
    background: var(--ems-surface-subtle);
  }

  .segmented button[aria-pressed="true"] {
    background: color-mix(in srgb, var(--ems-accent) 14%, var(--ems-surface));
    border-color: var(--ems-accent);
    color: var(--ems-ink);
  }

  .segmented .aside {
    margin-left: auto;
  }

  /* Square icon button (date navigation and similar) */
  .icon-btn {
    font: inherit;
    width: 44px;
    height: 44px;
    flex: none;
    border-radius: var(--ems-radius-control, 8px);
    border: 1px solid var(--ems-rule-strong);
    background: var(--ems-surface);
    color: var(--ems-ink);
    cursor: pointer;
    display: grid;
    place-items: center;
    transition: background-color 150ms cubic-bezier(0.16, 1, 0.3, 1);
  }

  .icon-btn:hover:not(:disabled) {
    background: var(--ems-surface-subtle);
  }

  .icon-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }

  /* Chart legend below a hairline */
  .legend-groups {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 20px;
    margin: 10px 0 0;
    padding: 10px 0 0;
    border-top: 1px solid var(--ems-rule);
    list-style: none;
    font-size: 0.86rem;
    color: var(--ems-ink-muted);
  }

  .legend-groups li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .sw {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    display: inline-block;
    flex: none;
  }

  .sw.line {
    width: 14px;
    height: 3px;
    border-radius: 2px;
  }

  .sw.dash {
    width: 14px;
    height: 0;
    border-top: 2.2px dashed;
    background: none !important;
  }

  .sw.hatch {
    width: 12px;
    height: 10px;
    background: repeating-linear-gradient(
      -45deg,
      var(--ems-color-hold, #23649e),
      var(--ems-color-hold, #23649e) 2.5px,
      rgba(255, 255, 255, 0.7) 2.5px,
      rgba(255, 255, 255, 0.7) 4.5px
    ) !important;
  }

  .sw.scale {
    width: 22px;
    background: linear-gradient(90deg, var(--ems-color-cheap), var(--ems-color-middle), var(--ems-color-expensive));
  }

  .origin-tag.ems {
    background: color-mix(in srgb, var(--ems-accent, #165a4c) 10%, var(--ems-surface, transparent));
    color: var(--ems-ink);
    border-color: color-mix(in srgb, var(--ems-accent, #165a4c) 32%, transparent);
  }

  .origin-tag.error {
    background: var(--ems-error-bg);
    color: var(--ems-ink);
    border-color: color-mix(in srgb, var(--ems-error, #c2352b) 45%, transparent);
  }

  code {
    font-size: 0.85em;
    padding: 1px 4px;
    border-radius: 4px;
    background: var(--ems-surface-subtle);
  }

  ul.facts {
    margin: 0;
    padding-left: 1.2em;
    line-height: 1.5;
  }

  ul.facts li + li {
    margin-top: 4px;
  }

  @media (max-width: 600px) {
    .card {
      --pad: 16px;
    }
    .ledger-cell {
      padding-top: 12px;
      padding-bottom: 12px;
    }
    .ledger-big.lead {
      font-size: 1.9rem;
    }
  }
`;

export function cssVar(el: Element, name: string, fallback: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

/** Pill markup helper value: style attribute for an action color. */
export const pillColor = (code: string): string => `--pill:${(ACTIONS[code] ?? ACTIONS.n).color}`;
