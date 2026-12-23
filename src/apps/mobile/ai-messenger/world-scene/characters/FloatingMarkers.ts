import * as THREE from "three";
import type { CabinMarkers } from "../../domain/world.ts";
import { LANDMARK_ANCHORS, sampleTerrainY } from "../engine/NavWorld.ts";
import type { AgentLabelProjection } from "./AgentActorPool.ts";

const STATUS_DOT: Record<string, string> = {
  working: "#3b82f6",
  awaiting_approval: "#f59e0b",
  delegating: "#a78bfa",
  talking: "#14b8a6",
  celebrating: "#22c55e",
  failed: "#ef4444",
  sleeping: "#94a3b8",
  offline: "#64748b",
  idle: "#10b981",
};

export class FloatingMarkers {
  private readonly bubbleEl: HTMLElement | null;
  private readonly pillsContainer: HTMLDivElement;
  private readonly pillEls = new Map<string, HTMLButtonElement>();
  private bubbleTimer = 0;
  private onTapAgent: ((agentId: string) => void) | null = null;
  private lastMarkerReport = 0;

  constructor(bubbleEl: HTMLElement | null) {
    this.bubbleEl = bubbleEl;
    this.pillsContainer = document.createElement("div");
    this.pillsContainer.id = "agent-pills-layer";
    this.pillsContainer.style.cssText =
      "position:fixed;inset:0;pointer-events:none;z-index:8;overflow:hidden;";
    document.body.appendChild(this.pillsContainer);
  }

  setAgentTapHandler(fn: (agentId: string) => void): void {
    this.onTapAgent = fn;
  }

  showBubble(text: string, duration = 3.0): void {
    if (!this.bubbleEl) return;
    this.bubbleEl.textContent = text;
    this.bubbleEl.classList.add("visible");
    this.bubbleTimer = duration;
  }

  isBubbleVisible(): boolean {
    return this.bubbleTimer > 0;
  }

  updateBubble(dt: number, camera: THREE.PerspectiveCamera, bifangPos: THREE.Vector3, width: number, height: number, visibleRatio: number): void {
    if (!this.bubbleEl || this.bubbleTimer <= 0) return;
    this.bubbleTimer -= dt;
    if (this.bubbleTimer <= 0) {
      this.bubbleEl.classList.remove("visible");
      return;
    }
    const head = new THREE.Vector3(bifangPos.x, bifangPos.y + 0.96, bifangPos.z).project(camera);
    if (head.z < 1) {
      const sx = Math.max(108, Math.min(width - 108, (head.x * 0.5 + 0.5) * width));
      const sy = Math.max(76, Math.min(Math.max(120, height * visibleRatio - 18), (-head.y * 0.5 + 0.5) * height));
      this.bubbleEl.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px) translate(-50%, -100%)`;
    }
  }

  updateAgentPills(labels: readonly AgentLabelProjection[], darkTheme: boolean): void {
    const seen = new Set<string>();
    for (const lbl of labels) {
      seen.add(lbl.id);
      let el = this.pillEls.get(lbl.id);
      if (!el) {
        el = document.createElement("button");
        el.type = "button";
        el.style.cssText = [
          "position:absolute",
          "left:0",
          "top:0",
          "pointer-events:auto",
          "display:flex",
          "align-items:center",
          "gap:5px",
          "padding:3px 9px",
          "border-radius:999px",
          "font-size:11px",
          "font-weight:600",
          "line-height:1.25",
          "white-space:nowrap",
          "max-width:136px",
          "cursor:pointer",
          "backdrop-filter:blur(10px)",
          "-webkit-backdrop-filter:blur(10px)",
          "box-shadow:0 4px 14px rgba(0,0,0,0.16)",
        ].join(";");
        const id = lbl.id;
        el.addEventListener("click", e => {
          e.stopPropagation();
          this.onTapAgent?.(id);
        });
        this.pillsContainer.appendChild(el);
        this.pillEls.set(lbl.id, el);
      }

      if (!lbl.visible) {
        el.style.display = "none";
        continue;
      }
      el.style.display = "flex";
      el.style.transform = `translate(${Math.round(lbl.screenX)}px, ${Math.round(lbl.screenY)}px) translate(-50%, -100%)`;
      el.style.background = darkTheme ? "rgba(15,23,42,0.82)" : "rgba(255,252,246,0.90)";
      el.style.color = darkTheme ? "#f1f5f9" : "#221e1a";
      el.style.border = darkTheme ? "1px solid rgba(103,232,249,0.32)" : "1px solid rgba(30,24,18,0.12)";
      const dotHex = STATUS_DOT[lbl.activity] ?? "#10b981";
      el.innerHTML = `<span style="width:7px;height:7px;border-radius:50%;background:${dotHex};flex-shrink:0"></span><span style="overflow:hidden;text-overflow:ellipsis">${lbl.name}</span>`;
    }

    for (const [id, el] of this.pillEls) {
      if (!seen.has(id)) {
        el.remove();
        this.pillEls.delete(id);
      }
    }
  }

  maybeProjectCabinMarkers(
    nowSec: number,
    camera: THREE.PerspectiveCamera,
    aspect: number,
    onMarkers: (positions: CabinMarkers, aspect: number) => void,
  ): void {
    if (nowSec - this.lastMarkerReport < 0.14) return;
    this.lastMarkerReport = nowSec;

    const proj = (x: number, y: number, z: number) => {
      const p = new THREE.Vector3(x, y, z).project(camera);
      return {
        x: Math.max(0.02, Math.min(0.98, p.x * 0.5 + 0.5)),
        y: Math.max(0.02, Math.min(0.98, -p.y * 0.5 + 0.5)),
      };
    };
    const byTarget = (t: string) => LANDMARK_ANCHORS.find(a => a.target === t)!;
    const cb = byTarget("corkboard");
    const wb = byTarget("workbench");
    const bk = byTarget("bookshelf");

    onMarkers(
      {
        corkboard: proj(cb.x, sampleTerrainY(cb.x, cb.z) + 1.2, cb.z),
        workbench: proj(wb.x, sampleTerrainY(wb.x, wb.z) + 1.3, wb.z),
        bookshelf: proj(bk.x, sampleTerrainY(bk.x, bk.z) + 1.2, bk.z),
        leftExit: proj(-5.8, 0.3, -1.8),
        rightExit: proj(4.8, 0.3, -1.2),
      },
      aspect,
    );
  }
}
