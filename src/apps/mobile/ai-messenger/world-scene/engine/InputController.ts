import * as THREE from "three";
import type { WorldInteractTarget } from "../../domain/world.ts";
import { isWalkable } from "./NavWorld.ts";
import type { CameraRig } from "./CameraRig.ts";

export interface TapTargets {
  bifang: THREE.Object3D;
  agents: () => THREE.Object3D[];
  landmarks: () => THREE.Object3D[];
  terrain: () => THREE.Object3D[];
}

export interface InputCallbacks {
  onTapBifang: () => void;
  onTapAgent: (agentId: string) => void;
  onTapLandmark: (target: WorldInteractTarget) => void;
  onTapGround: (x: number, z: number) => void;
  onTapBackground: () => void;
  onStrokeCoat: (localDir: THREE.Vector3 | null) => void;
}

export class InputController {
  private readonly dom: HTMLElement;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly cameraRig: CameraRig;
  private readonly targets: TapTargets;
  private readonly cb: InputCallbacks;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private activePtrId: number | null = null;
  private downX = 0;
  private downY = 0;
  private lastX = 0;
  private lastY = 0;
  private movedDist = 0;
  private downTime = 0;
  private stroking = false;
  private lastPinchDist: number | null = null;
  private readonly keys = new Set<string>();
  private joyX = 0;
  private joyY = 0;
  private interacted = false;

  constructor(
    dom: HTMLElement,
    camera: THREE.PerspectiveCamera,
    cameraRig: CameraRig,
    targets: TapTargets,
    cb: InputCallbacks,
  ) {
    this.dom = dom;
    this.camera = camera;
    this.cameraRig = cameraRig;
    this.targets = targets;
    this.cb = cb;
    this.bind();
  }

  private bind(): void {
    this.dom.addEventListener("pointerdown", this.onPointerDown);
    this.dom.addEventListener("pointermove", this.onPointerMove);
    this.dom.addEventListener("pointerup", this.onPointerUp);
    this.dom.addEventListener("pointercancel", this.onPointerCancel);
    this.dom.addEventListener("lostpointercapture", this.onPointerCancel);
    this.dom.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
  }

  setJoystickVector(x: number, y: number): void {
    this.joyX = THREE.MathUtils.clamp(x, -1, 1);
    this.joyY = THREE.MathUtils.clamp(y, -1, 1);
  }

  getMoveInput(): { right: number; forward: number } {
    let right = this.joyX;
    let forward = this.joyY;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) right += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) right -= 1;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) forward += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) forward -= 1;
    const mag = Math.hypot(right, forward);
    if (mag > 1) {
      right /= mag;
      forward /= mag;
    }
    return { right, forward };
  }

  isInteracting(): boolean {
    const m = this.getMoveInput();
    return this.interacted || Math.hypot(m.right, m.forward) > 0.02;
  }

  private setNdc(clientX: number, clientY: number): void {
    const rect = this.dom.getBoundingClientRect();
    this.ndc.set(
      ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
    );
  }

  private pinchDist(): number | null {
    if (this.pointers.size < 2) return null;
    const pts = Array.from(this.pointers.values());
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  private sampleCoatHit(clientX: number, clientY: number): THREE.Vector3 | null {
    this.setNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObject(this.targets.bifang, false);
    if (hits.length === 0) return null;
    return this.targets.bifang.worldToLocal(hits[0].point.clone()).normalize();
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.interacted = true;
    try {
      this.dom.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events
    }
    if (this.pointers.size >= 2) {
      this.lastPinchDist = this.pinchDist();
      return;
    }
    this.activePtrId = e.pointerId;
    this.downX = this.lastX = e.clientX;
    this.downY = this.lastY = e.clientY;
    this.movedDist = 0;
    this.downTime = performance.now();
    this.stroking = false;

    if (this.cameraRig.getMode() === "closeup") {
      const coatDir = this.sampleCoatHit(e.clientX, e.clientY);
      if (coatDir) {
        this.stroking = true;
        this.cb.onStrokeCoat(coatDir);
      }
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.pointers.has(e.pointerId)) {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (this.pointers.size >= 2) {
      const d = this.pinchDist();
      if (d !== null && this.lastPinchDist !== null && this.lastPinchDist > 10) {
        this.cameraRig.zoom(this.lastPinchDist / d);
      }
      this.lastPinchDist = d;
      return;
    }
    if (e.pointerId !== this.activePtrId) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.movedDist += Math.hypot(dx, dy);

    if (this.stroking) {
      const coatDir = this.sampleCoatHit(e.clientX, e.clientY);
      this.cb.onStrokeCoat(coatDir);
      return;
    }
    this.cameraRig.orbit(dx * 0.0068, dy * 0.0052);
  };

  private finishPointer(e: PointerEvent, allowTap: boolean): void {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.lastPinchDist = null;
    if (e.pointerId !== this.activePtrId) return;
    this.activePtrId = null;
    if (this.pointers.size === 0) this.interacted = false;

    if (this.stroking) {
      this.stroking = false;
      this.cb.onStrokeCoat(null);
      if (allowTap) this.cb.onTapBifang();
      return;
    }

    const elapsed = performance.now() - this.downTime;
    if (allowTap && this.movedDist < 10 && elapsed < 360) {
      this.handleTap(e.clientX, e.clientY);
    }
  }

  private onPointerUp = (e: PointerEvent): void => this.finishPointer(e, true);
  private onPointerCancel = (e: PointerEvent): void => this.finishPointer(e, false);

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const factor = 1 + Math.sign(e.deltaY) * Math.min(0.14, Math.abs(e.deltaY) * 0.0012);
    this.cameraRig.zoom(factor);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleTap(clientX: number, clientY: number): void {
    this.setNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.ndc, this.camera);

    // 1. Bifang mascot
    if (this.raycaster.intersectObject(this.targets.bifang, false).length > 0) {
      this.cb.onTapBifang();
      return;
    }

    // 2. Rigged 3D Agents & Subagent fairies
    const agentHits = this.raycaster.intersectObjects(this.targets.agents(), false);
    if (agentHits.length > 0) {
      const id = agentHits[0].object.userData.agentId as string | undefined;
      if (id) {
        this.cb.onTapAgent(id);
        return;
      }
    }

    // 3. Interactive landmarks
    const lmHits = this.raycaster.intersectObjects(this.targets.landmarks(), false);
    if (lmHits.length > 0) {
      const target = lmHits[0].object.userData.interactTarget as WorldInteractTarget | undefined;
      if (target) {
        this.cb.onTapLandmark(target);
        return;
      }
    }

    // 4. Walkable island ground (Tap-to-Move!)
    const groundHits = this.raycaster.intersectObjects(this.targets.terrain(), true);
    if (groundHits.length > 0) {
      const pt = groundHits[0].point;
      if (isWalkable(pt.x, pt.z)) {
        this.cb.onTapGround(pt.x, pt.z);
        return;
      }
    }

    // 5. Sky / ocean
    this.cb.onTapBackground();
  }

  dispose(): void {
    this.dom.removeEventListener("pointerdown", this.onPointerDown);
    this.dom.removeEventListener("pointermove", this.onPointerMove);
    this.dom.removeEventListener("pointerup", this.onPointerUp);
    this.dom.removeEventListener("pointercancel", this.onPointerCancel);
    this.dom.removeEventListener("lostpointercapture", this.onPointerCancel);
    this.dom.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
  }
}
