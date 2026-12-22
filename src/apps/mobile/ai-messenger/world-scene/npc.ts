import * as THREE from "three";
import type { RoomId, ScenePreset } from "../domain/world.ts";
import type { WorldAgentCharacter, WorldAgentEncounter } from "../domain/worldAgents.ts";
import chibiAtlasUrl from "./assets/chibi_atlas.webp";
import bifangChibiUrl from "./assets/bifang_chibi.webp";

export type AgentNpcActivity =
  | "idle"
  | "walking"
  | "working"
  | "awaiting"
  | "delegating"
  | "talking"
  | "celebrating"
  | "failed"
  | "sleeping"
  | "offline";

export interface AgentNpcDefinition {
  id: string;
  name: string;
  role: string;
  color: string;
  room: RoomId;
  activity: AgentNpcActivity;
  status: string;
  progress?: number;
  character?: WorldAgentCharacter;
  targetAgentId?: string | null;
  isSubagent?: boolean;
  parentNpcId?: string | null;
  updatedAt?: number;
  localPosition: [number, number];
  waypoints?: Array<[number, number]>;
  assetUrl?: string;
}

export interface AgentNpcManagerOptions {
  scene: THREE.Scene;
  camera?: THREE.Camera;
  contactTex: THREE.CanvasTexture;
  onInteract?: (id: string) => void;
  anchorFor?: (id: string) => THREE.Vector3 | undefined;
}

export interface AgentNpcManagerContext {
  activeRoom: RoomId;
  roomX: number;
  fieldMode?: boolean;
  morphMode?: boolean;
  nowSec: number;
}

type ChibiPalette = {
  skin: number;
  hairTop: number;
  hairMid: number;
  hairTip: number;
  eyeLeftDark: number;
  eyeLeftGlow: number;
  eyeRightDark: number;
  eyeRightGlow: number;
  dress: number;
  dressLight: number;
  trim: number;
  accent: number;
  shoe: number;
};

const PALETTES: Record<WorldAgentCharacter, ChibiPalette> = {
  deepseek: {
    skin: 0xfff1e6,
    hairTop: 0x2f5bc4,
    hairMid: 0x417be0,
    hairTip: 0x63bdf7,
    eyeLeftDark: 0x112d66,
    eyeLeftGlow: 0x4dbdff,
    eyeRightDark: 0x112d66,
    eyeRightGlow: 0x4dbdff,
    dress: 0x1f294d,
    dressLight: 0xfafcff,
    trim: 0x5bb2f2,
    accent: 0xe8bf5c,
    shoe: 0x1a2548,
  },
  gpt: {
    skin: 0xfff2ea,
    hairTop: 0xfafaff,
    hairMid: 0xebebf7,
    hairTip: 0xd2d0ee,
    eyeLeftDark: 0x4a3778,
    eyeLeftGlow: 0xc7b3ff,
    eyeRightDark: 0x4a3778,
    eyeRightGlow: 0xc7b3ff,
    dress: 0xffffff,
    dressLight: 0xececf6,
    trim: 0xc4c6e0,
    accent: 0xd8d7ec,
    shoe: 0xdedfee,
  },
  claude: {
    skin: 0xfff0e5,
    hairTop: 0xd95820,
    hairMid: 0xe86e2d,
    hairTip: 0xf58a42,
    eyeLeftDark: 0x5c2b0c,
    eyeLeftGlow: 0xf5bd4a,
    eyeRightDark: 0x5c2b0c,
    eyeRightGlow: 0xf5bd4a,
    dress: 0xfaf2e4,
    dressLight: 0x221e26,
    trim: 0xd95520,
    accent: 0xe6b450,
    shoe: 0xf3e8d8,
  },
  gemini: {
    skin: 0xfff1ea,
    hairTop: 0x737eed,
    hairMid: 0xac8cf5,
    hairTip: 0xe296f5,
    eyeLeftDark: 0x6b1032,
    eyeLeftGlow: 0xff6b9e,
    eyeRightDark: 0x6e4306,
    eyeRightGlow: 0xffe058,
    dress: 0x292b63,
    dressLight: 0xf8f8ff,
    trim: 0xa882f5,
    accent: 0xffd45c,
    shoe: 0x34327a,
  },
  generic: {
    skin: 0xfff1e6,
    hairTop: 0x58968f,
    hairMid: 0x73b0a8,
    hairTip: 0x9bd1c8,
    eyeLeftDark: 0x193634,
    eyeLeftGlow: 0x47b0a5,
    eyeRightDark: 0x193634,
    eyeRightGlow: 0x47b0a5,
    dress: 0xf6f0e3,
    dressLight: 0x428781,
    trim: 0xdca95a,
    accent: 0x357570,
    shoe: 0x5e4c3b,
  },
};

const ACTIVITY_LABEL: Record<AgentNpcActivity, string> = {
  idle: "待命",
  walking: "移动中",
  working: "工作中",
  awaiting: "等待确认",
  delegating: "派发子任务",
  talking: "交流中",
  celebrating: "刚刚完成",
  failed: "遇到问题",
  sleeping: "休息中",
  offline: "暂时离线",
};

const STATUS_COLOR: Record<AgentNpcActivity, string> = {
  idle: "#79d2b0",
  walking: "#9bb7ff",
  working: "#3b9eff",
  awaiting: "#f59e0b",
  delegating: "#a78bfa",
  talking: "#2ec4b6",
  celebrating: "#22c55e",
  failed: "#ef4444",
  sleeping: "#94a3b8",
  offline: "#64748b",
};

// Activity-driven multi-agent slot pools (max 6 active ground Agents on screen).
const MAX_VISIBLE_GROUND = 6;

type SceneSlots = {
  work: ReadonlyArray<readonly [number, number, boolean]>;
  awaiting: ReadonlyArray<readonly [number, number]>;
  celebrating: ReadonlyArray<readonly [number, number]>;
  failed: ReadonlyArray<readonly [number, number]>;
  rest: ReadonlyArray<readonly [number, number]>;
  offline: ReadonlyArray<readonly [number, number]>;
  avoidTable: boolean;
};

const CABIN_SLOTS: SceneSlots = {
  work: [
    [2.18, -0.78, true],   // Studio main computer desk (clear of swivel chair)
    [1.56, -0.56, false],  // Studio aux left
    [2.34, 0.14, false],   // Studio aux front
    [2.46, -0.34, false],  // Studio bookshelf side
    [-1.02, -0.22, false], // Cabin tea table left
    [0.36, -0.35, false],  // Cabin tea table right
    [-2.38, -0.42, false], // Cabin corkboard / calendar
    [-1.55, 2.02, false],  // Garden veranda deck
  ],
  awaiting: [
    [-0.56, 1.98],
    [0.18, 1.92],
    [1.02, 1.84],
    [0.42, 0.86],
  ],
  celebrating: [
    [1.42, 1.92],
    [0.68, 2.26],
    [-0.42, 2.24],
    [0.05, 0.72],
  ],
  failed: [
    [-1.25, 1.88],
    [0.68, 2.26],
    [-0.42, 2.24],
    [1.56, 0.24],
  ],
  rest: [
    [-1.48, -0.28],
    [-0.22, -1.28],
    [1.12, -0.05],
    [-1.05, 0.22],
    [-1.25, 1.88],
    [0.68, 2.26],
    [-0.42, 2.24],
    [1.56, 0.24],
  ],
  offline: [
    [-2.55, 1.48],
    [2.52, 0.88],
    [-2.42, 0.15],
    [2.48, 2.48],
  ],
  avoidTable: true,
};

const OFFICE_SLOTS: SceneSlots = {
  work: [
    [1.60, -0.18, true],   // Collaborative island front-center (unobstructed!)
    [1.52, 1.56, true],    // Deep-focus dual-monitor sprint desk (front-right)
    [0.58, -1.62, true],   // Island back-left
    [1.86, -1.62, true],   // Island back-right
    [0.32, 0.25, false],   // Open collab spot
    [0.38, 1.15, false],   // Studio open mid
  ],
  awaiting: [
    [-1.48, -0.38],        // Briefing tablet stand beside Kanban board
    [-1.36, 0.35],
    [-0.62, 0.12],
    [-1.82, 0.35],
  ],
  celebrating: [
    [-0.88, 1.48],         // Sage-teal kilim lounge rug, unobstructed (u = -2.36)!
    [0.22, 1.62],
    [-0.85, 2.40],         // Sky-terrace teak balcony deck!
    [0.65, 2.42],
  ],
  failed: [
    [2.06, 2.18],          // Wide-open front-right corner (u = -0.12, zero overlap!)
    [-0.15, 2.38],
    [0.62, 0.58],
    [-1.52, -1.05],
  ],
  rest: [
    [0.36, 1.48],
    [-1.62, -1.08],
    [-0.85, 2.42],
    [0.52, 2.42],
    [-0.88, 1.18],
    [-0.22, 0.65],
  ],
  offline: [
    [-2.32, 2.08],
    [-2.32, 1.42],
    [2.38, 2.46],
    [-2.32, 2.48],
  ],
  avoidTable: false,
};

function activityPriority(activity: AgentNpcActivity): number {
  switch (activity) {
    case "awaiting": return 100;
    case "failed": return 90;
    case "delegating": return 80;
    case "talking": return 70;
    case "working": return 60;
    case "celebrating": return 50;
    case "walking": return 40;
    case "idle": return 30;
    case "sleeping": return 20;
    case "offline": return 10;
  }
}

function resolveCharacter(def: AgentNpcDefinition): WorldAgentCharacter {
  if (def.character) return def.character;
  const key = `${def.id} ${def.name} ${def.role}`.toLowerCase();
  if (/(deepseek|鲸|小鲸)/.test(key)) return "deepseek";
  if (/(claude|克劳德|大小姐)/.test(key)) return "claude";
  if (/(gemini|双子|星娘)/.test(key)) return "gemini";
  if (/(chatgpt|openai|\bgpt\b|龙娘)/.test(key)) return "gpt";
  return "generic";
}

function floorYAt(x: number, z: number, preset: ScenePreset = "cozy-cabin"): number {
  if (preset === "ai-office") return 0.03;
  return z >= 1.18 ? 0.015 : 0.03 + (x > -1.58 && x < 0.68 && z > -1.18 && z < 0.68 ? 0.026 : 0);
}

function hash(value: string): number {
  let result = 0;
  for (let i = 0; i < value.length; i++) result = (result * 31 + value.charCodeAt(i)) >>> 0;
  return result;
}

type SpriteFrame = 0 | 1 | 2 | 3 | 4 | 5; // 0=idle, 1=blink, 2=walk, 3=work, 4=wave, 5=celebrate

const SPRITE_ROWS: Partial<Record<WorldAgentCharacter, number>> = {
  deepseek: 0,
  gpt: 1,
  claude: 2,
  gemini: 3,
};

const BIFANG_FRAME_CELLS: Record<SpriteFrame, [number, number]> = {
  0: [0, 0],
  1: [1, 0],
  2: [2, 0],
  3: [0, 1],
  4: [1, 1],
  5: [2, 1],
};

function applySpriteUv(geom: THREE.PlaneGeometry, col: number, row: number, cols: number, rows: number) {
  const uv = geom.attributes.uv as THREE.BufferAttribute;
  const insetX = 8 / 512;
  const insetTop = 4 / 512;
  const insetBot = 12 / 512;
  const uMin = (col + insetX) / cols;
  const uMax = (col + 1 - insetX) / cols;
  const vTop = 1 - (row + insetTop) / rows;
  const vBot = 1 - (row + 1 - insetBot) / rows;
  const segW = 4;
  const segH = 6;
  let idx = 0;
  for (let iy = 0; iy <= segH; iy++) {
    const h = 1 - iy / segH;
    for (let ix = 0; ix <= segW; ix++) {
      const fx = ix / segW;
      uv.setXY(idx++, uMin + fx * (uMax - uMin), vBot + h * (vTop - vBot));
    }
  }
  uv.needsUpdate = true;
}

function selectAgentFrame(activity: AgentNpcActivity, nowSec: number, phase: number, isMoving: boolean): SpriteFrame {
  if (isMoving) return ((nowSec * 4.6 + phase) % 1) < 0.52 ? 2 : 0;
  if (activity === "sleeping") return 1;
  if (activity === "working") return 3;
  if (activity === "awaiting" || activity === "delegating" || activity === "talking") return 4;
  if (activity === "walking") return ((nowSec * 4.2 + phase) % 1) < 0.52 ? 2 : 0;
  if (activity === "celebrating") return 5;
  const cycle = (nowSec + phase * 1.7) % 4.6;
  return cycle > 4.44 ? 1 : 0;
}

let sharedAtlasTex: THREE.Texture | null = null;
function getChibiAtlasTexture(): THREE.Texture {
  if (!sharedAtlasTex) {
    const loader = new THREE.TextureLoader();
    const tex = loader.load(chibiAtlasUrl);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.flipY = true;
    sharedAtlasTex = tex;
  }
  return sharedAtlasTex;
}

type BuiltNpcVisual = {
  group: THREE.Group;
  isSprite: boolean;
  spriteGeom?: THREE.PlaneGeometry;
  spriteRow?: number;
  spriteMat?: THREE.MeshStandardMaterial;
  headGroup?: THREE.Group;
  leftArm?: THREE.Group;
  rightArm?: THREE.Group;
  eyes: THREE.Group[];
  hitBox: THREE.Mesh;
};

function buildChibiSprite(row: number): BuiltNpcVisual {
  const group = new THREE.Group();
  const geom = new THREE.PlaneGeometry(1.04, 1.04, 4, 6);
  geom.translate(0, 0.52, 0);

  const pos = geom.attributes.position as THREE.BufferAttribute;
  const uv = geom.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const fx = uv.getX(i);
    const h = uv.getY(i);
    const bulge = Math.sin(fx * Math.PI) * Math.sin(Math.pow(h, 0.75) * Math.PI * 0.92) * 0.115;
    pos.setZ(i, bulge);
  }
  pos.needsUpdate = true;
  applySpriteUv(geom, 0, row, 6, 4);
  geom.computeVertexNormals();

  const atlasTex = getChibiAtlasTexture();
  const spriteMat = new THREE.MeshStandardMaterial({
    map: atlasTex,
    emissiveMap: atlasTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.24,
    transparent: true,
    alphaTest: 0.02,
    roughness: 0.76,
    metalness: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geom, spriteMat);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({
    map: atlasTex,
    alphaTest: 0.35,
    depthPacking: THREE.RGBADepthPacking,
  });
  mesh.renderOrder = 2;
  group.add(mesh);

  const hitBox = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 1.02, 10),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitBox.position.y = 0.51;
  group.add(hitBox);

  return { group, isSprite: true, spriteGeom: geom, spriteRow: row, spriteMat, eyes: [], hitBox };
}

function buildGenericFallbackMesh(): BuiltNpcVisual {
  const p = PALETTES.generic;
  const group = new THREE.Group();
  const mat = (color: number, roughness = 0.78) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.04 });

  const skinMat = mat(p.skin, 0.76);
  const hairTopMat = mat(p.hairTop, 0.64);
  const dressMat = mat(p.dress, 0.80);
  const trimMat = mat(p.trim, 0.45);
  const shoeMat = mat(p.shoe, 0.68);
  const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  for (const side of [-1, 1] as const) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.040, 0.08, 6, 12), skinMat);
    leg.position.set(side * 0.062, 0.095, 0);
    leg.castShadow = true;
    const shoe = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), shoeMat);
    shoe.scale.set(0.95, 0.68, 1.28);
    shoe.position.set(side * 0.062, 0.036, 0.018);
    shoe.castShadow = true;
    group.add(leg, shoe);
  }

  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.200, 0.22, 18), dressMat);
  skirt.position.set(0, 0.23, 0);
  skirt.castShadow = true;
  skirt.receiveShadow = true;
  const hem = new THREE.Mesh(new THREE.TorusGeometry(0.196, 0.014, 8, 22), trimMat);
  hem.rotation.x = Math.PI / 2;
  hem.position.set(0, 0.128, 0);
  const bodice = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.105, 0.14, 14), dressMat);
  bodice.position.set(0, 0.37, 0);
  bodice.castShadow = true;
  group.add(skirt, hem, bodice);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.115, 0.405, 0);
  const rightArm = new THREE.Group();
  rightArm.position.set(0.115, 0.405, 0);
  for (const [arm, side] of [[leftArm, -1], [rightArm, 1]] as const) {
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.09, 6, 10), dressMat);
    forearm.position.set(side * 0.032, -0.08, 0.01);
    forearm.rotation.z = side * 0.28;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.030, 8, 8), skinMat);
    hand.position.set(side * 0.052, -0.14, 0.02);
    arm.add(forearm, hand);
    group.add(arm);
  }

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.62, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.214, 18, 14), skinMat);
  head.scale.set(1.06, 0.94, 0.99);
  head.castShadow = true;
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.236, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairTopMat,
  );
  hairCap.scale.set(1.06, 0.96, 1.04);
  hairCap.position.set(0, 0.024, -0.012);
  headGroup.add(head, hairCap);

  const eyes: THREE.Group[] = [];
  for (const side of [-1, 1] as const) {
    const eye = new THREE.Group();
    eye.position.set(side * 0.078, -0.020, 0.184);
    eye.rotation.y = side * 0.20;
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.039, 10, 8), mat(p.eyeLeftDark, 0.25));
    iris.scale.set(1, 1.28, 0.30);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.013, 6, 6), whiteMat);
    shine.position.set(-0.013, 0.020, 0.018);
    eye.add(iris, shine);
    headGroup.add(eye);
    eyes.push(eye);
  }
  group.add(headGroup);

  const hitBox = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, 0.94, 10),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitBox.position.y = 0.47;
  group.add(hitBox);

  return { group, isSprite: false, headGroup, leftArm, rightArm, eyes, hitBox };
}

function buildNpcVisual(character: WorldAgentCharacter): BuiltNpcVisual {
  const row = SPRITE_ROWS[character];
  return row !== undefined ? buildChibiSprite(row) : buildGenericFallbackMesh();
}

type NpcRecord = AgentNpcDefinition & {
  character: WorldAgentCharacter;
  root: THREE.Group;
  body: THREE.Group;
  isSprite: boolean;
  spriteGeom?: THREE.PlaneGeometry;
  spriteRow?: number;
  currentFrame: SpriteFrame;
  spriteMat?: THREE.MeshStandardMaterial;
  headGroup?: THREE.Group;
  leftArm?: THREE.Group;
  rightArm?: THREE.Group;
  eyes: THREE.Group[];
  hitBox: THREE.Mesh;
  flipX: boolean;
  flipBlend: number;
  label: THREE.Sprite;
  labelMaterial: THREE.SpriteMaterial;
  labelTex: THREE.CanvasTexture;
  shadow: THREE.Mesh;
  halo: THREE.Mesh;
  holoTerminal: THREE.Group;
  awaitBadge: THREE.Group;
  failCloud: THREE.Group;
  celebrateStars: THREE.Group;
  sleepZzz: THREE.Group;
  usesHoloTerminal: boolean;
  isFairy: boolean;
  fairyCore?: THREE.Mesh;
  fairyWingL?: THREE.Mesh;
  fairyWingR?: THREE.Mesh;
  fairyRing?: THREE.Mesh;
  fairyTrail?: THREE.Mesh[];
  tetherLine?: THREE.Line;
  tetherGeom?: THREE.BufferGeometry;
  tetherMat?: THREE.LineBasicMaterial;
  slotIndex: number;
  target: THREE.Vector3;
  waypointIndex: number;
  pause: number;
  lastLabel: string;
  previousActivity: AgentNpcActivity | null;
  restoreAt: number;
};

type EncounterRecord = WorldAgentEncounter & {
  line: THREE.Line;
  lineGeometry: THREE.BufferGeometry;
  lineMaterial: THREE.LineBasicMaterial;
  bubble: THREE.Sprite;
  bubbleTexture: THREE.CanvasTexture;
};

const FAIRY_GEM_COLORS: Record<WorldAgentCharacter, number> = {
  deepseek: 0x67d4f8, // luminous sky-aqua
  gpt: 0x5eead4,      // luminous mint-jade
  claude: 0xfdba74,   // luminous peach-amber
  gemini: 0xc4b5fd,   // luminous starlight-lilac
  generic: 0x7de0cf,  // luminous teal-pearl
};

function makeFairyLabelTexture(name: string, activity: AgentNpcActivity) {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 64;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(255, 252, 246, 0.96)";
  ctx.beginPath();
  ctx.roundRect(5, 7, 310, 50, 25);
  ctx.fill();
  ctx.strokeStyle = STATUS_COLOR[activity];
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = STATUS_COLOR[activity];
  ctx.font = "700 24px -apple-system, sans-serif";
  ctx.fillText("✦", 18, 41);
  ctx.fillStyle = "#2b211a";
  ctx.font = "700 24px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
  ctx.fillText(name.slice(0, 10), 46, 41);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildSubagentFairyVisual(character: WorldAgentCharacter): {
  group: THREE.Group;
  core: THREE.Mesh;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
  ring: THREE.Mesh;
  trail: THREE.Mesh[];
  hitBox: THREE.Mesh;
  accentHex: number;
} {
  const accentHex = FAIRY_GEM_COLORS[character] ?? FAIRY_GEM_COLORS.generic;
  const group = new THREE.Group();

  // Jewel-toned luminous round chibi-spirit orb body
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.138, 16, 12),
    new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 0.48,
      roughness: 0.22,
      metalness: 0.08,
    }),
  );
  core.scale.set(1.0, 0.92, 1.0);

  // Soft translucent outer aura shell
  const glowShell = new THREE.Mesh(
    new THREE.SphereGeometry(0.178, 14, 10),
    new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
  );
  group.add(core, glowShell);

  // Cute camera-facing glossy eyes + pink blush cheeks
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x221c2c });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const blushMat = new THREE.MeshBasicMaterial({ color: 0xff8fab, transparent: true, opacity: 0.85 });
  for (const side of [-1, 1] as const) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), eyeMat);
    eye.position.set(side * 0.045, 0.008, 0.126);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 6, 4), glintMat);
    glint.position.set(side * 0.045 + 0.006, 0.016, 0.144);
    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.019, 8, 6), blushMat);
    blush.scale.set(1.3, 0.65, 0.35);
    blush.position.set(side * 0.075, -0.024, 0.116);
    core.add(eye, glint, blush);
  }

  // Double-pair translucent pixie wings
  const upperShape = new THREE.Shape();
  upperShape.moveTo(0, 0);
  upperShape.quadraticCurveTo(0.14, 0.15, 0.21, 0.07);
  upperShape.quadraticCurveTo(0.22, -0.02, 0.04, -0.02);
  upperShape.closePath();
  const lowerShape = new THREE.Shape();
  lowerShape.moveTo(0, -0.02);
  lowerShape.quadraticCurveTo(0.12, -0.04, 0.12, -0.12);
  lowerShape.quadraticCurveTo(0.04, -0.14, 0, -0.05);
  lowerShape.closePath();
  const wingMat = new THREE.MeshBasicMaterial({
    color: 0xfffaf2,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const wingL = new THREE.Mesh(new THREE.ShapeGeometry(upperShape), wingMat);
  wingL.add(new THREE.Mesh(new THREE.ShapeGeometry(lowerShape), wingMat));
  wingL.position.set(-0.085, 0.02, -0.04);
  wingL.scale.x = -1;
  const wingR = new THREE.Mesh(new THREE.ShapeGeometry(upperShape), wingMat);
  wingR.add(new THREE.Mesh(new THREE.ShapeGeometry(lowerShape), wingMat));
  wingR.position.set(0.085, 0.02, -0.04);
  group.add(wingL, wingR);

  // Floating golden halo ring above head
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.115, 0.014, 6, 20),
    new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.92 }),
  );
  ring.rotation.x = Math.PI * 0.5;
  ring.position.y = 0.195;
  group.add(ring);

  // 3 trailing starlight sparkle orbs positioned along orbit in update()
  const trail: THREE.Mesh[] = [0, 1, 2].map(i =>
    new THREE.Mesh(
      new THREE.OctahedronGeometry(0.036 - i * 0.008, 0),
      new THREE.MeshBasicMaterial({
        color: i === 0 ? 0xfff3b0 : accentHex,
        transparent: true,
        opacity: 0.88 - i * 0.22,
      }),
    ),
  );

  const hitBox = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 10, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  group.add(hitBox);

  return { group, core, wingL, wingR, ring, trail, hitBox, accentHex };
}

function makeLabelTexture(name: string, _role: string, activity: AgentNpcActivity, _status: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 440;
  canvas.height = 80;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Subtle soft drop shadow + crisp warm frosted-cream pill
  ctx.fillStyle = "rgba(52, 38, 28, 0.16)";
  ctx.beginPath();
  ctx.roundRect(8, 12, 424, 58, 29);
  ctx.fill();

  ctx.fillStyle = "rgba(255, 251, 244, 0.96)";
  ctx.beginPath();
  ctx.roundRect(6, 8, 424, 58, 29);
  ctx.fill();
  ctx.strokeStyle = STATUS_COLOR[activity];
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = STATUS_COLOR[activity];
  ctx.beginPath();
  ctx.arc(36, 37, 10, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#2b211a";
  ctx.font = "700 28px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
  ctx.fillText(name.slice(0, 11), 58, 47);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeEncounterTexture(encounter: WorldAgentEncounter) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 96;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const colors: Record<WorldAgentEncounter["kind"], string> = {
    conversation: "#2ec4b6",
    delegation: "#a78bfa",
    approval: "#f59e0b",
    delivery: "#22c55e",
  };
  ctx.fillStyle = "rgba(24, 32, 37, .86)";
  ctx.beginPath();
  ctx.roundRect(4, 4, 632, 88, 22);
  ctx.fill();
  ctx.fillStyle = colors[encounter.kind];
  ctx.beginPath();
  ctx.arc(28, 48, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f7fafc";
  ctx.font = "700 22px system-ui, sans-serif";
  const kindLabel = encounter.kind === "delegation" ? "派发子任务" : encounter.kind === "approval" ? "等待确认" : encounter.kind === "delivery" ? "交付" : "Agent 交流";
  ctx.fillText(`${kindLabel} · ${encounter.text.trim().slice(0, 26)}`, 48, 56);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function setLabel(record: NpcRecord) {
  const key = `${record.name}|${record.role}|${record.activity}|${record.status}`;
  if (key === record.lastLabel) return;
  record.lastLabel = key;
  record.labelTex.dispose();
  record.labelTex = makeLabelTexture(record.name, record.role, record.activity, record.status);
  record.labelMaterial.map = record.labelTex;
  record.labelMaterial.needsUpdate = true;
  (record.halo.material as THREE.MeshBasicMaterial).color.set(STATUS_COLOR[record.activity]);
}

function makeStateVfx() {
  // Floating holographic mini-terminal for overflow working agents
  const holoTerminal = new THREE.Group();
  const holoBorder = new THREE.Mesh(
    new THREE.PlaneGeometry(0.29, 0.20),
    new THREE.MeshBasicMaterial({ color: 0x52e0ff, transparent: true, opacity: 0.58, side: THREE.DoubleSide, depthWrite: false }),
  );
  const holoBg = new THREE.Mesh(
    new THREE.PlaneGeometry(0.26, 0.17),
    new THREE.MeshBasicMaterial({ color: 0x0c243b, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false }),
  );
  holoBg.position.z = 0.004;
  holoTerminal.add(holoBorder, holoBg);
  for (let i = 0; i < 3; i++) {
    const bar = new THREE.Mesh(
      new THREE.PlaneGeometry([0.19, 0.13, 0.16][i], 0.022),
      new THREE.MeshBasicMaterial({ color: i === 0 ? 0x7beeff : 0x50d5f7, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
    );
    bar.position.set(-0.02 + i * 0.008, 0.045 - i * 0.045, 0.008);
    holoTerminal.add(bar);
  }
  holoTerminal.position.set(0.34, 0.46, 0.12);
  holoTerminal.visible = false;

  // Awaiting approval pulsing amber (!) badge
  const awaitBadge = new THREE.Group();
  const abOuter = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.115, 0),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.96 }),
  );
  abOuter.scale.set(1, 1, 0.3);
  const abInner = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.086, 0),
    new THREE.MeshBasicMaterial({ color: 0xfef3c7 }),
  );
  abInner.scale.set(1, 1, 0.3);
  abInner.position.z = 0.015;
  const exBar = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.068, 0.018), new THREE.MeshBasicMaterial({ color: 0x92400e }));
  exBar.position.set(0, 0.016, 0.032);
  const exDot = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.026, 0.018), new THREE.MeshBasicMaterial({ color: 0x92400e }));
  exDot.position.set(0, -0.042, 0.032);
  awaitBadge.add(abOuter, abInner, exBar, exDot);
  awaitBadge.position.set(0, 1.32, 0);
  awaitBadge.visible = false;

  // Failed dark mini storm cloud + red alert bar
  const failCloud = new THREE.Group();
  const cloudMatA = new THREE.MeshBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.92 });
  const cloudMatB = new THREE.MeshBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.95 });
  const pL = new THREE.Mesh(new THREE.SphereGeometry(0.062, 8, 6), cloudMatA);
  pL.position.set(-0.068, 0, 0);
  const pR = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 6), cloudMatA);
  pR.position.set(0.068, 0, 0);
  const pC = new THREE.Mesh(new THREE.SphereGeometry(0.082, 8, 6), cloudMatB);
  pC.position.set(0, 0.03, 0);
  const fBar = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.026, 0.02), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
  fBar.position.set(0, -0.045, 0.04);
  failCloud.add(pL, pR, pC, fBar);
  failCloud.position.set(0, 1.34, 0);
  failCloud.scale.setScalar(1.22);
  failCloud.visible = false;

  // Celebrating orbiting golden/pastel star sparkles
  const celebrateStars = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const star = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.042, 0),
      new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xfde047 : 0xffb8d1 }),
    );
    celebrateStars.add(star);
  }
  celebrateStars.visible = false;

  // Sleeping staggered pale-lavender Zzz bars
  const sleepZzz = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const zGlyph = new THREE.Group();
    const zMat = new THREE.MeshBasicMaterial({ color: 0xc4b5fd, transparent: true, opacity: 0.85, depthWrite: false });
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.016, 0.01), zMat);
    top.position.y = 0.028;
    const mid = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.014, 0.01), zMat);
    mid.rotation.z = 0.55;
    const bot = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.016, 0.01), zMat);
    bot.position.y = -0.028;
    zGlyph.add(top, mid, bot);
    sleepZzz.add(zGlyph);
  }
  sleepZzz.visible = false;

  return { holoTerminal, awaitBadge, failCloud, celebrateStars, sleepZzz };
}

function isSlotClear(
  x: number,
  z: number,
  placed: ReadonlyArray<readonly [number, number]>,
  minDist: number,
  preset: ScenePreset,
): boolean {
  if (x < -2.85 || x > 2.85 || z < -2.55 || z > 2.75) return false;
  if (preset === "cozy-cabin") {
    if (Math.hypot(x - 0.62, z + 1.52) < 0.72) return false;
    if (Math.hypot(x + 0.35, z + 0.25) < 0.64) return false;
  } else {
    // Keep clear of espresso bar, collaborative island, sofa & coffee table
    if (Math.hypot(x + 2.02, z + 2.04) < 0.88) return false;
    if (x > -0.18 && x < 2.60 && z > -1.48 && z < -0.44) return false;
    if (Math.hypot(x + 2.32, z - 0.95) < 0.68) return false;
    if (Math.hypot(x + 1.38, z - 1.02) < 0.48) return false;
  }
  return placed.every(([px, pz]) => Math.hypot(x - px, z - pz) >= minDist);
}

function allocateSlots(
  definitions: readonly AgentNpcDefinition[],
  preset: ScenePreset,
  bifangAnchor?: THREE.Vector3,
): Map<string, { pos: [number, number]; usesDesk: boolean }> {
  const pool = preset === "ai-office" ? OFFICE_SLOTS : CABIN_SLOTS;
  const placed: Array<[number, number]> = [];
  const partners = new Map<string, [number, number]>();
  if (bifangAnchor) partners.set("bifang", [bifangAnchor.x, bifangAnchor.z]);
  const result = new Map<string, { pos: [number, number]; usesDesk: boolean }>();
  const minDist = preset === "ai-office" ? 0.96 : 0.80;

  for (const def of definitions) {
    let chosen: [number, number] | null = null;
    let usesDesk = false;

    if ((def.activity === "delegating" || def.activity === "talking") && def.targetAgentId) {
      const targetPos = partners.get(def.targetAgentId);
      if (targetPos) {
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2 + 0.35;
          const cx = targetPos[0] + Math.cos(ang) * 0.90;
          const cz = targetPos[1] + Math.sin(ang) * 0.90;
          if (isSlotClear(cx, cz, placed, minDist, preset)) {
            chosen = [cx, cz];
            break;
          }
        }
      }
    }

    if (!chosen) {
      if (def.activity === "working") {
        for (const [x, z, desk] of pool.work) {
          if (isSlotClear(x, z, placed, minDist, preset)) {
            chosen = [x, z];
            usesDesk = desk;
            break;
          }
        }
      } else if (def.activity === "awaiting") {
        for (const [x, z] of pool.awaiting) {
          if (isSlotClear(x, z, placed, minDist, preset)) {
            chosen = [x, z];
            break;
          }
        }
      } else if (def.activity === "celebrating") {
        for (const [x, z] of pool.celebrating) {
          if (isSlotClear(x, z, placed, minDist, preset)) {
            chosen = [x, z];
            break;
          }
        }
      } else if (def.activity === "failed") {
        for (const [x, z] of pool.failed) {
          if (isSlotClear(x, z, placed, minDist, preset)) {
            chosen = [x, z];
            break;
          }
        }
      } else if (def.activity === "offline") {
        for (const [x, z] of pool.offline) {
          if (isSlotClear(x, z, placed, minDist, preset)) {
            chosen = [x, z];
            break;
          }
        }
      }
    }

    if (!chosen) {
      const start = hash(def.id) % pool.rest.length;
      for (let off = 0; off < pool.rest.length; off++) {
        const [x, z] = pool.rest[(start + off) % pool.rest.length];
        if (isSlotClear(x, z, placed, minDist, preset)) {
          chosen = [x, z];
          break;
        }
      }
    }
    if (!chosen) {
      for (const [x, z, desk] of pool.work) {
        if (isSlotClear(x, z, placed, minDist, preset)) {
          chosen = [x, z];
          usesDesk = desk;
          break;
        }
      }
    }
    if (!chosen) chosen = [pool.rest[hash(def.id) % pool.rest.length][0], pool.rest[hash(def.id) % pool.rest.length][1]];

    placed.push(chosen);
    partners.set(def.id, chosen);
    result.set(def.id, { pos: chosen, usesDesk });
  }
  return result;
}

export class AgentNpcManager {
  readonly root = new THREE.Group();
  private readonly options: AgentNpcManagerOptions;
  private readonly records = new Map<string, NpcRecord>();
  private readonly encounters = new Map<string, EncounterRecord>();
  private scenePreset: ScenePreset = "cozy-cabin";
  private lastDefinitions: readonly AgentNpcDefinition[] = [];
  private lastEncounters: readonly WorldAgentEncounter[] = [];

  constructor(options: AgentNpcManagerOptions) {
    this.options = options;
    this.root.name = "agent-npc-settlement";
    options.scene.add(this.root);
  }

  setScenePreset(preset: ScenePreset) {
    if (this.scenePreset === preset) return;
    this.scenePreset = preset;
    this.sync(this.lastDefinitions, this.lastEncounters);
  }

  private removeRecord(id: string, record: NpcRecord) {
    record.root.removeFromParent();
    record.labelTex.dispose();
    record.labelMaterial.dispose();
    if (record.tetherLine) record.tetherLine.removeFromParent();
    if (record.fairyTrail) for (const orb of record.fairyTrail) orb.removeFromParent();
    record.tetherGeom?.dispose();
    record.tetherMat?.dispose();
    this.records.delete(id);
  }

  sync(definitions: readonly AgentNpcDefinition[], encounters: readonly WorldAgentEncounter[] = []) {
    this.lastDefinitions = definitions;
    this.lastEncounters = encounters;

    const groundDefs = definitions.filter(d => !d.isSubagent);
    const fairyDefs = definitions.filter(d => d.isSubagent);

    const sortedGround = [...groundDefs].sort((a, b) => {
      const pDiff = activityPriority(b.activity) - activityPriority(a.activity);
      if (pDiff !== 0) return pDiff;
      const uDiff = (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
      if (uDiff !== 0) return uDiff;
      return a.id.localeCompare(b.id);
    });
    const visibleGround = sortedGround.slice(0, MAX_VISIBLE_GROUND);
    const visibleGroundIds = new Set(visibleGround.map(d => d.id));
    const visibleFairies = fairyDefs.filter(
      f => !f.parentNpcId || visibleGroundIds.has(f.parentNpcId) || f.parentNpcId === "bifang",
    );
    const wanted = new Set([...visibleGround, ...visibleFairies].map(d => d.id));

    for (const [id, record] of this.records) {
      if (wanted.has(id)) continue;
      this.removeRecord(id, record);
    }

    const slots = allocateSlots(visibleGround, this.scenePreset, this.options.anchorFor?.("bifang"));
    visibleGround.forEach((definition, slotIndex) => {
      const character = resolveCharacter(definition);
      const assigned = slots.get(definition.id) ?? { pos: definition.localPosition, usesDesk: false };
      const [sx, sz] = assigned.pos;
      const sy = floorYAt(sx, sz, this.scenePreset);
      const usesHoloTerminal = definition.activity === "working" && !assigned.usesDesk;
      const existing = this.records.get(definition.id);
      if (existing && !existing.isFairy && existing.character === character) {
        Object.assign(existing, definition);
        existing.usesHoloTerminal = usesHoloTerminal;
        existing.slotIndex = slotIndex;
        existing.target.set(sx, sy, sz);
        setLabel(existing);
        return;
      }
      if (existing) this.removeRecord(definition.id, existing);

      const root = new THREE.Group();
      root.name = `agent-npc-${definition.id}`;
      const mesh = buildNpcVisual(character);
      root.add(mesh.group);

      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(0.56, 0.56),
        new THREE.MeshBasicMaterial({
          map: this.options.contactTex,
          transparent: true,
          opacity: 0.36,
          depthWrite: false,
        }),
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.008;
      root.add(shadow);

      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.28, 0.016, 8, 28),
        new THREE.MeshBasicMaterial({
          color: STATUS_COLOR[definition.activity],
          transparent: true,
          opacity: 0.46,
          depthWrite: false,
        }),
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.012;
      root.add(halo);

      const labelTex = makeLabelTexture(definition.name, definition.role, definition.activity, definition.status);
      const labelMaterial = new THREE.SpriteMaterial({
        map: labelTex,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      });
      const label = new THREE.Sprite(labelMaterial);
      label.position.set(0, 1.16 + (slotIndex % 2) * 0.08, 0);
      label.scale.set(0.74, 0.135, 1);
      root.add(label);

      const vfx = makeStateVfx();
      root.add(vfx.holoTerminal, vfx.awaitBadge, vfx.failCloud, vfx.celebrateStars, vfx.sleepZzz);

      const target = new THREE.Vector3(sx, sy, sz);
      root.position.copy(target);
      mesh.hitBox.userData.npcId = definition.id;
      this.root.add(root);

      this.records.set(definition.id, {
        ...definition,
        character,
        root,
        body: mesh.group,
        isSprite: mesh.isSprite,
        spriteGeom: mesh.spriteGeom,
        spriteRow: mesh.spriteRow,
        currentFrame: 0,
        spriteMat: mesh.spriteMat,
        headGroup: mesh.headGroup,
        leftArm: mesh.leftArm,
        rightArm: mesh.rightArm,
        eyes: mesh.eyes,
        hitBox: mesh.hitBox,
        flipX: false,
        flipBlend: 0,
        label,
        labelMaterial,
        labelTex,
        shadow,
        halo,
        holoTerminal: vfx.holoTerminal,
        awaitBadge: vfx.awaitBadge,
        failCloud: vfx.failCloud,
        celebrateStars: vfx.celebrateStars,
        sleepZzz: vfx.sleepZzz,
        usesHoloTerminal,
        isFairy: false,
        slotIndex,
        target,
        waypointIndex: 0,
        pause: 1.5 + (hash(definition.id) % 120) / 100,
        lastLabel: `${definition.name}|${definition.role}|${definition.activity}|${definition.status}`,
        previousActivity: null,
        restoreAt: 0,
      });
    });

    // Attach floating subagent fairies (Plan B) orbiting their parent NPC
    const siblingIndexByParent = new Map<string, number>();
    for (const definition of visibleFairies) {
      const parentKey = definition.parentNpcId ?? "bifang";
      const sibIdx = siblingIndexByParent.get(parentKey) ?? 0;
      siblingIndexByParent.set(parentKey, sibIdx + 1);
      const character = resolveCharacter(definition);
      const existing = this.records.get(definition.id);
      if (existing && existing.isFairy && existing.character === character) {
        Object.assign(existing, definition);
        existing.slotIndex = sibIdx;
        const nextKey = `${definition.name}|${definition.activity}`;
        if (existing.lastLabel !== nextKey) {
          existing.labelTex.dispose();
          existing.labelTex = makeFairyLabelTexture(definition.name, definition.activity);
          existing.labelMaterial.map = existing.labelTex;
          existing.labelMaterial.needsUpdate = true;
          existing.lastLabel = nextKey;
        }
        continue;
      }
      if (existing) this.removeRecord(definition.id, existing);

      const root = new THREE.Group();
      root.name = `agent-fairy-${definition.id}`;
      const fairy = buildSubagentFairyVisual(character);
      root.add(fairy.group);

      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(0.18, 0.18),
        new THREE.MeshBasicMaterial({ map: this.options.contactTex, transparent: true, opacity: 0.16, depthWrite: false }),
      );
      shadow.visible = false;
      root.add(shadow);

      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.16, 0.008, 4, 16),
        new THREE.MeshBasicMaterial({ color: STATUS_COLOR[definition.activity], transparent: true, opacity: 0, depthWrite: false }),
      );
      halo.visible = false;
      root.add(halo);

      const labelTex = makeFairyLabelTexture(definition.name, definition.activity);
      const labelMaterial = new THREE.SpriteMaterial({
        map: labelTex,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      });
      const label = new THREE.Sprite(labelMaterial);
      label.position.set(0, 0.30, 0);
      label.scale.set(0.58, 0.115, 1);
      root.add(label);

      const vfx = makeStateVfx();
      vfx.holoTerminal.visible = false;
      vfx.awaitBadge.visible = false;
      vfx.failCloud.visible = false;
      vfx.celebrateStars.visible = false;
      vfx.sleepZzz.visible = false;

      const tetherGeom = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const tetherMat = new THREE.LineBasicMaterial({
        color: fairy.accentHex,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      });
      const tetherLine = new THREE.Line(tetherGeom, tetherMat);
      this.root.add(tetherLine);
      for (const orb of fairy.trail) this.root.add(orb);

      fairy.hitBox.userData.npcId = definition.id;
      root.position.set(0, 1.25, 0);
      this.root.add(root);

      this.records.set(definition.id, {
        ...definition,
        character,
        root,
        body: fairy.group,
        isSprite: false,
        currentFrame: 0,
        eyes: [],
        hitBox: fairy.hitBox,
        flipX: false,
        flipBlend: 0,
        label,
        labelMaterial,
        labelTex,
        shadow,
        halo,
        holoTerminal: vfx.holoTerminal,
        awaitBadge: vfx.awaitBadge,
        failCloud: vfx.failCloud,
        celebrateStars: vfx.celebrateStars,
        sleepZzz: vfx.sleepZzz,
        usesHoloTerminal: false,
        isFairy: true,
        fairyCore: fairy.core,
        fairyWingL: fairy.wingL,
        fairyWingR: fairy.wingR,
        fairyRing: fairy.ring,
        fairyTrail: fairy.trail,
        tetherLine,
        tetherGeom,
        tetherMat,
        slotIndex: sibIdx,
        target: new THREE.Vector3(0, 1.25, 0),
        waypointIndex: 0,
        pause: 0,
        lastLabel: `${definition.name}|${definition.activity}`,
        previousActivity: null,
        restoreAt: 0,
      });
    }
    this.syncEncounters(encounters);
  }

  private syncEncounters(encounters: readonly WorldAgentEncounter[]) {
    const wanted = new Set(encounters.map(e => e.id));
    for (const [id, record] of this.encounters) {
      if (wanted.has(id)) continue;
      record.line.removeFromParent();
      record.bubble.removeFromParent();
      record.lineGeometry.dispose();
      record.lineMaterial.dispose();
      record.bubbleTexture.dispose();
      (record.bubble.material as THREE.SpriteMaterial).dispose();
      this.encounters.delete(id);
    }
    for (const encounter of encounters) {
      const existing = this.encounters.get(encounter.id);
      if (existing) {
        if (existing.text !== encounter.text || existing.kind !== encounter.kind) {
          existing.bubbleTexture.dispose();
          existing.bubbleTexture = makeEncounterTexture(encounter);
          const material = existing.bubble.material as THREE.SpriteMaterial;
          material.map = existing.bubbleTexture;
          material.needsUpdate = true;
        }
        Object.assign(existing, encounter);
        continue;
      }
      const lineGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const lineMaterial = new THREE.LineBasicMaterial({
        color: encounter.kind === "delegation" ? 0xa78bfa : encounter.kind === "approval" ? 0xf59e0b : encounter.kind === "delivery" ? 0x22c55e : 0x2ec4b6,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const line = new THREE.Line(lineGeometry, lineMaterial);
      line.visible = false;
      this.root.add(line);
      const bubbleTexture = makeEncounterTexture(encounter);
      const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map: bubbleTexture, transparent: true, depthWrite: false, depthTest: false }));
      bubble.scale.set(1.12, 0.17, 1);
      bubble.visible = false;
      this.root.add(bubble);
      this.encounters.set(encounter.id, { ...encounter, line, lineGeometry, lineMaterial, bubble, bubbleTexture });
    }
  }

  hitMeshes() {
    return [...this.records.values()].map(record => {
      record.hitBox.userData.npcId = record.id;
      return record.hitBox;
    });
  }

  setActivity(id: string, activity: AgentNpcActivity, status?: string) {
    const record = this.records.get(id);
    if (!record) return;
    record.activity = activity;
    if (status !== undefined) record.status = status;
    setLabel(record);
  }

  update(dt: number, context: AgentNpcManagerContext) {
    const hidden = !!context.morphMode || !!context.fieldMode;
    this.root.visible = !hidden;
    if (hidden) {
      for (const record of this.records.values()) {
        record.hitBox.visible = false;
        if (record.tetherLine) record.tetherLine.visible = false;
      }
      return;
    }

    for (const record of this.records.values()) {
      record.root.visible = true;
      record.hitBox.visible = true;
      const phase = (hash(record.id) % 628) / 100;
      const t = context.nowSec;

      if (record.restoreAt > 0) record.restoreAt = Math.max(0, record.restoreAt - dt);
      if (record.restoreAt === 0 && record.previousActivity) {
        record.activity = record.previousActivity;
        record.previousActivity = null;
        setLabel(record);
      }

      if (record.isFairy) {
        const parentRec = record.parentNpcId ? this.records.get(record.parentNpcId) : undefined;
        const parentPos = parentRec?.root.position ?? this.options.anchorFor?.(record.parentNpcId ?? "bifang");
        if (!parentPos) {
          record.root.visible = false;
          if (record.tetherLine) record.tetherLine.visible = false;
          continue;
        }
        const orbitAng = t * 1.10 + record.slotIndex * 2.094 + phase * 0.2;
        const orbitR = 0.48;
        const fx = parentPos.x + Math.cos(orbitAng) * orbitR;
        const fz = parentPos.z + Math.sin(orbitAng) * orbitR;
        const fy = parentPos.y + 1.38 + Math.sin(t * 2.6 + phase) * 0.055;
        record.root.position.set(fx, fy, fz);
        const flap = Math.sin(t * 12.0 + phase) * 0.42;
        if (record.fairyWingL) record.fairyWingL.rotation.y = 0.25 + flap;
        if (record.fairyWingR) record.fairyWingR.rotation.y = -0.25 - flap;
        if (record.fairyCore && this.options.camera) {
          const cam = this.options.camera;
          record.fairyCore.rotation.y = Math.atan2(cam.position.x - fx, cam.position.z - fz);
          record.body.rotation.y = Math.sin(t * 1.2 + phase) * 0.08;
        }
        if (record.fairyRing) {
          record.fairyRing.position.y = 0.195 + Math.sin(t * 3.4 + phase) * 0.015;
          record.fairyRing.scale.setScalar(1 + Math.sin(t * 3.2 + phase) * 0.06);
        }
        if (record.fairyTrail) {
          record.fairyTrail.forEach((orb, ti) => {
            orb.visible = true;
            const lag = orbitAng - (ti + 1) * 0.18;
            orb.position.set(
              parentPos.x + Math.cos(lag) * orbitR,
              parentPos.y + 1.28 + Math.sin(t * 2.6 + phase - (ti + 1) * 0.4) * 0.06,
              parentPos.z + Math.sin(lag) * orbitR,
            );
            orb.rotation.y = t * 3 + ti;
          });
        }
        if (record.tetherLine && record.tetherGeom) {
          record.tetherLine.visible = true;
          const p0 = new THREE.Vector3(parentPos.x, parentPos.y + 0.72, parentPos.z);
          const p2 = new THREE.Vector3(fx, fy - 0.10, fz);
          const mid = p0.clone().lerp(p2, 0.5).add(new THREE.Vector3(0, 0.22, 0));
          const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
          record.tetherGeom.setFromPoints(curve.getPoints(12));
        }
        continue;
      }

      let moveDirX = 0;
      let moveDirZ = 0;
      let isMoving = false;
      const toTarget = new THREE.Vector3(record.target.x - record.root.position.x, 0, record.target.z - record.root.position.z);
      const targetDist = toTarget.length();
      if (targetDist > 0.08) {
        toTarget.divideScalar(targetDist);
        if (this.scenePreset === "cozy-cabin") {
          // Gently detour around the central coffee table at (-0.35, -0.25)
          const toTable = new THREE.Vector3(record.root.position.x + 0.35, 0, record.root.position.z + 0.25);
          if (toTable.length() < 0.72 && toTable.dot(toTarget) < 0) {
            const tangent = new THREE.Vector3(-toTarget.z, 0, toTarget.x);
            if (tangent.dot(toTable) < 0) tangent.negate();
            toTarget.addScaledVector(tangent, 0.85).normalize();
          }
        }
        moveDirX = toTarget.x;
        moveDirZ = toTarget.z;
        isMoving = true;
        record.root.position.addScaledVector(toTarget, Math.min(targetDist, dt * 0.78));
        record.root.position.y = floorYAt(record.root.position.x, record.root.position.z, this.scenePreset);
        if (!record.isSprite) {
          record.body.rotation.y = Math.atan2(toTarget.x, toTarget.z);
        }
      } else if (record.activity === "walking" && record.waypoints && record.waypoints.length > 1) {
        const [wx, wz] = record.waypoints[record.waypointIndex % record.waypoints.length];
        const delta = new THREE.Vector3(wx - record.root.position.x, 0, wz - record.root.position.z);
        const dist = delta.length();
        if (dist < 0.08) {
          record.pause -= dt;
          if (record.pause <= 0) {
            record.waypointIndex = (record.waypointIndex + 1) % record.waypoints.length;
            record.pause = 2.0;
          }
        } else {
          delta.normalize();
          moveDirX = delta.x;
          moveDirZ = delta.z;
          isMoving = true;
          record.root.position.addScaledVector(delta, Math.min(dist, dt * 0.34));
          record.root.position.y = floorYAt(record.root.position.x, record.root.position.z, this.scenePreset);
          if (!record.isSprite) {
            record.body.rotation.y = Math.atan2(delta.x, delta.z);
          }
        }
      } else if (!record.isSprite) {
        record.body.rotation.y = Math.PI * 0.24 + Math.sin(t * 0.8 + phase) * 0.14;
      }

      let bob = Math.sin(t * 2.1 + phase) * 0.008;
      if (isMoving || record.activity === "walking") {
        bob = Math.abs(Math.sin(t * 6.0 + phase)) * 0.024;
      } else if (record.activity === "awaiting") {
        bob = Math.abs(Math.sin(t * 5.2 + phase)) * 0.042;
      } else if (record.activity === "celebrating") {
        const c = (t * 2.2 + phase) % 1;
        bob = c < 0.35
          ? Math.sin((c / 0.35) * Math.PI) * 0.095
          : c < 0.62
            ? Math.sin(((c - 0.35) / 0.27) * Math.PI) * 0.055
            : c < 0.82
              ? Math.sin(((c - 0.62) / 0.20) * Math.PI) * 0.026
              : 0;
      } else if (record.activity === "failed") {
        bob = -0.026;
      } else if (record.activity === "sleeping") {
        bob = -0.015;
      }
      record.body.position.y = bob;
      if (record.isSprite) {
        const cam = this.options.camera;
        const yawOffset = Math.max(-0.18, Math.min(0.18, -record.root.position.x * 0.08 + Math.sin(t * 0.9 + phase) * 0.04));
        let camYaw = Math.PI * 0.25;
        if (cam) {
          const dx = cam.position.x - record.root.position.x;
          const dz = cam.position.z - record.root.position.z;
          camYaw = Math.atan2(dx, dz);
          record.body.rotation.order = "YXZ";
          record.body.rotation.y = camYaw + yawOffset;
          record.body.rotation.x = -0.12;
          if (Math.hypot(moveDirX, moveDirZ) > 0.01) {
            const rightDot = moveDirX * Math.cos(camYaw) - moveDirZ * Math.sin(camYaw);
            if (Math.abs(rightDot) > 0.05) record.flipX = rightDot > 0;
          } else if (record.activity === "awaiting") {
            record.flipX = false;
          }
        } else {
          record.body.rotation.order = "YXZ";
          record.body.rotation.y = camYaw + yawOffset;
          record.body.rotation.x = -0.12;
        }
        const targetFlip = record.flipX ? 1 : 0;
        record.flipBlend += (targetFlip - record.flipBlend) * Math.min(1, dt * 8.0);
        const breath = Math.sin(t * 2.15 + phase) * (record.activity === "sleeping" ? 0.012 : 0.020);
        const hopStretch = Math.min(0.055, Math.max(0, bob * 2.2));
        const sy = 1 + breath + hopStretch;
        const sx = 1 / Math.sqrt(sy);
        const flipScale = 1 - 2 * record.flipBlend;
        record.body.scale.set(flipScale * sx, sy, 1);
        record.body.rotation.z = isMoving || record.activity === "walking"
          ? Math.sin(t * 6.0 + phase) * 0.055
          : record.activity === "failed"
            ? Math.sin(t * 2.8 + phase) * 0.042
            : Math.sin(t * 1.4 + phase) * (record.activity === "talking" || record.activity === "awaiting" ? 0.032 : 0.014);
        if (record.spriteGeom && record.spriteRow !== undefined) {
          const nextFrame = selectAgentFrame(record.activity, t, phase, isMoving);
          if (nextFrame !== record.currentFrame) {
            applySpriteUv(record.spriteGeom, nextFrame, record.spriteRow, 6, 4);
            record.currentFrame = nextFrame;
          }
        }
        if (record.spriteMat) {
          if (record.activity === "offline") {
            record.spriteMat.color.setRGB(0.65, 0.68, 0.75);
            record.spriteMat.opacity = 0.58;
          } else if (record.activity === "failed") {
            record.spriteMat.color.setRGB(0.82, 0.85, 0.94);
            record.spriteMat.opacity = 1.0;
          } else if (record.activity === "sleeping") {
            record.spriteMat.color.setRGB(0.84, 0.86, 0.94);
            record.spriteMat.opacity = 1.0;
          } else {
            record.spriteMat.color.setRGB(1.0, 1.0, 1.0);
            record.spriteMat.opacity = 1.0;
          }
        }

        // Update floating state props & badges aligned with camera
        record.holoTerminal.visible = record.activity === "working" && record.usesHoloTerminal;
        if (record.holoTerminal.visible) {
          record.holoTerminal.rotation.y = camYaw;
          record.holoTerminal.position.set(
            Math.cos(camYaw) * 0.30 + Math.sin(camYaw) * 0.14,
            0.64 + Math.sin(t * 2.6 + phase) * 0.018,
            -Math.sin(camYaw) * 0.30 + Math.cos(camYaw) * 0.14,
          );
        }
        record.awaitBadge.visible = record.activity === "awaiting";
        if (record.awaitBadge.visible) {
          record.awaitBadge.rotation.y = camYaw;
          record.awaitBadge.position.y = 1.32 + Math.abs(Math.sin(t * 5.2 + phase)) * 0.05;
        }
        record.failCloud.visible = record.activity === "failed";
        if (record.failCloud.visible) {
          record.failCloud.rotation.y = camYaw;
          record.failCloud.position.x = Math.sin(t * 2.6 + phase) * 0.025;
        }
        record.celebrateStars.visible = record.activity === "celebrating";
        if (record.celebrateStars.visible) {
          record.celebrateStars.children.forEach((star, i) => {
            const ang = t * 2.1 + phase + (i / 5) * Math.PI * 2;
            star.position.set(Math.cos(ang) * 0.28, 0.84 + i * 0.11 + Math.sin(t * 3.4 + i) * 0.06, Math.sin(ang) * 0.16);
            star.rotation.y = t * 3 + i;
          });
        }
        record.sleepZzz.visible = record.activity === "sleeping";
        if (record.sleepZzz.visible) {
          record.sleepZzz.rotation.y = camYaw;
          record.sleepZzz.children.forEach((z, i) => {
            const cyc = (t * 0.55 + phase + i * 0.33) % 1;
            z.position.set(0.14 + cyc * 0.22, 1.00 + cyc * 0.38, 0.04);
            z.scale.setScalar(0.55 + cyc * 0.55);
          });
        }
      } else {
        const moving = isMoving || record.activity === "walking" || record.activity === "working";
        if (record.leftArm) {
          record.leftArm.rotation.x = moving ? Math.sin(t * 6.0 + phase) * 0.42 : Math.sin(t * 1.8 + phase) * 0.08;
        }
        if (record.rightArm) {
          record.rightArm.rotation.x = moving ? -Math.sin(t * 6.0 + phase) * 0.42 : -Math.sin(t * 1.8 + phase) * 0.08;
        }
        if (record.headGroup) {
          record.headGroup.rotation.z = Math.sin(t * 1.5 + phase) * (record.activity === "talking" ? 0.08 : 0.03);
        }
        const blink = Math.sin(t * 1.7 + phase) > 0.96 || record.activity === "sleeping";
        for (const eye of record.eyes) eye.scale.y = blink ? 0.18 : 1.0;
      }

      const pulse = 1 + Math.sin(t * 2.4 + phase) * (record.activity === "awaiting" ? 0.10 : 0.035);
      record.halo.scale.setScalar(pulse);
      (record.halo.material as THREE.MeshBasicMaterial).opacity =
        record.activity === "offline" ? 0.18 : record.activity === "awaiting" ? 0.78 : 0.44;
      record.label.position.y = 1.16 + (record.slotIndex % 2) * 0.08 + Math.sin(t * 1.7 + phase) * 0.01;
      setLabel(record);
    }

    for (const encounter of this.encounters.values()) {
      const from = this.records.get(encounter.fromAgentId);
      const to = encounter.toAgentId ? this.records.get(encounter.toAgentId) : undefined;
      // Hide redundant encounter lines/bubbles when target is already a floating fairy
      // (its arched tether curve + pastel pill already shows the link cleanly) and keep
      // the scene free of giant overlapping black bubble rectangles.
      if (encounter.kind === "delegation" && to?.isFairy) {
        encounter.line.visible = false;
        encounter.bubble.visible = false;
        continue;
      }
      const fromAnchor = from?.root.position ?? this.options.anchorFor?.(encounter.fromAgentId);
      const toAnchor = to?.root.position ?? (encounter.toAgentId ? this.options.anchorFor?.(encounter.toAgentId) : undefined);
      if (!fromAnchor || !toAnchor) {
        encounter.line.visible = false;
        encounter.bubble.visible = false;
        continue;
      }
      const start = fromAnchor.clone().add(new THREE.Vector3(0, 0.85, 0));
      const finish = toAnchor.clone().add(new THREE.Vector3(0, 0.85, 0));
      encounter.lineGeometry.setFromPoints([start, finish]);
      encounter.lineMaterial.opacity = 0.36;
      encounter.line.visible = true;
      encounter.bubble.visible = false;
    }
  }

  interact(id: string) {
    const record = this.records.get(id);
    if (!record) return;
    this.options.onInteract?.(id);
    if (record.activity === "offline") return;
    if (!record.previousActivity) record.previousActivity = record.activity === "talking" ? "idle" : record.activity;
    record.activity = "talking";
    record.restoreAt = 1.7;
    setLabel(record);
  }
}

export function createAgentNpcManager(options: AgentNpcManagerOptions) {
  return new AgentNpcManager(options);
}

export interface BifangChibiVisual {
  root: THREE.Group;
  hitBox: THREE.Mesh;
  update: (
    dt: number,
    pos: THREE.Vector3,
    floorY: number,
    nowSec: number,
    opts: { sleeping: boolean; petting: boolean; jumpLift: number; moving: boolean; working: boolean; awaiting?: boolean; celebrating?: boolean },
  ) => void;
}

export function createBifangChibiVisual(camera: THREE.Camera): BifangChibiVisual {
  const root = new THREE.Group();
  root.name = "bifang-chibi-steward";
  const body = new THREE.Group();
  root.add(body);

  const size = 1.12;
  const geom = new THREE.PlaneGeometry(size, size, 4, 6);
  geom.translate(0, size * 0.5, 0);

  const posAttr = geom.attributes.position as THREE.BufferAttribute;
  const uv = geom.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const fx = uv.getX(i);
    const h = uv.getY(i);
    const bulge = Math.sin(fx * Math.PI) * Math.sin(Math.pow(h, 0.75) * Math.PI * 0.92) * 0.115;
    posAttr.setZ(i, bulge);
  }
  posAttr.needsUpdate = true;
  applySpriteUv(geom, 0, 0, 3, 2);
  geom.computeVertexNormals();
  let currentFrame: SpriteFrame = 0;

  const loader = new THREE.TextureLoader();
  const tex = loader.load(bifangChibiUrl);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.flipY = true;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: 0xffffff,
    emissiveIntensity: 0.24,
    transparent: true,
    alphaTest: 0.02,
    roughness: 0.76,
    metalness: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({
    map: tex,
    alphaTest: 0.35,
    depthPacking: THREE.RGBADepthPacking,
  });
  mesh.renderOrder = 2;
  body.add(mesh);

  const hitBox = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.36, 1.12, 10),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitBox.position.y = 0.56;
  hitBox.userData.target = "bifang";
  root.add(hitBox);

  const update: BifangChibiVisual["update"] = (_dt, pos, floorY, nowSec, opts) => {
    const nextFrame: SpriteFrame =
      opts.sleeping || opts.petting
        ? 1
        : opts.moving
          ? ((nowSec * 4.2) % 1) < 0.52
            ? 2
            : 0
          : opts.awaiting
            ? 4
            : opts.celebrating
              ? 5
              : opts.working
                ? 3
                : (nowSec % 4.3) > 4.14
                  ? 1
                  : 0;
    if (nextFrame !== currentFrame) {
      const [col, row] = BIFANG_FRAME_CELLS[nextFrame];
      applySpriteUv(geom, col, row, 3, 2);
      currentFrame = nextFrame;
    }

    root.position.set(pos.x, floorY, pos.z);
    const yaw = Math.atan2(camera.position.x - pos.x, camera.position.z - pos.z);
    const yawOffset = Math.max(-0.14, Math.min(0.14, -pos.x * 0.06)) + Math.sin(nowSec * 0.75) * 0.04;
    body.rotation.order = "YXZ";
    body.rotation.y = yaw + yawOffset;
    body.rotation.x = -0.12;

    const bob = opts.sleeping
      ? -0.012
      : Math.max(0, opts.jumpLift) + (opts.moving ? Math.abs(Math.sin(nowSec * 5.8)) * 0.025 : Math.sin(nowSec * 2.1) * 0.010);
    body.position.y = bob;

    const breath = Math.sin(nowSec * 2.15 + 0.35) * (opts.sleeping ? 0.012 : 0.020);
    const hopStretch = Math.min(0.06, Math.max(0, opts.jumpLift * 0.35));
    const sy = 1 + breath + hopStretch;
    const sx = 1 / Math.sqrt(sy);
    body.scale.set(sx, sy, 1);

    body.rotation.z = opts.petting
      ? Math.sin(nowSec * 9.0) * 0.06
      : opts.moving
        ? Math.sin(nowSec * 5.8) * 0.045
        : Math.sin(nowSec * 1.35) * 0.022;

    if (opts.sleeping) {
      mat.color.setRGB(0.86, 0.88, 0.96);
    } else {
      mat.color.setRGB(1, 1, 1);
    }
  };

  return { root, hitBox, update };
}
