// The EMS app: sidebar panel of the expensive-mini-savings integration.

import { LitElement, css, html, nothing } from "lit";
import { property, state } from "lit/decorators.js";
import { focusItem, nextIndex } from "./a11y";
import { define } from "./chart";
import { eur, time, toMs } from "./format";
import { available, sensor } from "./ha";
import { applyPalette, cardStyles, cssVar, surfaceTokens } from "./theme";
import type { AppConfig, HomeAssistant } from "./types";
import "./views/plan-view";
import "./views/savings-view";
import "./views/history-view";
import "./views/log-view";
import "./views/settings-view";

const TABS = [
  { id: "plan", name: "Plan", icon: "mdi:calendar-clock" },
  { id: "ersparnis", name: "Ersparnis", icon: "mdi:piggy-bank" },
  { id: "verlauf", name: "Verlauf", icon: "mdi:history" },
  { id: "protokoll", name: "Protokoll", icon: "mdi:clipboard-text-clock" },
  { id: "einstellungen", name: "Einstellungen", icon: "mdi:tune" },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** Detects dark background luminance when `hass.themes.darkMode` is not explicitly provided. */
function isDarkColor(raw: string): boolean {
  const m = raw.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (m) {
    const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 96;
  }
  const hex = raw.replace("#", "").trim();
  if (hex.length === 3 || hex.length === 6) {
    const full = hex.length === 3 ? hex.split("").map((c) => c + c).join("") : hex;
    const n = Number.parseInt(full, 16);
    if (!Number.isNaN(n)) {
      const r = (n >> 16) & 255;
      const g = (n >> 8) & 255;
      const b = n & 255;
      return 0.2126 * r + 0.7152 * g + 0.0722 * b < 96;
    }
  }
  return false;
}

export class EmsPanel extends LitElement {
  @property({ attribute: false }) hass!: HomeAssistant;
  @property({ type: Boolean }) narrow = false;
  @property({ type: Boolean, reflect: true }) dark = false;
  @property({ attribute: false }) route?: { path: string; prefix: string };
  @state() private config?: AppConfig;
  @state() private error?: string;
  @state() private tab: Tab = "plan";
  @state() private navMore = false;

  static styles = [
    surfaceTokens,
    cardStyles,
    css`
      :host {
        display: block;
        min-height: 100vh;
        background: var(--ems-canvas);
        color: var(--ems-ink);
      }

      header {
        position: sticky;
        top: 0;
        z-index: 4;
        background: var(--ems-header-bg);
        color: var(--ems-header-fg);
        box-shadow: inset 0 -1px 0 var(--ems-header-border);
      }

      .header-inner {
        max-width: 1380px;
        margin: 0 auto;
        padding: 0 20px;
        box-sizing: border-box;
      }

      .bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-height: 52px;
        gap: 12px;
      }

      .brand {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }

      .title {
        font-size: 1.2rem;
        font-weight: 700;
        letter-spacing: -0.01em;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .header-status {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 4px 11px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.1);
        border: 1px solid rgba(255, 255, 255, 0.14);
        color: var(--ems-header-muted);
        font-size: 0.82rem;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      .header-status b {
        color: var(--ems-header-fg);
        font-weight: 700;
      }

      nav {
        display: flex;
        gap: 4px;
        overflow-x: auto;
        scrollbar-width: none;
        padding-top: 2px;
      }

      nav::-webkit-scrollbar {
        display: none;
      }

      nav button {
        font: inherit;
        font-size: 0.94rem;
        font-weight: 600;
        background: transparent;
        border: 1px solid transparent;
        border-bottom: none;
        border-radius: 8px 8px 0 0;
        color: var(--ems-header-muted);
        min-height: 44px;
        padding: 0 16px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 7px;
        white-space: nowrap;
        transition:
          background-color 150ms cubic-bezier(0.16, 1, 0.3, 1),
          color 150ms cubic-bezier(0.16, 1, 0.3, 1);
      }

      nav button:hover:not([aria-selected="true"]) {
        background: rgba(255, 255, 255, 0.08);
        color: var(--ems-header-fg);
      }

      nav button ha-icon {
        --mdc-icon-size: 18px;
      }

      nav button[aria-selected="true"] {
        background: var(--ems-canvas);
        color: var(--ems-ink);
        font-weight: 700;
        border-color: var(--ems-header-border);
        box-shadow: 0 1px 0 var(--ems-canvas);
      }

      nav button:focus-visible {
        outline: 2px solid var(--ems-header-fg);
        outline-offset: -3px;
      }

      .badge {
        min-width: 20px;
        height: 20px;
        border-radius: 999px;
        background: var(--ems-badge-urgent);
        color: #ffffff;
        font-size: 0.75rem;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        display: inline-grid;
        place-items: center;
        padding: 0 5px;
        box-sizing: border-box;
      }

      main {
        padding: 18px 20px 28px;
        max-width: 1380px;
        margin: 0 auto;
        box-sizing: border-box;
      }

      .loading-sheet {
        display: grid;
        gap: 12px;
      }

      .skeleton-block {
        height: 128px;
        border-radius: var(--ems-radius-card, 10px);
        background: var(--ems-surface);
        border: 1px solid var(--ems-rule);
      }

      nav.more {
        mask-image: linear-gradient(to right, #000 calc(100% - 36px), transparent);
      }

      @media (max-width: 680px) {
        .header-inner {
          padding: 0 10px;
        }
        .header-status {
          display: none;
        }
        main {
          padding: 12px 10px 24px;
        }
        /* all five tabs fit a 360px phone without scrolling */
        .header-inner {
          padding: 0 6px;
        }
        nav {
          gap: 0;
        }
        nav button {
          padding: 0 7px;
          font-size: 0.82rem;
        }
        nav button ha-icon {
          display: none;
        }
      }
    `,
  ];

  connectedCallback(): void {
    super.connectedCallback();
    this.updateComplete.then(() => {
      const nav = this.renderRoot.querySelector("nav");
      if (nav) this.resize.observe(nav);
    });
    const fromHash = location.hash.slice(1) as Tab;
    if (TABS.some((t) => t.id === fromHash)) this.tab = fromHash;
  }

  protected willUpdate(): void {
    this.syncDarkMode();
  }

  protected updated(): void {
    if (this.hass && !this.config && !this.error) this.loadConfig();
  }

  private syncDarkMode(): void {
    let nextDark = false;
    if (typeof this.hass?.themes?.darkMode === "boolean") {
      nextDark = this.hass.themes.darkMode;
    } else if (this.parentElement) {
      const bg = cssVar(this.parentElement, "--primary-background-color", "");
      if (bg) nextDark = isDarkColor(bg);
    }
    if (nextDark !== this.dark) {
      applyPalette(nextDark);
      this.dark = nextDark;
    }
  }

  private async loadConfig(): Promise<void> {
    try {
      this.config = await this.hass.callWS<AppConfig>({ type: "ems/config" });
    } catch (e) {
      this.error = (e as { message?: string }).message ?? String(e);
    }
  }

  /** Number of plan blocks waiting for approval. */
  private pending(): number {
    const id = this.config?.entitaeten.freigabe;
    const e = id ? this.hass?.states[id] : undefined;
    return e?.state === "on" ? (e.attributes.aktionen?.length ?? 1) : 0;
  }

  private renderHeaderStatus() {
    if (!this.config || !this.hass) return nothing;
    const plan = sensor(this.hass, this.config, "plan");
    if (!available(plan)) return nothing;
    const computed = toMs(plan.attributes.berechnet);
    const total = Number(plan.attributes.ersparnis_eur);
    return html`<div class="header-status" aria-label="Planstatus">
      <span>Berechnet <b>${computed ? time(computed) : "–"}</b></span>
      ${Number.isFinite(total) ? html`<span>·</span><span>Plan <b>${eur(total)}</b></span>` : nothing}
    </div>`;
  }

  private onTabKey = (ev: KeyboardEvent): void => {
    const current = TABS.findIndex((t) => t.id === this.tab);
    const index = nextIndex(ev.key, current, TABS.length);
    if (index == null) return;
    ev.preventDefault();
    this.select(TABS[index].id);
    this.updateComplete.then(() => focusItem(this.renderRoot, '[role="tab"]', index));
  };

  private select(tab: Tab): void {
    this.tab = tab;
    history.replaceState(null, "", `#${tab}`);
    this.updateComplete.then(() =>
      this.renderRoot.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
  }

  private onNavScroll = (): void => {
    const nav = this.renderRoot.querySelector("nav");
    if (!nav) return;
    const more = nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4;
    if (more !== this.navMore) this.navMore = more;
  };

  private resize = new ResizeObserver(() => this.onNavScroll());

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resize.disconnect();
  }

  render() {
    const pendingCount = this.pending();
    return html`<header>
        <div class="header-inner">
          <div class="bar">
            <div class="brand">
              <ha-menu-button .hass=${this.hass} .narrow=${this.narrow}></ha-menu-button>
              <span class="title">Energie-Management</span>
            </div>
            ${this.renderHeaderStatus()}
          </div>
          <nav role="tablist" aria-label="Bereiche" class=${this.navMore ? "more" : ""} @scroll=${this.onNavScroll}>
            ${TABS.map(
              (t) =>
                html`<button
                  role="tab"
                  id="tab-${t.id}"
                  aria-selected=${this.tab === t.id}
                  aria-controls="panel"
                  tabindex=${this.tab === t.id ? 0 : -1}
                  @click=${() => this.select(t.id)}
                  @keydown=${this.onTabKey}
                >
                  <ha-icon icon=${t.icon} aria-hidden="true"></ha-icon><span>${t.name}</span>
                  ${t.id === "plan" && pendingCount
                    ? html`<span class="badge" aria-label="${pendingCount} warten auf Freigabe">${pendingCount}</span>`
                    : nothing}
                </button>`,
            )}
          </nav>
        </div>
      </header>
      <main id="panel" role="tabpanel" aria-labelledby="tab-${this.tab}">${this.renderTab()}</main>`;
  }

  private renderTab() {
    if (this.error) {
      return html`<div class="warn error">
        Die EMS-Integration antwortet nicht (${this.error}). Prüfe unter Einstellungen → Geräte & Dienste, ob
        „Expensive Mini Savings“ geladen ist, und lade die Seite neu.
      </div>`;
    }
    if (!this.config || !this.hass) {
      return html`<div class="loading-sheet" aria-label="Lädt Energie-Management" role="status">
        <div class="skeleton-block"></div>
        <div class="skeleton-block" style="height:320px"></div>
      </div>`;
    }
    const c = this.config;
    switch (this.tab) {
      case "plan":
        return html`<ems-plan-view
          .hass=${this.hass}
          .config=${c}
          .narrow=${this.narrow}
          .dark=${this.dark}
          @ems-navigate=${(ev: CustomEvent<Tab>) => this.select(ev.detail)}
        ></ems-plan-view>`;
      case "ersparnis":
        return html`<ems-savings-view .hass=${this.hass} .config=${c} .dark=${this.dark}></ems-savings-view>`;
      case "verlauf":
        return html`<ems-history-view .hass=${this.hass} .config=${c} .dark=${this.dark}></ems-history-view>`;
      case "protokoll":
        return html`<ems-log-view .hass=${this.hass} .config=${c} .dark=${this.dark}></ems-log-view>`;
      case "einstellungen":
        return html`<ems-settings-view .hass=${this.hass} .config=${c} .dark=${this.dark}></ems-settings-view>`;
    }
    return nothing;
  }
}
define("ems-panel", EmsPanel);
