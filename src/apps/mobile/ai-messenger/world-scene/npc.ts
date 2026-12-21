import * as THREE from "three";
import type { RoomId } from "../domain/world.ts";
import type { WorldAgentEncounter } from "../domain/worldAgents.ts";
import { bifangAgentSprite } from "./providerCharacterAssets.ts";

/** The small set of activities the world can express visually. */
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
  localPosition: [number, number];
  waypoints?: Array<[number, number]>;
  /** Optional BitFun companion sheet. If omitted it is picked deterministically. */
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

const ROOM_X: Record<RoomId, number> = { cabin: 0, studio: -5.5, garden: 5.5 };
type CharacterAsset = { url: string; sheet: boolean };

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

// The BitFun companion sheets are 8 columns by 11 rows. Rows contain a
// consistent, authored pose for each of the states below. The last frames of
// a few rows are transparent, so frame counts intentionally stop before them.
const SPRITE_ROW: Record<AgentNpcActivity, number> = {
  idle: 0,
  walking: 1,
  working: 7,
  awaiting: 6,
  delegating: 7,
  talking: 4,
  celebrating: 5,
  failed: 6,
  sleeping: 9,
  offline: 10,
};
const SPRITE_FRAMES: Record<number, number> = {
  0: 7,
  1: 8,
  4: 5,
  5: 8,
  6: 6,
  7: 6,
  9: 8,
  10: 8,
};

const STATUS_COLOR: Record<AgentNpcActivity, string> = {
  idle: "#79d2b0",
  walking: "#9bb7ff",
  working: "#63b3ed",
  awaiting: "#f6c453",
  delegating: "#b99aff",
  talking: "#f3a96c",
  celebrating: "#70d6a8",
  failed: "#f08a83",
  sleeping: "#a9b5c8",
  offline: "#8b949e",
};

type NpcRecord = AgentNpcDefinition & {
  root: THREE.Group;
  sprite: THREE.Sprite;
  spriteMaterial: THREE.SpriteMaterial;
  texture: THREE.Texture;
  label: THREE.Sprite;
  labelMaterial: THREE.SpriteMaterial;
  labelTex: THREE.CanvasTexture;
  shadow: THREE.Mesh;
  halo: THREE.Mesh;
  target: THREE.Vector3;
  waypointIndex: number;
  pause: number;
  frame: number;
  frameTime: number;
  lastLabel: string;
  previousActivity: AgentNpcActivity | null;
  restoreAt: number;
  assetUrl: string;
  assetSheet: boolean;
};

type EncounterRecord = WorldAgentEncounter & {
  line: THREE.Line;
  lineGeometry: THREE.BufferGeometry;
  lineMaterial: THREE.LineBasicMaterial;
  bubble: THREE.Sprite;
  bubbleTexture: THREE.CanvasTexture;
};

function hash(value: string): number {
  let result = 0;
  for (let i = 0; i < value.length; i++)
    result = (result * 31 + value.charCodeAt(i)) >>> 0;
  return result;
}

function assetFor(definition: AgentNpcDefinition): CharacterAsset {
  if (definition.assetUrl) return { url: definition.assetUrl, sheet: true };
  // Until the provider-specific characters are approved, every Agent uses
  // the same authored Bifang companion silhouette as the primary NPC.
  return { url: bifangAgentSprite, sheet: false };
}

function worldPoint(
  room: RoomId,
  local: readonly [number, number],
  fieldMode = false,
) {
  if (fieldMode) return new THREE.Vector3(local[0], 0, local[1]);
  const x = ROOM_X[room];
  return new THREE.Vector3(x + local[0], 0, local[1] - x);
}

function makeLabelTexture(
  name: string,
  role: string,
  activity: AgentNpcActivity,
  status: string,
) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 144;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(24, 32, 37, .84)";
  ctx.beginPath();
  ctx.roundRect(5, 5, 630, 134, 28);
  ctx.fill();
  ctx.fillStyle = STATUS_COLOR[activity];
  ctx.beginPath();
  ctx.arc(30, 35, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f7fafc";
  ctx.font = "700 28px system-ui, sans-serif";
  ctx.fillText(name.slice(0, 14), 53, 44);
  ctx.fillStyle = "#b7c3ca";
  ctx.font = "500 19px system-ui, sans-serif";
  ctx.fillText(`${role.slice(0, 16)} · ${ACTIVITY_LABEL[activity]}`, 53, 75);
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "500 18px system-ui, sans-serif";
  const cleanStatus = status.trim() || ACTIVITY_LABEL[activity];
  ctx.fillText(cleanStatus.slice(0, 42), 53, 108);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

function makeShadow(contactTex: THREE.CanvasTexture) {
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.78, 0.78),
    new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.018;
  return shadow;
}

function makeEncounterTexture(encounter: WorldAgentEncounter) {
  const canvas = document.createElement("canvas");
  canvas.width = 720;
  canvas.height = 112;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const colors: Record<WorldAgentEncounter["kind"], string> = {
    conversation: "#f3a96c",
    delegation: "#b99aff",
    approval: "#f6c453",
    delivery: "#70d6a8",
  };
  ctx.fillStyle = "rgba(24, 32, 37, .88)";
  ctx.beginPath();
  ctx.roundRect(4, 4, 712, 104, 24);
  ctx.fill();
  ctx.fillStyle = colors[encounter.kind];
  ctx.beginPath();
  ctx.arc(28, 56, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f7fafc";
  ctx.font = "700 22px system-ui, sans-serif";
  const kindLabel = encounter.kind === "delegation" ? "派发子任务" : encounter.kind === "approval" ? "等待确认" : encounter.kind === "delivery" ? "交付" : "Agent 交流";
  ctx.fillText(kindLabel, 48, 47);
  ctx.fillStyle = "#d6e0e5";
  ctx.font = "500 19px system-ui, sans-serif";
  ctx.fillText(encounter.text.trim().slice(0, 45) || kindLabel, 48, 80);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function setLabel(record: NpcRecord) {
  const key = `${record.name}|${record.role}|${record.activity}|${record.status}`;
  if (key === record.lastLabel) return;
  record.lastLabel = key;
  record.labelTex.dispose();
  record.labelTex = makeLabelTexture(
    record.name,
    record.role,
    record.activity,
    record.status,
  );
  record.labelMaterial.map = record.labelTex;
  record.labelMaterial.needsUpdate = true;
  record.label.visible = true;
  (record.halo.material as THREE.MeshBasicMaterial).color.set(STATUS_COLOR[record.activity]);
}

function setSpriteFrame(record: NpcRecord) {
  if (!record.assetSheet) {
    record.texture.repeat.set(1, 1);
    record.texture.offset.set(0, 0);
    return;
  }
  const row = SPRITE_ROW[record.activity];
  record.texture.offset.x = record.frame / 8;
  record.texture.offset.y = 10 / 11 - row / 11;
  record.texture.needsUpdate = true;
}

export class AgentNpcManager {
  readonly root = new THREE.Group();
  private readonly options: AgentNpcManagerOptions;
  private readonly records = new Map<string, NpcRecord>();
  private readonly encounters = new Map<string, EncounterRecord>();
  private readonly textureCache = new Map<string, THREE.Texture>();
  private readonly loader = new THREE.TextureLoader();

  constructor(options: AgentNpcManagerOptions) {
    this.options = options;
    this.root.name = "agent-npc-settlement";
    options.scene.add(this.root);
  }

  private textureFor(url: string, sheet: boolean) {
    const cached = this.textureCache.get(url);
    // Each sprite owns its UV offset. Reusing a single Texture object would
    // make two NPCs sharing a sheet overwrite one another's animation frame.
    if (cached) return cached.clone();
    const texture = this.loader.load(url);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.repeat.set(sheet ? 1 / 8 : 1, sheet ? 1 / 11 : 1);
    texture.offset.set(0, sheet ? 10 / 11 : 0);
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    this.textureCache.set(url, texture);
    return texture.clone();
  }

  private setAsset(record: NpcRecord, asset: CharacterAsset) {
    if (record.assetUrl === asset.url && record.assetSheet === asset.sheet) return;
    record.assetUrl = asset.url;
    record.assetSheet = asset.sheet;
    record.texture.dispose();
    record.texture = this.textureFor(asset.url, asset.sheet);
    record.spriteMaterial.map = record.texture;
    record.spriteMaterial.needsUpdate = true;
    record.frame = 0;
    record.frameTime = 0;
    setSpriteFrame(record);
  }

  sync(definitions: readonly AgentNpcDefinition[], encounters: readonly WorldAgentEncounter[] = []) {
    const wanted = new Set(definitions.map((definition) => definition.id));
    for (const [id, record] of this.records) {
      if (wanted.has(id)) continue;
      record.root.removeFromParent();
      record.labelTex.dispose();
      record.texture.dispose();
      record.spriteMaterial.dispose();
      this.records.delete(id);
    }

    for (const definition of definitions) {
      const asset = assetFor(definition);
      const existing = this.records.get(definition.id);
      if (existing) {
        const oldRoom = existing.room;
        const oldLocalPosition = existing.localPosition;
        Object.assign(existing, definition);
        this.setAsset(existing, asset);
        setLabel(existing);
        if (oldRoom !== existing.room || oldLocalPosition[0] !== existing.localPosition[0] || oldLocalPosition[1] !== existing.localPosition[1]) {
          const next = worldPoint(existing.room, existing.localPosition);
          existing.target.copy(next);
          // A new projection can move an agent to a different stable anchor.
          // Keep the motion continuous while ensuring it never remains in a
          // stale room after a snapshot update.
          if (oldRoom !== existing.room) existing.root.position.copy(next);
        }
        continue;
      }

      const root = new THREE.Group();
      root.name = `agent-npc-${definition.id}`;
      const texture = this.textureFor(asset.url, asset.sheet);
      const spriteMaterial = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        alphaTest: 0.03,
        depthWrite: false,
        depthTest: true,
      });
      const sprite = new THREE.Sprite(spriteMaterial);
      // The 1536x2288 sheets have a tall frame. This scale keeps the companion
      // readable beside Bifang while leaving room for the label and halo.
      sprite.scale.set(0.78, 0.92, 1);
      sprite.position.y = 0.49;
      root.add(sprite);

      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.31, 0.018, 8, 32),
        new THREE.MeshBasicMaterial({
          color: STATUS_COLOR[definition.activity],
          transparent: true,
          opacity: 0.62,
          depthWrite: false,
        }),
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.022;
      root.add(halo);

      const labelTex = makeLabelTexture(
        definition.name,
        definition.role,
        definition.activity,
        definition.status,
      );
      const labelMaterial = new THREE.SpriteMaterial({
        map: labelTex,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      });
      const label = new THREE.Sprite(labelMaterial);
      label.position.set(0, 1.08, 0);
      label.scale.set(1.22, 0.275, 1);
      root.add(label);

      const shadow = makeShadow(this.options.contactTex);
      root.add(shadow);
      const target = worldPoint(definition.room, definition.localPosition);
      root.position.copy(target);
      root.userData.npcId = definition.id;
      this.root.add(root);

      const record = {
        ...definition,
        assetUrl: asset.url,
        assetSheet: asset.sheet,
        root,
        sprite,
        spriteMaterial,
        texture,
        label,
        labelMaterial,
        labelTex,
        shadow,
        halo,
        target: target.clone(),
        waypointIndex: 0,
        pause: 1.2 + (hash(definition.id) % 120) / 100,
        frame: 0,
        frameTime: 0,
        lastLabel: `${definition.name}|${definition.role}|${definition.activity}|${definition.status}`,
        previousActivity: null,
        restoreAt: 0,
      } satisfies NpcRecord;
      setSpriteFrame(record);
      this.records.set(definition.id, record);
    }
    this.syncEncounters(encounters);
  }

  private syncEncounters(encounters: readonly WorldAgentEncounter[]) {
    const wanted = new Set(encounters.map(encounter => encounter.id));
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
        color: encounter.kind === "delegation" ? 0xb99aff : encounter.kind === "approval" ? 0xf6c453 : encounter.kind === "delivery" ? 0x70d6a8 : 0xf3a96c,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const line = new THREE.Line(lineGeometry, lineMaterial);
      line.name = `agent-encounter-${encounter.id}`;
      line.visible = false;
      this.root.add(line);
      const bubbleTexture = makeEncounterTexture(encounter);
      const bubbleMaterial = new THREE.SpriteMaterial({ map: bubbleTexture, transparent: true, depthWrite: false, depthTest: false });
      const bubble = new THREE.Sprite(bubbleMaterial);
      bubble.scale.set(1.18, 0.184, 1);
      bubble.visible = false;
      this.root.add(bubble);
      this.encounters.set(encounter.id, { ...encounter, line, lineGeometry, lineMaterial, bubble, bubbleTexture });
    }
  }

  hitMeshes() {
    return [...this.records.values()].map((record) => {
      record.sprite.userData.npcId = record.id;
      return record.sprite;
    });
  }

  setActivity(id: string, activity: AgentNpcActivity, status?: string) {
    const record = this.records.get(id);
    if (!record) return;
    record.activity = activity;
    if (status !== undefined) record.status = status;
    record.frame = 0;
    record.frameTime = 0;
    setSpriteFrame(record);
    setLabel(record);
  }

  update(dt: number, context: AgentNpcManagerContext) {
    this.root.visible = !context.morphMode;
    if (context.morphMode) {
      // Sprites are kept in the raycast registry as direct children for
      // reliable tapping. Hide the sprite itself as well as its parent because
      // Three.js raycasting does not consistently inspect ancestor visibility.
      for (const record of this.records.values()) {
        record.root.visible = false;
        record.sprite.visible = false;
      }
      for (const encounter of this.encounters.values()) {
        encounter.line.visible = false;
        encounter.bubble.visible = false;
      }
      return;
    }

    for (const record of this.records.values()) {
      const roomDistance = Math.abs(ROOM_X[record.room] - context.roomX);
      // Keep the active room legible. NPCs appear at the edge as you approach
      // the next room, then settle into the new room with the camera.
      const visible = !!context.fieldMode || roomDistance < 4.15;
      record.root.visible = visible;
      record.sprite.visible = visible;
      if (!visible) continue;

      if (record.restoreAt > 0) record.restoreAt = Math.max(0, record.restoreAt - dt);
      if (record.restoreAt === 0 && record.previousActivity) {
        record.activity = record.previousActivity;
        record.previousActivity = null;
        record.restoreAt = 0;
        record.frame = 0;
        setSpriteFrame(record);
        setLabel(record);
      }

      const waypoints = record.waypoints?.length
        ? record.waypoints
        : [record.localPosition];
      const paused =
        record.activity === "awaiting" ||
        record.activity === "talking" ||
        record.activity === "sleeping" ||
        record.activity === "offline" ||
        record.activity === "celebrating";
      if (!paused && waypoints.length > 0) {
        const targetLocal = waypoints[record.waypointIndex % waypoints.length];
        record.target.copy(
          worldPoint(record.room, targetLocal, !!context.fieldMode),
        );
        const delta = record.target.clone().sub(record.root.position);
        delta.y = 0;
        const distance = delta.length();
        if (distance < 0.075) {
          record.pause -= dt;
          if (record.pause <= 0) {
            record.waypointIndex =
              (record.waypointIndex + 1) % waypoints.length;
            record.pause =
              record.activity === "working" || record.activity === "delegating"
                ? 1.25
                : 2.1;
          }
        } else {
          delta.normalize();
          const speed =
            record.activity === "working"
              ? 0.34
              : record.activity === "delegating"
                ? 0.42
                : 0.23;
          record.root.position.addScaledVector(
            delta,
            Math.min(distance, dt * speed),
          );
          // Sprite orientation is a horizontal flip because sprites face the
          // camera. It retains readable left/right intent without rotating the
          // label or billboard.
          record.sprite.scale.x =
            Math.sign(delta.x || 1) * Math.abs(record.sprite.scale.x || 0.78);
        }
      }

      const row = SPRITE_ROW[record.activity];
      const frameCount = SPRITE_FRAMES[row] ?? 8;
      const frameDuration =
        record.activity === "working" || record.activity === "delegating"
          ? 0.12
          : record.activity === "walking"
            ? 0.15
            : 0.22;
      record.frameTime += dt;
      if (record.frameTime >= frameDuration) {
        record.frameTime %= frameDuration;
        record.frame = (record.frame + 1) % frameCount;
        setSpriteFrame(record);
      }

      const bob =
        record.activity === "sleeping" || record.activity === "offline"
          ? Math.sin(context.nowSec * 0.8 + hash(record.id)) * 0.008
          : Math.sin(context.nowSec * 2.1 + hash(record.id)) * 0.018;
      record.sprite.position.y = 0.49 + bob;
      const pulse =
        1 +
        Math.sin(context.nowSec * 2.4 + hash(record.id)) *
          (record.activity === "awaiting" ? 0.1 : 0.035);
      record.halo.scale.setScalar(pulse);
      (record.halo.material as THREE.MeshBasicMaterial).opacity =
        record.activity === "offline"
          ? 0.22
          : record.activity === "awaiting"
            ? 0.8
            : 0.56;
      record.label.position.y =
        1.08 + Math.sin(context.nowSec * 1.7 + hash(record.id)) * 0.012;
      setLabel(record);
    }

    for (const encounter of this.encounters.values()) {
      const from = this.records.get(encounter.fromAgentId);
      const to = encounter.toAgentId ? this.records.get(encounter.toAgentId) : undefined;
      const fromAnchor = from?.root.position ?? this.options.anchorFor?.(encounter.fromAgentId);
      const toAnchor = to?.root.position ?? (encounter.toAgentId ? this.options.anchorFor?.(encounter.toAgentId) : undefined);
      if (!fromAnchor || (from && !from.root.visible) || (to && !to.root.visible)) {
        encounter.line.visible = false;
        encounter.bubble.visible = false;
        continue;
      }
      const start = fromAnchor.clone().add(new THREE.Vector3(0, 0.52, 0));
      const finish = toAnchor
        ? toAnchor.clone().add(new THREE.Vector3(0, 0.52, 0))
        : new THREE.Vector3(ROOM_X[encounter.room], 0.52, -ROOM_X[encounter.room]);
      encounter.lineGeometry.setFromPoints([start, finish]);
      encounter.line.visible = true;
      encounter.lineMaterial.opacity = 0.52 + Math.sin(context.nowSec * 3.2) * 0.14;
      encounter.bubble.position.copy(start).lerp(finish, 0.5);
      encounter.bubble.position.y += 0.54 + Math.sin(context.nowSec * 2.2) * 0.025;
      encounter.bubble.visible = true;
    }
  }

  interact(id: string) {
    const record = this.records.get(id);
    if (!record) return;
    this.options.onInteract?.(id);
    if (record.activity === "offline") return;
    if (!record.previousActivity)
      record.previousActivity = record.activity === "talking" ? "idle" : record.activity;
    record.activity = "talking";
    // Keep this as a local countdown. The scene clock resets when the world
    // tab mounts, so an absolute wall-clock timestamp would never expire.
    record.restoreAt = 1.7;
    record.frame = 0;
    record.frameTime = 0;
    setSpriteFrame(record);
    setLabel(record);
  }
}

export function createAgentNpcManager(options: AgentNpcManagerOptions) {
  return new AgentNpcManager(options);
}
