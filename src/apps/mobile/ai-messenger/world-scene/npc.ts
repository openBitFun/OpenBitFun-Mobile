import * as THREE from "three";
import type { BifangMood, RoomId } from "../domain/world.ts";
import { createBifangRig } from "./bifang.ts";
import { sampleGesture } from "./motion.ts";

/** A small, renderer-owned description of an agent living in the diorama. */
export type AgentNpcActivity = "idle" | "working" | "awaiting" | "talking" | "done" | "offline";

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
}

export interface AgentNpcManagerOptions {
  scene: THREE.Scene;
  glowTex: THREE.CanvasTexture;
  contactTex: THREE.CanvasTexture;
  camera: THREE.Camera;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  lamp: THREE.PointLight;
  paneLight: THREE.Color;
  onInteract?: (id: string) => void;
}

export interface AgentNpcManagerContext {
  activeRoom: RoomId;
  roomX: number;
  fieldMode?: boolean;
  morphMode?: boolean;
  nowSec: number;
}

const ROOM_X: Record<RoomId, number> = { cabin: 0, studio: -5.5, garden: 5.5 };
const NPC_MOOD: Record<AgentNpcActivity, BifangMood> = {
  idle: "idle",
  working: "running",
  awaiting: "awaiting",
  talking: "awaiting",
  done: "done",
  offline: "sleeping",
};
const ACTIVITY_LABEL: Record<AgentNpcActivity, string> = {
  idle: "待机",
  working: "工作中",
  awaiting: "等待确认",
  talking: "交流中",
  done: "已完成",
  offline: "离线",
};

type NpcRecord = AgentNpcDefinition & {
  root: THREE.Group;
  rig: ReturnType<typeof createBifangRig>;
  shadow: THREE.Mesh;
  label: THREE.Sprite;
  labelTex: THREE.CanvasTexture;
  target: THREE.Vector3;
  waypointIndex: number;
  pause: number;
  lastLabel: string;
};

function worldPoint(room: RoomId, local: readonly [number, number], fieldMode = false) {
  if (fieldMode) return new THREE.Vector3(local[0], 0.57, local[1]);
  const x = ROOM_X[room];
  return new THREE.Vector3(x + local[0], 0.57, local[1] - x);
}

function roundedLabelTexture(name: string, role: string, activity: AgentNpcActivity, status: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(24, 32, 37, .82)";
  ctx.beginPath();
  ctx.roundRect(4, 4, 504, 120, 26);
  ctx.fill();
  ctx.fillStyle = activity === "working" ? "#63b3ed" : activity === "awaiting" || activity === "talking" ? "#f6c453" : activity === "offline" ? "#8b949e" : "#79d2b0";
  ctx.beginPath();
  ctx.arc(30, 32, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f7fafc";
  ctx.font = "700 25px system-ui, sans-serif";
  ctx.fillText(name, 50, 41);
  ctx.fillStyle = "#b7c3ca";
  ctx.font = "500 18px system-ui, sans-serif";
  ctx.fillText(`${role} · ${ACTIVITY_LABEL[activity]}`, 50, 70);
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "500 17px system-ui, sans-serif";
  ctx.fillText(status.slice(0, 34), 50, 98);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createShadow(tex: THREE.CanvasTexture) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.72, 0.72),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.54, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.018;
  return mesh;
}

function setLabel(record: NpcRecord) {
  const key = `${record.name}|${record.role}|${record.activity}|${record.status}`;
  if (key === record.lastLabel) return;
  record.lastLabel = key;
  record.labelTex.dispose();
  record.labelTex = roundedLabelTexture(record.name, record.role, record.activity, record.status);
  (record.label.material as THREE.SpriteMaterial).map = record.labelTex;
  record.label.material.needsUpdate = true;
}

export class AgentNpcManager {
  readonly root = new THREE.Group();
  private readonly options: AgentNpcManagerOptions;
  private readonly records = new Map<string, NpcRecord>();

  constructor(options: AgentNpcManagerOptions) {
    this.options = options;
    this.root.name = "agent-npc-settlement";
    options.scene.add(this.root);
  }

  sync(definitions: readonly AgentNpcDefinition[]) {
    const wanted = new Set(definitions.map(definition => definition.id));
    for (const [id, record] of this.records) {
      if (wanted.has(id)) continue;
      record.root.removeFromParent();
      record.labelTex.dispose();
      record.rig.visual.traverse(child => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) child.material.forEach(material => material.dispose());
          else child.material.dispose();
        }
      });
      this.records.delete(id);
    }

    for (const definition of definitions) {
      const existing = this.records.get(definition.id);
      if (existing) {
        Object.assign(existing, definition);
        setLabel(existing);
        existing.rig.applyAppearance({ colorHex: definition.color, finish: "plush", mood: NPC_MOOD[definition.activity] });
        continue;
      }
      const root = new THREE.Group();
      root.name = `agent-npc-${definition.id}`;
      const rig = createBifangRig({ glowTex: this.options.glowTex, initialColor: definition.color });
      rig.applyAppearance({ colorHex: definition.color, finish: "plush", mood: NPC_MOOD[definition.activity] });
      rig.visual.scale.setScalar(0.72);
      rig.hitMesh.userData.target = "bifang";
      rig.hitMesh.userData.npcId = definition.id;
      root.add(rig.visual);
      const shadow = createShadow(this.options.contactTex);
      root.add(shadow);
      const labelTex = roundedLabelTexture(definition.name, definition.role, definition.activity, definition.status);
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthWrite: false }));
      label.position.set(0, 0.92, 0);
      label.scale.set(0.98, 0.245, 1);
      root.add(label);
      const target = worldPoint(definition.room, definition.localPosition);
      root.position.copy(target);
      this.root.add(root);
      const record = {
        ...definition,
        root,
        rig,
        shadow,
        label,
        labelTex,
        target: target.clone(),
        waypointIndex: 0,
        pause: 1.5 + Math.random() * 2,
        lastLabel: `${definition.name}|${definition.role}|${definition.activity}|${definition.status}`,
      } satisfies NpcRecord;
      this.records.set(definition.id, record);
      setLabel(record);
    }
  }

  hitMeshes() {
    return [...this.records.values()].map(record => record.rig.hitMesh);
  }

  setActivity(id: string, activity: AgentNpcActivity, status?: string) {
    const record = this.records.get(id);
    if (!record) return;
    record.activity = activity;
    if (status !== undefined) record.status = status;
    record.rig.applyAppearance({ colorHex: record.color, finish: "plush", mood: NPC_MOOD[activity] });
    setLabel(record);
  }

  update(dt: number, context: AgentNpcManagerContext) {
    this.root.visible = !context.morphMode;
    if (context.morphMode) return;
    const gesture = sampleGesture(0, 0);
    for (const record of this.records.values()) {
      const roomDistance = Math.abs(ROOM_X[record.room] - context.roomX);
      record.root.visible = context.fieldMode || roomDistance < 8.9;
      if (!record.root.visible) continue;
      const waypoints: Array<[number, number]> = record.waypoints?.length
        ? record.waypoints
        : [
            record.localPosition,
            [record.localPosition[0] + 0.7, record.localPosition[1] - 0.35],
            [record.localPosition[0] - 0.52, record.localPosition[1] + 0.28],
          ];
      const isPaused = record.activity === "offline" || record.activity === "awaiting" || record.activity === "talking";
      if (!isPaused) {
        const targetLocal = waypoints[record.waypointIndex % waypoints.length];
        record.target.copy(worldPoint(record.room, targetLocal, context.fieldMode));
        const delta = record.target.clone().sub(record.root.position);
        delta.y = 0;
        const distance = delta.length();
        if (distance < 0.08) {
          record.pause -= dt;
          if (record.pause <= 0) {
            record.waypointIndex = (record.waypointIndex + 1) % waypoints.length;
            record.pause = 2.4 + (record.waypointIndex % 3) * 0.7;
          }
        } else {
          delta.normalize();
          record.root.position.addScaledVector(delta, Math.min(distance, dt * (record.activity === "working" ? 0.33 : 0.23)));
          const yaw = Math.atan2(delta.x, delta.z);
          const diff = yaw - record.root.rotation.y;
          record.root.rotation.y += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, dt * 6);
        }
      }
      const mood = NPC_MOOD[record.activity];
      record.rig.updateAnimation({
        dt,
        nowSec: context.nowSec + record.id.length,
        camera: this.options.camera,
        worldVelX: 0,
        worldVelZ: 0,
        gesture,
        mood,
        sun: this.options.sun,
        hemi: this.options.hemi,
        lamp: this.options.lamp,
        paneLight: this.options.paneLight,
        touch: null,
        close: false,
        scale: record.activity === "working" ? 0.78 : 0.72,
        speaking: record.activity === "talking",
        drowsiness: record.activity === "offline" ? 1 : 0,
      });
      record.shadow.position.set(record.root.position.x, 0.018, record.root.position.z + 0.03);
      record.shadow.scale.setScalar(record.activity === "offline" ? 0.58 : 0.72);
      setLabel(record);
    }
  }

  interact(id: string) {
    this.options.onInteract?.(id);
    const record = this.records.get(id);
    if (!record) return;
    if (record.activity !== "offline") {
      record.activity = "talking";
      setLabel(record);
      window.setTimeout(() => {
        if (record.activity === "talking") {
          record.activity = "idle";
          setLabel(record);
        }
      }, 1700);
    }
  }
}

export function createAgentNpcManager(options: AgentNpcManagerOptions) {
  return new AgentNpcManager(options);
}
