import * as THREE from "three";
import { BIFANG_COLORS, type BifangColor } from "../../domain/appearance.ts";
import type { RoomId, WorldSnapshot } from "../../domain/world.ts";
import { createBifangRig } from "../bifang.ts";
import { CELEBRATE_DURATION, PET_DURATION, sampleGesture } from "../motion.ts";
import { ZONE_CENTERS, resolveMovement, sampleWalkY, steerToward } from "../engine/NavWorld.ts";

const BIFANG_COLOR_HEX: Record<BifangColor, string> = Object.fromEntries(
  BIFANG_COLORS.map(c => [c.key, c.hex]),
) as Record<BifangColor, string>;

export class BifangActor {
  readonly root = new THREE.Group();
  readonly rig: ReturnType<typeof createBifangRig>;
  readonly hitMesh: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly dustPuffs: Array<{ mesh: THREE.Mesh; age: number; vel: THREE.Vector3; active: boolean }> = [];
  private dustCursor = 0;
  private dustTimer = 0;
  private moveTarget: { x: number; z: number } | null = null;
  private velX = 0;
  private velZ = 0;
  private speed = 0;
  private yaw = 0.2;
  private hopTimer = 0;
  private celebrateTimer = 0;
  private drowsiness = 0;
  private lastRoom: RoomId = "cabin";
  private scale = 1.25;
  private strokeDir: THREE.Vector3 | null = null;
  private mood: WorldSnapshot["bifang"]["mood"] = "idle";
  private speaking = false;

  constructor(glowTex: THREE.CanvasTexture, contactTex: THREE.CanvasTexture) {
    this.root.position.set(-0.6, sampleWalkY(-0.6, 1.8) + 0.56, 1.8);
    this.rig = createBifangRig({
      glowTex,
      initialColor: BIFANG_COLOR_HEX.bifang,
    });
    this.root.add(this.rig.visual);
    this.hitMesh = this.rig.hitMesh;

    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 1.15),
      new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    this.shadow.rotation.x = -Math.PI / 2;

    // Tiny footstep dust puffs
    const puffGeo = new THREE.SphereGeometry(0.08, 7, 6);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(
        puffGeo,
        new THREE.MeshBasicMaterial({ color: 0xfaf6ee, transparent: true, opacity: 0, depthWrite: false }),
      );
      m.visible = false;
      this.dustPuffs.push({ mesh: m, age: 0, vel: new THREE.Vector3(), active: false });
    }
  }

  attachEffectsTo(scene: THREE.Scene): void {
    scene.add(this.shadow);
    for (const p of this.dustPuffs) scene.add(p.mesh);
  }

  getWorldPosition(): THREE.Vector3 {
    return this.root.position;
  }

  walkTo(x: number, z: number): void {
    this.moveTarget = { x, z };
  }

  setStrokeDir(dir: THREE.Vector3 | null): void {
    this.strokeDir = dir;
  }

  setSpeaking(speaking: boolean): void {
    this.speaking = speaking;
  }

  triggerPet(): void {
    this.hopTimer = PET_DURATION;
    this.drowsiness = 0;
  }

  triggerCelebrate(): void {
    this.celebrateTimer = CELEBRATE_DURATION;
    this.drowsiness = 0;
  }

  isAnimating(): boolean {
    return this.speed > 0.05 || this.moveTarget !== null || this.hopTimer > 0 || this.celebrateTimer > 0;
  }

  applySnapshot(snapshot: WorldSnapshot): void {
    this.mood = snapshot.bifang.mood;
    this.rig.applyAppearance({
      colorHex: BIFANG_COLOR_HEX[snapshot.bifang.color] ?? BIFANG_COLOR_HEX.bifang,
      finish: snapshot.bifang.finish,
      mood: snapshot.bifang.mood,
    });

    if (snapshot.environment.activeRoom !== this.lastRoom) {
      this.lastRoom = snapshot.environment.activeRoom;
      const dest = ZONE_CENTERS[this.lastRoom];
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        this.root.position.x = dest.x;
        this.root.position.z = dest.z;
        this.moveTarget = null;
      } else {
        this.walkTo(dest.x, dest.z);
      }
    }
  }

  private spawnDust(x: number, y: number, z: number): void {
    const d = this.dustPuffs[this.dustCursor % this.dustPuffs.length];
    this.dustCursor++;
    d.active = true;
    d.age = 0;
    d.mesh.visible = true;
    d.mesh.position.set(x + (Math.random() - 0.5) * 0.24, y + 0.08, z + (Math.random() - 0.5) * 0.24);
    d.mesh.scale.setScalar(0.55);
    d.vel.set((Math.random() - 0.5) * 0.3, 0.55 + Math.random() * 0.25, (Math.random() - 0.5) * 0.3);
    (d.mesh.material as THREE.MeshBasicMaterial).opacity = 0.65;
  }

  update(params: {
    dt: number;
    nowSec: number;
    camera: THREE.PerspectiveCamera;
    moveRight: number;
    moveForward: number;
    camForwardXZ: { x: number; z: number };
    camRightXZ: { x: number; z: number };
    sun: THREE.DirectionalLight;
    hemi: THREE.HemisphereLight;
    lampPos: THREE.Vector3;
    lampColor: THREE.Color;
    lampIntensity: number;
    rimColor: THREE.Color;
    close: boolean;
    nearbyAgentPos?: THREE.Vector3 | null;
  }): void {
    const { dt, nowSec, camera, moveRight, moveForward, camForwardXZ, camRightXZ } = params;

    if (this.hopTimer > 0) this.hopTimer = Math.max(0, this.hopTimer - dt);
    if (this.celebrateTimer > 0) this.celebrateTimer = Math.max(0, this.celebrateTimer - dt);

    const hasManualInput = Math.hypot(moveRight, moveForward) > 0.04;
    let desiredVx = 0;
    let desiredVz = 0;
    const maxSpeed = 3.85;

    if (hasManualInput) {
      this.moveTarget = null;
      const wx = camRightXZ.x * moveRight + camForwardXZ.x * moveForward;
      const wz = camRightXZ.z * moveRight + camForwardXZ.z * moveForward;
      desiredVx = wx * maxSpeed;
      desiredVz = wz * maxSpeed;
    } else if (this.moveTarget) {
      const steer = steerToward(this.root.position.x, this.root.position.z, this.moveTarget.x, this.moveTarget.z, 0.44);
      if (steer.dist < 0.22) {
        this.moveTarget = null;
      } else {
        const s = Math.min(maxSpeed, Math.max(1.2, steer.dist * 2.6));
        desiredVx = steer.dx * s;
        desiredVz = steer.dz * s;
      }
    }

    const accel = hasManualInput || this.moveTarget ? 11 : 9;
    this.velX = THREE.MathUtils.damp(this.velX, desiredVx, accel, dt);
    this.velZ = THREE.MathUtils.damp(this.velZ, desiredVz, accel, dt);
    this.speed = Math.hypot(this.velX, this.velZ);

    if (this.speed > 0.02) {
      const next = resolveMovement(this.root.position.x, this.root.position.z, this.velX * dt, this.velZ * dt, 0.44);
      this.root.position.x = next.x;
      this.root.position.z = next.z;
      const targetYaw = Math.atan2(this.velX, this.velZ);
      const diff = targetYaw - this.yaw;
      this.yaw += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, dt * 11);
    } else if (params.close) {
      const toCam = Math.atan2(camera.position.x - this.root.position.x, camera.position.z - this.root.position.z);
      const diff = toCam - this.yaw;
      this.yaw += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, dt * 6);
    } else if (params.nearbyAgentPos) {
      const toAgent = Math.atan2(
        params.nearbyAgentPos.x - this.root.position.x,
        params.nearbyAgentPos.z - this.root.position.z,
      );
      const diff = toAgent - this.yaw;
      this.yaw += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, dt * 4.5);
    }

    const groundY = sampleWalkY(this.root.position.x, this.root.position.z);
    const gesture = sampleGesture(this.hopTimer, this.celebrateTimer);
    const walking = this.speed > 0.22;
    const walkHop = walking ? Math.abs(Math.sin(nowSec * 10.5)) * Math.min(0.14, this.speed * 0.036) : 0;
    const sleepy = this.mood === "sleeping" && !walking && this.hopTimer <= 0 && this.celebrateTimer <= 0;
    this.drowsiness = THREE.MathUtils.damp(this.drowsiness, sleepy ? 1 : 0, sleepy ? 4 : 9, dt);

    const bob = Math.sin(nowSec * 2.5) * (sleepy ? 0.008 : 0.032);
    const hoverHeight = this.scale * (0.31 - 0.05 * this.drowsiness);
    this.root.position.y = groundY + hoverHeight + bob + walkHop + gesture.lift;
    this.root.rotation.y = this.yaw;

    this.rig.visual.rotation.x = THREE.MathUtils.damp(
      this.rig.visual.rotation.x,
      (walking ? 0.14 : 0) + gesture.squash * 0.16,
      10,
      dt,
    );
    this.rig.visual.rotation.z = THREE.MathUtils.damp(
      this.rig.visual.rotation.z,
      (walking ? Math.sin(nowSec * 10.5) * 0.07 : Math.sin(nowSec * 1.7) * 0.035) + gesture.tilt,
      11,
      dt,
    );

    this.rig.updateAnimation({
      dt,
      nowSec,
      camera,
      worldVelX: this.velX,
      worldVelZ: this.velZ,
      gesture,
      mood: this.mood,
      sun: params.sun,
      hemi: params.hemi,
      lampPos: params.lampPos,
      lampColor: params.lampColor,
      lampIntensity: params.lampIntensity,
      rimColor: params.rimColor,
      touch: this.strokeDir,
      close: params.close,
      scale: this.scale,
      speaking: this.speaking,
      drowsiness: this.drowsiness,
    });

    // Contact shadow hugging exact ground beneath Bifang
    this.shadow.position.set(this.root.position.x, groundY + 0.025, this.root.position.z);
    const heightAbove = Math.max(0, this.root.position.y - groundY - hoverHeight);
    const s = this.scale * (0.86 - Math.min(0.28, heightAbove * 0.4));
    this.shadow.scale.setScalar(s);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.28, 0.78 - heightAbove * 0.45);

    // Footstep dust puffs
    if (walking) {
      this.dustTimer -= dt;
      if (this.dustTimer <= 0) {
        this.dustTimer = 0.24;
        this.spawnDust(this.root.position.x, groundY, this.root.position.z);
      }
    }
    for (const p of this.dustPuffs) {
      if (!p.active) continue;
      p.age += dt;
      const t = p.age / 0.46;
      if (t >= 1) {
        p.active = false;
        p.mesh.visible = false;
      } else {
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.scale.setScalar(0.55 + t * 0.9);
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.52;
      }
    }
  }
}
