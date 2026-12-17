import { View } from "nsh";
import { Bar, Grid, Plot } from "nsh/base/plot";
import { Copy } from "./Copy";

export function WeeklyBars(p: {
  rows: { label: string; value: number }[];
  color?: "accent" | "success" | "warning";
  minimumMax: number;
  unit: string;
}) {
  return <View class="gap-2">
    <Plot data={p.rows} y="value" interactive={false}
      xScale={{ type: "band", paddingInner: 0.45, paddingOuter: 0.225 }}
      yScale={{ type: "linear", domain: [Math.min(0, ...p.rows.map(row => row.value)), Math.max(p.minimumMax, ...p.rows.map(row => row.value))] }}
      class="h-24" accessibilityLabel={p.rows.map(row => row.label + " " + row.value + p.unit).join("，")}>
      <Grid class="stroke-border" />
      <Bar class={p.color === "success" ? "fill-obf-success" : p.color === "warning" ? "fill-obf-warning-ink" : p.color === "accent" ? "fill-obf-link" : "fill-obf-brand-dot"} cornerRadii={{ topLeft: 5, topRight: 5 }} />
    </Plot>
    <View class="flex-row">
      {p.rows.map(row => <View class="flex-1 min-w-0 items-center">
        <Copy muted size={11}>{row.label}</Copy>
      </View>)}
    </View>
  </View>;
}
