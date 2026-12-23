export type BifangColor = "bifang" | "black" | "orange" | "cyan" | "lavender" | "tomato";
export type BifangFinish = "plush" | "smooth";
export type BifangForm = "mascot" | "chibi";

export interface BifangColorOption {
  key: BifangColor;
  name: string;
  hex: string;
  cushionBg: string;
  note: string;
}

export const BIFANG_COLORS: readonly BifangColorOption[] = [
  { key: "bifang", name: "毕方青", hex: "#2E8C86", cushionBg: "rgba(46, 140, 134, 0.14)", note: "《山海经》特别版" },
  { key: "black", name: "终端黑", hex: "#141414", cushionBg: "rgba(47, 207, 216, 0.13)", note: "经典原版" },
  { key: "orange", name: "暖橙", hex: "#D47628", cushionBg: "rgba(212, 118, 40, 0.15)", note: "暖阳活力" },
  { key: "cyan", name: "湖青", hex: "#07879A", cushionBg: "rgba(7, 135, 154, 0.14)", note: "清透海盐" },
  { key: "lavender", name: "薰衣草", hex: "#A995E8", cushionBg: "rgba(169, 149, 232, 0.18)", note: "数字微光" },
  { key: "tomato", name: "番茄红", hex: "#FF4A2E", cushionBg: "rgba(255, 74, 46, 0.14)", note: "热忱醒目" }
];

export interface Wardrobe {
  color: BifangColor;
  finish: BifangFinish;
  form?: BifangForm;
}

export const defaultWardrobe: Wardrobe = { color: "bifang", finish: "plush", form: "mascot" };

export function isWardrobe(value: unknown): value is Wardrobe {
  return typeof value === "object" && value !== null &&
    "color" in value && BIFANG_COLORS.some(option => option.key === value.color) &&
    "finish" in value && (value.finish === "smooth" || value.finish === "plush") &&
    (!("form" in value) || value.form === undefined || value.form === "mascot" || value.form === "chibi");
}
