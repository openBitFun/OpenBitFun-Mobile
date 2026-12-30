import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { createCadence } from "../cadence.ts";

export interface EngineTickContext {
  dt: number;
  nowSec: number;
  width: number;
  height: number;
}

export class WorldEngine {
  readonly rootEl: HTMLElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  private pmrem: THREE.PMREMGenerator;
  private envMap: THREE.WebGLRenderTarget;
  private readonly cadence = createCadence();
  private readonly tickFns: Array<(ctx: EngineTickContext) => void> = [];
  private isActiveFn: () => boolean = () => true;
  private paused = false;
  private rafId = 0;
  private lastTime = performance.now();
  private sceneTime = 0;
  private lastW = 0;
  private lastH = 0;
  private lastDpr = 0;
  private ro: ResizeObserver | null = null;

  constructor(rootEl: HTMLElement) {
    this.rootEl = rootEl;
    const w = Math.max(1, Math.round(rootEl.clientWidth || window.innerWidth || 1));
    const h = Math.max(1, Math.round(rootEl.clientHeight || window.innerHeight || 1));

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    rootEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMap = this.makeEnv();
    this.scene.environment = this.envMap.texture;
    this.scene.environmentIntensity = 0.58;

    this.renderer.domElement.addEventListener("webglcontextrestored", () => {
      this.envMap.dispose();
      this.envMap = this.makeEnv();
      this.scene.environment = this.envMap.texture;
    });

    const aspect = w / h;
    this.camera = new THREE.PerspectiveCamera(aspect < 0.75 ? 48 : 42, aspect, 0.2, 160);
    this.syncSize();

    window.addEventListener("resize", () => this.syncSize());
    window.visualViewport?.addEventListener("resize", () => this.syncSize());
    if (typeof ResizeObserver !== "undefined") {
      this.ro = new ResizeObserver(() => this.syncSize());
      this.ro.observe(rootEl);
    }
  }

  private makeEnv(): THREE.WebGLRenderTarget {
    const room = new RoomEnvironment();
    const target = this.pmrem.fromScene(room, 0.04);
    room.dispose();
    return target;
  }

  getSize(): { width: number; height: number } {
    const rect = this.rootEl.getBoundingClientRect();
    const rawW = rect.width || window.innerWidth || document.documentElement.clientWidth || 1;
    const rawH = rect.height || window.innerHeight || document.documentElement.clientHeight || 1;
    return { width: Math.max(1, Math.round(rawW)), height: Math.max(1, Math.round(rawH)) };
  }

  syncSize(): { width: number; height: number } {
    const { width, height } = this.getSize();
    const hasNsh = typeof (window as unknown as { nsh?: unknown }).nsh !== "undefined";
    const dpr = Math.min(window.devicePixelRatio || 1, hasNsh ? 2 : 2.5);
    if (width !== this.lastW || height !== this.lastH || dpr !== this.lastDpr) {
      this.lastW = width;
      this.lastH = height;
      this.lastDpr = dpr;
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(width, height, false);
    }
    return { width, height };
  }

  onTick(fn: (ctx: EngineTickContext) => void): void {
    this.tickFns.push(fn);
  }

  setActiveProbe(fn: () => boolean): void {
    this.isActiveFn = fn;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused && !this.rafId) {
      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame(this.loop);
    }
  }

  start(): void {
    if (!this.rafId) {
      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame(this.loop);
    }
  }

  private loop = (now: number): void => {
    if (this.paused) {
      this.rafId = 0;
      return;
    }
    this.rafId = requestAnimationFrame(this.loop);
    if (!this.cadence(now, this.isActiveFn())) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.sceneTime += dt;
    const { width, height } = this.syncSize();
    for (const fn of this.tickFns) {
      fn({ dt, nowSec: this.sceneTime, width, height });
    }
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.ro?.disconnect();
    this.envMap.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
  }
}
