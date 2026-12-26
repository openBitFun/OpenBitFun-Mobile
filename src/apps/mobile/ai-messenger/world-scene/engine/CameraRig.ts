import * as THREE from "three";

export type CameraMode = "follow" | "aerial" | "closeup" | "focus";

const INTRO_START_AZ = 1.52;
const INTRO_START_EL = 0.94;
const INTRO_START_DIST = 18.4;
const INTRO_END_AZ = 0.62;
const INTRO_END_EL = 0.44;
const INTRO_END_DIST = 8.4;
const INTRO_DURATION = 2.25;

export class CameraRig {
  private readonly camera: THREE.PerspectiveCamera;
  private mode: CameraMode = "follow";
  private azimuth = INTRO_END_AZ;
  private targetAzimuth = INTRO_END_AZ;
  private elevation = INTRO_END_EL;
  private targetElevation = INTRO_END_EL;
  private distance = INTRO_END_DIST;
  private targetDistance = INTRO_END_DIST;
  private visibleRatio = 0.72;
  private smoothVisibleRatio = 0.72;
  private readonly smoothTarget = new THREE.Vector3(0, 0.72, 0);
  private readonly focusPos = new THREE.Vector3();
  private readonly fwdScratch = new THREE.Vector3();
  private readonly rightScratch = new THREE.Vector3();
  private introArmed = false;
  private introActive = false;
  private introElapsed = 0;
  private introStartAz = INTRO_START_AZ;
  private introMidFired = false;
  private onIntroMid: (() => void) | null = null;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  getMode(): CameraMode {
    return this.mode;
  }

  armIntro(): void {
    this.introArmed = true;
    this.introActive = false;
    this.introElapsed = 0;
    this.introMidFired = false;
    this.onIntroMid = null;
    this.azimuth = this.targetAzimuth = this.introStartAz = INTRO_START_AZ;
    this.elevation = this.targetElevation = INTRO_START_EL;
    this.distance = this.targetDistance = INTRO_START_DIST;
    this.smoothTarget.set(0, 0.45, -0.3);
  }

  playIntro(onMid?: () => void): void {
    this.introArmed = false;
    this.introActive = true;
    this.introElapsed = 0;
    this.introMidFired = false;
    this.onIntroMid = onMid ?? null;
    this.introStartAz = this.azimuth;
  }

  cancelIntro(): void {
    if (!this.introArmed && !this.introActive) return;
    this.introArmed = false;
    this.introActive = false;
    this.onIntroMid = null;
    this.targetAzimuth = this.azimuth;
    this.targetElevation = this.elevation;
    this.targetDistance = this.distance;
  }

  setMode(mode: CameraMode, focusPoint?: THREE.Vector3): void {
    this.cancelIntro();
    this.mode = mode;
    if (focusPoint) {
      this.focusPos.copy(focusPoint);
    }
    if (mode === "aerial") {
      this.targetElevation = 0.92;
      this.targetDistance = 17.6;
    } else if (mode === "closeup") {
      this.targetElevation = 0.24;
      this.targetDistance = 3.2;
    } else if (mode === "focus") {
      this.targetElevation = 0.36;
      this.targetDistance = 5.4;
    } else {
      this.targetElevation = INTRO_END_EL;
      this.targetDistance = INTRO_END_DIST;
    }
  }

  setFocusPoint(pos: THREE.Vector3): void {
    this.focusPos.copy(pos);
  }

  setVisibleRatio(ratio: number): void {
    this.visibleRatio = THREE.MathUtils.clamp(ratio, 0.32, 0.96);
  }

  getVisibleRatio(): number {
    return this.smoothVisibleRatio;
  }

  orbit(deltaYaw: number, deltaPitch: number): void {
    this.cancelIntro();
    this.targetAzimuth -= deltaYaw;
    this.targetElevation = THREE.MathUtils.clamp(this.targetElevation + deltaPitch, 0.16, 1.18);
  }

  zoom(factor: number): void {
    this.cancelIntro();
    const minD = this.mode === "closeup" ? 2.4 : 3.4;
    const maxD = 22.0;
    this.targetDistance = THREE.MathUtils.clamp(this.targetDistance * factor, minD, maxD);
  }

  setAnglesImmediate(azimuth: number, elevation: number, distance: number): void {
    this.cancelIntro();
    this.azimuth = this.targetAzimuth = azimuth;
    this.elevation = this.targetElevation = THREE.MathUtils.clamp(elevation, 0.16, 1.18);
    this.distance = this.targetDistance = THREE.MathUtils.clamp(distance, 2.4, 22.0);
  }

  isMoving(): boolean {
    return (
      this.introActive ||
      Math.abs(this.azimuth - this.targetAzimuth) > 0.002 ||
      Math.abs(this.elevation - this.targetElevation) > 0.002 ||
      Math.abs(this.distance - this.targetDistance) > 0.01 ||
      Math.abs(this.visibleRatio - this.smoothVisibleRatio) > 0.003
    );
  }

  getForwardXZ(): { x: number; z: number } {
    this.camera.getWorldDirection(this.fwdScratch);
    this.fwdScratch.y = 0;
    if (this.fwdScratch.lengthSq() < 1e-6) return { x: 0, z: -1 };
    this.fwdScratch.normalize();
    return { x: this.fwdScratch.x, z: this.fwdScratch.z };
  }

  getRightXZ(): { x: number; z: number } {
    const fwd = this.getForwardXZ();
    this.rightScratch.set(-fwd.z, 0, fwd.x).normalize();
    return { x: this.rightScratch.x, z: this.rightScratch.z };
  }

  update(dt: number, width: number, height: number, bifangPos: THREE.Vector3): void {
    this.smoothVisibleRatio = THREE.MathUtils.damp(this.smoothVisibleRatio, this.visibleRatio, 8.5, dt);

    if (this.introArmed) {
      this.azimuth += dt * 0.045;
      this.targetAzimuth = this.azimuth;
      this.elevation = INTRO_START_EL;
      this.distance = INTRO_START_DIST;
      this.smoothTarget.set(0, 0.45, -0.3);
    } else if (this.introActive) {
      this.introElapsed += Math.min(dt, 0.05);
      const t = Math.min(1, this.introElapsed / INTRO_DURATION);
      const e = 1 - Math.pow(1 - t, 3);
      this.azimuth = THREE.MathUtils.lerp(this.introStartAz, INTRO_END_AZ, e);
      this.elevation = THREE.MathUtils.lerp(INTRO_START_EL, INTRO_END_EL, e);
      this.distance = THREE.MathUtils.lerp(INTRO_START_DIST, INTRO_END_DIST, e);
      this.smoothTarget.set(
        THREE.MathUtils.lerp(0, bifangPos.x, e),
        THREE.MathUtils.lerp(0.45, bifangPos.y + 0.45, e),
        THREE.MathUtils.lerp(-0.3, bifangPos.z, e),
      );
      if (t >= 0.52 && !this.introMidFired) {
        this.introMidFired = true;
        this.onIntroMid?.();
      }
      if (t >= 1) {
        this.introActive = false;
        this.onIntroMid = null;
        this.targetAzimuth = INTRO_END_AZ;
        this.targetElevation = INTRO_END_EL;
        this.targetDistance = INTRO_END_DIST;
      }
    } else {
      this.azimuth = THREE.MathUtils.damp(this.azimuth, this.targetAzimuth, 10, dt);
      this.elevation = THREE.MathUtils.damp(this.elevation, this.targetElevation, 10, dt);
      this.distance = THREE.MathUtils.damp(this.distance, this.targetDistance, 9, dt);

      const desired = new THREE.Vector3();
      if (this.mode === "aerial") {
        desired.set(0, 0.4, -0.4);
      } else if (this.mode === "closeup") {
        desired.set(bifangPos.x, bifangPos.y + 0.2, bifangPos.z);
      } else if (this.mode === "focus") {
        desired.set(this.focusPos.x, this.focusPos.y + 0.56, this.focusPos.z);
      } else {
        desired.set(bifangPos.x, bifangPos.y + 0.45, bifangPos.z);
      }

      const followLerp = this.mode === "closeup" ? 12 : 7.5;
      this.smoothTarget.lerp(desired, 1 - Math.exp(-followLerp * dt));
    }

    const aspect = width / Math.max(1, height);
    this.camera.fov = aspect < 0.75 ? 48 : this.mode === "closeup" ? 36 : 42;
    this.camera.aspect = aspect;

    const effectiveDist = aspect < 0.75 && this.mode !== "closeup"
      ? this.distance * 1.18
      : this.distance;

    const cosEl = Math.cos(this.elevation);
    const camX = this.smoothTarget.x + Math.sin(this.azimuth) * cosEl * effectiveDist;
    const camY = Math.max(0.55, this.smoothTarget.y + Math.sin(this.elevation) * effectiveDist);
    const camZ = this.smoothTarget.z + Math.cos(this.azimuth) * cosEl * effectiveDist;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(this.smoothTarget);

    if (this.mode === "closeup") {
      this.camera.clearViewOffset();
    } else {
      const topSafe = 0.08;
      const centerY = topSafe + Math.max(0.22, (this.smoothVisibleRatio - topSafe) * 0.52);
      const offsetY = (0.5 - centerY) * height;
      this.camera.setViewOffset(width, height, 0, offsetY, width, height);
    }
    this.camera.updateProjectionMatrix();
  }
}
