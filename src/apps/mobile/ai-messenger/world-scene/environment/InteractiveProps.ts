import * as THREE from "three";
import type { WorldInteractTarget, WorldSnapshot } from "../../domain/world.ts";
import { LANDMARK_ANCHORS, STUDIO_DESK_POSITIONS, sampleTerrainY } from "../engine/NavWorld.ts";
import { drawMonitorCodeScreen } from "./StylizedTextures.ts";

const NOTE_HEX: Record<WorldSnapshot["environment"]["notes"][number]["color"], number> = {
  amber: 0xfbd38d,
  teal: 0x81e6d9,
  coral: 0xfeb2b2,
  lavender: 0xd6bcfa,
};

const RADIO_HEX = {
  quiet: 0x94a3b8,
  online: 0x22c55e,
  busy: 0x3b82f6,
  waiting: 0xf59e0b,
} as const;

function drawCalendar(canvas: HTMLCanvasElement, day: number, weekday: string): void {
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#faf5ea";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#d97757";
  ctx.fillRect(0, 0, canvas.width, 48);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 26px -apple-system, 'PingFang SC', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(weekday, canvas.width / 2, 24);
  ctx.fillStyle = "#2b211a";
  ctx.font = "800 88px -apple-system, sans-serif";
  ctx.fillText(String(day), canvas.width / 2, 122);
}

function drawCartridgeScreen(canvas: HTMLCanvasElement, kind: WorldSnapshot["workstation"]["cartridge"]): void {
  const ctx = canvas.getContext("2d")!;
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = kind === "star" ? "#1e1b4b" : kind === "code" ? "#0f172a" : "#182b2d";
  ctx.fillRect(0, 0, w, h);
  if (kind === "board") {
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 3;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath(); ctx.moveTo((w / 4) * i, 12); ctx.lineTo((w / 4) * i, h - 12); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(12, (h / 4) * i); ctx.lineTo(w - 12, (h / 4) * i); ctx.stroke();
    }
    ctx.fillStyle = "#f8fafc"; ctx.beginPath(); ctx.arc(w * 0.38, h * 0.38, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#38bdf8"; ctx.beginPath(); ctx.arc(w * 0.62, h * 0.62, 12, 0, Math.PI * 2); ctx.fill();
  } else if (kind === "code") {
    ctx.fillStyle = "#38bdf8";
    for (let i = 0; i < 4; i++) ctx.fillRect(18, 22 + i * 22, 48 + (i % 2) * 44, 10);
    ctx.fillStyle = "#34d399";
    ctx.fillRect(18, 22 + 4 * 22, 74, 10);
  } else if (kind === "star") {
    ctx.fillStyle = "#fde047";
    ctx.beginPath(); ctx.arc(w / 2, h / 2, 26, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#c4b5fd"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(w / 2, h / 2, 54, 18, -0.3, 0, Math.PI * 2); ctx.stroke();
  } else {
    const colors = ["#38bdf8", "#34d399", "#fbbf24", "#fb7185"];
    colors.forEach((c, idx) => {
      ctx.fillStyle = c;
      ctx.fillRect((idx % 2) * (w / 2) + 8, Math.floor(idx / 2) * (h / 2) + 8, w / 2 - 16, h / 2 - 16);
    });
  }
}

export class InteractiveProps {
  readonly group = new THREE.Group();
  readonly hitMeshes: THREE.Mesh[] = [];
  private readonly holoGroup = new THREE.Group();
  private readonly treeGroup = new THREE.Group();
  private readonly notesGroup = new THREE.Group();
  private readonly radioBeaconMat: THREE.MeshBasicMaterial;
  private readonly radioRing: THREE.Mesh;
  private readonly calCanvas: HTMLCanvasElement;
  private readonly calTex: THREE.CanvasTexture;
  private readonly cartCanvas: HTMLCanvasElement;
  private readonly cartTex: THREE.CanvasTexture;
  private readonly deskScreens: Array<{ canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; active: boolean }> = [];
  private readonly flameMeshes: THREE.Mesh[] = [];
  private readonly embers: Array<{ mesh: THREE.Mesh; phase: number; speed: number; radius: number }> = [];
  private readonly petals: Array<{ mesh: THREE.Mesh; phase: number; speed: number; radius: number }> = [];
  private readonly smokePuffs: Array<{ mesh: THREE.Mesh; phase: number; speed: number; driftX: number; driftZ: number }> = [];
  private readonly haloSprites: THREE.Sprite[] = [];
  private readonly chimneyTop: THREE.Vector3;
  private readonly glowTex: THREE.CanvasTexture;
  private readonly proximityRing: THREE.Mesh;
  private lastStage = -1;
  private lastNotesKey = "";
  private lastDayKey = "";
  private lastCartridge = "";
  private lastScreenDraw = -1;
  private nearestTarget: WorldInteractTarget | null = null;

  private readonly foliageMap: THREE.CanvasTexture;
  private readonly foliageBump: THREE.CanvasTexture;

  constructor(glowTex: THREE.CanvasTexture, foliageMap: THREE.CanvasTexture, foliageBump: THREE.CanvasTexture) {
    this.group.name = "interactive-props";
    this.glowTex = glowTex;
    this.foliageMap = foliageMap;
    this.foliageBump = foliageBump;

    // Exact top of Cabin NW stone chimney cap matching build_world_island.py
    const cabYaw = THREE.MathUtils.degToRad(42);
    const cabOriginBx = -4.6 - 0.50;
    const cabOriginBy = 4.22; // -(-4.0 - 0.22)
    const chBx = cabOriginBx + 0.86 * Math.cos(cabYaw) - 0.82 * Math.sin(cabYaw);
    const chBy = cabOriginBy + 0.86 * Math.sin(cabYaw) + 0.82 * Math.cos(cabYaw);
    this.chimneyTop = new THREE.Vector3(chBx, 0.28 + 3.76, -chBy);

    for (const anchor of LANDMARK_ANCHORS) {
      const baseY = sampleTerrainY(anchor.x, anchor.z);
      const hit = new THREE.Mesh(
        new THREE.CylinderGeometry(anchor.hitRadius, anchor.hitRadius, anchor.hitHeight, 12),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      hit.position.set(anchor.x, baseY + anchor.hitHeight * 0.5, anchor.z);
      hit.userData.interactTarget = anchor.target;
      this.group.add(hit);
      this.hitMeshes.push(hit);
    }

    this.proximityRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.045, 8, 36),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.0, depthWrite: false }),
    );
    this.proximityRing.rotation.x = -Math.PI / 2;
    this.proximityRing.visible = false;
    this.group.add(this.proximityRing);

    // 1. Spinning Holographic Command Core above Landmark_Workbench
    const wbY = sampleTerrainY(1.6, -1.6);
    this.holoGroup.position.set(1.6, wbY + 1.56, -1.6);
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.24, 1),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true, transparent: true, opacity: 0.9 }),
    );
    const inner = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.12, 0),
      new THREE.MeshBasicMaterial({ color: 0xc4b5fd, transparent: true, opacity: 0.85 }),
    );
    const ringA = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.014, 6, 36),
      new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.85 }),
    );
    ringA.rotation.x = Math.PI * 0.42;
    const ringB = new THREE.Mesh(
      new THREE.TorusGeometry(0.54, 0.01, 6, 36),
      new THREE.MeshBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.72 }),
    );
    ringB.rotation.set(Math.PI * 0.28, 0.5, 0.1);
    this.holoGroup.add(core, inner, ringA, ringB);
    this.group.add(this.holoGroup);

    // 2. Hero Sculpted Goal Tree inside hollow planter
    this.treeGroup.position.set(0.4, sampleTerrainY(0.4, 5.2) + 0.38, 5.2);
    this.group.add(this.treeGroup);

    // Drifting blossom petals kept strictly close to the Goal Tree planter
    const petalGeo = new THREE.PlaneGeometry(0.068, 0.042);
    const petalMat = new THREE.MeshBasicMaterial({
      color: 0xffb8cc,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.90,
    });
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(petalGeo, petalMat);
      this.group.add(m);
      this.petals.push({
        mesh: m,
        phase: i * 0.78,
        speed: 0.20 + (i % 4) * 0.05,
        radius: 0.45 + (i % 3) * 0.24,
      });
    }

    // 3. Dynamic Sticky Notes on Corkboard
    this.notesGroup.position.set(-6.3, sampleTerrainY(-6.3, -2.5) + 0.92, -2.5);
    this.notesGroup.rotation.y = THREE.MathUtils.degToRad(52);
    this.group.add(this.notesGroup);

    // 4. Calendar display face
    this.calCanvas = document.createElement("canvas");
    this.calCanvas.width = 160;
    this.calCanvas.height = 192;
    this.calTex = new THREE.CanvasTexture(this.calCanvas);
    this.calTex.colorSpace = THREE.SRGBColorSpace;
    const calFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.76, 0.90),
      new THREE.MeshBasicMaterial({ map: this.calTex }),
    );
    const calY = sampleTerrainY(-5.8, -5.2);
    calFace.position.set(-5.8 + 0.046, calY + 1.02, -5.2 + 0.072);
    calFace.rotation.y = THREE.MathUtils.degToRad(32);
    this.group.add(calFace);

    // 5. Radio tower pulsing beacon
    const rY = sampleTerrainY(-6.8, 1.8);
    this.radioBeaconMat = new THREE.MeshBasicMaterial({ color: RADIO_HEX.quiet });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), this.radioBeaconMat);
    beacon.position.set(-6.8, rY + 2.24, 1.8);
    this.radioRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.22, 0.018, 6, 24),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.0, depthWrite: false }),
    );
    this.radioRing.rotation.x = Math.PI / 2;
    this.radioRing.position.set(-6.8, rY + 2.24, 1.8);
    this.group.add(beacon, this.radioRing);

    // 6. Arcade Kiosk cartridge screen
    this.cartCanvas = document.createElement("canvas");
    this.cartCanvas.width = 160;
    this.cartCanvas.height = 128;
    this.cartTex = new THREE.CanvasTexture(this.cartCanvas);
    this.cartTex.colorSpace = THREE.SRGBColorSpace;
    const cartScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.68, 0.54),
      new THREE.MeshBasicMaterial({ map: this.cartTex }),
    );
    const akY = sampleTerrainY(6.2, 2.2);
    const akRot = THREE.MathUtils.degToRad(-52);
    cartScreen.position.set(6.2 - Math.sin(akRot) * 0.43, akY + 0.99, 2.2 - Math.cos(akRot) * 0.43);
    cartScreen.rotation.y = akRot + Math.PI;
    this.group.add(cartScreen);

    // 7. Animated IDE / telemetry screens on all 4 Studio Desks
    STUDIO_DESK_POSITIONS.forEach((desk, idx) => {
      const canvas = document.createElement("canvas");
      canvas.width = 160;
      canvas.height = 96;
      drawMonitorCodeScreen(canvas, idx, false, 0);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const dy = sampleTerrainY(desk.x, desk.z);
      const rad = THREE.MathUtils.degToRad(desk.rotYDeg);
      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.80, 0.38),
        new THREE.MeshBasicMaterial({ map: tex }),
      );
      screen.position.set(desk.x - Math.sin(rad) * 0.124, dy + 0.88, desk.z - Math.cos(rad) * 0.124);
      screen.rotation.y = rad;
      this.group.add(screen);
      this.deskScreens.push({ canvas, tex, active: false });
    });

    // 8. Garden Campfire flames + rising embers
    const fY = sampleTerrainY(-3.6, 4.8);
    const flameColors = [0xff8c2b, 0xffd15c, 0xff5a1f];
    for (let i = 0; i < 3; i++) {
      const f = new THREE.Mesh(
        new THREE.ConeGeometry(0.16 - i * 0.03, 0.48 - i * 0.08, 7),
        new THREE.MeshBasicMaterial({ color: flameColors[i], transparent: true, opacity: 0.92 }),
      );
      f.position.set(-3.6 + (i - 1) * 0.09, fY + 0.28, 4.8 + (i % 2) * 0.06);
      this.group.add(f);
      this.flameMeshes.push(f);
    }
    const emberGeo = new THREE.SphereGeometry(0.032, 6, 5);
    const emberMat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.9 });
    for (let i = 0; i < 8; i++) {
      const e = new THREE.Mesh(emberGeo, emberMat);
      this.group.add(e);
      this.embers.push({ mesh: e, phase: i * 0.85, speed: 0.55 + (i % 3) * 0.15, radius: 0.12 + (i % 4) * 0.06 });
    }

    // 8b. Lazy rising translucent cream smoke puffs from Cabin stone chimney
    const smokeGeo = new THREE.SphereGeometry(0.18, 9, 7);
    for (let i = 0; i < 6; i++) {
      const puff = new THREE.Mesh(
        smokeGeo,
        new THREE.MeshBasicMaterial({
          color: 0xf7f1e6,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        }),
      );
      this.group.add(puff);
      this.smokePuffs.push({
        mesh: puff,
        phase: i / 6,
        speed: 0.20 + (i % 3) * 0.03,
        driftX: 0.45 + (i % 2) * 0.25,
        driftZ: -0.25 - (i % 3) * 0.14,
      });
    }

    // 9. Soft additive light halos on lampposts, pier lanterns, cabin lantern & campfire
    const haloDefs: Array<[number, number, number, number, number]> = [
      [-1.08, sampleTerrainY(-1.32, -1.86) + 1.56, -1.86, 0xffd480, 1.35],
      [2.84, sampleTerrainY(2.6, -0.8) + 1.56, -0.8, 0xffd480, 1.35],
      [-2.56, sampleTerrainY(-2.8, 2.2) + 1.56, 2.2, 0xffd480, 1.35],
      [3.04, sampleTerrainY(2.8, 2.6) + 1.56, 2.6, 0xffd480, 1.35],
      [-1.16, sampleTerrainY(-1.4, 6.2) + 1.56, 6.2, 0xffd480, 1.35],
      [2.44, sampleTerrainY(2.2, 5.4) + 1.56, 5.4, 0xffd480, 1.35],
      [-1.04, 0.65, 11.45, 0xffd480, 1.1],
      [1.04, 0.65, 11.45, 0xffd480, 1.1],
      [-3.6, fY + 0.45, 4.8, 0xff9a3c, 1.95],
      [1.6, wbY + 1.56, -1.6, 0x38bdf8, 1.85],
    ];
    for (const [hx, hy, hz, col, sc] of haloDefs) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTex,
          color: col,
          transparent: true,
          opacity: 0.25,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      sp.position.set(hx, hy, hz);
      sp.scale.set(sc, sc, 1);
      this.group.add(sp);
      this.haloSprites.push(sp);
    }
  }

  private rebuildGoalTree(stage: 0 | 1 | 2 | 3): void {
    this.treeGroup.clear();
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5438, roughness: 0.86 });
    const leafMatA = new THREE.MeshStandardMaterial({ color: 0x4ba862, vertexColors: true, map: this.foliageMap, bumpMap: this.foliageBump, bumpScale: 0.04, roughness: 0.78 });
    const leafMatB = new THREE.MeshStandardMaterial({ color: 0x76cc78, vertexColors: true, map: this.foliageMap, bumpMap: this.foliageBump, bumpScale: 0.04, roughness: 0.78 });
    const sakuraA = new THREE.MeshStandardMaterial({ color: 0xf498b3, vertexColors: true, map: this.foliageMap, bumpMap: this.foliageBump, bumpScale: 0.045, roughness: 0.76 });
    const sakuraB = new THREE.MeshStandardMaterial({ color: 0xffc2d4, vertexColors: true, map: this.foliageMap, bumpMap: this.foliageBump, bumpScale: 0.045, roughness: 0.76 });
    const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffe08a });
    const capWoodMat = new THREE.MeshStandardMaterial({ color: 0x5c3a24, roughness: 0.78 });

    const tintPuffVertical = (geo: THREE.BufferGeometry): void => {
      const pos = geo.attributes.position as THREE.BufferAttribute;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const span = Math.max(0.001, maxY - minY);
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const t = (pos.getY(i) - minY) / span;
        const shade = 0.72 + t * 0.30;
        colors[i * 3] = Math.min(1, shade * 1.03);
        colors[i * 3 + 1] = Math.min(1, shade);
        colors[i * 3 + 2] = Math.min(1, shade * 0.96);
      }
      geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    };

    if (stage === 0) {
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.28, 8), leafMatA);
      stem.position.y = 0.14;
      for (const side of [-1, 1] as const) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 7), leafMatB);
        leaf.scale.set(1.3, 0.36, 0.65);
        leaf.position.set(side * 0.12, 0.28, 0);
        leaf.rotation.z = -side * 0.42;
        this.treeGroup.add(leaf);
      }
      this.treeGroup.add(stem);
      return;
    }

    const scale = stage === 1 ? 0.68 : stage === 2 ? 0.84 : 0.98;
    const mainTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * scale, 0.16 * scale, 1.24 * scale, 10), trunkMat);
    mainTrunk.position.y = 0.60 * scale;
    mainTrunk.rotation.z = 0.06;
    mainTrunk.castShadow = true;
    this.treeGroup.add(mainTrunk);

    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      const bough = new THREE.Mesh(new THREE.CylinderGeometry(0.038 * scale, 0.07 * scale, 0.72 * scale, 7), trunkMat);
      bough.position.set(Math.cos(a) * 0.24 * scale, 0.98 * scale, Math.sin(a) * 0.24 * scale);
      bough.rotation.z = -Math.cos(a) * 0.60;
      bough.rotation.x = Math.sin(a) * 0.60;
      bough.castShadow = true;
      this.treeGroup.add(bough);
    }

    // Refined multi-layered sculpted crown (textured, balanced silhouette)
    const crownSpecs: Array<[number, number, number, number, THREE.Material]> = [
      [0, 1.48, 0, 0.50, stage >= 2 ? sakuraA : leafMatA],
      [-0.44, 1.22, 0.20, 0.36, stage >= 2 ? sakuraB : leafMatB],
      [0.44, 1.26, -0.18, 0.38, stage >= 2 ? sakuraA : leafMatB],
      [0.16, 1.22, 0.40, 0.34, stage >= 2 ? sakuraB : leafMatA],
      [-0.20, 1.32, -0.38, 0.33, stage >= 2 ? sakuraA : leafMatB],
      [0.24, 1.66, -0.12, 0.32, stage >= 2 ? sakuraB : leafMatB],
      [-0.22, 1.64, 0.14, 0.30, stage >= 2 ? sakuraA : leafMatB],
      [0.0, 1.82, 0.04, 0.24, stage >= 2 ? sakuraB : leafMatB],
    ];
    for (const [ox, oy, oz, rad, mat] of crownSpecs) {
      const puffGeo = new THREE.IcosahedronGeometry(rad * scale, 2);
      tintPuffVertical(puffGeo);
      const puff = new THREE.Mesh(puffGeo, mat);
      puff.position.set(ox * scale, oy * scale, oz * scale);
      puff.scale.set(1.12, 0.78, 1.06);
      puff.rotation.set(ox * 2, oy * 2, oz * 2);
      puff.castShadow = true;
      this.treeGroup.add(puff);
    }

    // Crafted miniature hanging wish-lanterns (cord + glowing cylinder + dark wood caps + glow sprite)
    if (stage >= 2) {
      const n = stage === 2 ? 4 : 6;
      const bodyGeo = new THREE.CylinderGeometry(0.056 * scale, 0.050 * scale, 0.145 * scale, 10);
      const capGeo = new THREE.CylinderGeometry(0.068 * scale, 0.068 * scale, 0.022 * scale, 10);
      const cordGeo = new THREE.CylinderGeometry(0.008 * scale, 0.008 * scale, 0.18 * scale, 6);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + 0.35;
        const lantern = new THREE.Group();
        lantern.position.set(Math.cos(a) * 0.58 * scale, (0.94 + (i % 2) * 0.12) * scale, Math.sin(a) * 0.58 * scale);

        const cord = new THREE.Mesh(cordGeo, capWoodMat);
        cord.position.y = 0.155 * scale;
        const body = new THREE.Mesh(bodyGeo, lanternMat);
        const topCap = new THREE.Mesh(capGeo, capWoodMat);
        topCap.position.y = 0.075 * scale;
        const botCap = new THREE.Mesh(capGeo, capWoodMat);
        botCap.position.y = -0.075 * scale;
        const glow = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.glowTex,
            color: 0xffd17a,
            transparent: true,
            opacity: 0.48,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        glow.scale.set(0.46 * scale, 0.46 * scale, 1);
        lantern.add(cord, body, topCap, botCap, glow);
        this.treeGroup.add(lantern);
      }
    }
  }

  private rebuildNotes(notes: WorldSnapshot["environment"]["notes"]): void {
    this.notesGroup.clear();
    notes.slice(0, 6).forEach((n, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const paper = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.28, 0.025),
        new THREE.MeshStandardMaterial({ color: NOTE_HEX[n.color] ?? 0xfbd38d, roughness: 0.85 }),
      );
      paper.position.set((col - 1) * 0.36, 0.16 - row * 0.36, 0.085);
      paper.rotation.z = ((idx % 3) - 1) * 0.08;
      this.notesGroup.add(paper);
    });
  }

  applySnapshot(snapshot: WorldSnapshot, occupiedDesks: ReadonlySet<number>): void {
    if (snapshot.environment.plantStage !== this.lastStage) {
      this.lastStage = snapshot.environment.plantStage;
      this.rebuildGoalTree(snapshot.environment.plantStage);
    }

    const notesKey = snapshot.environment.notes.map(n => `${n.id}:${n.color}:${n.done}`).join("|");
    if (notesKey !== this.lastNotesKey) {
      this.lastNotesKey = notesKey;
      this.rebuildNotes(snapshot.environment.notes);
    }

    const dayKey = `${snapshot.environment.dayOfMonth}:${snapshot.environment.weekdayLabel}`;
    if (dayKey !== this.lastDayKey) {
      this.lastDayKey = dayKey;
      drawCalendar(this.calCanvas, snapshot.environment.dayOfMonth, snapshot.environment.weekdayLabel);
      this.calTex.needsUpdate = true;
    }

    if (snapshot.workstation.cartridge !== this.lastCartridge) {
      this.lastCartridge = snapshot.workstation.cartridge;
      drawCartridgeScreen(this.cartCanvas, snapshot.workstation.cartridge);
      this.cartTex.needsUpdate = true;
    }

    const radioCol = RADIO_HEX[snapshot.workstation.radio] ?? RADIO_HEX.quiet;
    this.radioBeaconMat.color.setHex(radioCol);
    (this.radioRing.material as THREE.MeshBasicMaterial).color.setHex(radioCol);

    this.deskScreens.forEach((s, idx) => {
      s.active = occupiedDesks.has(idx);
    });
  }

  getNearestLandmark(x: number, z: number): { target: WorldInteractTarget; label: string; dist: number } | null {
    let best: { target: WorldInteractTarget; label: string; dist: number; ax: number; az: number } | null = null;
    for (const a of LANDMARK_ANCHORS) {
      const d = Math.hypot(x - a.x, z - a.z);
      if (d <= a.interactRadius && (!best || d < best.dist)) {
        best = { target: a.target, label: a.label, dist: d, ax: a.x, az: a.z };
      }
    }
    this.nearestTarget = best ? best.target : null;
    if (best) {
      this.proximityRing.visible = true;
      this.proximityRing.position.set(best.ax, sampleTerrainY(best.ax, best.az) + 0.055, best.az);
    } else {
      this.proximityRing.visible = false;
    }
    return best ? { target: best.target, label: best.label, dist: best.dist } : null;
  }

  update(nowSec: number, radioActive: boolean, haloOpacity: number): void {
    // Animate Studio workstation monitors at ~4 Hz
    if (nowSec - this.lastScreenDraw >= 0.24) {
      this.lastScreenDraw = nowSec;
      this.deskScreens.forEach((s, idx) => {
        drawMonitorCodeScreen(s.canvas, idx, s.active, nowSec);
        s.tex.needsUpdate = true;
      });
    }

    // Holographic core animation
    this.holoGroup.position.y = sampleTerrainY(1.6, -1.6) + 1.56 + Math.sin(nowSec * 2.0) * 0.06;
    const [core, inner, ringA, ringB] = this.holoGroup.children;
    core.rotation.y = nowSec * 0.7;
    core.rotation.x = Math.sin(nowSec * 0.4) * 0.25;
    inner.rotation.y = -nowSec * 1.15;
    ringA.rotation.z = nowSec * 0.85;
    ringB.rotation.z = -nowSec * 0.6;

    // Gentle tree sway & drifting sakura petals
    this.treeGroup.rotation.z = Math.sin(nowSec * 1.15) * 0.018;
    const tBaseY = sampleTerrainY(0.4, 5.2) + 0.4;
    for (const p of this.petals) {
      const cyc = (nowSec * p.speed + p.phase * 0.14) % 1;
      const a = nowSec * 0.65 + p.phase * 2.0;
      p.mesh.position.set(
        0.4 + Math.cos(a) * p.radius * (0.6 + cyc * 0.7),
        tBaseY + 2.0 - cyc * 1.9,
        5.2 + Math.sin(a) * p.radius * (0.6 + cyc * 0.7),
      );
      p.mesh.rotation.set(nowSec * 1.8 + p.phase, nowSec * 1.2, nowSec * 0.9);
      p.mesh.visible = this.lastStage >= 1;
    }

    if (radioActive) {
      const p = (nowSec * 0.9) % 1;
      this.radioRing.scale.setScalar(0.6 + p * 2.4);
      (this.radioRing.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.78;
    } else {
      (this.radioRing.material as THREE.MeshBasicMaterial).opacity = 0;
    }

    // Lazy rising chimney smoke puffs
    for (const s of this.smokePuffs) {
      const cyc = (nowSec * s.speed + s.phase) % 1;
      const sway = Math.sin(nowSec * 1.1 + s.phase * 6.28) * 0.14 * cyc;
      s.mesh.position.set(
        this.chimneyTop.x + s.driftX * cyc + sway,
        this.chimneyTop.y + cyc * 2.15,
        this.chimneyTop.z + s.driftZ * cyc + sway * 0.6,
      );
      s.mesh.scale.setScalar(0.55 + cyc * 1.85);
      const fade = Math.sin(cyc * Math.PI);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = fade * 0.36;
    }

    // Campfire flicker & rising embers
    const fY = sampleTerrainY(-3.6, 4.8);
    this.flameMeshes.forEach((f, idx) => {
      const s = 0.85 + Math.sin(nowSec * (7.5 + idx * 1.8) + idx * 1.4) * 0.18;
      f.scale.set(1, s, 1);
      f.rotation.y = nowSec * (1.2 + idx * 0.4);
    });
    for (const e of this.embers) {
      const cyc = (nowSec * e.speed + e.phase) % 1;
      const a = nowSec * 1.8 + e.phase * 3;
      e.mesh.position.set(
        -3.6 + Math.cos(a) * e.radius,
        fY + 0.35 + cyc * 1.35,
        4.8 + Math.sin(a) * e.radius,
      );
      e.mesh.scale.setScalar(1 - cyc * 0.75);
    }

    // Scale soft additive lantern halos dynamically with time-of-day
    for (const sp of this.haloSprites) {
      (sp.material as THREE.SpriteMaterial).opacity = haloOpacity * 0.65;
    }

    if (this.nearestTarget) {
      const p = 0.5 + 0.5 * Math.sin(nowSec * 4.2);
      this.proximityRing.scale.setScalar(0.95 + p * 0.1);
      (this.proximityRing.material as THREE.MeshBasicMaterial).opacity = 0.45 + p * 0.35;
    }
  }
}
