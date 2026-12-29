export type BifangColor = "bifang" | "black" | "orange" | "cyan" | "lavender" | "tomato";
export type BifangFinish = "plush" | "smooth";
export type BifangForm = "mascot" | "chibi";
export type CompanionAvatarId = "bifang" | "whale" | "dragon" | "scholar" | "starcat";
export type CompanionModelSeries = "plush" | "chibi";
export type PlayerAvatarId = "female-a" | "female-b" | "female-e" | "male-a" | "male-c" | "male-f";

export type HairStyleId = "bob" | "fluffy" | "buns" | "ponytail" | "parted" | "long" | "twintails" | "wolf";
export type FaceStyleId = "classic" | "sparkle" | "gentle" | "sleepy" | "button" | "freckles";
export type OutfitStyleId = "cardigan" | "hoodie" | "overalls" | "sailor" | "vest" | "dress" | "jacket" | "postman";
export type AccessoryId = "none" | "glasses" | "beret" | "sunhat" | "hairpin" | "catears" | "headphones" | "postcap";

export interface NamedChoice<T extends string> {
  id: T;
  name: string;
}

export interface ColorSwatch {
  id: string;
  name: string;
  hex: string;
}

export interface OutfitPalette {
  id: string;
  name: string;
  topHex: string;
  bottomHex: string;
  accentHex: string;
  shoeHex: string;
}

export const HAIR_STYLES: readonly NamedChoice<HairStyleId>[] = [
  { id: "bob", name: "齐刘海波波" },
  { id: "fluffy", name: "蓬松短发" },
  { id: "buns", name: "元气双丸子" },
  { id: "ponytail", name: "高马尾" },
  { id: "parted", name: "温柔中分卷" },
  { id: "long", name: "海风长直发" },
  { id: "twintails", name: "元气双马尾" },
  { id: "wolf", name: "层次微卷短" },
];

export const FACE_STYLES: readonly NamedChoice<FaceStyleId>[] = [
  { id: "classic", name: "元气圆眼" },
  { id: "sparkle", name: "星光大眼" },
  { id: "gentle", name: "弯弯笑眼" },
  { id: "sleepy", name: "慵懒萌眼" },
  { id: "button", name: "豆豆简眼" },
  { id: "freckles", name: "雀斑笑脸" },
];

export const OUTFIT_STYLES: readonly NamedChoice<OutfitStyleId>[] = [
  { id: "cardigan", name: "针织开衫" },
  { id: "hoodie", name: "连帽卫衣" },
  { id: "overalls", name: "海岛背带裤" },
  { id: "sailor", name: "学院水手裙" },
  { id: "vest", name: "毛衣背心" },
  { id: "dress", name: "泡泡袖连衣裙" },
  { id: "jacket", name: "海风棒球服" },
  { id: "postman", name: "小岛邮差" },
];

export const ACCESSORY_STYLES: readonly NamedChoice<AccessoryId>[] = [
  { id: "none", name: "无配饰" },
  { id: "glasses", name: "圆框眼镜" },
  { id: "beret", name: "贝雷帽" },
  { id: "sunhat", name: "海边草帽" },
  { id: "hairpin", name: "星芒发夹" },
  { id: "catears", name: "星绒猫耳" },
  { id: "headphones", name: "复古耳机" },
  { id: "postcap", name: "飞信邮差帽" },
];

export const SKIN_TONES: readonly ColorSwatch[] = [
  { id: "porcelain", name: "瓷雪白", hex: "#FFE6D8" },
  { id: "ivory", name: "暖象牙", hex: "#F7D4BA" },
  { id: "peach", name: "蜜桃肌", hex: "#EEBC97" },
  { id: "wheat", name: "暖麦色", hex: "#D89C72" },
  { id: "caramel", name: "焦糖棕", hex: "#AE714B" },
  { id: "cocoa", name: "可可深", hex: "#7D4D34" },
];

export const HAIR_COLORS: readonly ColorSwatch[] = [
  { id: "chestnut", name: "栗子棕", hex: "#6E4730" },
  { id: "caramel", name: "焦糖棕", hex: "#A46538" },
  { id: "cream", name: "奶霜金", hex: "#E8C478" },
  { id: "obsidian", name: "墨曜黑", hex: "#2B2E38" },
  { id: "sakura", name: "樱花粉", hex: "#EC9BB4" },
  { id: "mist-blue", name: "雾霾蓝", hex: "#6A93C6" },
  { id: "matcha", name: "抹茶绿", hex: "#6EA383" },
  { id: "nebula", name: "星云紫", hex: "#9A86D9" },
];

export const EYE_COLORS: readonly ColorSwatch[] = [
  { id: "amber", name: "琥珀棕", hex: "#6E4A35" },
  { id: "sky", name: "星空蓝", hex: "#4A80C4" },
  { id: "emerald", name: "翡翠绿", hex: "#4B9B76" },
  { id: "violet", name: "紫罗兰", hex: "#8A6FD1" },
  { id: "rose", name: "玫瑰粉", hex: "#D46D8A" },
  { id: "onyx", name: "曜石黑", hex: "#262A34" },
];

export const OUTFIT_PALETTES: readonly OutfitPalette[] = [
  { id: "seasalt", name: "海盐青", topHex: "#3E9C94", bottomHex: "#465B72", accentHex: "#F4C55E", shoeHex: "#694633" },
  { id: "harbor", name: "港湾蓝", topHex: "#437C99", bottomHex: "#364261", accentHex: "#EB694A", shoeHex: "#93583D" },
  { id: "butter", name: "奶油黄", topHex: "#E8BD5B", bottomHex: "#5B6F88", accentHex: "#FBF7EC", shoeHex: "#7A523B" },
  { id: "coral", name: "珊瑚桃", topHex: "#E68478", bottomHex: "#E7DFD2", accentHex: "#F7D388", shoeHex: "#7C4C3D" },
  { id: "denim", name: "雾蓝牛仔", topHex: "#F5F2EA", bottomHex: "#5A80A8", accentHex: "#D9665B", shoeHex: "#594132" },
  { id: "matcha", name: "森林抹茶", topHex: "#639674", bottomHex: "#DED6C5", accentHex: "#E7B457", shoeHex: "#5A4434" },
  { id: "lavender", name: "薰衣草紫", topHex: "#9A88CF", bottomHex: "#3F4961", accentHex: "#F7C3D4", shoeHex: "#52465E" },
  { id: "oat", name: "燕麦奶茶", topHex: "#C9B093", bottomHex: "#6B5749", accentHex: "#FAF5EB", shoeHex: "#544035" },
  { id: "charcoal", name: "炭黑酷感", topHex: "#3B414D", bottomHex: "#596272", accentHex: "#52C2C4", shoeHex: "#2A2F38" },
];

export interface PlayerCharacter {
  skinColor: string;
  hairStyle: HairStyleId;
  hairColor: string;
  faceStyle: FaceStyleId;
  eyeColor: string;
  outfitStyle: OutfitStyleId;
  outfitPaletteId: string;
  accessory: AccessoryId;
}

export interface PlayerStylePayload {
  skinColor: string;
  hairStyle: HairStyleId;
  hairColor: string;
  faceStyle: FaceStyleId;
  eyeColor: string;
  outfitStyle: OutfitStyleId;
  topColor: string;
  bottomColor: string;
  accentColor: string;
  shoeColor: string;
  accessory: AccessoryId;
}

export const defaultPlayerCharacter: PlayerCharacter = {
  skinColor: SKIN_TONES[1].hex,
  hairStyle: "bob",
  hairColor: HAIR_COLORS[0].hex,
  faceStyle: "sparkle",
  eyeColor: EYE_COLORS[1].hex,
  outfitStyle: "dress",
  outfitPaletteId: "oat",
  accessory: "hairpin",
};

export function resolvePlayerStylePayload(char: PlayerCharacter): PlayerStylePayload {
  const pal = OUTFIT_PALETTES.find(p => p.id === char.outfitPaletteId) ?? OUTFIT_PALETTES[0];
  return {
    skinColor: char.skinColor,
    hairStyle: char.hairStyle,
    hairColor: char.hairColor,
    faceStyle: char.faceStyle,
    eyeColor: char.eyeColor,
    outfitStyle: char.outfitStyle,
    topColor: pal.topHex,
    bottomColor: pal.bottomHex,
    accentColor: pal.accentHex,
    shoeColor: pal.shoeHex,
    accessory: char.accessory,
  };
}

export function randomizePlayerCharacter(): PlayerCharacter {
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];
  return {
    skinColor: pick(SKIN_TONES).hex,
    hairStyle: pick(HAIR_STYLES).id,
    hairColor: pick(HAIR_COLORS).hex,
    faceStyle: pick(FACE_STYLES).id,
    eyeColor: pick(EYE_COLORS).hex,
    outfitStyle: pick(OUTFIT_STYLES).id,
    outfitPaletteId: pick(OUTFIT_PALETTES).id,
    accessory: pick(ACCESSORY_STYLES).id,
  };
}

export interface PlayerAvatarOption {
  id: PlayerAvatarId;
  name: string;
  swatchHex: string;
}

export const PLAYER_AVATARS: readonly PlayerAvatarOption[] = [
  { id: "female-a", name: "元气少女", swatchHex: "#E8824A" },
  { id: "female-b", name: "清新女孩", swatchHex: "#46A89E" },
  { id: "female-e", name: "学院女生", swatchHex: "#8B7DE8" },
  { id: "male-a", name: "阳光少年", swatchHex: "#3B82C4" },
  { id: "male-c", name: "活力男生", swatchHex: "#5BA66B" },
  { id: "male-f", name: "酷酷男孩", swatchHex: "#475569" },
];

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
  playerAvatar?: PlayerAvatarId;
  playerCharacter?: PlayerCharacter;
  avatarCreated?: boolean;
  companionSkins?: Record<string, CompanionSkinOverride>;
}

export const defaultWardrobe: Wardrobe = {
  color: "bifang",
  finish: "plush",
  form: "mascot",
  avatar: "bifang",
  series: "plush",
  playerAvatar: "female-b",
  playerCharacter: defaultPlayerCharacter,
  avatarCreated: false,
};

const VALID_AVATARS = new Set<string>(["bifang", "whale", "dragon", "scholar", "starcat"]);
const VALID_SERIES = new Set<string>(["plush", "chibi"]);
const VALID_PLAYER_AVATARS = new Set<string>(["female-a", "female-b", "female-e", "male-a", "male-c", "male-f"]);
const VALID_HAIR_STYLES = new Set<string>(HAIR_STYLES.map(h => h.id));
const VALID_FACE_STYLES = new Set<string>(FACE_STYLES.map(f => f.id));
const VALID_OUTFIT_STYLES = new Set<string>(OUTFIT_STYLES.map(o => o.id));
const VALID_ACCESSORIES = new Set<string>(ACCESSORY_STYLES.map(a => a.id));
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export function isPlayerCharacter(value: unknown): value is PlayerCharacter {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.skinColor === "string" && HEX_COLOR_RE.test(v.skinColor) &&
    typeof v.hairStyle === "string" && VALID_HAIR_STYLES.has(v.hairStyle) &&
    typeof v.hairColor === "string" && HEX_COLOR_RE.test(v.hairColor) &&
    typeof v.faceStyle === "string" && VALID_FACE_STYLES.has(v.faceStyle) &&
    typeof v.eyeColor === "string" && HEX_COLOR_RE.test(v.eyeColor) &&
    typeof v.outfitStyle === "string" && VALID_OUTFIT_STYLES.has(v.outfitStyle) &&
    typeof v.outfitPaletteId === "string" && OUTFIT_PALETTES.some(p => p.id === v.outfitPaletteId) &&
    typeof v.accessory === "string" && VALID_ACCESSORIES.has(v.accessory)
  );
}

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
    (!("playerAvatar" in value) || value.playerAvatar === undefined || (typeof value.playerAvatar === "string" && VALID_PLAYER_AVATARS.has(value.playerAvatar))) &&
    (!("playerCharacter" in value) || value.playerCharacter === undefined || isPlayerCharacter(value.playerCharacter)) &&
    (!("avatarCreated" in value) || value.avatarCreated === undefined || typeof value.avatarCreated === "boolean") &&
    (!("companionSkins" in value) || isValidSkinMap(value.companionSkins));
}
