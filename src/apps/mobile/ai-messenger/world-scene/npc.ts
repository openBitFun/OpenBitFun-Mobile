import * as THREE from "three";
import type { RoomId } from "../domain/world.ts";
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

type SpriteFrame = 0 | 1 | 2 | 3; // 0=idle, 1=blink, 2=walk, 3=work

const SPRITE_ROWS: Partial<Record<WorldAgentCharacter, number>> = {
  deepseek: 0,
  gpt: 1,
  claude: 2,
  gemini: 3,
};

const BIFANG_FRAME_CELLS: Record<SpriteFrame, [number, number]> = {
  0: [0, 0],
  1: [1, 0],
  2: [0, 1],
  3: [1, 1],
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

function selectAgentFrame(activity: AgentNpcActivity, nowSec: number, phase: number): SpriteFrame {
  if (activity === "sleeping") return 1;
  if (activity === "working" || activity === "delegating") return 3;
  if (activity === "walking") return ((nowSec * 4.2 + phase) % 1) < 0.52 ? 2 : 0;
  if (activity === "celebrating") return Math.abs(Math.sin(nowSec * 5.8 + phase)) > 0.55 ? 1 : 0;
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
  applySpriteUv(geom, 0, row, 4, 4);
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
      let moveDirX = 0;
      let moveDirZ = 0;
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
          moveDirX = delta.x;
          moveDirZ = delta.z;
          record.root.position.addScaledVector(delta, Math.min(dist, dt * 0.28));
          record.root.position.y = floorYAt(record.root.position.x, record.root.position.z);
          if (!record.isSprite) {
            record.body.rotation.y = Math.atan2(delta.x, delta.z);
          }
        }
      } else if (!record.isSprite) {
        record.body.rotation.y = Math.PI * 0.24 + Math.sin(t * 0.8 + phase) * 0.14;
      }

      const bob = moving ? Math.abs(Math.sin(t * 6.0 + phase)) * 0.025 : Math.sin(t * 2.1 + phase) * 0.008;
      record.body.position.y = bob;
      if (record.isSprite) {
        const cam = this.options.camera;
        const yawOffset = Math.max(-0.18, Math.min(0.18, -record.root.position.x * 0.08 + Math.sin(t * 0.9 + phase) * 0.04));
        if (cam) {
          const dx = cam.position.x - record.root.position.x;
          const dz = cam.position.z - record.root.position.z;
          const yaw = Math.atan2(dx, dz);
          record.body.rotation.order = "YXZ";
          record.body.rotation.y = yaw + yawOffset;
          record.body.rotation.x = -0.12;
          if (Math.hypot(moveDirX, moveDirZ) > 0.01) {
            // Project movement onto camera-right axis (cos yaw, 0, -sin yaw).
            const rightDot = moveDirX * Math.cos(yaw) - moveDirZ * Math.sin(yaw);
            if (Math.abs(rightDot) > 0.05) record.flipX = rightDot > 0;
          }
        } else {
          record.body.rotation.order = "YXZ";
          record.body.rotation.y = Math.PI * 0.25 + yawOffset;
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
        record.body.rotation.z = moving
          ? Math.sin(t * 6.0 + phase) * 0.055
          : Math.sin(t * 1.4 + phase) * (record.activity === "talking" ? 0.032 : 0.014);
        if (record.spriteGeom && record.spriteRow !== undefined) {
          const nextFrame = selectAgentFrame(record.activity, t, phase);
          if (nextFrame !== record.currentFrame) {
            applySpriteUv(record.spriteGeom, nextFrame, record.spriteRow, 4, 4);
            record.currentFrame = nextFrame;
          }
        }
        if (record.spriteMat) {
          const dim = record.activity === "offline" ? 0.68 : record.activity === "sleeping" ? 0.84 : 1.0;
          record.spriteMat.color.setRGB(dim, dim, record.activity === "sleeping" ? dim * 1.08 : dim);
          record.spriteMat.opacity = record.activity === "offline" ? 0.82 : 1.0;
        }
      } else {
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
      const start = fromAnchor.clone().add(new THREE.Vector3(0, 1.04, 0));
      const finish = toAnchor ? toAnchor.clone().add(new THREE.Vector3(0, 1.04, 0)) : new THREE.Vector3(0, 1.08, 1.5);
      encounter.lineGeometry.setFromPoints([start, finish]);
      encounter.line.visible = true;
      encounter.bubble.position.copy(start).lerp(finish, 0.5);
      encounter.bubble.position.y += 0.28;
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

export interface BifangChibiVisual {
  root: THREE.Group;
  hitBox: THREE.Mesh;
  update: (
    dt: number,
    pos: THREE.Vector3,
    floorY: number,
    nowSec: number,
    opts: { sleeping: boolean; petting: boolean; jumpLift: number; moving: boolean; working: boolean },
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
  applySpriteUv(geom, 0, 0, 2, 2);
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
          : opts.working
            ? 3
            : (nowSec % 4.3) > 4.14
              ? 1
              : 0;
    if (nextFrame !== currentFrame) {
      const [col, row] = BIFANG_FRAME_CELLS[nextFrame];
      applySpriteUv(geom, col, row, 2, 2);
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
