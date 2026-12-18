import * as THREE from "three";
import type { WorldInteractTarget } from "../domain/world.ts";

export type MorphologyVariant = "fan" | "crown" | "nest" | "orbit" | "spine" | "river" | "constellation" | "tactile" | "book" | "caravan" | "cocoon" | "archipelago";

export type MorphologyOrgan = {
  group: THREE.Group;
  target: WorldInteractTarget;
  title: string;
  phase: number;
  baseY: number;
};

export type MorphologyAsset = {
  root: THREE.Group;
  shadow: THREE.Mesh;
  petals: Array<{ group: THREE.Group; phase: number; baseY: number; baseScale: THREE.Vector3 }>;
  organs: MorphologyOrgan[];
  core: THREE.Mesh;
  coreHalo: THREE.Mesh;
  filaments: THREE.Group;
  fireflies: THREE.Points;
  waypoints: Array<[number, number]>;
  setVariant: (variant: MorphologyVariant) => void;
  update: (time: number, dt: number, active: boolean) => void;
};

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function makeSemanticCardTexture(title: string, detail: string, color: number, status: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 560;
  canvas.height = 156;
  const ctx = canvas.getContext("2d")!;
  const hex = `#${color.toString(16).padStart(6, "0")}`;
  roundedRectPath(ctx, 5, 5, 550, 146, 22);
  ctx.fillStyle = "rgba(11, 22, 35, 0.94)";
  ctx.fill();
  ctx.strokeStyle = `${hex}88`;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = hex;
  ctx.beginPath();
  ctx.arc(34, 38, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = hex;
  ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.arc(34, 38, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.font = '700 28px "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif';
  ctx.fillStyle = "#f5f7f8";
  ctx.fillText(title, 58, 47);
  ctx.font = '500 21px "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif';
  ctx.fillStyle = "#a5b5c4";
  ctx.fillText(detail, 24, 89);
  ctx.font = '700 19px "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif';
  ctx.fillStyle = hex;
  ctx.fillText(status, 24, 125);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

type MorphologyOptions = {
  addContactShadow: (
    parent: THREE.Object3D,
    x: number,
    z: number,
    width: number,
    depth: number,
    y: number,
    opacity: number,
  ) => THREE.Mesh;
  registerInteractive: (object: THREE.Object3D, target: WorldInteractTarget) => void;
  variant?: MorphologyVariant;
};

function petalShape(length: number, width: number, lean: number) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(-width * 0.78, length * 0.14, -width * 1.08, length * 0.50, -width * 0.48, length * 0.76);
  shape.bezierCurveTo(-width * 0.22, length * 0.92, -lean, length, 0, length);
  shape.bezierCurveTo(lean, length, width * 0.22, length * 0.92, width * 0.48, length * 0.76);
  shape.bezierCurveTo(width * 1.08, length * 0.50, width * 0.78, length * 0.14, 0, 0);
  shape.closePath();
  return shape;
}

function filamentCurve(length: number, lean: number, offset: number) {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.10, 0),
    new THREE.Vector3(lean * 0.52 + offset, 0.13, length * 0.30),
    new THREE.Vector3(offset * 0.45, 0.16, length * 0.64),
    new THREE.Vector3(lean * 0.22, 0.18, length),
  ]);
}

export function createMorphologyAsset(options: MorphologyOptions): MorphologyAsset {
  const root = new THREE.Group();
  root.name = "bifang-morphology-root";
  root.visible = false;

  const membraneMat = new THREE.MeshStandardMaterial({
    color: 0x4f9188,
    roughness: 0.68,
    metalness: 0.05,
  });
  const membraneSoftMat = new THREE.MeshStandardMaterial({
    color: 0xa9cfc0,
    roughness: 0.86,
    transparent: true,
    opacity: 0.66,
    depthWrite: false,
  });
  const veinMat = new THREE.MeshStandardMaterial({
    color: 0xd7b877,
    roughness: 0.42,
    metalness: 0.18,
  });
  const veinSoftMat = new THREE.MeshStandardMaterial({
    color: 0xe6d39b,
    roughness: 0.50,
    metalness: 0.12,
    transparent: true,
    opacity: 0.78,
  });
  const coreMat = new THREE.MeshPhysicalMaterial({
    color: 0xf0d39a,
    roughness: 0.32,
    transmission: 0.10,
    thickness: 0.22,
    clearcoat: 0.36,
    clearcoatRoughness: 0.24,
  });

  // Keep the exploration grounded without turning every direction into a dark stage.
  // The actual product scene already supplies its own room shadows.
  const shadow = options.addContactShadow(root, 0, 0, 4.70, 3.05, -0.20, 0.13);
  shadow.name = "morphology-ground-shadow";

  // A restrained product-stage platter gives every direction a physical anchor.
  // It also makes the functional nodes read as one system instead of loose props.
  const stagePlate = new THREE.Mesh(
    new THREE.CylinderGeometry(3.02, 3.10, 0.12, 64),
    new THREE.MeshBasicMaterial({ color: 0x0f1c2f, transparent: true, opacity: 0.96, depthWrite: true }),
  );
  stagePlate.name = "morphology-stage-platter";
  stagePlate.scale.z = 0.72;
  stagePlate.position.y = -0.06;
  stagePlate.receiveShadow = true;
  root.add(stagePlate);
  const stageRings = new THREE.Group();
  stageRings.name = "morphology-stage-rings";
  for (const [radius, opacity] of [[2.82, 0.55], [2.15, 0.24], [1.38, 0.16]] as const) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.014, 7, 80),
      new THREE.MeshBasicMaterial({ color: 0x5ad9d0, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    ring.scale.z = 0.72;
    ring.position.y = 0.012;
    stageRings.add(ring);
  }
  root.add(stageRings);
  // The comparison surface uses a flat product frame. The platter and rings are
  // kept as reusable assets for a future spatial mode, but stay out of the
  // standalone morphology presentation so the form itself remains the focus.
  stagePlate.visible = false;
  stageRings.visible = false;

  // A low, faceted seed bed keeps the form grounded while leaving the creature readable.
  const seedBed = new THREE.Mesh(new THREE.IcosahedronGeometry(0.88, 2), coreMat);
  seedBed.name = "morphology-seed-bed";
  seedBed.scale.set(1.16, 0.34, 0.86);
  seedBed.position.set(0, 0.37, 0.02);
  seedBed.castShadow = true;
  seedBed.receiveShadow = true;
  root.add(seedBed);

  const coreHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.58, 0.035, 10, 64),
    new THREE.MeshBasicMaterial({ color: 0xffdda0, transparent: true, opacity: 0.58, blending: THREE.AdditiveBlending }),
  );
  coreHalo.name = "morphology-core-halo";
  coreHalo.rotation.x = Math.PI / 2;
  coreHalo.position.set(0, 0.56, 0.02);
  root.add(coreHalo);

  const centralCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.52, 24, 16),
    new THREE.MeshStandardMaterial({ color: 0x5c9d8d, roughness: 0.72, metalness: 0.04 }),
  );
  centralCap.name = "morphology-central-cap";
  centralCap.scale.set(1.0, 0.26, 0.76);
  centralCap.position.set(0, 0.58, 0.02);
  centralCap.castShadow = true;
  root.add(centralCap);

  const petals: MorphologyAsset["petals"] = [];
  const lobeColors = [0x4d9085, 0x5f8da0, 0x7f9b72, 0x7a769e];
  const angles = [-Math.PI / 4, Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4];
  angles.forEach((angle, index) => {
    const group = new THREE.Group();
    group.name = `morphology-petal-${index + 1}`;
    group.rotation.y = angle;
    group.position.y = 0.12;

    const length = index % 2 === 0 ? 2.20 : 2.04;
    const width = index % 2 === 0 ? 0.56 : 0.62;
    const lean = index % 2 === 0 ? (index === 0 ? -0.14 : 0.11) : (index === 1 ? 0.18 : -0.16);
    const shape = petalShape(length, width, lean);

    const body = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.17,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.035,
        bevelThickness: 0.035,
        curveSegments: 5,
      }),
      new THREE.MeshStandardMaterial({ color: lobeColors[index], roughness: 0.72, metalness: 0.04 }),
    );
    body.name = `morphology-petal-body-${index + 1}`;
    body.rotation.x = Math.PI / 2;
    body.position.y = 0.02;
    body.castShadow = true;
    body.receiveShadow = true;

    const soft = new THREE.Mesh(new THREE.ShapeGeometry(shape, 16), membraneSoftMat);
    soft.name = `morphology-petal-soft-${index + 1}`;
    soft.rotation.x = Math.PI / 2;
    soft.position.set(0, -0.018, -0.012);

    const centerVein = new THREE.Mesh(new THREE.TubeGeometry(filamentCurve(length, lean, 0), 24, 0.036, 8, false), veinMat);
    centerVein.name = `morphology-petal-vein-${index + 1}`;
    const leftVein = new THREE.Mesh(new THREE.TubeGeometry(filamentCurve(length * 0.84, lean * 0.78, -width * 0.22), 20, 0.014, 6, false), veinSoftMat);
    const rightVein = new THREE.Mesh(new THREE.TubeGeometry(filamentCurve(length * 0.82, lean * 0.72, width * 0.20), 20, 0.014, 6, false), veinSoftMat);
    for (const vein of [centerVein, leftVein, rightVein]) {
      vein.rotation.x = 0;
      vein.castShadow = true;
    }

    const rootSocket = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 10), veinMat);
    rootSocket.scale.set(1.2, 0.30, 0.78);
    rootSocket.position.set(0, 0.10, 0.02);

    group.add(body, soft, centerVein, leftVein, rightVein, rootSocket);
    root.add(group);
    petals.push({ group, phase: index * 1.48, baseY: 0.12, baseScale: new THREE.Vector3(1, 1, 1) });
  });

  const filaments = new THREE.Group();
  filaments.name = "morphology-filament-network";
  const filamentColors = [0xd6b775, 0xc7a465, 0xe1c58c, 0xb6a36e];
  angles.forEach((angle, index) => {
    const start = new THREE.Vector3(Math.sin(angle) * 0.22, 0.47, Math.cos(angle) * 0.22);
    const end = new THREE.Vector3(Math.sin(angle) * 1.80, 0.34, Math.cos(angle) * 1.80);
    const mid = new THREE.Vector3(Math.sin(angle + 0.20) * 0.86, 0.40, Math.cos(angle + 0.20) * 0.86);
    const curve = new THREE.CatmullRomCurve3([start, mid, end]);
    const thread = new THREE.Mesh(new THREE.TubeGeometry(curve, 26, 0.024, 7, false), new THREE.MeshStandardMaterial({ color: filamentColors[index], roughness: 0.48, metalness: 0.18 }));
    thread.name = `morphology-thread-${index + 1}`;
    thread.castShadow = true;
    filaments.add(thread);
  });
  root.add(filaments);

  // Variant-specific silhouettes. These are separate reusable sub-assets so a native
  // renderer can keep only the chosen form resident in memory.
  const variantDecor: Record<MorphologyVariant, THREE.Group> = {
    fan: new THREE.Group(), crown: new THREE.Group(), nest: new THREE.Group(), orbit: new THREE.Group(), spine: new THREE.Group(),
    river: new THREE.Group(), constellation: new THREE.Group(), tactile: new THREE.Group(), book: new THREE.Group(), caravan: new THREE.Group(),
    cocoon: new THREE.Group(), archipelago: new THREE.Group(),
  };
  Object.entries(variantDecor).forEach(([name, group]) => {
    group.name = `morphology-variant-${name}`;
    group.visible = false;
    root.add(group);
  });

  const semanticTargets: WorldInteractTarget[] = ["corkboard", "workbench", "bookshelf", "radio"];
  const semanticColors = [0xd78262, 0x527d9d, 0x8d6ca5, 0xc49c5c];
  const semanticMeta = [
    ["待确认", "3 条评审", "先收拢"],
    ["工作中", "Mac 构建", "18 分钟"],
    ["记忆", "今天的决定", "已保存"],
    ["设备", "iPhone / Mac", "已连接"],
  ] as const;
  function addSemanticBeacon(variant: MorphologyVariant, position: [number, number, number], semanticIndex: number, scale = 1) {
    const index = semanticIndex % semanticTargets.length;
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.105 * scale, 14, 10),
      new THREE.MeshStandardMaterial({ color: semanticColors[index], roughness: 0.52, metalness: 0.06, emissive: semanticColors[index], emissiveIntensity: 0.10 }),
    );
    beacon.position.set(...position);
    beacon.castShadow = true;
    beacon.userData.semantic = semanticTargets[index];
    options.registerInteractive(beacon, semanticTargets[index]);
    variantDecor[variant].add(beacon);
    const [title, detail, status] = semanticMeta[index];
    const card = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeSemanticCardTexture(title, detail, semanticColors[index], status),
      transparent: true,
      depthWrite: false,
      depthTest: false,
    }));
    card.name = `morphology-semantic-card-${variant}-${index + 1}`;
    card.position.set(position[0], position[1] + 0.48, position[2]);
    card.scale.set(1.22 * scale, 0.342 * scale, 1);
    card.renderOrder = 50;
    card.visible = false;
    card.userData.semantic = semanticTargets[index];
    options.registerInteractive(card, semanticTargets[index]);
    variantDecor[variant].add(card);
  }
  const semanticLayouts: Partial<Record<MorphologyVariant, Array<[number, number, number]>>> = {
    river: [[-1.28,0.46,0.12],[-0.42,0.40,-0.10],[0.48,0.44,0.12],[1.36,0.42,-0.14]],
    constellation: [[-1.55,0.76,0.56],[-0.82,1.04,0.86],[0.84,1.08,0.84],[1.54,0.76,0.54]],
    tactile: [[-1.18,0.48,-0.30],[1.16,0.50,-0.20],[-0.76,0.48,0.60],[0.82,0.50,0.66]],
    book: [[-0.72,0.34,-0.02],[0.72,0.34,-0.02],[-0.52,0.30,0.48],[0.52,0.30,0.48]],
    caravan: [[-1.55,0.64,0.78],[-0.78,0.70,0.52],[0.00,0.76,0.26],[0.78,0.82,0.00]],
  };
  for (const [variant, positions] of Object.entries(semanticLayouts) as Array<[MorphologyVariant, Array<[number, number, number]>]>) {
    positions.forEach((position, index) => addSemanticBeacon(variant, position, index));
  }

  const crownMat = new THREE.MeshStandardMaterial({ color: 0x6e9d8d, roughness: 0.65, metalness: 0.04 });
  for (let i = 0; i < 3; i++) {
    const feather = new THREE.Shape();
    const width = 0.22 - i * 0.025;
    const height = 1.42 - i * 0.10;
    feather.moveTo(-0.02, 0);
    feather.bezierCurveTo(-width, height * 0.24, -width * 0.72, height * 0.78, 0, height);
    feather.bezierCurveTo(width * 0.72, height * 0.78, width, height * 0.24, 0.02, 0);
    feather.closePath();
    const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(feather, { depth: 0.08, bevelEnabled: true, bevelSegments: 2, bevelSize: 0.025, bevelThickness: 0.02 }), crownMat);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set((i - 1) * 0.34, 0.42, -0.36 - Math.abs(i - 1) * 0.04);
    mesh.rotation.z = (i - 1) * 0.18;
    mesh.castShadow = true;
    variantDecor.crown.add(mesh);
    const rib = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3((i - 1) * 0.34, 0.45, -0.30),
      new THREE.Vector3((i - 1) * 0.28, 0.88, -0.32),
      new THREE.Vector3((i - 1) * 0.12, 1.76 - i * 0.10, -0.36),
    ]), 18, 0.018, 6, false), veinMat);
    variantDecor.crown.add(rib);
  }

  const nestMat = new THREE.MeshStandardMaterial({ color: 0x8b6f58, roughness: 0.88, metalness: 0.02 });
  [0.94, 1.18, 1.43].forEach((radius, index) => {
    const arc = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.075 - index * 0.012, 10, 40, Math.PI * 0.72), nestMat);
    arc.rotation.x = Math.PI / 2;
    arc.rotation.z = Math.PI * 0.14 + index * 0.06;
    arc.position.set(0, 0.14 + index * 0.06, -0.46 + index * 0.035);
    arc.scale.set(1.0, 0.66, 1.0);
    arc.castShadow = true;
    variantDecor.nest.add(arc);
  });
  const nestThread = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.22, 0.32, -0.42), new THREE.Vector3(-0.52, 0.72, -0.44), new THREE.Vector3(0.18, 0.46, -0.40), new THREE.Vector3(1.10, 0.28, -0.36),
  ]), 30, 0.035, 7, false), veinMat);
  variantDecor.nest.add(nestThread);

  const orbitMat = new THREE.MeshStandardMaterial({ color: 0xd6b574, roughness: 0.48, metalness: 0.20 });
  [0, 1].forEach(index => {
    const orbit = new THREE.Mesh(new THREE.TorusGeometry(1.04 + index * 0.26, 0.032, 8, 54, Math.PI * 1.35), orbitMat);
    orbit.rotation.x = Math.PI / 2;
    orbit.rotation.z = index ? -0.48 : 0.36;
    orbit.position.y = 0.66 + index * 0.11;
    orbit.position.z = -0.06 + index * 0.05;
    variantDecor.orbit.add(orbit);
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffe4a6 }));
    bead.position.set(index ? -0.76 : 0.72, orbit.position.y, index ? 0.50 : -0.48);
    variantDecor.orbit.add(bead);
  });

  const spineMat = new THREE.MeshStandardMaterial({ color: 0x5c8f86, roughness: 0.64, metalness: 0.05 });
  const spineCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.55, -1.55), new THREE.Vector3(0.10, 0.72, -0.86), new THREE.Vector3(-0.04, 0.62, -0.18),
    new THREE.Vector3(0.06, 0.72, 0.60), new THREE.Vector3(-0.10, 0.58, 1.40),
  ]);
  variantDecor.spine.add(new THREE.Mesh(new THREE.TubeGeometry(spineCurve, 36, 0.085, 9, false), spineMat));
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const bead = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14 - i * 0.012, 1), veinMat);
    bead.position.copy(spineCurve.getPoint(t));
    bead.scale.z = 0.66;
    variantDecor.spine.add(bead);
  }

  const riverMat = new THREE.MeshStandardMaterial({ color: 0x4d8f9d, roughness: 0.72, metalness: 0.04 });
  const riverCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-2.25, 0.20, -0.30), new THREE.Vector3(-1.10, 0.46, 0.28), new THREE.Vector3(-0.18, 0.32, -0.08),
    new THREE.Vector3(0.82, 0.48, 0.28), new THREE.Vector3(2.25, 0.22, -0.30),
  ]);
  const riverBody = new THREE.Mesh(new THREE.TubeGeometry(riverCurve, 42, 0.20, 12, false), riverMat);
  riverBody.castShadow = true;
  variantDecor.river.add(riverBody);
  variantDecor.river.add(new THREE.Mesh(new THREE.TubeGeometry(riverCurve, 42, 0.055, 8, false), veinSoftMat));
  const riverDeckShape = new THREE.Shape();
  riverDeckShape.moveTo(-2.35, -0.20); riverDeckShape.bezierCurveTo(-1.25, -0.52, -0.32, -0.06, 0.42, -0.22); riverDeckShape.bezierCurveTo(1.20, -0.40, 1.86, -0.08, 2.35, 0.12);
  riverDeckShape.lineTo(2.30, 0.46); riverDeckShape.bezierCurveTo(1.22, 0.16, 0.42, 0.58, -0.42, 0.36); riverDeckShape.bezierCurveTo(-1.28, 0.16, -1.82, 0.44, -2.35, 0.30); riverDeckShape.closePath();
  const riverDeck = new THREE.Mesh(new THREE.ExtrudeGeometry(riverDeckShape, { depth: 0.10, bevelEnabled: true, bevelSegments: 2, bevelSize: 0.04, bevelThickness: 0.03 }), new THREE.MeshStandardMaterial({ color: 0x3f7580, roughness: 0.78, metalness: 0.03 }));
  riverDeck.rotation.x = Math.PI / 2; riverDeck.position.y = 0.07; riverDeck.castShadow = true; riverDeck.receiveShadow = true; variantDecor.river.add(riverDeck);
  for (let i = 0; i < 3; i++) {
    const ripple = new THREE.Mesh(new THREE.TorusGeometry(0.20 + i * 0.10, 0.018, 7, 22, Math.PI * 1.2), veinSoftMat);
    ripple.rotation.x = Math.PI / 2;
    ripple.position.set(-0.42 + i * 0.42, 0.42 + i * 0.03, 0.18 - i * 0.16);
    variantDecor.river.add(ripple);
  }

  const starMat = new THREE.MeshBasicMaterial({ color: 0xffe7a8 });
  const constellationPoints = [[-1.55,0.72,0.62],[-0.82,1.12,0.90],[0.00,0.88,0.72],[0.84,1.15,0.88],[1.56,0.72,0.58],[0.48,0.54,1.02]] as const;
  for (const [x, y, z] of constellationPoints) {
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 1), starMat);
    star.position.set(x, y, z); star.castShadow = true; variantDecor.constellation.add(star);
  }
  for (let i = 0; i < constellationPoints.length - 1; i++) {
    const a = new THREE.Vector3(...constellationPoints[i]); const b = new THREE.Vector3(...constellationPoints[i + 1]);
    variantDecor.constellation.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 10, 0.014, 5, false), veinSoftMat));
  }
  const constellationHub = new THREE.Mesh(new THREE.IcosahedronGeometry(0.46, 2), new THREE.MeshPhysicalMaterial({ color: 0x6b8bb2, roughness: 0.28, transmission: 0.18, thickness: 0.16, clearcoat: 0.38 }));
  constellationHub.position.set(0, 0.52, 0.14); constellationHub.scale.set(1.15, 0.52, 0.90); constellationHub.castShadow = true; variantDecor.constellation.add(constellationHub);
  const constellationRing = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.028, 8, 36), new THREE.MeshBasicMaterial({ color: 0xbfd9ff, transparent: true, opacity: 0.82 }));
  constellationRing.rotation.x = Math.PI / 2; constellationRing.position.set(0, 0.68, 0.14); variantDecor.constellation.add(constellationRing);

  const tactileMat = new THREE.MeshStandardMaterial({ color: 0x8f725f, roughness: 0.82, metalness: 0.02 });
  const tactileDeck = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.16, 2.0), new THREE.MeshStandardMaterial({ color: 0x6e5142, roughness: 0.88, metalness: 0.02 }));
  tactileDeck.position.set(0, 0.12, 0.18); tactileDeck.castShadow = true; tactileDeck.receiveShadow = true; variantDecor.tactile.add(tactileDeck);
  const tactileInset = new THREE.Mesh(new THREE.BoxGeometry(2.82, 0.018, 1.18), new THREE.MeshStandardMaterial({ color: 0xa98267, roughness: 0.76 }));
  tactileInset.position.set(0, 0.21, 0.20); variantDecor.tactile.add(tactileInset);
  [[-1.20,0.30,-0.30,0.48],[1.16,0.33,-0.20,0.42],[-0.76,0.30,0.60,0.36],[0.82,0.34,0.66,0.32]].forEach(([x,y,z,r], index) => {
    const block = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.82, 0.18, 6), tactileMat);
    block.position.set(x,y,z); block.rotation.y = index * 0.6; block.castShadow = true; variantDecor.tactile.add(block);
    const button = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), veinMat); button.position.set(x,y + 0.13,z); variantDecor.tactile.add(button);
  });

  const bookMat = new THREE.MeshStandardMaterial({ color: 0xc79572, roughness: 0.80, metalness: 0.02 });
  [-0.72, 0.72].forEach((x, index) => {
    const page = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.10, 1.52), bookMat);
    page.position.set(x, 0.22, -0.06); page.rotation.y = index ? -0.14 : 0.14; page.rotation.z = index ? 0.11 : -0.11; page.castShadow = true; variantDecor.book.add(page);
    const pageLine = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.012, 0.018), veinSoftMat); pageLine.position.set(x + (index ? -0.06 : 0.06), 0.28, 0.16); pageLine.rotation.y = page.rotation.y; variantDecor.book.add(pageLine);
  });
  variantDecor.book.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(0,0.23,-0.80), new THREE.Vector3(0,0.23,0.72)), 12, 0.04, 7, false), veinMat));
  for (let i = 0; i < 3; i++) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.016, 0.025), veinSoftMat);
    line.position.set(-0.72, 0.30, -0.28 + i * 0.22); line.rotation.y = 0.14; variantDecor.book.add(line);
    const line2 = line.clone(); line2.position.x = 0.72; line2.rotation.y = -0.14; variantDecor.book.add(line2);
  }
  const bookBookmark = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.66), new THREE.MeshStandardMaterial({ color: 0xd56e52, roughness: 0.62 }));
  bookBookmark.position.set(0.28, 0.33, 0.14); bookBookmark.rotation.y = -0.14; variantDecor.book.add(bookBookmark);

  const caravanMat = new THREE.MeshStandardMaterial({ color: 0xb27c55, roughness: 0.78, metalness: 0.03 });
  const caravanRoad = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.10, 0.42), new THREE.MeshStandardMaterial({ color: 0x6e8e77, roughness: 0.84 }));
  caravanRoad.position.set(0, 0.18, 0.08); caravanRoad.rotation.y = -0.18; caravanRoad.castShadow = true; variantDecor.caravan.add(caravanRoad);
  for (let i = 0; i < 5; i++) {
    const cart = new THREE.Mesh(new THREE.SphereGeometry(0.26 - i * 0.015, 16, 12), caravanMat);
    cart.scale.set(1.25, 0.64, 0.78); cart.position.set(-1.55 + i * 0.78, 0.44 + i * 0.08, 0.78 - i * 0.26); cart.castShadow = true; variantDecor.caravan.add(cart);
    if (i < 4) variantDecor.caravan.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(-1.35 + i * 0.78, 0.43 + i * 0.08, 0.72 - i * 0.26), new THREE.Vector3(-0.98 + i * 0.78, 0.45 + i * 0.08, 0.60 - i * 0.26)), 8, 0.028, 6, false), veinMat));
  }

  const cocoonMat = new THREE.MeshPhysicalMaterial({ color: 0x6f9e92, roughness: 0.72, transmission: 0.12, thickness: 0.12, transparent: true, opacity: 0.82, side: THREE.DoubleSide });
  [-0.72, 0, 0.72].forEach((x, index) => {
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.95 - index * 0.06, 24, 16), cocoonMat);
    shell.name = `morphology-cocoon-shell-${index + 1}`;
    shell.scale.set(0.48 + (index === 1 ? 0.10 : 0), 1.18, 0.32);
    shell.position.set(x, 0.82 + (index === 1 ? 0.06 : 0), -0.48 - Math.abs(x) * 0.05);
    shell.rotation.z = x * -0.14;
    shell.castShadow = true;
    variantDecor.cocoon.add(shell);
    const seam = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, 0.22, -0.14), new THREE.Vector3(x + x * 0.08, 0.84, -0.62), new THREE.Vector3(x * 0.88, 1.58, -0.50),
    ]), 18, 0.025, 6, false), veinMat);
    variantDecor.cocoon.add(seam);
  });
  const cocoonOpening = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.045, 9, 32, Math.PI * 1.14), veinMat);
  cocoonOpening.rotation.y = Math.PI / 2; cocoonOpening.rotation.z = Math.PI * 0.10; cocoonOpening.position.set(0, 0.70, 0.04); variantDecor.cocoon.add(cocoonOpening);

  const islandMat = new THREE.MeshStandardMaterial({ color: 0x587f7b, roughness: 0.76, metalness: 0.04 });
  const islandPoints = [[-1.62,0.30,-0.58],[-0.82,0.42,0.56],[0.12,0.33,-0.72],[0.90,0.40,0.48],[1.68,0.28,-0.42]] as const;
  for (let i = 0; i < islandPoints.length; i++) {
    const island = new THREE.Mesh(new THREE.IcosahedronGeometry(0.44 - (i % 2) * 0.05, 1), islandMat);
    island.scale.set(1.28, 0.40, 0.76); island.position.set(islandPoints[i][0], islandPoints[i][1], islandPoints[i][2]); island.castShadow = true; variantDecor.archipelago.add(island);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffd889 })); beacon.position.set(islandPoints[i][0], islandPoints[i][1] + 0.28, islandPoints[i][2]); variantDecor.archipelago.add(beacon);
    if (i < islandPoints.length - 1) {
      const a = new THREE.Vector3(islandPoints[i][0], 0.40, islandPoints[i][2]); const b = new THREE.Vector3(islandPoints[i+1][0], 0.42, islandPoints[i+1][2]);
      variantDecor.archipelago.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(a,b), 10, 0.022, 5, false), veinSoftMat));
    }
  }

  const archipelagoHub = new THREE.Mesh(new THREE.IcosahedronGeometry(0.54, 2), new THREE.MeshStandardMaterial({ color: 0x7ca79a, roughness: 0.70, metalness: 0.04 }));
  archipelagoHub.position.set(0, 0.42, 0.02); archipelagoHub.scale.set(1.15, 0.34, 0.90); archipelagoHub.castShadow = true; variantDecor.archipelago.add(archipelagoHub);

  const organs: MorphologyOrgan[] = [];
  const organColors = [0xd78262, 0x527d9d, 0x8d6ca5, 0xc49c5c];
  const organTargets: Array<[WorldInteractTarget, string]> = [
    ["corkboard", "待确认"],
    ["workbench", "运行中"],
    ["bookshelf", "记忆"],
    ["radio", "设备"],
  ];
  angles.forEach((angle, index) => {
    const group = new THREE.Group();
    group.name = `morphology-organ-${index + 1}`;
    group.position.set(Math.sin(angle) * 1.92, 0.47, Math.cos(angle) * 1.92);
    group.rotation.y = angle + Math.PI / 2;

    const pod = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35, 2), new THREE.MeshStandardMaterial({ color: organColors[index], roughness: 0.58, metalness: 0.08 }));
    pod.name = `morphology-organ-pod-${index + 1}`;
    pod.scale.set(1.16, 0.72, 0.88);
    pod.castShadow = true;

    const aperture = new THREE.Mesh(
      new THREE.TorusGeometry(0.105, 0.025, 8, 24),
      new THREE.MeshStandardMaterial({ color: 0xf5ddab, roughness: 0.36, metalness: 0.20 }),
    );
    aperture.name = `morphology-organ-aperture-${index + 1}`;
    aperture.rotation.x = Math.PI / 2;
    aperture.position.set(0, 0.14, 0.22);

    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.075, 0.30, 10), veinMat);
    stalk.position.y = -0.33;
    stalk.rotation.z = (index % 2 === 0 ? -1 : 1) * 0.17;
    group.add(pod, aperture, stalk);
    root.add(group);
    options.registerInteractive(group, organTargets[index][0]);
    organs.push({ group, target: organTargets[index][0], title: organTargets[index][1], phase: index * 1.17 + 0.45, baseY: 0.47 });
  });

  const fireflyGeo = new THREE.BufferGeometry();
  const fireflyCount = 24;
  const fireflyPositions = new Float32Array(fireflyCount * 3);
  for (let i = 0; i < fireflyCount; i++) {
    const angle = (i / fireflyCount) * Math.PI * 2;
    const radius = 2.28 + (i % 4) * 0.10;
    fireflyPositions[i * 3] = Math.sin(angle) * radius;
    fireflyPositions[i * 3 + 1] = 0.48 + (i % 5) * 0.10;
    fireflyPositions[i * 3 + 2] = Math.cos(angle) * radius * 0.66;
  }
  fireflyGeo.setAttribute("position", new THREE.BufferAttribute(fireflyPositions, 3));
  const fireflies = new THREE.Points(
    fireflyGeo,
    new THREE.PointsMaterial({ color: 0xffe5a1, size: 0.052, transparent: true, opacity: 0.76, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  fireflies.name = "morphology-fireflies";
  root.add(fireflies);

  const waypoints: Array<[number, number]> = [[0.0, 0.08], [0.72, 0.28], [-0.70, 0.30], [0.12, -0.34]];
  const basePetalAngles = [...angles];
  const baseOrganRadius = 1.92;
  let activeVariant: MorphologyVariant = options.variant ?? "fan";

  function setVariant(variant: MorphologyVariant) {
    activeVariant = variant;
    Object.values(variantDecor).forEach(group => { group.visible = false; });
    variantDecor[variant].visible = true;
    root.rotation.set(0, 0, 0);
    root.scale.set(1, 1, 1);
    const petalTransforms: Record<MorphologyVariant, { x: number[]; y: number[]; z: number[]; sx: number[]; sy: number[]; sz: number[]; visible: boolean[] }> = {
      fan: {
        x: [0, 0, 0, 0], y: basePetalAngles, z: [0, 0, 0, 0],
        sx: [1, 1, 1, 1], sy: [1, 1, 1, 1], sz: [1, 1, 1, 1], visible: [true, true, true, true],
      },
      crown: {
        x: [0.46, -0.42, 0.34, -0.28], y: [-0.74, 0.74, 2.28, 3.50], z: [-0.06, 0.05, 0.02, -0.03],
        sx: [0.92, 0.92, 0.76, 0.76], sy: [1.08, 1.06, 0.98, 0.98], sz: [0.78, 0.78, 0.72, 0.72], visible: [false, false, false, false],
      },
      nest: {
        x: [0.68, -0.62, 0.54, -0.50], y: [-0.78, 0.78, 2.36, 3.42], z: [-0.05, 0.05, 0.02, -0.03],
        sx: [1.05, 1.05, 0.92, 0.92], sy: [0.92, 0.92, 0.88, 0.88], sz: [0.60, 0.60, 0.66, 0.66], visible: [false, false, false, false],
      },
      orbit: {
        x: [0.05, -0.04, 0.05, -0.04], y: [-0.78, 0.78, 2.36, 3.40], z: [0.08, -0.08, 0.06, -0.06],
        sx: [0.72, 0.72, 0.72, 0.72], sy: [0.92, 0.92, 0.92, 0.92], sz: [0.72, 0.72, 0.72, 0.72], visible: [false, false, false, false],
      },
      spine: {
        x: [0.10, -0.06, 0.08, -0.04], y: [-0.10, 0.36, 2.82, 3.28], z: [0.02, -0.02, 0.02, -0.02],
        sx: [1.22, 1.08, 0.82, 0.68], sy: [1.02, 0.98, 0.92, 0.84], sz: [0.52, 0.60, 0.70, 0.78], visible: [false, false, false, false],
      },
      river: {
        x: [0.14, -0.10, 0.10, -0.08], y: [-0.18, 0.14, 3.00, 3.30], z: [0,0,0,0],
        sx: [1.38, 1.18, 0.92, 0.66], sy: [0.72,0.78,0.84,0.88], sz: [0.48,0.52,0.62,0.72], visible: [true,true,true,true],
      },
      constellation: {
        x: [0,0,0,0], y: [-0.78,0.78,2.36,3.40], z: [0,0,0,0],
        sx: [0.45,0.45,0.45,0.45], sy: [0.55,0.55,0.55,0.55], sz: [0.45,0.45,0.45,0.45], visible: [true,true,true,true],
      },
      tactile: {
        x: [0.22,-0.18,0.16,-0.12], y: [-0.42,0.42,2.72,3.56], z: [0,0,0,0],
        sx: [1.14,1.14,0.98,0.98], sy: [0.72,0.72,0.68,0.68], sz: [0.58,0.58,0.64,0.64], visible: [true,true,true,true],
      },
      book: {
        x: [0.02,-0.02,0,0], y: [-0.18,0.18,3.12,3.18], z: [0,0,0,0],
        sx: [1.20,1.20,0.42,0.42], sy: [0.82,0.82,0.60,0.60], sz: [0.46,0.46,0.58,0.58], visible: [true,true,false,false],
      },
      caravan: {
        x: [0.05,-0.04,0.08,-0.04], y: [-0.12,0.12,2.92,3.32], z: [0,0,0,0],
        sx: [1.24,1.16,0.86,0.70], sy: [0.70,0.74,0.82,0.88], sz: [0.54,0.58,0.68,0.76], visible: [true,true,true,true],
      },
      cocoon: {
        x: [0,0,0,0], y: [0,0,0,0], z: [0,0,0,0],
        sx: [0.18,0.18,0.18,0.18], sy: [0.18,0.18,0.18,0.18], sz: [0.18,0.18,0.18,0.18], visible: [false,false,false,false],
      },
      archipelago: {
        x: [0,0,0,0], y: [0,0,0,0], z: [0,0,0,0],
        sx: [0.16,0.16,0.16,0.16], sy: [0.16,0.16,0.16,0.16], sz: [0.16,0.16,0.16,0.16], visible: [false,false,false,false],
      },
    };
    const transform = petalTransforms[variant];
    const sharedFamily = variant === "fan";
    // Fan is the membrane baseline. The other directions intentionally hide the
    // four shared petals and use their own silhouette group, so this gallery
    // compares structures instead of showing one body with a different ornament.
    seedBed.visible = sharedFamily;
    centralCap.visible = sharedFamily;
    coreHalo.visible = sharedFamily;
    fireflies.visible = sharedFamily;
    petals.forEach((petal, index) => {
      petal.group.rotation.set(transform.x[index], transform.y[index], transform.z[index]);
      petal.group.position.y = variant === "crown" ? 0.15 : variant === "nest" ? 0.19 : 0.12;
      petal.baseScale.set(transform.sx[index], transform.sy[index], transform.sz[index]);
      petal.group.scale.copy(petal.baseScale);
      petal.group.visible = sharedFamily && transform.visible[index];
    });
    const radius = variant === "nest" ? 1.50 : variant === "crown" ? 1.76 : variant === "spine" ? 1.84 : variant === "orbit" ? 2.12 : variant === "constellation" ? 2.18 : variant === "book" ? 1.58 : variant === "caravan" ? 1.78 : variant === "cocoon" ? 1.42 : variant === "archipelago" ? 2.02 : baseOrganRadius;
    const y = variant === "nest" ? 0.58 : variant === "crown" ? 0.63 : variant === "spine" ? 0.50 : variant === "constellation" ? 0.68 : variant === "book" ? 0.36 : variant === "caravan" ? 0.54 : variant === "cocoon" ? 0.66 : variant === "archipelago" ? 0.45 : 0.47;
    organs.forEach((organ, index) => {
      const angle = basePetalAngles[index];
      organ.group.position.set(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
      organ.baseY = y;
      organ.group.visible = sharedFamily;
      organ.group.scale.setScalar(variant === "orbit" ? 0.90 : variant === "spine" && index > 1 ? 0.82 : variant === "cocoon" ? 0.82 : variant === "archipelago" ? 0.76 : 1);
    });
    if (variant === "archipelago") {
      const islandOrgans = [[-1.62,0.68,-0.58],[-0.82,0.72,0.56],[0.90,0.70,0.48],[1.68,0.64,-0.42]] as const;
      organs.forEach((organ, index) => { const point = islandOrgans[index]; organ.group.position.set(point[0], point[1], point[2]); organ.baseY = point[1]; });
    }
    // The membrane family gets the vein network. New structural studies use their
    // own surface language so a shared halo cannot flatten the comparison.
    filaments.visible = sharedFamily && variant !== "orbit";
    if (variant === "orbit") filaments.scale.setScalar(0.84);
    else filaments.scale.setScalar(1);
  }

  setVariant(activeVariant);

  const update = (time: number, dt: number, active: boolean) => {
    const breath = Math.sin(time * 1.42) * 0.5 + 0.5;
    const pulse = Math.sin(time * 2.25) * 0.5 + 0.5;
    const visibility = active ? 1 : 0;
    root.position.y += ((active ? 0 : -0.18) - root.position.y) * Math.min(1, dt * 3.4);
    root.scale.y += ((0.985 + breath * 0.018) * visibility + (1 - visibility) - root.scale.y) * Math.min(1, dt * 4.2);
    coreHalo.material.opacity = 0.35 + pulse * 0.30;
    coreHalo.scale.setScalar(0.96 + pulse * 0.08);
    for (const petal of petals) {
      petal.group.position.y = petal.baseY + Math.sin(time * 1.08 + petal.phase) * 0.022;
      petal.group.rotation.z = Math.sin(time * 0.72 + petal.phase) * 0.018;
      petal.group.scale.set(
        petal.baseScale.x * (1 + Math.sin(time * 1.18 + petal.phase) * 0.012),
        petal.baseScale.y,
        petal.baseScale.z * (1 + Math.cos(time * 1.05 + petal.phase) * 0.012),
      );
    }
    for (const organ of organs) {
      organ.group.position.y = organ.baseY + Math.sin(time * 1.32 + organ.phase) * 0.038;
      organ.group.rotation.x = Math.sin(time * 0.9 + organ.phase) * 0.035;
      organ.group.rotation.z = Math.cos(time * 0.82 + organ.phase) * 0.028;
    }
    filaments.rotation.y = Math.sin(time * 0.22) * 0.012;
    // Give each structural study its own quiet motion signature. These are kept
    // on the variant group so the same geometry can be ported as a native clip.
    variantDecor.crown.rotation.z = Math.sin(time * 0.62) * 0.012;
    variantDecor.crown.position.y = Math.sin(time * 0.86) * 0.012;
    variantDecor.nest.rotation.y = Math.sin(time * 0.48) * 0.018;
    variantDecor.nest.scale.setScalar(1 + Math.sin(time * 1.08) * 0.010);
    variantDecor.orbit.rotation.y = time * 0.16;
    variantDecor.orbit.rotation.z = Math.sin(time * 0.54) * 0.035;
    variantDecor.spine.rotation.z = Math.sin(time * 0.66) * 0.018;
    variantDecor.river.position.y = Math.sin(time * 0.72) * 0.014;
    variantDecor.constellation.rotation.y = Math.sin(time * 0.34) * 0.025;
    variantDecor.cocoon.rotation.y = Math.sin(time * 0.42) * 0.020;
    variantDecor.archipelago.rotation.y = Math.sin(time * 0.38) * 0.022;
    stageRings.rotation.y = time * 0.035;
    stageRings.scale.setScalar(1 + Math.sin(time * 0.72) * 0.006);
    const fireflyArray = fireflyGeo.attributes.position.array as Float32Array;
    for (let i = 0; i < fireflyCount; i++) {
      fireflyArray[i * 3 + 1] = 0.48 + (i % 5) * 0.10 + Math.sin(time * 1.1 + i * 0.7) * 0.035;
    }
    fireflyGeo.attributes.position.needsUpdate = true;
  };

  return {
    root,
    shadow,
    petals,
    organs,
    core: seedBed,
    coreHalo,
    filaments,
    fireflies,
    waypoints,
    setVariant,
    update,
  };
}
