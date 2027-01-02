import { LitElement, css, html, type PropertyValues } from "lit";
import { property } from "lit/decorators.js";
import * as echarts from "echarts/core";
import { BarChart, CustomChart, LineChart } from "echarts/charts";
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { cssVar } from "./theme";

echarts.use([
  BarChart,
  LineChart,
  CustomChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  MarkLineComponent,
  MarkAreaComponent,
  CanvasRenderer,
]);

export type ChartOption = echarts.EChartsCoreOption;

/** Define a custom element once (the module can be loaded again after an update). */
export function define(name: string, cls: CustomElementConstructor): void {
  if (!customElements.get(name)) customElements.define(name, cls);
}

/** ECharts in a Lit element: follows the Household Balance Sheet theme tokens and container size. */
export class EmsChart extends LitElement {
  @property({ attribute: false }) option?: ChartOption;
  @property({ type: Number }) height = 300;
  @property({ type: Boolean }) dark = false;
  /** Text alternative for screen readers (what the chart shows, in one or two sentences). */
  @property() label = "";

  private chart?: echarts.ECharts;
  private resizer?: ResizeObserver;

  static styles = css`
    :host {
      display: block;
      width: 100%;
    }
    div {
      width: 100%;
    }
  `;

  render() {
    return html`<div style="height:${this.height}px" role="img" aria-label=${this.label || "Diagramm"}></div>`;
  }

  protected firstUpdated(): void {
    const el = this.renderRoot.querySelector("div") as HTMLDivElement;
    this.chart = echarts.init(el, undefined, { renderer: "canvas" });
    this.resizer = new ResizeObserver(() => this.chart?.resize());
    this.resizer.observe(el);
    this.apply();
  }

  protected updated(changed: PropertyValues): void {
    if (changed.has("height")) this.chart?.resize();
    if (this.chart && (changed.has("option") || changed.has("dark"))) this.apply();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resizer?.disconnect();
    this.chart?.dispose();
    this.chart = undefined;
  }

  connectedCallback(): void {
    super.connectedCallback();
    // re-attached after a tab switch: render again
    if (this.hasUpdated && !this.chart) this.firstUpdated();
  }

  private apply(): void {
    if (!this.chart || !this.option) return;
    const text = cssVar(this, "--ems-ink", cssVar(this, "--primary-text-color", "#16221e"));
    const muted = cssVar(this, "--ems-ink-muted", cssVar(this, "--secondary-text-color", "#4a5b54"));
    const line = cssVar(this, "--ems-rule-strong", cssVar(this, "--divider-color", "rgba(128,128,128,0.3)"));
    const split = cssVar(this, "--ems-rule", "rgba(128,128,128,0.18)");
    const bg = cssVar(this, "--ems-surface", cssVar(this, "--card-background-color", "#fcfbf8"));
    const axes = (a: unknown) =>
      (Array.isArray(a) ? a : a ? [a] : []).map((x: Record<string, any>) => ({
        ...x,
        axisLine: x.axisLine?.show === false ? x.axisLine : { lineStyle: { color: line }, ...x.axisLine },
        splitLine:
          x.splitLine?.show === false
            ? x.splitLine
            : { lineStyle: { color: split, type: "dashed" }, ...x.splitLine },
        axisLabel: {
          color: x.type === "category" && x.gridIndex === 1 ? text : muted,
          fontSize: 12,
          ...x.axisLabel,
          ...(x.type === "category" && x.gridIndex === 1 ? { color: text } : {}),
        },
        nameTextStyle: { color: text, fontSize: 12, ...x.nameTextStyle, ...(x.nameTextStyle?.fontWeight ? { color: text } : {}) },
      }));
    const option = this.option as Record<string, unknown>;
    this.chart.setOption(
      {
        backgroundColor: "transparent",
        // a canvas cannot resolve "inherit": pass the computed family, or text falls back to 10px
        textStyle: { color: text, fontFamily: getComputedStyle(this).fontFamily || "sans-serif", fontSize: 12 },
        animation: false,
        ...option,
        tooltip: {
          backgroundColor: bg,
          borderColor: line,
          borderWidth: 1,
          padding: [10, 13],
          textStyle: { color: text, fontSize: 13 },
          extraCssText:
            "border-radius: 8px; box-shadow: 0 6px 18px rgba(0, 0, 0, 0.14); font-variant-numeric: tabular-nums;",
          confine: true,
          ...(option.tooltip as object),
        },
        legend: option.legend ? { textStyle: { color: muted }, ...(option.legend as object) } : undefined,
        xAxis: axes(option.xAxis),
        yAxis: axes(option.yAxis),
      },
      { notMerge: true },
    );
  }
}
define("ems-chart", EmsChart);

/** Axis defaults that follow the theme. */
export function axisStyle(): Record<string, unknown> {
  return {
    axisLine: { lineStyle: { color: "rgba(128,128,128,0.38)" } },
    axisLabel: { hideOverlap: true },
    splitLine: { lineStyle: { color: "rgba(128,128,128,0.16)", type: "dashed" } },
  };
}
