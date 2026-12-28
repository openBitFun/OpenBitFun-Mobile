export type BifangColor = "bifang" | "black" | "orange" | "cyan" | "lavender" | "tomato";
export type BifangFinish = "plush" | "smooth";
export type BifangForm = "mascot" | "chibi";
export type CompanionAvatarId = "bifang" | "whale" | "dragon" | "scholar" | "starcat";
export type CompanionModelSeries = "plush" | "chibi";

export interface CompanionAvatarOption {
  id: CompanionAvatarId;
  name: string;
  subtitle: string;
  swatchHex: string;
  characterKey?: "deepseek" | "gpt" | "claude" | "gemini";
}

export const COMPANION_AVATARS: readonly CompanionAvatarOption[] = [
  { id: "bifang", name: "经典毕方", subtitle: "山海经原版团子", swatchHex: "#2E8C86" },
  { id: "whale", name: "鲸鱼娘", subtitle: "蕾丝女仆 · 鲸尾", swatchHex: "#2072D8", characterKey: "deepseek" },
  { id: "dragon", name: "白龙娘", subtitle: "龙角 · 银结羽翼", swatchHex: "#B5A8EA", characterKey: "gpt" },
  { id: "scholar", name: "书花娘", subtitle: "橘花丝带 · 星书", swatchHex: "#E87A30", characterKey: "claude" },
  { id: "starcat", name: "星猫娘", subtitle: "猫耳 · 四芒星尾", swatchHex: "#8B88F6", characterKey: "gemini" },
];

export interface CompanionSkinOverride {
  avatar: CompanionAvatarId;
  series: CompanionModelSeries;
}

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
  avatar?: CompanionAvatarId;
  series?: CompanionModelSeries;
  companionSkins?: Record<string, CompanionSkinOverride>;
}

export const defaultWardrobe: Wardrobe = {
  color: "bifang",
  finish: "plush",
  form: "mascot",
  avatar: "bifang",
  series: "plush",
};

const VALID_AVATARS = new Set<string>(["bifang", "whale", "dragon", "scholar", "starcat"]);
const VALID_SERIES = new Set<string>(["plush", "chibi"]);

export function avatarIdForCharacter(character?: string): CompanionAvatarId {
  switch (character) {
    case "deepseek":
    case "whale":
      return "whale";
    case "gpt":
    case "dragon":
      return "dragon";
    case "claude":
    case "scholar":
      return "scholar";
    case "gemini":
    case "starcat":
      return "starcat";
    default:
      return "bifang";
  }
}

export function characterKeyForAvatar(avatar: CompanionAvatarId): "deepseek" | "gpt" | "claude" | "gemini" | undefined {
  switch (avatar) {
    case "whale": return "deepseek";
    case "dragon": return "gpt";
    case "scholar": return "claude";
    case "starcat": return "gemini";
    default: return undefined;
  }
}

function isValidSkinMap(value: unknown): boolean {
  if (value === undefined) return true;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every(
    entry =>
      typeof entry === "object" &&
      entry !== null &&
      "avatar" in entry &&
      typeof entry.avatar === "string" &&
      VALID_AVATARS.has(entry.avatar) &&
      "series" in entry &&
      typeof entry.series === "string" &&
      VALID_SERIES.has(entry.series),
  );
}

export function isWardrobe(value: unknown): value is Wardrobe {
  return typeof value === "object" && value !== null &&
    "color" in value && BIFANG_COLORS.some(option => option.key === value.color) &&
    "finish" in value && (value.finish === "smooth" || value.finish === "plush") &&
    (!("form" in value) || value.form === undefined || value.form === "mascot" || value.form === "chibi") &&
    (!("avatar" in value) || value.avatar === undefined || (typeof value.avatar === "string" && VALID_AVATARS.has(value.avatar))) &&
    (!("series" in value) || value.series === undefined || (typeof value.series === "string" && VALID_SERIES.has(value.series))) &&
    (!("companionSkins" in value) || isValidSkinMap(value.companionSkins));
}
