import * as THREE from "three";
import type { BifangFinish } from "../../domain/appearance.ts";
import type { BifangMood } from "../../domain/world.ts";
import type { WorldAgentActivity, WorldAgentCharacter, WorldAgentEncounter, WorldAgentNpc } from "../../domain/worldAgents.ts";
import { createBifangRig } from "../bifang.ts";
import { CELEBRATE_DURATION, PET_DURATION, sampleGesture } from "../motion.ts";
import { AGENT_SLOTS, resolveMovement, sampleWalkY, steerToward } from "../engine/NavWorld.ts";
import { attachBifangSkin, getBifangSkinSpec, type BifangSkinInstance } from "./BifangSkins.ts";
import { SubagentFairy } from "./SubagentFairy.ts";

const COMPANION_SCALE = 1.0;

const ACTIVITY_COLOR: Record<WorldAgentActivity, number> = {
  idle: 0x79d2b0,
  walking: 0x60a5fa,
  talking: 0x2dd4bf,
  working: 0x3b82f6,
  awaiting_approval: 0xf59e0b,
  delegating: 0xa78bfa,
  celebrating: 0x22c58e,
  failed: 0xef4444,
  sleeping: 0x94a3b8,
  offline: 0x64748b,
};

function moodForActivity(activity: WorldAgentActivity): BifangMood {
  switch (activity) {
    case "working":
      return "running";
    case "awaiting_approval":
    case "failed":
      return "awaiting";
    case "celebrating":
      return "done";
    case "sleeping":
    case "offline":
      return "sleeping";
    default:
      return "idle";
  }
}

interface AgentRecord {
  npc: WorldAgentNpc;
  character: WorldAgentCharacter;
  root: THREE.Group;
  bodyRoot: THREE.Group;
  rig: ReturnType<typeof createBifangRig>;
  skin: BifangSkinInstance;
  hitMesh: THREE.Mesh;
  statusHalo: THREE.Mesh;
  beaconOrb: THREE.Mesh;
  shadow: THREE.Mesh;
  targetPos: THREE.Vector3;
  facingYaw: number;
  deskIndex?: number;
  yaw: number;
  velX: number;
  velZ: number;
  speed: number;
  hopTimer: number;
  celebrateTimer: number;
  celebrateCooldown: number;
  drowsiness: number;
  phase: number;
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

export interface AgentPoolUpdateParams {
  dt: number;
  nowSec: number;
  camera: THREE.PerspectiveCamera;
  bifangPos: THREE.Vector3;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  lampPos: THREE.Vector3;
  lampColor: THREE.Color;
  lampIntensity: number;
  rimColor: THREE.Color;
  focusedAgentId?: string | null;
}

export class AgentActorPool {
  readonly group = new THREE.Group();
  readonly ready: Promise<void>;
  private readonly records = new Map<string, AgentRecord>();
  private readonly fairies = new Map<string, { fairy: SubagentFairy; npc: WorldAgentNpc }>();
  private readonly encounterLines = new Map<string, THREE.Line>();
  private readonly glowTex: THREE.CanvasTexture;
  private readonly contactTex: THREE.CanvasTexture;
  private currentFinish: BifangFinish = "plush";
  private hasInitialSync = false;

  constructor(glowTex: THREE.CanvasTexture, contactTex: THREE.CanvasTexture) {
    this.glowTex = glowTex;
    this.contactTex = contactTex;
    this.group.name = "agent-actor-pool";
    this.ready = Promise.resolve();
  }

  private resolveCharacter(npc: WorldAgentNpc): WorldAgentCharacter {
    if (npc.character) return npc.character;
    const key = `${npc.id} ${npc.name} ${npc.role}`.toLowerCase();
    if (/deepseek|鲸/.test(key)) return "deepseek";
    if (/claude|克劳德/.test(key)) return "claude";
    if (/gemini|星娘|星猫/.test(key)) return "gemini";
    if (/gpt|openai|codex|龙/.test(key)) return "gpt";
    return "generic";
  }

  private spawnAgent(npc: WorldAgentNpc): AgentRecord {
    const character = this.resolveCharacter(npc);
    const spec = getBifangSkinSpec(character);

    const root = new THREE.Group();
    const bodyRoot = new THREE.Group();
    const rig = createBifangRig({
      glowTex: this.glowTex,
      initialColor: spec.coatHex,
      companion: true,
    });
    const skin = attachBifangSkin(character, rig);

    bodyRoot.add(rig.visual);
    bodyRoot.position.y = COMPANION_SCALE * 0.31;
    root.add(bodyRoot);

    rig.applyAppearance({
      colorHex: spec.coatHex,
      bottomColorHex: spec.coatBottomHex,
      finish: this.currentFinish,
      mood: moodForActivity(npc.activity),
      idleOrbOverride: spec.idleOrb,
    });

    // Status ground halo ring
    const col = ACTIVITY_COLOR[npc.activity] ?? ACTIVITY_COLOR.idle;
    const statusHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.44, 0.022, 6, 28),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.72, depthWrite: false }),
    );
    statusHalo.rotation.x = -Math.PI / 2;
    statusHalo.position.y = 0.04;
    root.add(statusHalo);

    // Overhead status diamond orb (visible for awaiting / failed / delegating)
    const beaconOrb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.09, 0),
      new THREE.MeshBasicMaterial({ color: col }),
    );
    beaconOrb.position.y = 1.22;
    root.add(beaconOrb);

    // Contact shadow
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.95),
      new THREE.MeshBasicMaterial({ map: this.contactTex, transparent: true, opacity: 0.68, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    root.add(shadow);

    // Generous tap hit cylinder matching companion Bifang silhouette
    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.44, 0.44, 1.15, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    hitMesh.position.y = 0.56;
    hitMesh.userData.agentId = npc.id;
    root.add(hitMesh);

    const idx = this.records.size;
    const spawnX = (idx % 3 - 1) * 0.6;
    const spawnZ = 2.4 + (idx % 2) * 0.4;
    root.position.set(spawnX, sampleWalkY(spawnX, spawnZ), spawnZ);

    this.group.add(root);
    return {
      npc,
      character,
      root,
      bodyRoot,
      rig,
      skin,
      hitMesh,
      statusHalo,
      beaconOrb,
      shadow,
      targetPos: root.position.clone(),
      facingYaw: 0,
      yaw: 0,
      velX: 0,
      velZ: 0,
      speed: 0,
      hopTimer: 0,
      celebrateTimer: npc.activity === "celebrating" ? CELEBRATE_DURATION : 0,
      celebrateCooldown: 2.2 + (idx % 4) * 0.4,
      drowsiness: npc.activity === "sleeping" || npc.activity === "offline" ? 1 : 0,
      phase: idx * 1.37,
    };
  }

  triggerPet(agentId: string): void {
    const rec = this.records.get(agentId);
    if (!rec) return;
    rec.hopTimer = PET_DURATION;
    rec.drowsiness = 0;
  }

  sync(
    agents: readonly WorldAgentNpc[],
    encounters: readonly WorldAgentEncounter[],
    finish?: BifangFinish,
  ): void {
    if (finish) this.currentFinish = finish;

    const groundNpcs = agents.filter(a => !a.isSubagent && a.id !== "bifang" && a.avatar !== "bifang");
    const subNpcs = agents.filter(a => a.isSubagent);

    const activeIds = new Set(groundNpcs.map(a => a.id));
    for (const [id, rec] of this.records) {
      if (!activeIds.has(id)) {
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
      const prevActivity = rec?.npc.activity;
      if (!rec) {
        rec = this.spawnAgent(npc);
        this.records.set(npc.id, rec);
      }
      rec.npc = npc;
      rec.deskIndex = undefined;

      if (npc.activity === "celebrating" && prevActivity !== "celebrating") {
        rec.celebrateTimer = CELEBRATE_DURATION;
        rec.celebrateCooldown = 3.2;
      }

      rec.rig.applyAppearance({
        colorHex: rec.skin.spec.coatHex,
        bottomColorHex: rec.skin.spec.coatBottomHex,
        finish: this.currentFinish,
        mood: moodForActivity(npc.activity),
        idleOrbOverride: rec.skin.spec.idleOrb,
      });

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

      if (isNew && !this.hasInitialSync) {
        rec.root.position.copy(rec.targetPos);
        rec.yaw = rec.facingYaw;
        rec.root.rotation.y = rec.yaw;
      }
    }
    if (groundNpcs.length > 0) this.hasInitialSync = true;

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

  findNearestAgent(x: number, z: number, maxDist: number): THREE.Vector3 | null {
    let bestPos: THREE.Vector3 | null = null;
    let bestDist = maxDist;
    for (const rec of this.records.values()) {
      const d = Math.hypot(rec.root.position.x - x, rec.root.position.z - z);
      if (d < bestDist) {
        bestDist = d;
        bestPos = rec.root.position;
      }
    }
    return bestPos;
  }

  getAgentNpc(agentId: string): WorldAgentNpc | null {
    return this.records.get(agentId)?.npc ?? this.fairies.get(agentId)?.npc ?? null;
  }

  hasMovingActors(): boolean {
    for (const rec of this.records.values()) {
      if (rec.speed > 0.05 || rec.hopTimer > 0 || rec.celebrateTimer > 0) return true;
    }
    return this.records.size > 0 || this.fairies.size > 0;
  }

  update(params: AgentPoolUpdateParams): void {
    const { dt, nowSec, camera, bifangPos, sun, hemi, lampPos, lampColor, lampIntensity, rimColor, focusedAgentId } = params;

    for (const rec of this.records.values()) {
      if (rec.hopTimer > 0) rec.hopTimer = Math.max(0, rec.hopTimer - dt);
      if (rec.celebrateTimer > 0) rec.celebrateTimer = Math.max(0, rec.celebrateTimer - dt);

      if (rec.npc.activity === "celebrating" && rec.celebrateTimer <= 0) {
        rec.celebrateCooldown -= dt;
        if (rec.celebrateCooldown <= 0) {
          rec.celebrateTimer = CELEBRATE_DURATION;
          rec.celebrateCooldown = 3.2 + Math.random() * 1.4;
        }
      }

      const steer = steerToward(rec.root.position.x, rec.root.position.z, rec.targetPos.x, rec.targetPos.z, 0.36);
      let desiredVx = 0;
      let desiredVz = 0;
      let walking = false;

      if (steer.dist > 0.16) {
        const moveSpd = Math.min(2.35, Math.max(0.9, steer.dist * 2.1));
        desiredVx = steer.dx * moveSpd;
        desiredVz = steer.dz * moveSpd;
        const next = resolveMovement(
          rec.root.position.x,
          rec.root.position.z,
          desiredVx * dt,
          desiredVz * dt,
          0.36,
        );
        rec.root.position.x = next.x;
        rec.root.position.z = next.z;
        walking = true;
        const targetYaw = Math.atan2(steer.dx, steer.dz);
        const diff = targetYaw - rec.yaw;
        rec.yaw += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, dt * 8);
      } else {
        const isFocused = focusedAgentId === rec.npc.id;
        const distToBifang = Math.hypot(bifangPos.x - rec.root.position.x, bifangPos.z - rec.root.position.z);
        const canLookAtBifang =
          !isFocused &&
          distToBifang < 2.8 &&
          rec.npc.activity !== "working" &&
          rec.npc.activity !== "sleeping" &&
          rec.npc.activity !== "offline";
        const desiredYaw = isFocused
          ? Math.atan2(camera.position.x - rec.root.position.x, camera.position.z - rec.root.position.z)
          : canLookAtBifang
            ? Math.atan2(bifangPos.x - rec.root.position.x, bifangPos.z - rec.root.position.z)
            : rec.facingYaw;
        const diff = desiredYaw - rec.yaw;
        rec.yaw += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, dt * 6);
      }

      rec.velX = THREE.MathUtils.damp(rec.velX, desiredVx, 9, dt);
      rec.velZ = THREE.MathUtils.damp(rec.velZ, desiredVz, 9, dt);
      rec.speed = Math.hypot(rec.velX, rec.velZ);

      const groundY = sampleWalkY(rec.root.position.x, rec.root.position.z);
      rec.root.position.y = groundY;
      rec.root.rotation.y = rec.yaw;

      const sleepy =
        (rec.npc.activity === "sleeping" || rec.npc.activity === "offline") &&
        !walking &&
        rec.hopTimer <= 0 &&
        rec.celebrateTimer <= 0;
      rec.drowsiness = THREE.MathUtils.damp(rec.drowsiness, sleepy ? 1 : 0, sleepy ? 4 : 9, dt);

      const gesture = sampleGesture(rec.hopTimer, rec.celebrateTimer);
      const t = nowSec + rec.phase;
      const walkHop = walking ? Math.abs(Math.sin(t * 10.2)) * Math.min(0.11, rec.speed * 0.04) : 0;
      const bob = Math.sin(t * 2.4) * (sleepy ? 0.007 : 0.025);
      const hoverHeight = COMPANION_SCALE * (0.31 - 0.05 * rec.drowsiness);
      rec.bodyRoot.position.y = hoverHeight + bob + walkHop + gesture.lift;

      rec.rig.visual.rotation.x = THREE.MathUtils.damp(
        rec.rig.visual.rotation.x,
        (walking ? 0.13 : 0) + gesture.squash * 0.14,
        10,
        dt,
      );
      rec.rig.visual.rotation.z = THREE.MathUtils.damp(
        rec.rig.visual.rotation.z,
        (walking ? Math.sin(t * 10.2) * 0.065 : Math.sin(t * 1.7) * 0.03) + gesture.tilt,
        11,
        dt,
      );

      const speaking = rec.npc.activity === "talking" || rec.npc.activity === "delegating";
      const mood = moodForActivity(rec.npc.activity);
      const close = focusedAgentId === rec.npc.id;

      rec.skin.update(nowSec + rec.phase, dt, rec.speed);
      rec.rig.updateAnimation({
        dt,
        nowSec: t,
        camera,
        worldVelX: rec.velX,
        worldVelZ: rec.velZ,
        gesture,
        mood,
        sun,
        hemi,
        lampPos,
        lampColor,
        lampIntensity,
        rimColor,
        touch: null,
        close,
        scale: COMPANION_SCALE,
        speaking,
        drowsiness: rec.drowsiness,
      });

      const heightAbove = Math.max(0, rec.bodyRoot.position.y - hoverHeight);
      const s = COMPANION_SCALE * (0.86 - Math.min(0.28, heightAbove * 0.42));
      rec.shadow.scale.setScalar(s);
      (rec.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.26, 0.72 - heightAbove * 0.45);

      if (rec.beaconOrb.visible) {
        rec.beaconOrb.position.y = 1.22 + Math.sin(nowSec * 3.6 + rec.phase) * 0.07;
        rec.beaconOrb.rotation.y = nowSec * 2.4;
      }
    }

    for (const { fairy, npc } of this.fairies.values()) {
      const parentId = npc.parentNpcId ?? npc.targetAgentId;
      const parentPos = (parentId && this.records.get(parentId)?.root.position) || bifangPos;
      fairy.update(nowSec, parentPos);
    }

    for (const [key, line] of this.encounterLines) {
      const [fromId, toId] = key.split("->");
      const a = this.getAgentWorldPosition(fromId) ?? bifangPos;
      const b = this.getAgentWorldPosition(toId) ?? bifangPos;
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      mid.y += 1.05;
      const pts = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(a.x, a.y + 0.55, a.z),
        mid,
        new THREE.Vector3(b.x, b.y + 0.55, b.z),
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
      worldPt.set(rec.root.position.x, rec.root.position.y + 1.28, rec.root.position.z);
      worldPt.project(camera);
      const visible = worldPt.z < 1 && Math.abs(worldPt.x) < 1.02 && Math.abs(worldPt.y) < 1.02;
      out.push({
        id: rec.npc.id,
        name: rec.npc.name,
        status: rec.npc.statusLabel,
        activity: rec.npc.activity,
        character: rec.character,
        screenX: (worldPt.x * 0.5 + 0.5) * width,
        screenY: (-worldPt.y * 0.5 + 0.5) * height,
        visible,
      });
    }
    return out;
  }
}
