import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import type { WorldAgentActivity, WorldAgentCharacter, WorldAgentEncounter, WorldAgentNpc } from "../../domain/worldAgents.ts";
import { AGENT_SLOTS, resolveMovement, sampleWalkY, steerToward } from "../engine/NavWorld.ts";
import { SubagentFairy } from "./SubagentFairy.ts";
import agentChibiUrl from "../assets/agent_chibi.glb";

interface ProviderPalette {
  hair: number;
  iris: number;
  outfit: number;
  trim: number;
  accent: number;
  boots: number;
  halo: number;
  accMesh: string;
}

const PROVIDER_PALETTES: Record<WorldAgentCharacter, ProviderPalette> = {
  claude: {
    hair: 0xd95f2b,
    iris: 0xf59e0b,
    outfit: 0xf7eee0,
    trim: 0xd95f2b,
    accent: 0xe6b450,
    boots: 0x4b352a,
    halo: 0xfb923c,
    accMesh: "Acc_Claude",
  },
  gpt: {
    hair: 0xf0eef9,
    iris: 0x10b981,
    outfit: 0x243b4a,
    trim: 0x5eead4,
    accent: 0xe2e8f0,
    boots: 0x1e293b,
    halo: 0x34d399,
    accMesh: "Acc_Gpt",
  },
  deepseek: {
    hair: 0x3b78e7,
    iris: 0x38bdf8,
    outfit: 0x1f2d52,
    trim: 0xe0f2fe,
    accent: 0x38bdf8,
    boots: 0x17203a,
    halo: 0x67e8f9,
    accMesh: "Acc_Deepseek",
  },
  gemini: {
    hair: 0x9b72f2,
    iris: 0xe879f9,
    outfit: 0x2d2a66,
    trim: 0xf5d0fe,
    accent: 0xfde047,
    boots: 0x252254,
    halo: 0xc4b5fd,
    accMesh: "Acc_Gemini",
  },
  generic: {
    hair: 0x55968f,
    iris: 0x2dd4bf,
    outfit: 0xf4ede0,
    trim: 0x3f847d,
    accent: 0xe2a858,
    boots: 0x4f4034,
    halo: 0x5eead4,
    accMesh: "Acc_Generic",
  },
};

const ACTIVITY_COLOR: Record<WorldAgentActivity, number> = {
  idle: 0x79d2b0,
  walking: 0x60a5fa,
  talking: 0x2dd4bf,
  working: 0x3b82f6,
  awaiting_approval: 0xf59e0b,
  delegating: 0xa78bfa,
  celebrating: 0x22c55e,
  failed: 0xef4444,
  sleeping: 0x94a3b8,
  offline: 0x64748b,
};

const ALL_ACC_MESHES = ["Acc_Claude", "Acc_Gpt", "Acc_Deepseek", "Acc_Gemini", "Acc_Generic"];

function animForActivity(activity: WorldAgentActivity): string {
  switch (activity) {
    case "working":
      return "Work";
    case "awaiting_approval":
    case "delegating":
    case "talking":
      return "Wave";
    case "celebrating":
      return "Celebrate";
    case "sleeping":
      return "Sleep";
    case "failed":
      return "Fail";
    case "walking":
      return "Walk";
    default:
      return "Idle";
  }
}

function loadChibiGlb(url: string): Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }> {
  const loader = new GLTFLoader();
  if (url.startsWith("data:")) {
    return new Promise((resolve, reject) => {
      try {
        const comma = url.indexOf(",");
        if (comma < 0) throw new Error("Invalid GLB data URL");
        const binary = atob(url.slice(comma + 1));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        loader.parse(bytes.buffer, "", gltf => resolve({ scene: gltf.scene, animations: gltf.animations }), reject);
      } catch (err) {
        reject(err);
      }
    });
  }
  return new Promise((resolve, reject) => {
    loader.load(url, gltf => resolve({ scene: gltf.scene, animations: gltf.animations }), undefined, reject);
  });
}

interface AgentRecord {
  npc: WorldAgentNpc;
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  currentAnim: string;
  hitMesh: THREE.Mesh;
  statusHalo: THREE.Mesh;
  beaconOrb: THREE.Mesh;
  shadow: THREE.Mesh;
  targetPos: THREE.Vector3;
  facingYaw: number;
  deskIndex?: number;
  yaw: number;
  speed: number;
}

export interface AgentLabelProjection {
  id: string;
  name: string;
  status: string;
  activity: WorldAgentActivity;
  character: WorldAgentCharacter;
  screenX: number;
  screenY: number;
  visible: boolean;
}

export class AgentActorPool {
  readonly group = new THREE.Group();
  readonly ready: Promise<void>;
  private templateScene: THREE.Group | null = null;
  private templateAnims: THREE.AnimationClip[] = [];
  private readonly records = new Map<string, AgentRecord>();
  private readonly fairies = new Map<string, { fairy: SubagentFairy; npc: WorldAgentNpc }>();
  private readonly encounterLines = new Map<string, THREE.Line>();
  private readonly contactTex: THREE.CanvasTexture;
  private pendingAgents: WorldAgentNpc[] = [];
  private pendingEncounters: WorldAgentEncounter[] = [];
  private hasInitialSync = false;

  constructor(contactTex: THREE.CanvasTexture) {
    this.contactTex = contactTex;
    this.group.name = "agent-actor-pool";
    this.ready = loadChibiGlb(agentChibiUrl)
      .then(({ scene, animations }) => {
        this.templateScene = scene;
        this.templateAnims = animations;
        this.sync(this.pendingAgents, this.pendingEncounters);
      })
      .catch(err => {
        console.error("[AgentActorPool] Failed to load agent_chibi.glb:", err);
      });
  }

  private resolveCharacter(npc: WorldAgentNpc): WorldAgentCharacter {
    if (npc.character) return npc.character;
    const key = `${npc.id} ${npc.name} ${npc.role}`.toLowerCase();
    if (/deepseek|鲸/.test(key)) return "deepseek";
    if (/claude|克劳德/.test(key)) return "claude";
    if (/gemini|星娘/.test(key)) return "gemini";
    if (/gpt|openai|codex|龙娘/.test(key)) return "gpt";
    return "generic";
  }

  private spawnAgent(npc: WorldAgentNpc): AgentRecord {
    const root = new THREE.Group();
    const model = SkeletonUtils.clone(this.templateScene!) as THREE.Group;
    model.scale.setScalar(1.06);

    const charKey = this.resolveCharacter(npc);
    const pal = PROVIDER_PALETTES[charKey] ?? PROVIDER_PALETTES.generic;

    // First hide all provider accessory nodes cleanly (handles multi-material glTF splits)
    const accNodes: THREE.Object3D[] = [];
    model.traverse(obj => {
      if (ALL_ACC_MESHES.some(name => obj.name === name || obj.name.startsWith(name + "_"))) {
        accNodes.push(obj);
      }
    });
    for (const node of accNodes) {
      const keep = node.name === pal.accMesh || node.name.startsWith(pal.accMesh + "_");
      node.visible = keep;
      if (!keep) {
        node.traverse(child => { child.visible = false; });
      }
    }

    model.traverse(obj => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      const hasVColor = Boolean(mesh.geometry.attributes.color);
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const cloned = mats.map(raw => {
        const std = (raw as THREE.MeshStandardMaterial).clone();
        if (hasVColor && std.name !== "M_EyeShine" && std.name !== "M_Iris" && std.name !== "M_Halo") {
          std.vertexColors = true;
        }
        switch (std.name) {
          case "M_Hair":
            std.color.setHex(pal.hair);
            break;
          case "M_Iris":
            std.color.setHex(pal.iris);
            std.emissive.setHex(pal.iris);
            std.emissiveIntensity = 0.28;
            break;
          case "M_OutfitPrimary":
            std.color.setHex(pal.outfit);
            break;
          case "M_OutfitTrim":
            std.color.setHex(pal.trim);
            break;
          case "M_Accent":
            std.color.setHex(pal.accent);
            break;
          case "M_Boots":
            std.color.setHex(pal.boots);
            break;
          case "M_Halo":
            std.color.setHex(pal.halo);
            std.emissive.setHex(pal.halo);
            std.emissiveIntensity = 1.1;
            break;
        }
        std.needsUpdate = true;
        return std;
      });
      mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0];
    });
    root.add(model);

    // Status ground halo ring
    const col = ACTIVITY_COLOR[npc.activity] ?? ACTIVITY_COLOR.idle;
    const statusHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.025, 6, 28),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.78, depthWrite: false }),
    );
    statusHalo.rotation.x = -Math.PI / 2;
    statusHalo.position.y = 0.04;
    root.add(statusHalo);

    // Overhead status diamond orb (visible for awaiting / failed / delegating)
    const beaconOrb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshBasicMaterial({ color: col }),
    );
    beaconOrb.position.y = 1.38;
    root.add(beaconOrb);

    // Contact shadow
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.95),
      new THREE.MeshBasicMaterial({ map: this.contactTex, transparent: true, opacity: 0.65, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    root.add(shadow);

    // Generous tap hit cylinder
    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 1.32, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    hitMesh.position.y = 0.66;
    hitMesh.userData.agentId = npc.id;
    root.add(hitMesh);

    const mixer = new THREE.AnimationMixer(model);
    const actions = new Map<string, THREE.AnimationAction>();
    for (const clip of this.templateAnims) {
      actions.set(clip.name, mixer.clipAction(clip));
    }

    const startClip = animForActivity(npc.activity);
    const act = actions.get(startClip) ?? actions.get("Idle");
    if (act) act.play();

    // Start near the central plaza entrance so arrivals walk visibly to desks
    const spawnX = 0.0 + (this.records.size % 3 - 1) * 0.6;
    const spawnZ = 2.4 + (this.records.size % 2) * 0.4;
    root.position.set(spawnX, sampleWalkY(spawnX, spawnZ), spawnZ);

    this.group.add(root);
    return {
      npc,
      root,
      mixer,
      actions,
      currentAnim: startClip,
      hitMesh,
      statusHalo,
      beaconOrb,
      shadow,
      targetPos: root.position.clone(),
      facingYaw: 0,
      yaw: 0,
      speed: 0,
    };
  }

  private switchAnim(rec: AgentRecord, nextName: string): void {
    if (rec.currentAnim === nextName) return;
    const next = rec.actions.get(nextName) ?? rec.actions.get("Idle");
    const prev = rec.actions.get(rec.currentAnim);
    if (!next) return;
    next.reset().setEffectiveWeight(1).fadeIn(0.24).play();
    if (prev) prev.fadeOut(0.24);
    rec.currentAnim = nextName;
  }

  sync(agents: readonly WorldAgentNpc[], encounters: readonly WorldAgentEncounter[]): void {
    this.pendingAgents = [...agents];
    this.pendingEncounters = [...encounters];
    if (!this.templateScene) return;

    // Filter out Bifang primary mascot (rendered by BifangActor)
    const groundNpcs = agents.filter(a => !a.isSubagent && a.id !== "bifang" && a.avatar !== "bifang");
    const subNpcs = agents.filter(a => a.isSubagent);

    // Sync ground rigged chibi agents
    const activeIds = new Set(groundNpcs.map(a => a.id));
    for (const [id, rec] of this.records) {
      if (!activeIds.has(id)) {
        rec.mixer.stopAllAction();
        this.group.remove(rec.root);
        this.records.delete(id);
      }
    }

    const usedWorkSlots = new Set<number>();
    let workCursor = 0;
    let awaitCursor = 0;
    let celebCursor = 0;
    let failCursor = 0;
    let restCursor = 0;

    for (const npc of groundNpcs) {
      let rec = this.records.get(npc.id);
      const isNew = !rec;
      if (!rec) {
        rec = this.spawnAgent(npc);
        this.records.set(npc.id, rec);
      }
      rec.npc = npc;
      rec.deskIndex = undefined;

      const col = ACTIVITY_COLOR[npc.activity] ?? ACTIVITY_COLOR.idle;
      (rec.statusHalo.material as THREE.MeshBasicMaterial).color.setHex(col);
      (rec.beaconOrb.material as THREE.MeshBasicMaterial).color.setHex(col);
      rec.beaconOrb.visible =
        npc.activity === "awaiting_approval" || npc.activity === "failed" || npc.activity === "delegating";

      if (npc.activity === "working") {
        let slotIdx = npc.preferredDeskSlot;
        if (slotIdx === undefined || usedWorkSlots.has(slotIdx) || slotIdx >= AGENT_SLOTS.work.length) {
          while (usedWorkSlots.has(workCursor) && workCursor < AGENT_SLOTS.work.length) workCursor++;
          slotIdx = workCursor % AGENT_SLOTS.work.length;
        }
        usedWorkSlots.add(slotIdx);
        const s = AGENT_SLOTS.work[slotIdx];
        rec.targetPos.set(s.x, sampleWalkY(s.x, s.z), s.z);
        rec.facingYaw = s.facingYaw;
        rec.deskIndex = s.deskIndex;
      } else if (npc.activity === "awaiting_approval" || npc.activity === "delegating" || npc.activity === "talking") {
        const s = AGENT_SLOTS.awaiting[awaitCursor++ % AGENT_SLOTS.awaiting.length];
        rec.targetPos.set(s.x, sampleWalkY(s.x, s.z), s.z);
        rec.facingYaw = s.facingYaw;
      } else if (npc.activity === "celebrating") {
        const s = AGENT_SLOTS.celebrating[celebCursor++ % AGENT_SLOTS.celebrating.length];
        rec.targetPos.set(s.x, sampleWalkY(s.x, s.z), s.z);
        rec.facingYaw = s.facingYaw;
      } else if (npc.activity === "failed") {
        const s = AGENT_SLOTS.failed[failCursor++ % AGENT_SLOTS.failed.length];
        rec.targetPos.set(s.x, sampleWalkY(s.x, s.z), s.z);
        rec.facingYaw = s.facingYaw;
      } else {
        const s = AGENT_SLOTS.rest[restCursor++ % AGENT_SLOTS.rest.length];
        rec.targetPos.set(s.x, sampleWalkY(s.x, s.z), s.z);
        rec.facingYaw = s.facingYaw;
      }

      // Snap initial roster to their zone stations so frame 1 is cleanly composed
      if (isNew && !this.hasInitialSync) {
        rec.root.position.copy(rec.targetPos);
        rec.yaw = rec.facingYaw;
        rec.root.rotation.y = rec.yaw;
      }
    }
    if (groundNpcs.length > 0) this.hasInitialSync = true;

    // Sync subagent fairies
    const activeFairyIds = new Set(subNpcs.map(s => s.id));
    for (const [id, entry] of this.fairies) {
      if (!activeFairyIds.has(id)) {
        this.group.remove(entry.fairy.group);
        this.group.remove(entry.fairy.tetherLine);
        this.fairies.delete(id);
      }
    }
    subNpcs.forEach((npc, idx) => {
      let entry = this.fairies.get(npc.id);
      if (!entry) {
        const fairy = new SubagentFairy(npc.id, this.resolveCharacter(npc), idx);
        this.group.add(fairy.group, fairy.tetherLine);
        entry = { fairy, npc };
        this.fairies.set(npc.id, entry);
      } else {
        entry.npc = npc;
      }
    });

    // Clear old encounter arcs
    for (const line of this.encounterLines.values()) {
      this.group.remove(line);
      line.geometry.dispose();
    }
    this.encounterLines.clear();
    for (const enc of encounters) {
      if (enc.kind !== "delegation" && enc.kind !== "conversation") continue;
      if (!enc.toAgentId) continue;
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]);
      const line = new THREE.Line(
        geo,
        new THREE.LineBasicMaterial({
          color: enc.kind === "delegation" ? 0xa78bfa : 0x2dd4bf,
          transparent: true,
          opacity: 0.6,
        }),
      );
      this.group.add(line);
      this.encounterLines.set(`${enc.fromAgentId}->${enc.toAgentId}`, line);
    }
  }

  getOccupiedDesks(): Set<number> {
    const out = new Set<number>();
    for (const rec of this.records.values()) {
      if (rec.deskIndex !== undefined) out.add(rec.deskIndex);
    }
    return out;
  }

  getHitMeshes(): THREE.Object3D[] {
    const hits: THREE.Object3D[] = [];
    for (const rec of this.records.values()) hits.push(rec.hitMesh);
    for (const f of this.fairies.values()) hits.push(f.fairy.hitMesh);
    return hits;
  }

  getAgentWorldPosition(agentId: string): THREE.Vector3 | null {
    const rec = this.records.get(agentId);
    if (rec) return rec.root.position;
    const f = this.fairies.get(agentId);
    if (f) return f.fairy.group.position;
    return null;
  }

  getAgentNpc(agentId: string): WorldAgentNpc | null {
    return this.records.get(agentId)?.npc ?? this.fairies.get(agentId)?.npc ?? null;
  }

  hasMovingActors(): boolean {
    for (const rec of this.records.values()) {
      if (rec.speed > 0.05) return true;
    }
    return this.records.size > 0 || this.fairies.size > 0;
  }

  update(dt: number, nowSec: number, bifangPos: THREE.Vector3): void {
    for (const rec of this.records.values()) {
      const steer = steerToward(rec.root.position.x, rec.root.position.z, rec.targetPos.x, rec.targetPos.z, 0.36);
      if (steer.dist > 0.16) {
        const moveSpd = Math.min(2.35, Math.max(0.9, steer.dist * 2.1));
        const next = resolveMovement(
          rec.root.position.x,
          rec.root.position.z,
          steer.dx * moveSpd * dt,
          steer.dz * moveSpd * dt,
          0.36,
        );
        rec.root.position.x = next.x;
        rec.root.position.z = next.z;
        rec.speed = moveSpd;
        const targetYaw = Math.atan2(steer.dx, steer.dz);
        const diff = targetYaw - rec.yaw;
        rec.yaw += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, dt * 8);
        this.switchAnim(rec, "Walk");
      } else {
        rec.speed = 0;
        const diff = rec.facingYaw - rec.yaw;
        rec.yaw += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, dt * 6);
        this.switchAnim(rec, animForActivity(rec.npc.activity));
      }
      rec.root.position.y = sampleWalkY(rec.root.position.x, rec.root.position.z);
      rec.root.rotation.y = rec.yaw;

      if (rec.beaconOrb.visible) {
        rec.beaconOrb.position.y = 1.38 + Math.sin(nowSec * 3.6) * 0.08;
        rec.beaconOrb.rotation.y = nowSec * 2.4;
      }
      rec.mixer.update(dt);
    }

    // Subagent fairies orbit their parent Agent (or Bifang if parent absent)
    for (const { fairy, npc } of this.fairies.values()) {
      const parentId = npc.parentNpcId ?? npc.targetAgentId;
      const parentPos = (parentId && this.records.get(parentId)?.root.position) || bifangPos;
      fairy.update(nowSec, parentPos);
    }

    // Update encounter curves
    for (const [key, line] of this.encounterLines) {
      const [fromId, toId] = key.split("->");
      const a = this.getAgentWorldPosition(fromId) ?? bifangPos;
      const b = this.getAgentWorldPosition(toId) ?? bifangPos;
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      mid.y += 1.25;
      const pts = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(a.x, a.y + 0.65, a.z),
        mid,
        new THREE.Vector3(b.x, b.y + 0.65, b.z),
      ).getPoints(2);
      const posAttr = line.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < 3; i++) {
        posAttr.setXYZ(i, pts[i].x, pts[i].y, pts[i].z);
      }
      posAttr.needsUpdate = true;
    }
  }

  projectLabels(camera: THREE.PerspectiveCamera, width: number, height: number): AgentLabelProjection[] {
    const out: AgentLabelProjection[] = [];
    const worldPt = new THREE.Vector3();
    for (const rec of this.records.values()) {
      worldPt.set(rec.root.position.x, rec.root.position.y + 1.56, rec.root.position.z);
      worldPt.project(camera);
      const visible = worldPt.z < 1 && Math.abs(worldPt.x) < 1.02 && Math.abs(worldPt.y) < 1.02;
      out.push({
        id: rec.npc.id,
        name: rec.npc.name,
        status: rec.npc.statusLabel,
        activity: rec.npc.activity,
        character: this.resolveCharacter(rec.npc),
        screenX: (worldPt.x * 0.5 + 0.5) * width,
        screenY: (-worldPt.y * 0.5 + 0.5) * height,
        visible,
      });
    }
    return out;
  }
}
