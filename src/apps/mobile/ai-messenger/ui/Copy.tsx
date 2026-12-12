import { Text, type JSX } from "nsh";

export function Copy(p: { children?: JSX.Element; size?: number; muted?: boolean; lines?: number; bold?: boolean; class?: string }) {
  return <Text class={`${p.muted ? "text-muted-foreground" : "text-foreground"} ${p.class ?? ""}`} style={{
    numberOfLines: p.lines, fontSize: p.size ?? 15, fontWeight: p.bold ? "600" : "400", lineHeight: (p.size ?? 15) * 1.45
  }}>{p.children}</Text>;
}
