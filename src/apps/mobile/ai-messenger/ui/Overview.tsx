import { Canvas, token, View } from "nsh";
import { Copy } from "./Copy";

type OverviewProps = {
  look: "paper" | "celadon" | "blueprint" | "aurora";
  label: string;
  total: number;
  goalLabel: string;
  goal: number;
  unit: string;
  week: number[];
};

export function Overview(p: OverviewProps) {
  const dark = p.look === "blueprint", mint = p.look === "celadon", orbit = p.look === "aurora";
  const ratio = Math.max(0, p.total / p.goal);
  const ink = dark ? "text-primary-foreground" : mint ? "text-accent-foreground" : "text-foreground";
  const format = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);
  const amount = format(p.total);
  const max = Math.max(...p.week, 1);
  return <View testID="native-ui-overview" class={"gap-3 " + (dark ? "bg-primary rounded-3xl p-5" : mint ? "bg-accent rounded-3xl p-5" : orbit ? "bg-card rounded-3xl p-5" : "border-b border-border pb-5")}>
    <View class="flex-row items-center gap-3">
      <View class="min-w-0 flex-1 gap-1">
        <Copy size={14} class={ink}>{p.label}（{p.unit}）</Copy>
        <Copy bold size={amount.length > 10 ? 23 : amount.length > 7 ? 32 : 39} class={ink}>{amount}</Copy>
      </View>
      {orbit ? <View class="w-20 h-20 items-center justify-center">
        <Canvas class="w-20 h-20" draw={(cx) => {
          cx.lineCap = "round"; cx.lineWidth = 7;
          for (const arc of [1, Math.min(ratio, 1)]) {
            cx.strokeStyle = token(arc === 1 && ratio < 1 ? "secondary" : "obf-link");
            cx.beginPath(); cx.arc(40, 40, 34, -Math.PI / 2, (arc * 2 - 0.5) * Math.PI); cx.stroke();
          }
        }}/>
        <View class="absolute"><Copy size={15} bold>{Math.round(ratio * 100)}%</Copy></View>
      </View> : <View class="gap-1 items-end">
        <Canvas style={{ width: 84, height: 42 }} draw={(cx) => {
          const ink = token(dark ? "obf-brand-dot" : mint ? "accent-foreground" : "foreground");
          const y = (value: number) => 38 - Math.max(0, value) / max * 34;
          if (mint) {
            cx.strokeStyle = ink; cx.lineJoin = "round"; cx.lineWidth = 2;
            cx.beginPath(); p.week.forEach((v, i) => i ? cx.lineTo(i * 13 + 3, y(v)) : cx.moveTo(3, y(v))); cx.stroke();
            cx.fillStyle = ink; cx.beginPath(); cx.arc(81, y(p.week[6] ?? 0), 3, 0, Math.PI * 2); cx.fill();
          } else {
            cx.lineCap = "round"; cx.lineWidth = 7;
            p.week.forEach((v, i) => {
              cx.strokeStyle = i === 6 && !dark ? token("obf-link") : ink;
              cx.beginPath(); cx.moveTo(i * 12 + 6, 38); cx.lineTo(i * 12 + 6, y(v) - 0.2); cx.stroke();
            });
          }
        }}/>
        <Copy size={11} class={ink}>近 7 天</Copy>
      </View>}
    </View>
    {!orbit ? <View class={"h-1.5 rounded-full overflow-hidden " + (dark ? "bg-muted-foreground" : mint ? "bg-card" : "bg-border")}>
      <View class={"h-full rounded-full " + (dark ? "bg-obf-brand-dot" : mint ? "bg-accent-foreground" : "bg-primary")}
        style={{ width: (Math.min(1, ratio) * 100 + "%") as `${number}%` }}/>
    </View> : null}
    <View class="flex-row flex-wrap justify-between gap-1">
      <Copy size={13} class={ink}>{p.goalLabel} {format(p.goal)}</Copy>
      <Copy size={13} bold class={ink}>{ratio > 1 ? "超出 " : "剩余 "}{format(Math.abs(p.goal - p.total))} {p.unit}</Copy>
    </View>
  </View>;
}
