import { platform, Text, type JSX } from "nsh";

export function Copy(p: { children?: JSX.Element; size?: number; muted?: boolean; lines?: number; bold?: boolean; class?: string }) {
  const color = () => platform.os === "ios"
    ? (p.muted ? "text-label-secondary" : "text-label")
    : (p.muted ? "text-muted-foreground" : "text-foreground");
  return <Text allowFontScaling class={`${color()} ${p.class ?? ""}`} style={{
    numberOfLines: p.lines, fontSize: p.size ?? 15, fontWeight: p.bold ? "600" : "400", lineHeight: (p.size ?? 15) * (platform.os === "ios" ? 1.32 : 1.45)
  }}>{p.children}</Text>;
}
