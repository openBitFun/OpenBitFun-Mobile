import * as THREE from "three";
import type { RoomId } from "../domain/world.ts";
import type { WorldAgentCharacter, WorldAgentEncounter } from "../domain/worldAgents.ts";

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
  localPosition: [number, number];
  waypoints?: Array<[number, number]>;
  assetUrl?: string;
}

export interface AgentNpcManagerOptions {
  scene: THREE.Scene;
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

const UNIFIED_SLOTS: Record<RoomId, readonly [number, number][]> = {
  cabin: [
    [-1.48, -0.28],
    [-0.22, -1.28],
    [0.05, 0.72],
    [-1.05, 0.22],
  ],
  studio: [
    [1.92, -0.58],
    [2.18, 0.18],
    [1.56, 0.24],
    [1.62, -1.05],
  ],
  garden: [
    [-0.42, 2.24],
    [0.68, 2.26],
    [-1.25, 1.88],
    [1.42, 1.88],
  ],
};

function resolveCharacter(def: AgentNpcDefinition): WorldAgentCharacter {
  if (def.character) return def.character;
  const key = `${def.id} ${def.name} ${def.role}`.toLowerCase();
  if (/(deepseek|鲸|小鲸)/.test(key)) return "deepseek";
  if (/(claude|克劳德|大小姐)/.test(key)) return "claude";
  if (/(gemini|双子|星娘)/.test(key)) return "gemini";
  if (/(chatgpt|openai|\bgpt\b|龙娘)/.test(key)) return "gpt";
  return "generic";
}

function floorYAt(x: number, z: number): number {
  return z >= 1.18 ? 0.015 : 0.03 + (x > -1.58 && x < 0.68 && z > -1.18 && z < 0.68 ? 0.026 : 0);
}

function hash(value: string): number {
  let result = 0;
  for (let i = 0; i < value.length; i++) result = (result * 31 + value.charCodeAt(i)) >>> 0;
  return result;
}

function buildChibiMesh(character: WorldAgentCharacter) {
  const p = PALETTES[character];
  const group = new THREE.Group();
  const mat = (color: number, roughness = 0.78) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.04 });

  const skinMat = mat(p.skin, 0.76);
  const hairTopMat = mat(p.hairTop, 0.64);
  const hairMidMat = mat(p.hairMid, 0.64);
  const hairTipMat = mat(p.hairTip, 0.62);
  const dressMat = mat(p.dress, 0.80);
  const dressLtMat = mat(p.dressLight, 0.82);
  const trimMat = mat(p.trim, 0.45);
  const accentMat = mat(p.accent, 0.42);
  const shoeMat = mat(p.shoe, 0.68);
  const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const blushMat = new THREE.MeshBasicMaterial({ color: 0xff9eb0, transparent: true, opacity: 0.56 });

  // Legs & plump shoes planted cleanly at y = 0
  for (const side of [-1, 1] as const) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.040, 0.08, 6, 12), skinMat);
    leg.position.set(side * 0.062, 0.095, 0);
    leg.castShadow = true;
    group.add(leg);

    const sockColor = character === "gpt" ? p.dressLight : character === "claude" ? p.dress : 0xfafcff;
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.048, character === "gemini" ? 0.085 : 0.055, 12), mat(sockColor, 0.85));
    sock.position.set(side * 0.062, character === "gemini" ? 0.082 : 0.065, 0);
    group.add(sock);

    const shoe = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), shoeMat);
    shoe.scale.set(0.95, 0.68, 1.28);
    shoe.position.set(side * 0.062, 0.036, 0.018);
    shoe.castShadow = true;
    group.add(shoe);
    if (character === "claude") {
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.022, 0.124), mat(0x6b3e2c, 0.8));
      sole.position.set(side * 0.062, 0.014, 0.020);
      group.add(sole);
    }
  }

  // A-line skirt & ruffled hem
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.200, character === "gemini" ? 0.19 : 0.22, 20), dressMat);
  skirt.position.set(0, character === "gemini" ? 0.245 : 0.23, 0);
  skirt.castShadow = true;
  skirt.receiveShadow = true;
  group.add(skirt);

  const hem = new THREE.Mesh(new THREE.TorusGeometry(0.196, 0.014, 8, 24), character === "claude" ? accentMat : trimMat);
  hem.rotation.x = Math.PI / 2;
  hem.position.set(0, character === "gemini" ? 0.155 : 0.128, 0);
  group.add(hem);

  const bodice = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.105, 0.14, 16), dressMat);
  bodice.position.set(0, 0.37, 0);
  bodice.castShadow = true;
  group.add(bodice);

  // Character-specific bodice / apron / corset / ribbons
  if (character === "deepseek") {
    const bib = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), dressLtMat);
    bib.scale.set(0.95, 0.82, 0.55);
    bib.position.set(0, 0.39, 0.074);
    const apron = new THREE.Mesh(new THREE.SphereGeometry(0.122, 12, 10), dressLtMat);
    apron.scale.set(1, 0.92, 0.64);
    apron.position.set(0, 0.228, 0.092);
    const whale = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), mat(0x2862ba));
    whale.scale.set(1, 0.62, 0.35);
    whale.position.set(0, 0.215, 0.168);
    group.add(bib, apron, whale);
  } else if (character === "claude") {
    const corset = new THREE.Mesh(new THREE.CylinderGeometry(0.104, 0.118, 0.065, 16), dressLtMat);
    corset.position.set(0, 0.325, 0);
    const sash = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.19, 0.032), trimMat);
    sash.position.set(0.008, 0.235, 0.142);
    const book = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.128, 0.032), mat(0x47281e));
    book.position.set(-0.165, 0.30, 0.068);
    book.rotation.z = 0.25;
    group.add(corset, sash, book);
  } else if (character === "gemini") {
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.030, 0), mat(0x8ae8ff));
    gem.position.set(0, 0.345, 0.112);
    group.add(gem);
  }

  // Articulated arms
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.115, 0.405, 0);
  const rightArm = new THREE.Group();
  rightArm.position.set(0.115, 0.405, 0);
  for (const [arm, side] of [[leftArm, -1], [rightArm, 1]] as const) {
    const sleeve = new THREE.Mesh(new THREE.SphereGeometry(0.046, 10, 8), character === "gemini" ? dressLtMat : dressMat);
    sleeve.position.set(side * 0.015, -0.01, 0);
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.09, 6, 10), dressMat);
    forearm.position.set(side * 0.032, -0.08, 0.01);
    forearm.rotation.z = side * 0.28;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.030, 10, 8), skinMat);
    hand.position.set(side * 0.052, -0.14, 0.02);
    arm.add(sleeve, forearm, hand);
    group.add(arm);
  }

  // Plump chibi head
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.62, 0);
  group.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.214, 22, 18), skinMat);
  head.scale.set(1.06, 0.94, 0.99);
  head.castShadow = true;
  headGroup.add(head);

  // Jewel-like heterochromia-capable eyes
  const eyes: THREE.Group[] = [];
  for (const side of [-1, 1] as const) {
    const eye = new THREE.Group();
    eye.position.set(side * 0.078, -0.020, 0.184);
    eye.rotation.y = side * 0.20;
    const darkHex = side < 0 ? p.eyeLeftDark : p.eyeRightDark;
    const glowHex = side < 0 ? p.eyeLeftGlow : p.eyeRightGlow;
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.047, 10, 8), mat(0xfbfbff));
    sclera.scale.set(1, 1.18, 0.25);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.039, 10, 8), mat(darkHex, 0.25));
    iris.scale.set(1, 1.28, 0.30);
    iris.position.set(0, 0.002, 0.008);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.030, 8, 8), mat(glowHex, 0.22));
    glow.scale.set(1, 0.94, 0.30);
    glow.position.set(0, -0.015, 0.015);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.013, 8, 8), whiteMat);
    shine.scale.set(1, 1, 0.4);
    shine.position.set(-0.013, 0.020, 0.022);
    eye.add(sclera, iris, glow, shine);
    headGroup.add(eye);
    eyes.push(eye);

    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), blushMat);
    blush.scale.set(1.25, 0.56, 0.25);
    blush.position.set(side * 0.130, -0.074, 0.162);
    headGroup.add(blush);
  }

  // Hair cap, curled 2-tone back hair & swept bangs
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.236, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.58), hairTopMat);
  hairCap.scale.set(1.06, 0.96, 1.04);
  hairCap.position.set(0, 0.024, -0.012);
  hairCap.castShadow = true;
  headGroup.add(hairCap);

  const backHair = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 14), hairMidMat);
  backHair.scale.set(1.04, 1.24, 0.70);
  backHair.position.set(0, -0.10, -0.115);
  backHair.castShadow = true;
  headGroup.add(backHair);

  const backTips = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 10), hairTipMat);
  backTips.scale.set(1.16, 0.52, 0.62);
  backTips.position.set(0, -0.26, -0.125);
  headGroup.add(backTips);

  for (const bx of [-0.13, -0.06, 0, 0.06, 0.13]) {
    const bang = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.07, 6, 10), hairTopMat);
    bang.position.set(bx, 0.095, 0.175 - Math.abs(bx) * 0.18);
    bang.rotation.x = 0.28;
    bang.rotation.z = -bx * 0.65;
    headGroup.add(bang);
  }
  for (const side of [-1, 1] as const) {
    const sideLock = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.18, 6, 10), hairMidMat);
    sideLock.position.set(side * 0.195, -0.06, 0.06);
    sideLock.rotation.z = side * -0.18;
    headGroup.add(sideLock);
  }

  // Signature provider silhouette accessories
  if (character === "deepseek") {
    for (let i = 0; i < 7; i++) {
      const a = ((i / 6) - 0.5) * 2.0;
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.034, 8, 6), dressLtMat);
      puff.position.set(Math.sin(a) * 0.228, 0.115 + Math.cos(a) * 0.125, 0.042);
      headGroup.add(puff);
    }
    for (const side of [-1, 1] as const) {
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.12, 10), hairTopMat);
      fin.position.set(side * 0.23, 0.062, 0.018);
      fin.rotation.z = side * -1.25;
      headGroup.add(fin);
    }
    const tailStem = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.16, 6, 10), hairTopMat);
    tailStem.position.set(0.06, 0.16, -0.22);
    tailStem.rotation.x = -1.15;
    const flukeL = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), hairTipMat);
    flukeL.scale.set(1.2, 0.35, 0.8);
    flukeL.position.set(0.02, 0.20, -0.35);
    const flukeR = flukeL.clone();
    flukeR.position.set(0.11, 0.20, -0.35);
    group.add(tailStem, flukeL, flukeR);
  } else if (character === "gpt") {
    for (const side of [-1, 1] as const) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.16, 10), dressLtMat);
      horn.position.set(side * 0.125, 0.22, 0.028);
      horn.rotation.z = side * -0.26;
      headGroup.add(horn);

      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.022), dressLtMat);
      wing.position.set(side * 0.19, 0.35, -0.11);
      wing.rotation.y = side * -0.42;
      wing.rotation.z = side * 0.26;
      group.add(wing);
    }
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.056, 0.30, 10), dressLtMat);
    tail.position.set(0, 0.17, -0.24);
    tail.rotation.x = -1.08;
    group.add(tail);
  } else if (character === "claude") {
    const ornament = new THREE.Mesh(new THREE.OctahedronGeometry(0.044, 0), trimMat);
    ornament.position.set(0.148, 0.168, 0.088);
    headGroup.add(ornament);
  } else if (character === "gemini") {
    for (const side of [-1, 1] as const) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.060, 0.12, 10), hairTopMat);
      ear.position.set(side * 0.148, 0.21, 0.015);
      ear.rotation.z = side * -0.28;
      headGroup.add(ear);
    }
    const starA = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), mat(0x7ef2ff));
    starA.position.set(-0.295, 0.165, 0.04);
    const starB = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 0), mat(0xf0a6ff));
    starB.position.set(0.285, 0.225, 0.02);
    headGroup.add(starA, starB);
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.20, 6, 8), hairTipMat);
    tail.position.set(0.08, 0.19, -0.22);
    tail.rotation.set(-0.9, 0.2, 0.4);
    group.add(tail);
  }

  const hitBox = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, 0.94, 10),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitBox.position.y = 0.47;
  group.add(hitBox);

  return { group, headGroup, leftArm, rightArm, eyes, hitBox };
}

type NpcRecord = AgentNpcDefinition & {
  character: WorldAgentCharacter;
  root: THREE.Group;
  body: THREE.Group;
  headGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  eyes: THREE.Group[];
  hitBox: THREE.Mesh;
  label: THREE.Sprite;
  labelMaterial: THREE.SpriteMaterial;
  labelTex: THREE.CanvasTexture;
  shadow: THREE.Mesh;
  halo: THREE.Mesh;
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

function makeLabelTexture(name: string, role: string, activity: AgentNpcActivity, status: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 112;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(24, 32, 37, .82)";
  ctx.beginPath();
  ctx.roundRect(6, 6, 500, 100, 26);
  ctx.fill();
  ctx.fillStyle = STATUS_COLOR[activity];
  ctx.beginPath();
  ctx.arc(32, 38, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f7fafc";
  ctx.font = "700 26px system-ui, sans-serif";
  ctx.fillText(name.slice(0, 12), 54, 46);
  ctx.fillStyle = "#c9d6dc";
  ctx.font = "500 18px system-ui, sans-serif";
  ctx.fillText(`${(status.trim() || ACTIVITY_LABEL[activity]).slice(0, 18)} · ${role.slice(0, 10)}`, 54, 79);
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

function allocateSlots(definitions: readonly AgentNpcDefinition[]): Map<string, [number, number]> {
  const placed: Array<[number, number]> = [];
  const result = new Map<string, [number, number]>();
  const minDist = 0.82;
  const isClear = (x: number, z: number) =>
    placed.every(([px, pz]) => Math.hypot(x - px, z - pz) >= minDist);

  for (const def of definitions) {
    const candidates = [
      def.localPosition,
      ...UNIFIED_SLOTS[def.room],
      ...UNIFIED_SLOTS.cabin,
      ...UNIFIED_SLOTS.studio,
      ...UNIFIED_SLOTS.garden,
    ];
    let chosen: [number, number] = candidates[0] ?? [0, 0];
    for (const [cx, cz] of candidates) {
      if (isClear(cx, cz)) {
        chosen = [cx, cz];
        break;
      }
    }
    placed.push(chosen);
    result.set(def.id, chosen);
  }
  return result;
}

export class AgentNpcManager {
  readonly root = new THREE.Group();
  private readonly options: AgentNpcManagerOptions;
  private readonly records = new Map<string, NpcRecord>();
  private readonly encounters = new Map<string, EncounterRecord>();

  constructor(options: AgentNpcManagerOptions) {
    this.options = options;
    this.root.name = "agent-npc-settlement";
    options.scene.add(this.root);
  }

  sync(definitions: readonly AgentNpcDefinition[], encounters: readonly WorldAgentEncounter[] = []) {
    const wanted = new Set(definitions.map(d => d.id));
    for (const [id, record] of this.records) {
      if (wanted.has(id)) continue;
      record.root.removeFromParent();
      record.labelTex.dispose();
      record.labelMaterial.dispose();
      this.records.delete(id);
    }

    const slots = allocateSlots(definitions);
    for (const definition of definitions) {
      const character = resolveCharacter(definition);
      const [sx, sz] = slots.get(definition.id) ?? definition.localPosition;
      const sy = floorYAt(sx, sz);
      const existing = this.records.get(definition.id);
      if (existing && existing.character === character) {
        Object.assign(existing, definition);
        existing.target.set(sx, sy, sz);
        setLabel(existing);
        continue;
      }
      if (existing) {
        existing.root.removeFromParent();
        existing.labelTex.dispose();
        existing.labelMaterial.dispose();
        this.records.delete(definition.id);
      }

      const root = new THREE.Group();
      root.name = `agent-npc-${definition.id}`;
      const mesh = buildChibiMesh(character);
      root.add(mesh.group);

      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(0.70, 0.70),
        new THREE.MeshBasicMaterial({
          map: this.options.contactTex,
          transparent: true,
          opacity: 0.44,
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
      label.position.set(0, 1.18, 0);
      label.scale.set(1.06, 0.23, 1);
      root.add(label);

      const target = new THREE.Vector3(sx, sy, sz);
      root.position.copy(target);
      mesh.hitBox.userData.npcId = definition.id;
      this.root.add(root);

      this.records.set(definition.id, {
        ...definition,
        character,
        root,
        body: mesh.group,
        headGroup: mesh.headGroup,
        leftArm: mesh.leftArm,
        rightArm: mesh.rightArm,
        eyes: mesh.eyes,
        hitBox: mesh.hitBox,
        label,
        labelMaterial,
        labelTex,
        shadow,
        halo,
        target,
        waypointIndex: 0,
        pause: 1.5 + (hash(definition.id) % 120) / 100,
        lastLabel: `${definition.name}|${definition.role}|${definition.activity}|${definition.status}`,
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
      for (const record of this.records.values()) record.hitBox.visible = false;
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

      const moving = record.activity === "walking" || record.activity === "working" || record.activity === "delegating";
      if (record.activity === "walking" && record.waypoints && record.waypoints.length > 1) {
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
          record.root.position.addScaledVector(delta, Math.min(dist, dt * 0.28));
          record.root.position.y = floorYAt(record.root.position.x, record.root.position.z);
          record.body.rotation.y = Math.atan2(delta.x, delta.z);
        }
      } else {
        record.body.rotation.y = Math.PI * 0.24 + Math.sin(t * 0.8 + phase) * 0.14;
      }

      const bob = moving ? Math.abs(Math.sin(t * 6.0 + phase)) * 0.025 : Math.sin(t * 2.1 + phase) * 0.008;
      record.body.position.y = bob;
      record.leftArm.rotation.x = moving ? Math.sin(t * 6.0 + phase) * 0.42 : Math.sin(t * 1.8 + phase) * 0.08;
      record.rightArm.rotation.x = moving ? -Math.sin(t * 6.0 + phase) * 0.42 : -Math.sin(t * 1.8 + phase) * 0.08;
      record.headGroup.rotation.z = Math.sin(t * 1.5 + phase) * (record.activity === "talking" ? 0.08 : 0.03);

      const blink = Math.sin(t * 1.7 + phase) > 0.96 || record.activity === "sleeping";
      for (const eye of record.eyes) eye.scale.y = blink ? 0.18 : 1.0;

      const pulse = 1 + Math.sin(t * 2.4 + phase) * (record.activity === "awaiting" ? 0.10 : 0.035);
      record.halo.scale.setScalar(pulse);
      (record.halo.material as THREE.MeshBasicMaterial).opacity =
        record.activity === "offline" ? 0.18 : record.activity === "awaiting" ? 0.78 : 0.44;
      record.label.position.y = 1.18 + Math.sin(t * 1.7 + phase) * 0.012;
      setLabel(record);
    }

    for (const encounter of this.encounters.values()) {
      const from = this.records.get(encounter.fromAgentId);
      const to = encounter.toAgentId ? this.records.get(encounter.toAgentId) : undefined;
      const fromAnchor = from?.root.position ?? this.options.anchorFor?.(encounter.fromAgentId);
      const toAnchor = to?.root.position ?? (encounter.toAgentId ? this.options.anchorFor?.(encounter.toAgentId) : undefined);
      if (!fromAnchor) {
        encounter.line.visible = false;
        encounter.bubble.visible = false;
        continue;
      }
      const start = fromAnchor.clone().add(new THREE.Vector3(0, 0.56, 0));
      const finish = toAnchor ? toAnchor.clone().add(new THREE.Vector3(0, 0.56, 0)) : new THREE.Vector3(0, 0.65, 1.5);
      encounter.lineGeometry.setFromPoints([start, finish]);
      encounter.line.visible = true;
      encounter.bubble.position.copy(start).lerp(finish, 0.5);
      encounter.bubble.position.y += 0.58;
      encounter.bubble.visible = true;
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
