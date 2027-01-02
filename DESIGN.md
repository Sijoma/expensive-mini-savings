---
name: Expensive Mini Savings
description: The EMS page in Home Assistant, set as an honest household energy balance sheet.
colors:
  pine-header: "#163f36"
  pine-header-border: "#0e2a24"
  header-fg: "#f3f7f5"
  header-muted: "#bfd8d0"
  pine-accent: "#165a4c"
  pine-accent-deep: "#10453a"
  vellum-canvas: "#f4f3ee"
  vellum-surface: "#fcfbf8"
  vellum-subtle: "#eceae1"
  vellum-tint: "#eef5f3"
  ink: "#16221e"
  ink-muted: "#4a5b54"
  rule: "#d7d3c7"
  rule-strong: "#b6b1a2"
  focus-blue: "#1b6ca8"
  earned-green: "#1b7a4c"
  ok-bg: "#ebf6f0"
  warning-ochre: "#b86e00"
  warning-bg: "#fdf4e4"
  error-red: "#c2352b"
  error-bg: "#fdf0ee"
  badge-urgent: "#b82d5c"
  value-teal: "#12786c"
  soc-teal: "#158578"
  soc-without-grey: "#7d8783"
  eigenverbrauch-stone: "#78827e"
  hold-fjord: "#23649e"
  charge-berry: "#bf3465"
  paused-blue: "#4d88c4"
  forced-violet: "#7c43a8"
  provider-brick: "#b33a2c"
  inverter-other-ochre: "#b88719"
  no-data-grey: "#b4bcb8"
  pv-marigold: "#d68418"
  boost-iris: "#6d49b8"
  load-slate: "#51666e"
  forecast-grey: "#99a39f"
  price-cheap: "rgb(40,132,86)"
  price-middle: "rgb(214,148,22)"
  price-expensive: "rgb(200,70,50)"
typography:
  display:
    fontFamily: "inherit (Home Assistant theme font)"
    fontSize: "2.2rem"
    fontWeight: 800
    lineHeight: 1.1
    letterSpacing: "-0.025em"
    fontFeature: "tnum"
  headline:
    fontFamily: "inherit (Home Assistant theme font)"
    fontSize: "1.72rem"
    fontWeight: 800
    lineHeight: 1.16
    letterSpacing: "-0.02em"
  figure:
    fontFamily: "inherit (Home Assistant theme font)"
    fontSize: "1.75rem"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "-0.02em"
    fontFeature: "tnum"
  title:
    fontFamily: "inherit (Home Assistant theme font)"
    fontSize: "1.18rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  body:
    fontFamily: "inherit (Home Assistant theme font)"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.45
  body-small:
    fontFamily: "inherit (Home Assistant theme font)"
    fontSize: "0.885rem"
    fontWeight: 400
    lineHeight: 1.45
  table:
    fontFamily: "inherit (Home Assistant theme font)"
    fontSize: "0.94rem"
    fontWeight: 400
    fontFeature: "tnum"
  label:
    fontFamily: "inherit (Home Assistant theme font)"
    fontSize: "0.84rem"
    fontWeight: 600
  chip:
    fontFamily: "inherit (Home Assistant theme font)"
    fontSize: "0.86rem"
    fontWeight: 600
    lineHeight: 1.35
  chart:
    fontFamily: "inherit (computed Home Assistant font passed to the canvas)"
    fontSize: "12px"
    fontWeight: 400
rounded:
  inner: "6px"
  control: "8px"
  card: "10px"
  meter: "5px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  card-pad: "20px"
  card-pad-phone: "16px"
components:
  app-header:
    backgroundColor: "{colors.pine-header}"
    textColor: "{colors.header-fg}"
    height: "52px"
  nav-tab:
    backgroundColor: "transparent"
    textColor: "{colors.header-muted}"
    rounded: "8px 8px 0 0"
    padding: "0 16px"
    height: "44px"
  nav-tab-active:
    backgroundColor: "{colors.vellum-canvas}"
    textColor: "{colors.ink}"
    rounded: "8px 8px 0 0"
  card:
    backgroundColor: "{colors.vellum-surface}"
    rounded: "{rounded.card}"
    padding: "{spacing.card-pad}"
  button-primary:
    backgroundColor: "{colors.pine-accent}"
    textColor: "#ffffff"
    rounded: "{rounded.control}"
    padding: "0 18px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.pine-accent-deep}"
  button-secondary:
    backgroundColor: "{colors.vellum-surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 18px"
    height: "44px"
  button-secondary-hover:
    backgroundColor: "{colors.vellum-subtle}"
  chip-preset:
    backgroundColor: "{colors.vellum-subtle}"
    textColor: "{colors.ink}"
    typography: "{typography.chip}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "44px"
  segmented-option:
    backgroundColor: "{colors.vellum-surface}"
    textColor: "{colors.ink}"
    typography: "{typography.chip}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "44px"
  icon-button:
    backgroundColor: "{colors.vellum-surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    size: "44px"
  action-pill:
    textColor: "{colors.ink}"
    typography: "{typography.chip}"
    rounded: "{rounded.pill}"
    padding: "2px 10px 2px 8px"
  origin-tag:
    backgroundColor: "{colors.vellum-subtle}"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.inner}"
    padding: "2px 9px"
  notice-warning:
    backgroundColor: "{colors.warning-bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 13px"
  notice-error:
    backgroundColor: "{colors.error-bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 13px"
  notice-ok:
    backgroundColor: "{colors.ok-bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 13px"
  badge-urgent:
    backgroundColor: "{colors.badge-urgent}"
    textColor: "#ffffff"
    rounded: "{rounded.pill}"
    height: "20px"
  mode-radio:
    backgroundColor: "{colors.vellum-surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "11px 12px"
  mode-radio-checked:
    backgroundColor: "{colors.vellum-tint}"
    textColor: "{colors.ink}"
---

# Design System: Expensive Mini Savings

## Overview

**Creative North Star: "The Household Balance Sheet"**

An honest German household energy balance sheet designed for `Automatisch` daily operation, putting the planner's core equation (current grid price versus the marginal value of 1 kWh in the battery) and the 36-hour schedule together in plain sight while tucking rare `Steuerung` mode setup into `Einstellungen`. The page reads like a cooperative's annual statement or a consumer-advice dossier: hairline-ruled sheets on warm mineral vellum, figures set large in tabular numerals, columns that line up vertically, a double rule under the total. It is not a smart-home gadget UI and it no longer borrows Home Assistant's blue: the EMS carries its own world and bridges the HA theme variables to it.

A grounded pine-slate top bar with folder tabs sits over the sheets; the selected tab takes the canvas colour so it reads as the open folder. Every colour means one thing (an action, a data series or a status) and that meaning is also carried by a word, a dot, a dash or a hatch. Density is that of a well-set statement: generous figures, plain German sentences beside them, nothing decorative. Depth is hairlines and tint, almost never shadow. Light and dark themes are both first-class; dark is the same sheet at night, with inks lifted to stay legible, not a neon variant.

**Key Characteristics:**
- Pine-slate sticky header with folder tabs; warm vellum canvas with hairline-bordered sheets (10px corners).
- The equation ledger: flush columns between full-width hairline rules, one column softly tinted.
- Big figures (800 weight, tabular numerals, unit set small and muted beside them).
- Fixed semantic inks: fjord-blue hold, berry grid charge, pine-teal battery value and reserve, marigold PV, iris PV-Boost, sage-to-terracotta prices.
- Status by tinted surface plus full hairline border plus solid dot; never a one-sided bar.
- 44px touch targets everywhere; rectangular controls (8px), round only for pills and badges.

## Colors

Warm mineral neutrals and a deep pine accent frame a set of data inks whose meaning never changes from view to view.

### Primary
- **Pine Header** (pine-header): the sticky top bar background; its border shade (pine-header-border) draws the bottom rule and the outline of the open folder tab. Header text is header-fg, inactive tabs and the status pill text are header-muted.
- **Pine Accent** (pine-accent): primary buttons, the pressed segmented option and checked mode radio (as a border plus a 10 to 14 % tint), toggle tracks, links, caret and the "Jetzt" line in charts. Hover deepens to pine-accent-deep. Selection is the accent at 24 %.

### Secondary (semantic data inks)
- **Value Teal** (value-teal): "Wert einer kWh im Akku", the dashed threshold line over the prices and the tinted middle column of the equation ledger.
- **Reserve Teal** (soc-teal): battery reserve with plan (solid line, 16 % area) and the Akkustand meter. "ohne Plan" uses soc-without-grey, dashed.
- **Fjord Hold** (hold-fjord): "Entladung gesperrt", manual stop banner, preset chips on hover, the von-Hand origin tag and the hatched manual-hold cells.
- **Berry Charge** (charge-berry): "Laden aus dem Netz" and the pending-Freigabe origin tag.
- **Marigold PV** (pv-marigold): PV forecast line with a 26 % area.
- **Iris Boost** (boost-iris): "PV-Boost" lane cells and the PV-Boost bands (18 %) behind the PV chart.
- **Load Slate** (load-slate): household consumption, stepped line.
- **Other action inks**: eigenverbrauch-stone ("Eigenverbrauch"), paused-blue (Angehalten), forced-violet (Erzwungenes Entladen), provider-brick (Anbieter steuert), inverter-other-ochre (Anders eingestellt), no-data-grey (Keine Daten).
- **Price ramp** (price-cheap → price-middle → price-expensive): each quarter-hour price bar is interpolated between mineral sage, ochre amber and brick terracotta relative to the cheapest and most expensive price in view. The same ramp is the gradient under the "Strom jetzt" marker.

### Tertiary (status)
- **Earned Green** (earned-green): money saved, the savings meter, ok notices and the approved tag; measured bars in Ersparnis use the same ink. Its surface is ok-bg.
- **Warning Ochre** (warning-ochre on warning-bg): inverter divergence and outside-control notices, the external origin tag.
- **Error Red** (error-red on error-bg): failures and the error origin tag.
- **Urgent Badge** (badge-urgent): the count of pending Freigabe requests on the Plan tab, white numerals.
- **Focus Blue** (focus-blue): the 2px focus outline, deliberately distinct from the pine accent.

### Neutral
- **Vellum Canvas** (vellum-canvas): page background and the open folder tab.
- **Vellum Surface** (vellum-surface): sheets (cards), buttons, inputs, tooltips.
- **Vellum Subtle** (vellum-subtle): preset chips, neutral origin tags, code, hover fills.
- **Vellum Tint** (vellum-tint): the faint pine-tinted surface of a checked choice.
- **Ink / Ink Muted** (ink, ink-muted): text and secondary text; units, labels and notes are muted.
- **Rule / Rule Strong** (rule, rule-strong): hairlines between ledger rows and columns; control borders and the double total rule use rule-strong.

### Dark theme
Set on `:host([dark])`, same roles: canvas #111615, surface #181f1d, subtle #212a27, tint #192925, header #122923 (border #233c35, fg #edf4f1, muted #a9c8be), ink #e7efec, ink-muted #9eb0a9, rule #2a3532, rule-strong #3c4b47, accent #1f7a68 (hover #258f7a), focus #58a6e8, earned/ok #38b273 on #162820, warning #f0a830 on #2a2214, error #f06b62 on #2b1918, badge #cf3d6e. Chart and pill inks switch together (applyPalette): value #36baa9, reserve #2cb0a0, without-plan #8f9a96, PV #eb9b2f, load #8ea3ab, boost #9472de, measured #38b273, forecast #7b8581; actions Eigenverbrauch #8b9692, hold #4d8fca, charge #e05383, paused #6fa6dc, forced #a577cf, provider #e0695b, no data #56605c, inverter-other #d9a53a. The price ramp is shared by both themes. Full values live in the sidecar.

### Named Rules
**The Fixed Meaning Rule.** An ink belongs to one meaning across every view, chart, pill and legend: fjord blue is always "Entladung gesperrt", berry always "Laden aus dem Netz", iris always "PV-Boost". Never reuse a semantic ink for decoration or a different state.

**The Never Colour Alone Rule.** Every coloured state also carries its German name, a dot, a dash pattern or a hatch: pills name the action, manual holds are hatched, "ohne Plan" and the kWh-value threshold are dashed, the plan voice uses a dashed outline.

**The Tint, Don't Lift Rule.** Emphasis comes from a 7 to 15 % colour-mix tint of the meaning colour plus a 36 to 45 % hairline border, not from shadow, saturation or size jumps. Dark mode lifts the ink, not the surface.

## Typography

**Display Font:** inherited from the Home Assistant theme (Roboto by default; the panel never ships or requests a font)
**Body Font:** the same inherited sans
**Label/Mono Font:** same family; `code` is the browser monospace at 0.85em

**Character:** one humanist sans, worked through weight and size only. Figures are heavy (800) and tight; prose is regular at a readable 1rem with 1.45 to 1.5 leading.

### Hierarchy
- **Display** (800, 2.2rem, 1.1, -0.025em, tabular): the lead figure of a ledger (equation columns, "Seit …" savings total, "Wie geplant"); the manual-stop countdown uses 2.1rem. Phone: 1.7 to 1.9rem.
- **Headline** (800, 1.72rem, 1.16, -0.02em, balanced wrap): the live decision sentence on Plan ("Der Akku hält seine Ladung"). Phone 1.4rem.
- **Figure** (800, 1.75rem, 1.15): secondary ledger figures; KPI values use 700 at 1.7rem; plan and approval totals 1.6 to 1.65rem in earned green. Units inside figures are 0.95 to 0.98rem, 600, muted, with 3px left margin.
- **Title** (700, 1.18rem, 1.25, -0.01em): sheet headings, always with a 22px muted icon; the app title in the header is 1.2rem 700.
- **Body** (400, 1rem, 1.45): reasons and lead text, capped at 74ch (approval text 72ch, notes 65ch).
- **Body small** (0.885rem): descriptions, ledger notes (0.85rem), approval calculations (0.87rem).
- **Label** (600, 0.84rem, muted): ledger labels above figures; table headers are 600 at 0.85rem.
- **Chip** (600, 0.86rem): pills, presets, segmented options; origin tags 0.82rem; tabs 0.94rem (0.82rem on phones).
- **Chart** (12px): axis labels muted, lane and axis names in ink at 600 to 700, tooltip 13px.

### Named Rules
**The Tabular Figures Rule.** Every number that can change or be compared (prices, kWh, €, %, times, tables, countdowns, the header status) is set with tabular numerals so columns and updates never jitter.

**The Small Unit Rule.** A figure's unit ("ct/kWh", "%", "kWh") sits beside it smaller, lighter and muted; the number is the statement.

## Layout

The page is a centred column of sheets, max 1380px wide, with main padding 18px 20px 28px (12px 10px 24px on phones). Sheets stack with 16px gaps. Shared grids use `repeat(auto-fit, minmax(min(100%, 420px), 1fr))`; a sheet can span the full row. On Plan the order is fixed: urgent banners (Freigabe, running manual stop, divergence) only when present; the full-width live balance sheet; the full-width 36-hour chart; then a 1.45fr / 1fr row for "Geplante Aktionen" and Wärmepumpe, collapsing to one column under 940px.

The live balance sheet reads top to bottom: badge plus headline plus status chips (action pill, actor/sync origin tag, calculation time) with the plan total at right; the reason in plain German; the three-column equation ledger "Strom jetzt" | "Wert einer kWh im Akku" (tinted) | "Akkustand", each with its meter; then the footer ("Schaltet automatisch:" or "Als Nächstes:" with pill and savings, then the "Entladung stoppen" presets and the quiet Modus jump).

The generic ledger (Ersparnis, Verlauf, Protokoll) is full-bleed: its top and bottom rules run edge to edge of the card (negative margin of the card's `--pad`) while the first column's text aligns with the card text; columns auto-fit at min 170px. The Plan equation ledger sits inside the card padding.

**Phone behaviour.** At 680px the header tightens: the status pill hides, tab icons hide and all five tabs fit a 360px screen without scrolling. At 720px the live sheet reorders for one reach: reason, then next switch and the stop presets, then the numbers; the equation keeps price and value side by side with Akkustand across both below; the badge shrinks to 42px beside the headline. At 600px card padding drops to 16px.

## Elevation & Depth

Essentially flat. Sheets sit on the canvas with a hairline border and a barely perceptible ambient shadow; hierarchy is carried by rules, tints and type weight. The header separates with an inset bottom hairline, not a shadow. The only lifted surface is the chart tooltip.

### Shadow Vocabulary
- **Sheet** (`box-shadow: 0 1px 2px rgba(22, 34, 30, 0.05)`; dark `0 2px 6px rgba(0, 0, 0, 0.26)`): every card.
- **Tooltip** (`box-shadow: 0 6px 18px rgba(0, 0, 0, 0.14)`): chart tooltips only, on the surface colour with a rule-strong border and 8px corners.
- **Header rule** (`box-shadow: inset 0 -1px 0` header border): the pine bar's bottom edge.

### Named Rules
**The Hairline Not Shadow Rule.** Separate with a 1px rule or a tinted surface. A new surface never gets a stronger shadow than the sheet token; only transient overlays like tooltips lift.

## Shapes

Three nested radii and one round form. Sheets and banners have gently rounded 10px corners; controls (buttons, presets, segmented options, icon buttons, notices, mode radios, steppers, tooltip) 8px; inner tags (origin tags) 6px; code 4px; legend swatches 2px. Meters are 10px tall with 5px ends. Only action pills, the header status pill and the urgent badge are fully round (999px), so a round shape always signals a state label, never a control. Folder tabs are rounded on top only (8px 8px 0 0). Urgent banners use a 1.5px border instead of 1px. The live decision badge is a 50px rounded square (12px) with a white icon on the action ink, 42px with 10px on phones.

## Components

### Buttons
Plain, rectangular, confident; 44px tall everywhere.
- **Shape:** softly rounded rectangle (8px).
- **Primary:** pine accent fill, white 600 label at 0.94rem, 0 18px padding, optional 19px icon with 8px gap. Used for confirming (Freigeben, confirm escalation, start stop).
- **Hover / Focus:** hover deepens to pine-accent-deep over 160ms `cubic-bezier(0.16, 1, 0.3, 1)`; active nudges down 1px; focus is a 2px focus-blue outline at 2px offset; disabled 48 % opacity.
- **Secondary:** surface fill, ink text, rule-strong border; hover fills vellum-subtle and darkens the border to ink-muted.
- **Quiet jump (Modus):** transparent, rule border, muted 0.84rem text with a 17px icon; used for the "Modus: Automatisch" jump to Einstellungen.
- **Icon button:** 44px square, surface with rule-strong border, for date navigation and steppers.

### Chips
- **Action pill:** round, tinted with its action ink at 15 % over the surface, 36 % hairline border, an 8px solid dot in the ink, ink text 600 at 0.86rem. The pill always names the action ("Entladung gesperrt").
- **Origin tag:** 6px corners, 0.82rem 600; neutral (subtle surface, muted text) for generic actors, and tinted variants with ink text: von Hand (fjord), external (warning), pending Freigabe (berry), approved (ok), EMS (pine accent 10 %), error. Planner, executor, user and outside changes stay distinguishable.
- **Preset chips ("Entladung stoppen"):** 8px rectangles on vellum-subtle, min 52px wide, tabular labels (30 min, 1 h, 2 h, 3 h, Andere …); hover and expanded state take a fjord tint and border.
- **Segmented filter:** a row of 8px rectangles; the pressed one (aria-pressed) gets a 14 % pine tint and accent border.

### Cards / Containers
- **Corner Style:** 10px.
- **Background:** vellum-surface on vellum-canvas.
- **Shadow Strategy:** sheet shadow only (see Elevation & Depth).
- **Border:** 1px rule.
- **Internal Padding:** 20px (`--pad`), 16px under 600px. Heading via a sheet head: title left, quiet context or controls right.

### Inputs / Fields
- **Mode radios (Steuerung in Einstellungen):** stacked full-width 8px tiles, 11px 12px padding, an 18px ring dot, bold option name with a muted description. Checked: accent border, 10 % accent tint, dot becomes a 5px accent ring, description turns ink. Moving to more automation asks for confirmation first, with focus placed on the confirm button.
- **Toggle:** 44px bordered button with a 34×20 track; on state gets accent track, accent border and a 12 % tint, and keeps its word label ("Aus"/"An").
- **Stepper:** minus and plus icon buttons around a bold tabular value (min 76 to 84px).
- **Focus:** 2px focus-blue outline, 2px offset, on buttons, tabs, radios, summaries and links.

### Navigation
Sticky pine header: app title at 1.2rem 700 at left, a round translucent status pill at right ("Berechnet 11:28 · Plan 0,64 €", muted with bold white values). Below, folder tabs: 44px tall, 0.94rem 600 with an 18px icon, muted on the pine; hover adds 8 % white; the selected tab takes the canvas colour, ink text at 700 and a header-border outline, merging into the page like an open folder. The urgent badge (20px round, white tabular count) sits inside the Plan tab. Tabs are arrow-key navigable; focus is an inset header-fg outline. On phones icons and the status pill drop away.

### Notices
Tinted surface (warning-bg, error-bg or ok-bg), a full 1px border in the status colour at 36 to 45 %, 8px corners, 10px 13px padding, 0.9rem text and a leading 8px solid dot. Urgent banners (Freigabe request, approved Freigabe, running manual stop) are full sheets with an 8 % tint and a 1.5px border at 38 to 42 % of their tone; the Freigabe banner reads like a voucher: icon, what, why, calculation, and a net amount in earned green behind a vertical rule.

### Equation ledger (signature)
The balance-sheet grammar: flush columns between horizontal hairlines, separated by vertical hairlines, each column a muted label, a display figure with a small unit, a note and optionally a meter. One column, the decisive one, is tinted in its meaning ink (value teal on Plan and Verlauf, earned green on Ersparnis) at about 7 %. Meters are 10px bars on an 11 % ink track; the price meter is the price ramp with a 4px ink marker outlined in the surface; the reserve meter shows the tonight low point as a 3px ink tick.

### Statement list ("Geplante Aktionen")
Rows between hairlines: time in bold tabular, pill and origin tag, amount right-aligned in earned green (negative amounts muted), then the plain reason and a muted "Rechnung:" line. A 3px double rule in rule-strong closes the column above the total ("Ganzer Plan, nach Verlusten und Verschleiß").

### Plan voice
When the battery is not executing what the plan says, the headline reads "Laut Plan: …" and the badge becomes an outline only: 1.5px dashed border and icon in the action ink, no fill. Filled means happening, dashed means intended.

### Chart grammar
- Canvas charts (ECharts) read the theme tokens at render time: ink for names, muted for axis labels (12px), rule-strong axis lines, dashed rule split lines, transparent background, no animation.
- **Plan chart (36 h), four stacked grids sharing one time axis:** (1) quarter-hour price bars (84 % width, 2px top corners) coloured on the price ramp, with "Wert einer kWh im Akku" as a 2.2px dashed stepped value-teal line over them whenever it falls in the price range; the price axis starts below the cheapest price on a 5 ct step. (2) Lanes "Akku" and "Wärmepumpe": one rounded cell per quarter hour in the action ink (PV-Boost in iris, idle in a pale neutral); manual holds carry white diagonal hatch lines and a 12 % fjord band labelled "von Hand gestoppt" over the prices. (3) "Akku-Reserve (%)": plan as a solid 2.8px reserve-teal line with 16 % area, "ohne Plan" as a 1.8px dashed grey line. (4) "PV & Hausverbrauch (kW)": PV as a marigold line with 26 % area, load as a stepped slate line, PV-Boost windows as labelled 18 % iris bands.
- "Jetzt" is a 2px dashed pine-accent vertical; midnights get a thin solid grey line and the tick reads the German weekday and date ("So. 03.01."); other ticks are 24-hour times.
- **Verlauf:** the same language with lanes "Plan" and "Ausgeführt"; manual stops are hatched in the executed lane so von Hand never looks like an EMS hold; measured reserve solid, planned dashed.
- **Ersparnis:** paired bars, measured in earned green against "Vom Plan versprochen" in forecast grey, 3px top corners.
- **Legend:** below a hairline, muted 0.86rem, grouped, with swatches that mirror the mark: square, 3px line, dashed line, hatch, or the price-ramp scale.
- **Tooltip:** surface card, rule-strong border, 8px corners, 10px 13px padding, tabular numerals, a 9px square colour dot before each named value.

## Do's and Don'ts

### Do:
- **Do** take every colour from the tokens; a new action or series needs a named ink in both light and dark sets before it appears.
- **Do** pair every coloured state with its German term verbatim ("Eigenverbrauch", "Entladung gesperrt", "Laden aus dem Netz", "Freigabe", "Wert einer kWh im Akku", "PV-Boost").
- **Do** show a number with its unit, tabular, the unit small and muted beside it.
- **Do** build status as tinted surface plus full hairline border plus dot (notices, pills, tags).
- **Do** use the ledger grammar (flush columns between hairline rules, one tinted decisive column) for any set of comparable figures.
- **Do** hatch manual overrides and dash plan-only or counterfactual values, in charts and in the plan badge.
- **Do** keep every control at least 44px tall and every rectangle on the 10/8/6 radius scale.
- **Do** keep the actor visible: every action row or headline carries an origin tag when someone other than the plan acted or must act.

### Don't:
- **Don't** reintroduce Home Assistant blue (#03a9f4) or HA's default card look; the EMS bridges HA variables to its own tokens.
- **Don't** use a one-sided coloured bar as a notice or card accent; borders go all the way round.
- **Don't** reuse a semantic ink for a different meaning, or signal a state by colour alone.
- **Don't** add stronger shadows, gradients behind sheets or glows; depth is hairlines and tint.
- **Don't** make controls round; 999px is reserved for pills, the status pill and the badge.
- **Don't** put `Steuerung` mode setup back on Plan; Plan keeps only the 1-tap stop presets and the quiet Modus jump.
- **Don't** invent small uppercase labels above headings; a sheet heading is a 1.18rem title with its icon.
