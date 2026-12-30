import * as THREE from "three";
import type { WorldAgentCharacter } from "../../domain/worldAgents.ts";

export interface BifangSkinMounts {
  accessoryRoot: THREE.Group;
  orbRoot: THREE.Group;
  faceRoot: THREE.Group;
  antennaPivot: THREE.Group;
}

export interface BifangSkinSpec {
  coatHex: string;
  coatBottomHex: string;
  idleOrb?: { base: string; emissive: string; emissiveIntensity: number };
}

export interface BifangSkinInstance {
  spec: BifangSkinSpec;
  update(nowSec: number, dt: number, speed: number): void;
}

const SKIN_SPECS: Record<WorldAgentCharacter, BifangSkinSpec> = {
  deepseek: {
    coatHex: "#2051c6",
    coatBottomHex: "#28c8f0",
  },
  gpt: {
    coatHex: "#f5f4fb",
    coatBottomHex: "#c7bce8",
  },
  claude: {
    coatHex: "#dc6422",
    coatBottomHex: "#f5b85e",
  },
  gemini: {
    coatHex: "#7d88f6",
    coatBottomHex: "#ef94d2",
  },
  generic: {
    coatHex: "#54b69d",
    coatBottomHex: "#a3e4cc",
  },
};

export function getBifangSkinSpec(character: WorldAgentCharacter): BifangSkinSpec {
  return SKIN_SPECS[character] ?? SKIN_SPECS.generic;
}

function setShadow(obj: THREE.Object3D, cast = true, receive = true): void {
  obj.traverse(child => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}

function createStarShape(pointsCount: number, outerR: number, innerR: number): THREE.Shape {
  const shape = new THREE.Shape();
  const total = pointsCount * 2;
  for (let i = 0; i < total; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / pointsCount;
    const x = Math.sin(angle) * r;
    const y = Math.cos(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function createStarMesh(
  pointsCount: number,
  outerR: number,
  innerR: number,
  depth: number,
  mat: THREE.Material,
  bevelSizeRatio = 0.08,
): THREE.Mesh {
  const geo = new THREE.ExtrudeGeometry(createStarShape(pointsCount, outerR, innerR), {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.5,
    bevelSize: outerR * bevelSizeRatio,
    bevelSegments: 2,
    curveSegments: 6,
  });
  geo.center();
  return new THREE.Mesh(geo, mat);
}

/** Smoothly gradient-colored tapered tube along a 3D spline with optional horizontal horn ridges. */
function createGradientTube(
  curve: THREE.CatmullRomCurve3,
  opts: {
    segments: number;
    radialSegments: number;
    radiusFn: (t: number) => number;
    colorA: number;
    colorB: number;
    mat: THREE.Material;
    capTip?: boolean;
  },
): THREE.Mesh {
  const geo = new THREE.TubeGeometry(curve, opts.segments, 1, opts.radialSegments, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colA = new THREE.Color(opts.colorA);
  const colB = new THREE.Color(opts.colorB);
  const col = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);
  const center = new THREE.Vector3();
  const stride = opts.radialSegments + 1;

  for (let i = 0; i <= opts.segments; i++) {
    const t = i / opts.segments;
    curve.getPoint(t, center);
    const r = opts.capTip && i === opts.segments ? 0.001 : Math.max(0.002, opts.radiusFn(t));
    col.copy(colA).lerp(colB, t);
    for (let j = 0; j < stride; j++) {
      const idx = i * stride + j;
      pos.setXYZ(
        idx,
        center.x + (pos.getX(idx) - center.x) * r,
        center.y + (pos.getY(idx) - center.y) * r,
        center.z + (pos.getZ(idx) - center.z) * r,
      );
      colors[idx * 3] = col.r;
      colors[idx * 3 + 1] = col.g;
      colors[idx * 3 + 2] = col.b;
    }
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, opts.mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Cute sculpted satin bow with optional crisp notched tails. */
function createSatinBow(opts: {
  color: number;
  knotColor: number;
  withTails?: boolean;
  scale?: number;
}): THREE.Group {
  const bow = new THREE.Group();
  const mat = new THREE.MeshPhysicalMaterial({
    color: opts.color,
    roughness: 0.28,
    clearcoat: 0.42,
    clearcoatRoughness: 0.24,
    sheen: 0.48,
    sheenColor: new THREE.Color(0xffffff),
  });
  const knotMat = new THREE.MeshPhysicalMaterial({
    color: opts.knotColor,
    roughness: 0.26,
    clearcoat: 0.4,
  });

  const loopGeo = new THREE.SphereGeometry(0.036, 14, 12);
  const leftLoop = new THREE.Mesh(loopGeo, mat);
  leftLoop.scale.set(1.28, 0.78, 0.46);
  leftLoop.position.set(-0.038, 0.004, 0);
  leftLoop.rotation.z = 0.22;

  const rightLoop = new THREE.Mesh(loopGeo, mat);
  rightLoop.scale.set(1.28, 0.78, 0.46);
  rightLoop.position.set(0.038, 0.004, 0);
  rightLoop.rotation.z = -0.22;

  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.017, 12, 10), knotMat);
  knot.scale.set(0.92, 1.05, 0.78);
  knot.position.set(0, 0.003, 0.01);
  bow.add(leftLoop, rightLoop, knot);

  if (opts.withTails) {
    const tailShape = new THREE.Shape();
    tailShape.moveTo(-0.014, 0);
    tailShape.lineTo(0.014, 0);
    tailShape.lineTo(0.018, -0.068);
    tailShape.lineTo(0, -0.052);
    tailShape.lineTo(-0.018, -0.068);
    tailShape.closePath();
    const tailGeo = new THREE.ExtrudeGeometry(tailShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.002,
      bevelSegments: 2,
    });
    const tailL = new THREE.Mesh(tailGeo, mat);
    tailL.position.set(-0.016, -0.008, 0.002);
    tailL.rotation.set(0.08, -0.1, -0.44);
    const tailR = new THREE.Mesh(tailGeo, mat);
    tailR.position.set(0.016, -0.008, 0.002);
    tailR.rotation.set(0.08, 0.1, 0.44);
    bow.add(tailL, tailR);
  }

  bow.scale.setScalar(opts.scale ?? 1);
  setShadow(bow);
  return bow;
}

/** Applies a smooth pastel cyan -> lavender -> sakura iridescent vertex gradient onto star geometry. */
function applyPastelIridescentColors(geo: THREE.BufferGeometry): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cTop = new THREE.Color(0x9cefff);
  const cMid = new THREE.Color(0xcab6ff);
  const cBot = new THREE.Color(0xffb5dc);
  const tmp = new THREE.Color();

  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const spanY = Math.max(0.001, bb.max.y - bb.min.y);
  const spanX = Math.max(0.001, bb.max.x - bb.min.x);

  for (let i = 0; i < pos.count; i++) {
    const ty = THREE.MathUtils.clamp((pos.getY(i) - bb.min.y) / spanY, 0, 1);
    const tx = THREE.MathUtils.clamp((pos.getX(i) - bb.min.x) / spanX, 0, 1);
    const blend = THREE.MathUtils.clamp(ty * 0.72 + (1 - tx) * 0.28, 0, 1);
    if (blend < 0.5) tmp.copy(cBot).lerp(cMid, blend * 2);
    else tmp.copy(cMid).lerp(cTop, (blend - 0.5) * 2);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}

/**
 * 1. DeepSeek — 鲸语女仆毕方 (Matches Reference Top-Left)
 * Royal cobalt -> cyan ombre plush, scalloped white lace maid headband,
 * glossy turquoise satin bow with tails, and side-swept cobalt-to-aqua whale tail.
 */
function buildDeepSeekSkin(mounts: BifangSkinMounts): (now: number, dt: number, speed: number) => void {
  const laceMat = new THREE.MeshPhysicalMaterial({
    color: 0xf6f7fb,
    roughness: 0.42,
    clearcoat: 0.16,
    sheen: 0.6,
    sheenColor: new THREE.Color(0xffffff),
  });
  const tailMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.36,
    clearcoat: 0.28,
    clearcoatRoughness: 0.26,
    sheen: 0.48,
    sheenColor: new THREE.Color(0x9be7ff),
  });
  const flukeMat = new THREE.MeshPhysicalMaterial({
    color: 0x208ae6,
    roughness: 0.32,
    clearcoat: 0.34,
    sheen: 0.42,
    sheenColor: new THREE.Color(0xa6efff),
  });

  // Curved white scalloped lace maid headband arching snugly across the round top-front dome
  const bandGroup = new THREE.Group();
  const bandCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.205, 0.148, 0.135),
    new THREE.Vector3(-0.138, 0.228, 0.135),
    new THREE.Vector3(0.0, 0.272, 0.128),
    new THREE.Vector3(0.138, 0.228, 0.135),
    new THREE.Vector3(0.205, 0.148, 0.135),
  ]);
  const baseBand = new THREE.Mesh(new THREE.TubeGeometry(bandCurve, 26, 0.02, 10, false), laceMat);
  bandGroup.add(baseBand);

  const lobeGeo = new THREE.SphereGeometry(0.036, 12, 10);
  const scallopCount = 10;
  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const out = new THREE.Vector3();
  for (let i = 0; i < scallopCount; i++) {
    const t = 0.08 + (i / (scallopCount - 1)) * 0.84;
    bandCurve.getPoint(t, pt);
    bandCurve.getTangent(t, tan).normalize();
    out.set(pt.x * 0.9, Math.max(0.28, pt.y * 1.15), 0.12).normalize();
    const lobe = new THREE.Mesh(lobeGeo, laceMat);
    const sizeMod = 1 - Math.abs(t - 0.5) * 0.34;
    lobe.scale.set(1.12 * sizeMod, 1.18 * sizeMod, 0.48);
    lobe.position.copy(pt).addScaledVector(out, 0.024);
    lobe.lookAt(lobe.position.clone().add(new THREE.Vector3(0, 0.25, 1)));
    lobe.rotation.z = -Math.atan2(tan.y, tan.x);
    bandGroup.add(lobe);
  }
  setShadow(bandGroup);
  mounts.accessoryRoot.add(bandGroup);

  // Glossy turquoise satin ribbon bow pinned at the right temple end of the headband
  const bow = createSatinBow({ color: 0x1cb5e8, knotColor: 0x0f8ec4, withTails: true, scale: 1.06 });
  bow.position.set(0.158, 0.188, 0.212);
  bow.rotation.set(-0.26, 0.58, -0.34);
  mounts.accessoryRoot.add(bow);

  // Side-swept cobalt-to-aqua whale tail emerging from back-left flank (visible from front-3/4!)
  const tailPivot = new THREE.Group();
  tailPivot.position.set(-0.168, -0.04, -0.165);
  const stemCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(-0.095, -0.015, 0.02),
    new THREE.Vector3(-0.195, 0.025, 0.065),
    new THREE.Vector3(-0.245, 0.092, 0.095),
  ]);
  const stem = createGradientTube(stemCurve, {
    segments: 18,
    radialSegments: 12,
    radiusFn: t => 0.056 * (1 - t * 0.46),
    colorA: 0x1d58c8,
    colorB: 0x26b7eb,
    mat: tailMat,
  });

  const flukeShape = new THREE.Shape();
  flukeShape.moveTo(0, 0);
  flukeShape.quadraticCurveTo(0.06, 0.045, 0.135, 0.092);
  flukeShape.quadraticCurveTo(0.145, 0.005, 0.068, -0.052);
  flukeShape.quadraticCurveTo(0.018, -0.065, 0, -0.022);
  flukeShape.quadraticCurveTo(-0.018, -0.065, -0.068, -0.052);
  flukeShape.quadraticCurveTo(-0.145, 0.005, -0.135, 0.092);
  flukeShape.quadraticCurveTo(-0.06, 0.045, 0, 0);
  const flukeGeo = new THREE.ExtrudeGeometry(flukeShape, {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.01,
    bevelSegments: 3,
    curveSegments: 14,
  });
  flukeGeo.center();
  const fluke = new THREE.Mesh(flukeGeo, flukeMat);
  fluke.position.set(-0.268, 0.125, 0.105);
  fluke.rotation.set(-0.3, 0.36, 0.62);
  setShadow(fluke);
  tailPivot.add(stem, fluke);
  mounts.accessoryRoot.add(tailPivot);

  return (now, _dt, speed) => {
    const rate = speed > 0.15 ? 7.8 : 2.3;
    const amp = speed > 0.15 ? 0.24 : 0.11;
    tailPivot.rotation.y = Math.sin(now * rate) * amp;
    tailPivot.rotation.z = Math.cos(now * rate * 0.6) * 0.06;
  };
}

/**
 * 2. GPT — 银白小龙毕方 (Matches Reference Top-Right)
 * Snow-pearl -> silver-lavender ombre plush, twin ribbed pearl-silver dragon horns,
 * intricate woven metallic silver knot brooch, and scalloped mini dragon/bat winglets.
 */
function buildGptSkin(mounts: BifangSkinMounts): (now: number, dt: number, speed: number) => void {
  const hornMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.28,
    metalness: 0.08,
    clearcoat: 0.45,
    clearcoatRoughness: 0.22,
  });
  const silverKnotMat = new THREE.MeshStandardMaterial({
    color: 0xdce2ee,
    metalness: 0.84,
    roughness: 0.2,
  });
  const wingFrameMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f2fb,
    roughness: 0.3,
    clearcoat: 0.35,
  });
  const wingMembraneMat = new THREE.MeshPhysicalMaterial({
    color: 0xddd4f5,
    roughness: 0.42,
    sheen: 0.45,
    sheenColor: new THREE.Color(0xffffff),
    side: THREE.DoubleSide,
  });

  // Twin ribbed pearl-silver upward-curved dragon horns flanking the antenna
  for (const sign of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sign * 0.122, 0.215, 0.025),
      new THREE.Vector3(sign * 0.165, 0.285, 0.02),
      new THREE.Vector3(sign * 0.178, 0.358, 0.01),
      new THREE.Vector3(sign * 0.152, 0.412, 0.004),
    ]);
    const horn = createGradientTube(curve, {
      segments: 34,
      radialSegments: 14,
      // Distinct 6-7 smooth sculpted ridges along the horn
      radiusFn: t => {
        const taper = 0.044 * (1 - t * 0.78);
        const ridge = 1 + 0.13 * Math.sin(t * Math.PI * 14) * (1 - t * 0.55);
        return taper * ridge;
      },
      colorA: 0xf0eff6,
      colorB: 0xc9c4d8,
      mat: hornMat,
      capTip: true,
    });
    mounts.accessoryRoot.add(horn);
  }

  // Intricate woven metallic silver knot brooch at right temple
  const knotGroup = new THREE.Group();
  knotGroup.position.set(0.155, 0.142, 0.226);
  knotGroup.rotation.set(-0.26, 0.56, -0.18);

  const diamondFrame = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.0072, 10, 4), silverKnotMat);
  diamondFrame.rotation.z = Math.PI / 4;
  knotGroup.add(diamondFrame);

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0068, 10, 20), silverKnotMat);
    loop.position.set(Math.cos(a) * 0.036, Math.sin(a) * 0.036, i % 2 === 0 ? 0.004 : -0.004);
    knotGroup.add(loop);
  }
  const innerWeave = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.0062, 10, 20), silverKnotMat);
  innerWeave.position.z = 0.008;
  const centerGem = new THREE.Mesh(new THREE.SphereGeometry(0.01, 10, 8), silverKnotMat);
  centerGem.position.z = 0.008;
  knotGroup.add(innerWeave, centerGem);
  setShadow(knotGroup);
  mounts.accessoryRoot.add(knotGroup);

  // Scalloped mini bat/dragon winglets on both sides
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0.028);
  wingShape.quadraticCurveTo(0.068, 0.068, 0.152, 0.056);
  wingShape.quadraticCurveTo(0.132, 0.015, 0.156, -0.035);
  wingShape.quadraticCurveTo(0.11, -0.014, 0.088, -0.045);
  wingShape.quadraticCurveTo(0.052, -0.015, 0.028, -0.032);
  wingShape.quadraticCurveTo(0.008, -0.01, 0, 0.028);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.009,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 10,
  });

  function makeWing(sign: number): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(sign * 0.272, 0.055, 0.01);
    const holder = new THREE.Group();
    const membrane = new THREE.Mesh(wingGeo, wingMembraneMat);
    const topArm = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.028, 0.005),
          new THREE.Vector3(0.072, 0.064, 0.006),
          new THREE.Vector3(0.155, 0.056, 0.005),
        ]),
        12,
        0.009,
        8,
        false,
      ),
      wingFrameMat,
    );
    const ribA = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.072, 0.06, 0.006),
          new THREE.Vector3(0.09, -0.04, 0.005),
        ]),
        6,
        0.0048,
        6,
        false,
      ),
      wingFrameMat,
    );
    const ribB = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.115, 0.06, 0.006),
          new THREE.Vector3(0.15, -0.032, 0.005),
        ]),
        6,
        0.0045,
        6,
        false,
      ),
      wingFrameMat,
    );
    holder.add(membrane, topArm, ribA, ribB);
    if (sign < 0) holder.scale.x = -1;
    pivot.add(holder);
    pivot.rotation.set(0.06, -sign * 0.14, sign * 0.08);
    setShadow(pivot);
    return pivot;
  }

  const leftWing = makeWing(-1);
  const rightWing = makeWing(1);
  mounts.accessoryRoot.add(leftWing, rightWing);

  return (now, _dt, speed) => {
    const flap = Math.sin(now * (speed > 0.15 ? 8.8 : 2.8)) * (speed > 0.15 ? 0.22 : 0.09);
    leftWing.rotation.z = -0.08 + flap;
    rightWing.rotation.z = 0.08 - flap;
  };
}

/**
 * 3. Claude — 暖橘花卷书灵毕方 (Matches Reference Bottom-Left)
 * Terracotta -> golden honey-apricot ombre plush, 10-petal sculpted terracotta flower
 * with amber stamen center, chocolate-brown stitched ribbons with cream tassels,
 * and a warm brown leather mini grimoire with gold 8-point star.
 */
function buildClaudeSkin(mounts: BifangSkinMounts): (now: number, dt: number, speed: number) => void {
  const petalOuterMat = new THREE.MeshPhysicalMaterial({
    color: 0xde5c20,
    roughness: 0.38,
    clearcoat: 0.22,
    sheen: 0.45,
    sheenColor: new THREE.Color(0xffb88c),
  });
  const petalInnerMat = new THREE.MeshPhysicalMaterial({
    color: 0xf0823d,
    roughness: 0.36,
    clearcoat: 0.24,
  });
  const stamenMat = new THREE.MeshStandardMaterial({
    color: 0xf4be50,
    roughness: 0.3,
    metalness: 0.25,
  });
  const ribbonMat = new THREE.MeshPhysicalMaterial({
    color: 0x4c2918,
    roughness: 0.56,
    sheen: 0.38,
    sheenColor: new THREE.Color(0x9b6b4b),
  });
  const stitchMat = new THREE.MeshStandardMaterial({
    color: 0xf2e4cb,
    roughness: 0.65,
  });
  const tasselMat = new THREE.MeshPhysicalMaterial({
    color: 0xefe2c6,
    roughness: 0.72,
    sheen: 0.45,
    sheenColor: new THREE.Color(0xffffff),
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xe8bd5d,
    metalness: 0.85,
    roughness: 0.2,
  });
  const leatherMat = new THREE.MeshPhysicalMaterial({
    color: 0x6e3920,
    roughness: 0.48,
    clearcoat: 0.2,
  });
  const pageMat = new THREE.MeshStandardMaterial({
    color: 0xf6ead4,
    roughness: 0.62,
  });

  // Sculpted 10-petal terracotta flower brooch perched on front-left crown
  const flowerGroup = new THREE.Group();
  flowerGroup.position.set(-0.145, 0.185, 0.208);
  flowerGroup.rotation.set(-0.34, -0.52, 0.28);

  const petalGeo = new THREE.SphereGeometry(0.03, 12, 10);
  const outerCount = 10;
  for (let i = 0; i < outerCount; i++) {
    const a = (i / outerCount) * Math.PI * 2;
    const petal = new THREE.Mesh(petalGeo, i % 2 === 0 ? petalOuterMat : petalInnerMat);
    petal.scale.set(0.62, 1.48, 0.32);
    petal.position.set(Math.sin(a) * 0.044, Math.cos(a) * 0.044, (i % 2) * 0.004);
    petal.rotation.z = -a;
    petal.rotation.x = 0.2;
    flowerGroup.add(petal);
  }
  const budGeo = new THREE.SphereGeometry(0.011, 8, 8);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const bud = new THREE.Mesh(budGeo, stamenMat);
    bud.position.set(Math.cos(a) * 0.013, Math.sin(a) * 0.013, 0.018);
    flowerGroup.add(bud);
  }
  const centerBud = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 8), stamenMat);
  centerBud.position.z = 0.022;
  flowerGroup.add(centerBud);
  setShadow(flowerGroup);
  mounts.accessoryRoot.add(flowerGroup);

  // Draped dark-chocolate satin ribbons with cream stitched edge + bundled cream tassels
  const tasselPivot = new THREE.Group();
  tasselPivot.position.set(-0.182, 0.152, 0.215);

  function addRibbonAndTassel(offsetX: number, offsetZ: number, len: number, rotZ: number, rotX: number) {
    const g = new THREE.Group();
    g.position.set(offsetX, 0, offsetZ);
    g.rotation.set(rotX, -0.35, rotZ);

    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.026, len, 0.008), ribbonMat);
    strap.position.y = -len / 2;
    const stitchL = new THREE.Mesh(new THREE.BoxGeometry(0.003, len * 0.92, 0.0095), stitchMat);
    stitchL.position.set(-0.009, -len / 2, 0);
    const stitchR = new THREE.Mesh(new THREE.BoxGeometry(0.003, len * 0.92, 0.0095), stitchMat);
    stitchR.position.set(0.009, -len / 2, 0);

    const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.014, 10), goldMat);
    ferrule.position.y = -len - 0.005;
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.024, 0.044, 12), tasselMat);
    skirt.position.y = -len - 0.032;

    g.add(strap, stitchL, stitchR, ferrule, skirt);
    setShadow(g);
    tasselPivot.add(g);
  }
  addRibbonAndTassel(-0.024, -0.005, 0.11, -0.28, 0.16);
  addRibbonAndTassel(0.018, 0.012, 0.095, 0.18, 0.12);
  mounts.accessoryRoot.add(tasselPivot);

  // Warm brown leather mini grimoire with gold 8-point star nestled on lower-left body
  const bookPivot = new THREE.Group();
  bookPivot.position.set(-0.178, -0.118, 0.232);
  bookPivot.rotation.set(-0.16, -0.44, 0.24);

  const cover = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.148, 0.034), leatherMat);
  const pages = new THREE.Mesh(new THREE.BoxGeometry(0.106, 0.136, 0.024), pageMat);
  pages.position.set(0.008, 0, 0);
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.15, 0.038), ribbonMat);
  spine.position.x = -0.052;
  const star = createStarMesh(8, 0.034, 0.011, 0.006, goldMat, 0.05);
  star.position.set(0.008, 0.004, 0.02);
  const borderT = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.0035, 0.003), stitchMat);
  borderT.position.set(0.008, 0.06, 0.018);
  const borderB = borderT.clone();
  borderB.position.y = -0.06;

  bookPivot.add(cover, pages, spine, star, borderT, borderB);
  setShadow(bookPivot);
  mounts.accessoryRoot.add(bookPivot);

  return (now, _dt, speed) => {
    const sway = Math.sin(now * (speed > 0.15 ? 7.2 : 2.1)) * (speed > 0.15 ? 0.15 : 0.055);
    tasselPivot.rotation.z = sway;
    bookPivot.position.y = -0.118 + Math.sin(now * 2.2) * 0.008;
    bookPivot.rotation.z = 0.24 + Math.cos(now * 1.8) * 0.035;
  };
}

/**
 * 4. Gemini — 紫粉星猫毕方 (Matches Reference Bottom-Right)
 * Periwinkle-violet -> sakura-pink ombre plush, soft rounded cat ears with pink cushions,
 * gold-framed pastel iridescent 4-point star hairpin, 2 floating sparkle stars, and curled tail.
 */
function buildGeminiSkin(mounts: BifangSkinMounts): (now: number, dt: number, speed: number) => void {
  const earOuterMat = new THREE.MeshPhysicalMaterial({
    color: 0x7a85f2,
    roughness: 0.44,
    sheen: 0.58,
    sheenColor: new THREE.Color(0xdbe2ff),
  });
  const earInnerMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8b2d3,
    roughness: 0.48,
    sheen: 0.48,
    sheenColor: new THREE.Color(0xffe4f1),
  });
  const goldRimMat = new THREE.MeshStandardMaterial({
    color: 0xf0d285,
    metalness: 0.86,
    roughness: 0.18,
  });
  const iridescentStarMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.12,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    iridescence: 1.0,
    iridescenceIOR: 1.45,
    emissive: 0xcdb4ff,
    emissiveIntensity: 0.3,
  });
  const tailMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.46,
    sheen: 0.55,
    sheenColor: new THREE.Color(0xffd6ec),
  });

  // Soft rounded plush-style cat ears (beveled rounded profile, NOT sharp cones)
  const outerEarShape = new THREE.Shape();
  outerEarShape.moveTo(-0.088, 0);
  outerEarShape.quadraticCurveTo(-0.072, 0.135, -0.015, 0.168);
  outerEarShape.quadraticCurveTo(0, 0.178, 0.015, 0.168);
  outerEarShape.quadraticCurveTo(0.072, 0.135, 0.088, 0);
  outerEarShape.quadraticCurveTo(0, -0.015, -0.088, 0);
  const outerEarGeo = new THREE.ExtrudeGeometry(outerEarShape, {
    depth: 0.036,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.012,
    bevelSegments: 4,
    curveSegments: 14,
  });
  outerEarGeo.center();

  const innerEarShape = new THREE.Shape();
  innerEarShape.moveTo(-0.052, 0);
  innerEarShape.quadraticCurveTo(-0.042, 0.088, 0, 0.118);
  innerEarShape.quadraticCurveTo(0.042, 0.088, 0.052, 0);
  innerEarShape.closePath();
  const innerEarGeo = new THREE.ExtrudeGeometry(innerEarShape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 3,
    curveSegments: 12,
  });
  innerEarGeo.center();

  for (const sign of [-1, 1]) {
    const ear = new THREE.Group();
    const outer = new THREE.Mesh(outerEarGeo, earOuterMat);
    const inner = new THREE.Mesh(innerEarGeo, earInnerMat);
    inner.position.set(0, -0.008, 0.026);
    ear.add(outer, inner);
    ear.position.set(sign * 0.158, 0.228, 0.018);
    ear.rotation.set(0.08, -sign * 0.18, -sign * 0.3);
    setShadow(ear);
    mounts.accessoryRoot.add(ear);
  }

  // Hero gold-framed pastel iridescent 4-point star hairpin at front-right temple
  const starPin = new THREE.Group();
  starPin.position.set(0.174, 0.135, 0.246);
  starPin.rotation.set(-0.22, 0.52, -0.18);

  const rimGeo = new THREE.ExtrudeGeometry(createStarShape(4, 0.072, 0.026), {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  rimGeo.center();
  const rim = new THREE.Mesh(rimGeo, goldRimMat);

  const gemGeo = new THREE.ExtrudeGeometry(createStarShape(4, 0.06, 0.021), {
    depth: 0.016,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  gemGeo.center();
  applyPastelIridescentColors(gemGeo);
  const gem = new THREE.Mesh(gemGeo, iridescentStarMat);
  gem.position.z = 0.007;

  starPin.add(rim, gem);
  setShadow(starPin, false, false);
  mounts.accessoryRoot.add(starPin);

  // Two small floating iridescent sparkle stars beside right cheek
  function makeSparkle(r: number): THREE.Mesh {
    const geo = new THREE.ExtrudeGeometry(createStarShape(4, r, r * 0.34), {
      depth: r * 0.18,
      bevelEnabled: true,
      bevelThickness: r * 0.12,
      bevelSize: r * 0.05,
      bevelSegments: 1,
    });
    geo.center();
    applyPastelIridescentColors(geo);
    return new THREE.Mesh(geo, iridescentStarMat);
  }
  const sparkA = makeSparkle(0.046);
  sparkA.position.set(0.345, 0.138, 0.09);
  const sparkB = makeSparkle(0.03);
  sparkB.position.set(0.308, 0.042, 0.14);
  mounts.accessoryRoot.add(sparkA, sparkB);

  // Plump curled periwinkle-to-pink cat tail on right flank (visible from front-3/4!)
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0.182, -0.09, -0.135);
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.125, -0.02, 0.05),
    new THREE.Vector3(0.225, 0.025, 0.11),
    new THREE.Vector3(0.242, 0.118, 0.15),
    new THREE.Vector3(0.204, 0.158, 0.162),
  ]);
  const catTail = createGradientTube(tailCurve, {
    segments: 22,
    radialSegments: 14,
    radiusFn: t => 0.044 + Math.sin(t * Math.PI * 0.9) * 0.012,
    colorA: 0x8087f2,
    colorB: 0xee96d4,
    mat: tailMat,
  });
  const tipCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 14, 12),
    new THREE.MeshPhysicalMaterial({
      color: 0xee96d4,
      roughness: 0.46,
      sheen: 0.52,
      sheenColor: new THREE.Color(0xffd6ec),
    }),
  );
  tipCap.position.set(0.204, 0.158, 0.162);
  tailPivot.add(catTail, tipCap);
  setShadow(tailPivot);
  mounts.accessoryRoot.add(tailPivot);

  return (now, _dt, speed) => {
    const wag = Math.sin(now * (speed > 0.15 ? 7.2 : 2.3)) * (speed > 0.15 ? 0.22 : 0.1);
    tailPivot.rotation.z = wag;
    sparkA.position.y = 0.138 + Math.sin(now * 2.8) * 0.016;
    sparkA.scale.setScalar(0.92 + Math.sin(now * 3.4) * 0.12);
    sparkB.position.y = 0.042 + Math.cos(now * 3.2) * 0.013;
    sparkB.scale.setScalar(0.9 + Math.cos(now * 4.1) * 0.14);
  };
}

/**
 * 5. Generic — 探索薄荷毕方 (Clean & harmonious with the reference squad)
 */
function buildGenericSkin(mounts: BifangSkinMounts): (now: number, dt: number, speed: number) => void {
  const scarfMat = new THREE.MeshPhysicalMaterial({
    color: 0xe3963e,
    roughness: 0.78,
    sheen: 0.55,
    sheenColor: new THREE.Color(0xfef3c7),
  });
  const fringeMat = new THREE.MeshStandardMaterial({ color: 0xfbf2df, roughness: 0.8 });
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x3f8f4d, roughness: 0.55 });
  const leafMat = new THREE.MeshPhysicalMaterial({
    color: 0x5cc46b,
    roughness: 0.35,
    clearcoat: 0.22,
    sheen: 0.3,
  });

  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.268, 0.04, 12, 36), scarfMat);
  scarf.rotation.x = Math.PI / 2;
  scarf.scale.set(1.06, 1.08, 0.85);
  scarf.position.set(0, -0.165, 0);
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0.138, -0.168, 0.278);
  const scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.12, 0.026), scarfMat);
  scarfTail.position.set(0.012, -0.052, 0.012);
  scarfTail.rotation.set(-0.22, -0.25, 0.16);
  const fringe = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.022, 0.028), fringeMat);
  fringe.position.set(0.02, -0.116, 0.024);
  fringe.rotation.set(-0.22, -0.25, 0.16);
  tailPivot.add(scarfTail, fringe);
  setShadow(scarf);
  setShadow(tailPivot);
  mounts.accessoryRoot.add(scarf, tailPivot);

  const sproutPivot = new THREE.Group();
  sproutPivot.position.set(0.105, 0.248, 0.028);
  const sproutStem = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.012, 0.055, 0.008),
        new THREE.Vector3(0.022, 0.105, 0.004),
      ]),
      10,
      0.008,
      8,
      false,
    ),
    stemMat,
  );
  const leafGeo = new THREE.SphereGeometry(0.038, 12, 10);
  const leafL = new THREE.Mesh(leafGeo, leafMat);
  leafL.scale.set(1.25, 0.34, 0.72);
  leafL.position.set(-0.02, 0.118, 0.006);
  leafL.rotation.z = 0.45;
  const leafR = new THREE.Mesh(leafGeo, leafMat);
  leafR.scale.set(1.1, 0.32, 0.65);
  leafR.position.set(0.055, 0.108, 0.004);
  leafR.rotation.z = -0.35;
  sproutPivot.add(sproutStem, leafL, leafR);
  setShadow(sproutPivot);
  mounts.accessoryRoot.add(sproutPivot);

  return (now, _dt, speed) => {
    sproutPivot.rotation.z = Math.sin(now * (speed > 0.15 ? 7.5 : 2.3)) * (speed > 0.15 ? 0.18 : 0.07);
    tailPivot.rotation.x = Math.sin(now * 2.5) * 0.06;
  };
}

export function attachBifangSkin(character: WorldAgentCharacter, mounts: BifangSkinMounts): BifangSkinInstance {
  const spec = getBifangSkinSpec(character);
  let updateFn: (nowSec: number, dt: number, speed: number) => void;
  switch (character) {
    case "deepseek":
      updateFn = buildDeepSeekSkin(mounts);
      break;
    case "gpt":
      updateFn = buildGptSkin(mounts);
      break;
    case "claude":
      updateFn = buildClaudeSkin(mounts);
      break;
    case "gemini":
      updateFn = buildGeminiSkin(mounts);
      break;
    default:
      updateFn = buildGenericSkin(mounts);
      break;
  }
  return {
    spec,
    update: updateFn,
  };
}
