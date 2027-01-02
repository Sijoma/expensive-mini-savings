// Chart options as pure functions of the data, so they can be tested without a browser.

import { axisStyle, type ChartOption } from "./chart";
import { ct, num, time, when } from "./format";
import { ACTIONS, COLORS } from "./theme";
import type { HistoryRow, SlotRow } from "./types";

export const QUARTER_MS = 900_000;

/** Consecutive quarter hours with a matching code → [start, end] intervals in ms. */
export function intervals(starts: number[], match: boolean[]): [number, number][] {
  const out: [number, number][] = [];
  starts.forEach((t, i) => {
    if (!match[i]) return;
    const last = out[out.length - 1];
    if (last && last[1] === t) last[1] = t + QUARTER_MS;
    else out.push([t, t + QUARTER_MS]);
  });
  return out;
}

/** Midnights between the first and last time, for day separators. */
export function midnights(from: number, to: number): number[] {
  const out: number[] = [];
  const d = new Date(from);
  d.setHours(24, 0, 0, 0);
  for (let t = d.getTime(); t < to; t = new Date(t).setDate(new Date(t).getDate() + 1)) out.push(t);
  return out;
}

const dayLines = (from: number, to: number) =>
  midnights(from, to).map((t) => ({
    xAxis: t,
    lineStyle: { color: "rgba(128,128,128,0.42)", type: "solid", width: 1 },
    label: { show: false },
  }));

/** Axis tick text: the time, and the day at midnight ("Di. 10.11."). */
export function tick(ms: number): string {
  const d = new Date(ms);
  if (d.getHours() === 0 && d.getMinutes() === 0) {
    return d.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" }).replace(",", "");
  }
  return time(ms);
}

const PRICE_STOPS: [number, [number, number, number]][] = [
  [0, [40, 132, 86]], // cheap: mineral sage
  [0.5, [214, 148, 22]], // middle: ochre amber
  [1, [200, 70, 50]], // expensive: brick terracotta
];

/** Color of a price between the cheapest and the most expensive one in view (sage → ochre → terracotta). */
export function priceColor(price: number, min: number, max: number): string {
  const t = max > min ? Math.min(1, Math.max(0, (price - min) / (max - min))) : 0.5;
  const upper = PRICE_STOPS.findIndex(([stop]) => t <= stop);
  const [t1, c1] = PRICE_STOPS[Math.max(upper, 1)];
  const [t0, c0] = PRICE_STOPS[Math.max(upper, 1) - 1];
  const f = (t - t0) / (t1 - t0);
  const mix = c0.map((c, i) => Math.round(c + (c1[i] - c) * f));
  return `rgb(${mix.join(",")})`;
}

/** Lower end of the price axis: below the cheapest price, on a 5 ct step (not 0, so the
 * differences between the hours are visible; below 0 when prices are negative). */
export function priceAxisMin(prices: number[]): number {
  const valid = prices.filter((p) => Number.isFinite(p));
  if (!valid.length) return 0;
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  // 30 % of the range below the cheapest price (at least 5 ct), on a 5 ct step: the cheapest hours
  // keep a visible bar height
  return Math.floor((min - Math.max((max - min) * 0.3, 5)) / 5) * 5;
}

/** "günstig", "mittel" or "teuer": thirds of the range between cheapest and most expensive price. */
export function priceLevel(price: number, min: number, max: number): "günstig" | "mittel" | "teuer" {
  const t = max > min ? (price - min) / (max - min) : 0.5;
  return t < 1 / 3 ? "günstig" : t < 2 / 3 ? "mittel" : "teuer";
}

/** The main 36-hour schedule chart:
 * 1. 15-minute prices overlaid with the `Wert einer kWh im Akku` threshold line (when inside the visible price range)
 * 2. Parallel battery and heat-pump action ribbons (with diagonal hatch pattern on manual holds)
 * 3. Planned vs without-plan battery reserve (%)
 * 4. PV forecast, household load, and heat-pump PV-Boost windows. */
export function planOption(
  slots: SlotRow[],
  now: number,
  accent = "#165a4c",
  ink = "#16221e",
  compact = false,
  manual: [number, number][] = [],
): ChartOption {
  if (!slots.length) return {};
  /** Quarter hours held because discharging is stopped by hand (blocks with von_hand). */
  const byHand = (t: number) => manual.some(([from, to]) => from <= t && t < to);
  const first = slots[0][0];
  const last = slots[slots.length - 1][0] + QUARTER_MS;
  const starts = slots.map((s) => s[0]);
  const boost = intervals(
    starts,
    slots.map((s) => s[6] === "pv"),
  );
  const prices = slots.map((s) => s[1]);
  const axisMin = priceAxisMin(prices);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const values = slots.map((s) => s[8]);
  // Show the battery-value threshold line right across the price bars whenever it sits inside the price scale
  const showValueLine = values.some((v) => Number.isFinite(v) && v >= axisMin && v <= max + 5);

  const left = compact ? 44 : 92;
  const right = 14;
  const grids = compact
    ? [
        { top: 28, height: 142, left, right },
        { top: 182, height: 48, left, right },
        { top: 262, height: 86, left, right },
        { top: 380, height: 74, left, right },
      ]
    : [
        { top: 30, height: 168, left, right },
        { top: 210, height: 52, left, right },
        { top: 294, height: 96, left, right },
        { top: 422, height: 82, left, right },
      ];

  const x = (i: number, show: boolean) => ({
    type: "time",
    gridIndex: i,
    min: first,
    max: last,
    ...axisStyle(),
    axisLabel: { show, hideOverlap: true, fontSize: 12, formatter: (v: number) => tick(v) },
    splitLine: { show: false },
    axisPointer: { show: true, label: { show: false } },
  });

  const y = (i: number, name: string, extra: Record<string, unknown>) => ({
    type: "value",
    gridIndex: i,
    name,
    nameLocation: "end",
    nameGap: 10,
    nameTextStyle: { align: "left", padding: [0, 0, 0, -left + 4], fontSize: 12.5, fontWeight: 700, color: ink },
    ...axisStyle(),
    axisLabel: { fontSize: 12 },
    ...extra,
  });

  const nowLine = {
    silent: true,
    symbol: "none",
    data: [
      { xAxis: now, lineStyle: { color: accent, type: "dashed", width: 2 }, label: { show: false } },
      ...dayLines(first, last),
    ],
  };

  const byStart = new Map(slots.map((s) => [s[0], s]));
  const dot = (color: string) =>
    `<span style="display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:6px;background:${color}"></span>`;

  const series: Record<string, unknown>[] = [
    {
      name: "Preis",
      type: "bar",
      xAxisIndex: 0,
      yAxisIndex: 0,
      barWidth: "84%",
      data: slots.map((s) => ({
        value: [s[0] + QUARTER_MS / 2, s[1]],
        itemStyle: { color: priceColor(s[1], min, max), borderRadius: [2, 2, 0, 0] },
      })),
      markLine: nowLine,
      markArea: {
        silent: true,
        itemStyle: { color: ACTIONS.h.color, opacity: 0.12 },
        label: {
          show: true,
          position: "insideTopLeft",
          offset: [8, 4],
          color: ink,
          fontSize: 11.5,
          fontWeight: 600,
          formatter: "von Hand gestoppt",
        },
        data: manual.map(([from, to]) => [{ xAxis: from }, { xAxis: to }]),
      },
    },
  ];

  if (showValueLine) {
    series.push({
      name: "Wert einer kWh im Akku",
      type: "line",
      xAxisIndex: 0,
      yAxisIndex: 0,
      step: "end",
      symbol: "none",
      clip: true,
      z: 4,
      lineStyle: { width: 2.2, type: "dashed", color: COLORS.value },
      itemStyle: { color: COLORS.value },
      data: slots.map((s) => [s[0] + QUARTER_MS / 2, s[8]]),
    });
  }

  series.push(
    stripSeries(
      1,
      slots.flatMap((s) => [
        [s[0], 1, s[5], s[5] === "h" && byHand(s[0]) ? 1 : 0],
        [s[0], 0, s[6] === "pv" ? "pv" : "-", 0],
      ]),
    ),
    {
      name: "Akku mit Plan",
      type: "line",
      xAxisIndex: 2,
      yAxisIndex: 2,
      symbol: "none",
      lineStyle: { width: 2.8, color: COLORS.soc },
      itemStyle: { color: COLORS.soc },
      areaStyle: { color: COLORS.soc, opacity: 0.16 },
      data: slots.map((s) => [s[0] + QUARTER_MS, s[4]]),
      markLine: { ...nowLine, data: nowLine.data.slice(0, 1) },
    },
    {
      name: "Akku ohne Plan",
      type: "line",
      xAxisIndex: 2,
      yAxisIndex: 2,
      symbol: "none",
      lineStyle: { width: 1.8, type: "dashed", color: COLORS.socWithout },
      itemStyle: { color: COLORS.socWithout },
      data: slots.map((s) => [s[0] + QUARTER_MS, s[9]]),
    },
    {
      name: "PV",
      type: "line",
      xAxisIndex: 3,
      yAxisIndex: 3,
      symbol: "none",
      smooth: 0.25,
      lineStyle: { width: 2, color: COLORS.pv },
      itemStyle: { color: COLORS.pv },
      areaStyle: { color: COLORS.pv, opacity: 0.26 },
      data: slots.map((s) => [s[0] + QUARTER_MS / 2, s[2]]),
      markLine: { ...nowLine, data: nowLine.data.slice(0, 1) },
      markArea: {
        silent: true,
        itemStyle: { color: COLORS.boost, opacity: 0.18 },
        label: {
          show: !compact,
          position: "insideTop",
          formatter: "PV-Boost",
          color: ink,
          fontSize: 12,
          fontWeight: 700,
          textBorderWidth: 0,
        },
        data: boost.map(([a, b]) => [{ xAxis: a }, { xAxis: b }]),
      },
    },
    {
      name: "Verbrauch",
      type: "line",
      xAxisIndex: 3,
      yAxisIndex: 3,
      step: "start",
      symbol: "none",
      lineStyle: { width: 1.8, color: COLORS.load },
      itemStyle: { color: COLORS.load },
      data: slots.map((s) => [s[0], s[3]]),
    },
  );

  return {
    grid: grids,
    xAxis: [x(0, false), x(1, false), x(2, false), x(3, true)],
    yAxis: [
      y(0, "Strompreis & Akkuwert (ct/kWh)", {
        splitNumber: 3,
        min: axisMin,
        scale: true,
        axisLabel: { fontSize: 12, hideOverlap: true, showMinLabel: false },
      }),
      {
        type: "category",
        gridIndex: 1,
        data: compact ? ["WP", "Akku"] : ["Wärmepumpe", "Akku"],
        axisTick: { show: false },
        axisLine: { show: false },
        axisLabel: { fontSize: 12, fontWeight: 600, color: ink },
      },
      y(2, "Akku-Reserve (%)", { min: 0, max: 100, interval: 50 }),
      y(3, "PV & Hausverbrauch (kW)", { min: 0, splitNumber: 2 }),
    ],
    axisPointer: { link: [{ xAxisIndex: "all" }] },
    dataZoom: [{ type: "inside", xAxisIndex: [0, 1, 2, 3], minValueSpan: 3 * 3600_000 }],
    tooltip: {
      trigger: "axis",
      formatter: (params: { axisValue: number }[]) => {
        const t = params[0]?.axisValue;
        if (t == null) return "";
        const s = byStart.get(t - (t % QUARTER_MS)) ?? byStart.get(t - QUARTER_MS - (t % QUARTER_MS));
        if (!s) return "";
        const a = ACTIONS[s[5]] ?? ACTIONS.n;
        const charge = s[7] > 0 ? ` · ${num(s[7], 2)} kWh aus dem Netz` : "";
        const wp = s[6] === "pv" ? `<br>${dot(COLORS.boost)}Wärmepumpe im PV-Boost` : "";
        return (
          `<b>${when(s[0])}–${time(s[0] + QUARTER_MS)}</b><br>` +
          `${dot(priceColor(s[1], min, max))}Strom ${ct(s[1])} (${priceLevel(s[1], min, max)})<br>` +
          `${dot(a.color)}${a.name}${s[5] === "h" && byHand(s[0]) ? " (von Hand)" : ""}${charge}<br>` +
          `${dot(COLORS.soc)}Akku ${s[4]} % (ohne Plan ${s[9]} %) · 1 kWh darin ist ${ct(s[8])} wert<br>` +
          `${dot(COLORS.pv)}PV ${num(s[2], 2)} kW · Verbrauch ${num(s[3], 2)} kW${wp}`
        );
      },
    },
    series,
  };
}

/** Color of a strip cell: battery codes, and "pv" / "-" for the heat pump row. */
export function stripColor(code: string): string {
  if (code === "pv") return COLORS.boost;
  if (code === "-") return "rgba(141,148,153,0.24)";
  return (ACTIONS[code] ?? ACTIONS.n).color;
}

/** One colored cell per quarter hour and row: data rows are [start ms, row index, code, hatched?].
 * Hatched cells (manual holds) render crisp diagonal stripes inside the block so state is never color-alone. */
function stripSeries(axis: number, data: unknown[]) {
  return {
    name: "Aktion",
    type: "custom",
    xAxisIndex: axis,
    yAxisIndex: axis,
    encode: { x: 0, y: 1 },
    data,
    renderItem: (_params: unknown, api: any) => {
      const start = api.value(0);
      const row = api.value(1);
      const code = String(api.value(2));
      const hatched = Number(api.value(3)) === 1;
      const [x0, y] = api.coord([start, row]);
      const [x1] = api.coord([start + QUARTER_MS, row]);
      const h = api.size([0, 1])[1] * 0.72;
      const w = Math.max(x1 - x0 - 0.6, 1);
      const top = y - h / 2;
      const baseRect = {
        type: "rect",
        shape: { x: x0, y: top, width: w, height: h, r: 1.5 },
        style: { fill: stripColor(code) },
      };
      if (!hatched || w < 3) return baseRect;
      const children: Record<string, unknown>[] = [baseRect];
      for (let offset = -h; offset < w; offset += 6) {
        children.push({
          type: "line",
          shape: {
            x1: x0 + Math.max(0, offset),
            y1: top + Math.max(0, -offset),
            x2: x0 + Math.min(w, offset + h),
            y2: top + Math.min(h, w - offset),
          },
          style: { stroke: "rgba(255,255,255,0.55)", lineWidth: 1.4 },
        });
      }
      return {
        type: "group",
        children,
      };
    },
  };
}

const ROW_PLAN = 1;
const ROW_DONE = 0;

/** Plan against reality: measured SoC (and planned, if recorded), planned and executed action, price. */
/** Measured codes an outside party caused (not the EMS, not the household in the app). */
const OUTSIDE = new Set(["a", "v"]);

/** Plan against reality. `manual`: [from, to) ms windows of manual stops (from the savings ledger), drawn
 * hatched in the "Ausgeführt" lane so a stop by hand never looks like an EMS hold. */
export function historyOption(rows: HistoryRow[], manual: [number, number][] = []): ChartOption {
  if (!rows.length) return {};
  const byHand = (t: number) => manual.some(([a, b]) => t >= a && t < b);
  const first = rows[0].start;
  const last = rows[rows.length - 1].start + QUARTER_MS;
  const prices = rows.map((r) => r.preis_ct).filter((p): p is number => p != null);
  const priceMin = Math.min(...prices);
  const priceMax = Math.max(...prices);
  const grids = [
    { top: 28, height: 120, left: 74, right: 20 },
    { top: 176, height: 48, left: 74, right: 20 },
    { top: 252, height: 90, left: 74, right: 20 },
  ];
  const x = (i: number, show: boolean) => ({
    type: "time",
    gridIndex: i,
    min: first,
    max: last,
    ...axisStyle(),
    axisLabel: { show, hideOverlap: true, formatter: (v: number) => time(v) },
    splitLine: { show: false },
  });
  const strip: unknown[] = [];
  for (const r of rows) {
    if (r.plan_aktion) strip.push([r.start, ROW_PLAN, r.plan_aktion, 0]);
    if (r.aktion) strip.push([r.start, ROW_DONE, r.aktion, r.aktion === "h" && byHand(r.start) ? 1 : 0]);
  }
  const byStart = new Map(rows.map((r) => [r.start, r]));
  return {
    grid: grids,
    xAxis: [x(0, false), x(1, false), x(2, true)],
    yAxis: [
      { type: "value", gridIndex: 0, name: "Akku %", min: 0, max: 100, interval: 50, ...axisStyle() },
      {
        type: "category",
        gridIndex: 1,
        data: ["Ausgeführt", "Geplant"],
        axisTick: { show: false },
        axisLine: { show: false },
      },
      {
        type: "value",
        gridIndex: 2,
        name: "ct/kWh",
        ...axisStyle(),
        splitNumber: 2,
        min: priceAxisMin(rows.map((r) => r.preis_ct ?? Number.NaN)),
        scale: true,
        // the floor sits off the label step (e.g. 5 under 10): leave it unlabeled instead of colliding
        axisLabel: { hideOverlap: true, showMinLabel: false },
      },
    ],
    axisPointer: { link: [{ xAxisIndex: "all" }] },
    tooltip: {
      trigger: "axis",
      formatter: (params: { axisValue: number }[]) => {
        const t = params[0]?.axisValue;
        if (t == null) return "";
        const r = byStart.get(t - (t % QUARTER_MS));
        if (!r) return "";
        const plan = r.plan_aktion ? ACTIONS[r.plan_aktion]?.name : "–";
        const done = r.aktion
          ? `${ACTIONS[r.aktion]?.name}${r.aktion === "h" && byHand(r.start) ? " (von Hand)" : OUTSIDE.has(r.aktion) ? " (von außen)" : ""}`
          : "–";
        return (
          `<b>${time(r.start)}–${time(r.start + QUARTER_MS)}</b><br>` +
          `Geplant: ${plan}<br>Ausgeführt: ${done}<br>` +
          `Akku: ${r.soc ?? "–"} %${r.plan_soc != null ? ` (Plan ${r.plan_soc} %)` : ""}<br>` +
          `Preis: ${r.preis_ct != null ? ct(r.preis_ct) : "–"} · Netzbezug ${num(r.bezug_kwh ?? 0, 2)} kWh`
        );
      },
    },
    series: [
      {
        name: "Akku (gemessen)",
        type: "line",
        xAxisIndex: 0,
        yAxisIndex: 0,
        symbol: "none",
        lineStyle: { width: 2.5, color: COLORS.soc },
        areaStyle: { color: COLORS.soc, opacity: 0.12 },
        data: rows.map((r) => [r.start + QUARTER_MS, r.soc]),
      },
      {
        name: "Akku (Plan)",
        type: "line",
        xAxisIndex: 0,
        yAxisIndex: 0,
        symbol: "none",
        lineStyle: { width: 1.5, type: "dashed", color: COLORS.soc },
        data: rows.map((r) => [r.start + QUARTER_MS, r.plan_soc]),
      },
      stripSeries(1, strip),
      {
        name: "Preis",
        type: "bar",
        xAxisIndex: 2,
        yAxisIndex: 2,
        barWidth: "85%",
        data: rows.map((r) => ({
          value: [r.start + QUARTER_MS / 2, r.preis_ct],
          itemStyle: { color: r.preis_ct != null ? priceColor(r.preis_ct, priceMin, priceMax) : COLORS.forecast },
        })),
      },
    ],
  };
}

/** Savings per day: measured and forecast (EUR). */
export function savingsOption(days: string[], measured: (number | null)[], forecast: (number | null)[]): ChartOption {
  const first = days.findIndex((_, i) => measured[i] != null || forecast[i] != null);
  if (first > 0) {
    days = days.slice(first);
    measured = measured.slice(first);
    forecast = forecast.slice(first);
  }
  return {
    grid: { top: 14, left: 56, right: 12, bottom: 28 },
    tooltip: {
      trigger: "axis",
      valueFormatter: (v: number | null) => (v == null ? "–" : `${num(v, 2)} €`),
    },
    xAxis: [
      {
        type: "category",
        data: days.map((d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`),
        ...axisStyle(),
        splitLine: { show: false },
      },
    ],
    yAxis: [
      {
        type: "value",
        ...axisStyle(),
        splitNumber: 3,
        axisLabel: { hideOverlap: true, formatter: (v: number) => `${num(v, v % 1 ? 2 : 0)} €` },
      },
    ],
    series: [
      { name: "Gemessen", type: "bar", data: measured, itemStyle: { color: COLORS.measured, borderRadius: [3, 3, 0, 0] } },
      { name: "Vom Plan versprochen", type: "bar", data: forecast, itemStyle: { color: COLORS.forecast, borderRadius: [3, 3, 0, 0] } },
    ],
  };
}

/** Load profile: 24 hourly values in W, the current hour highlighted. */
export function profileOption(profile: number[], hour: number): ChartOption {
  return {
    grid: { top: 12, left: 64, right: 12, bottom: 24 },
    tooltip: { trigger: "axis", valueFormatter: (v: number) => `${num(v, 0)} W` },
    xAxis: [
      {
        type: "category",
        data: profile.map((_, h) => `${h}`),
        ...axisStyle(),
        splitLine: { show: false },
      },
    ],
    yAxis: [
      {
        type: "value",
        ...axisStyle(),
        splitNumber: 3,
        axisLabel: { hideOverlap: true, formatter: (v: number) => `${num(v, 0)} W` },
      },
    ],
    series: [
      {
        type: "bar",
        data: profile.map((v, h) => ({
          value: v,
          itemStyle: { color: COLORS.load, opacity: h === hour ? 1 : 0.55, borderRadius: [3, 3, 0, 0] },
        })),
      },
    ],
  };
}
