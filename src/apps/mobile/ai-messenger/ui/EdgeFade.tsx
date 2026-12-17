import { colorScheme, platform, token, View } from "nsh";

function normalizeHex6(raw: string): string | null {
  const hex = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(hex)) return hex;
  if (/^#[0-9a-fA-F]{8}$/.test(hex)) return hex.slice(0, 7);
  if (/^#[0-9a-fA-F]{3,4}$/.test(hex)) {
    const [, r, g, b] = hex;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return null;
}

function hexAlpha(alpha: number): string {
  return Math.max(0, Math.min(255, Math.round(alpha * 255))).toString(16).padStart(2, "0");
}

function softEdgeGradient(edge: "top" | "bottom", baseHex: string, solidStop: number): string {
  const dir = edge === "top" ? "to bottom" : "to top";
  const s0 = `${baseHex}${hexAlpha(1)}`;
  const s1 = `${baseHex}${hexAlpha(0.94)}`;
  const s2 = `${baseHex}${hexAlpha(0.56)}`;
  const s3 = `${baseHex}${hexAlpha(0)}`;
  return `linear-gradient(${dir}, ${s0} 0%, ${s1} ${solidStop}%, ${s2} 74%, ${s3} 100%)`;
}

export function EdgeFade(p: { edge: "top" | "bottom"; height: number; solidStop?: number }) {
  const anchor = p.edge === "top" ? "absolute left-0 right-0 top-0" : "absolute left-0 right-0 bottom-0";
  const solidStop = () => p.solidStop ?? (p.edge === "top" ? 44 : 42);

  if (platform.os === "ios") {
    const dir = p.edge === "top" ? "to bottom" : "to top";
    return <View class={`${anchor} bg-background`} style={{
      height: p.height,
      pointerEvents: "none",
      backdropFilter: "blur(10px)",
      maskImage: `linear-gradient(${dir}, black 0%, black ${solidStop()}%, rgba(0,0,0,0.55) 72%, transparent 100%)`,
    }}/>;
  }

  const edgeBackground = () => {
    void colorScheme();
    const base = normalizeHex6(token("background"));
    return base ? softEdgeGradient(p.edge, base, solidStop()) : undefined;
  };

  return <View class={anchor} style={{
    height: p.height,
    pointerEvents: "none",
    backgroundImage: edgeBackground(),
  }}/>;
}
