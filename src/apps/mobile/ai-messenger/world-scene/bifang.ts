import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { BifangFinish } from "../domain/appearance.ts";
import type { BifangMood } from "../domain/world.ts";

import { createPlush } from "./plush.ts";
import { expression, type Gesture } from "./motion.ts";

const MOOD_ORB_COLORS: Record<BifangMood, { base: string; emissive: string; emissiveIntensity: number }> = {
  idle: { base: "#F4F6F5", emissive: "#D8ECE9", emissiveIntensity: 0.22 },
  running: { base: "#4F8BFF", emissive: "#3B82F6", emissiveIntensity: 0.48 },
  awaiting: { base: "#F9B84A", emissive: "#F59E0B", emissiveIntensity: 0.52 },
  done: { base: "#22C58B", emissive: "#10B981", emissiveIntensity: 0.45 },
  sleeping: { base: "#B8B7B2", emissive: "#6E6D68", emissiveIntensity: 0.08 },
};

function createBeakMesh(mat: THREE.Material): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.025);
  shape.quadraticCurveTo(0.028, 0.012, 0.021, 0.019);
  shape.quadraticCurveTo(0, 0.024, -0.021, 0.019);
  shape.quadraticCurveTo(-0.028, 0.012, 0, -0.025);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.005,
    bevelSegments: 4,
    curveSegments: 10,
  });
  geo.center();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

let sharedBlushTex: THREE.CanvasTexture | null = null;

function getSoftBlushTexture(): THREE.CanvasTexture {
  if (sharedBlushTex) return sharedBlushTex;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0.0, "rgba(245, 134, 96, 0.92)");
  grad.addColorStop(0.45, "rgba(245, 134, 96, 0.56)");
  grad.addColorStop(0.78, "rgba(245, 134, 96, 0.16)");
  grad.addColorStop(1.0, "rgba(245, 134, 96, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  sharedBlushTex = tex;
  return tex;
}

export function createBifangRig(opts: { glowTex: THREE.CanvasTexture; initialColor: string; companion?: boolean }) {
  const visual = new THREE.Group();
  visual.rotation.order = "YXZ";

  const initialCol = new THREE.Color(opts.initialColor);

  // 1. Sculpted Smooth Body (Matches bifang-smooth-*.png)
  const smoothMat = new THREE.MeshPhysicalMaterial({
    color: initialCol.clone(),
    roughness: 0.24,
    metalness: 0.03,
    clearcoat: 0.56,
    clearcoatRoughness: 0.18,
    sheen: 0.2,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(0xffffff),
  });
  const smoothBody = new THREE.Mesh(new RoundedBoxGeometry(0.52, 0.49, 0.51, 12, 0.21), smoothMat);
  smoothBody.castShadow = true;
  smoothBody.receiveShadow = true;

  const plush = opts.companion
    ? createPlush(initialCol, {
        normalStrands: 5600,
        closeStrands: 14000,
        normalWidth: 0.0165,
        closeWidth: 0.0102,
      })
    : createPlush(initialCol);
  const plushGroup = plush.group;

  // 3. Sculpted Facial Features (Porcelain Eyes + Shadow Backing + Rounded Beak + Soft Blush)
  const faceGroup = new THREE.Group();

  const eyePorcelainMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.14,
    roughness: 0.14,
    metalness: 0.02,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
  });
  const eyeShadowMat = new THREE.MeshBasicMaterial({
    color: 0x0b2220,
    transparent: true,
    opacity: 0.12,
  });

  const eyeGeo = new THREE.CapsuleGeometry(0.032, 0.049, 10, 18);
  const eyeBackingGeo = new THREE.CapsuleGeometry(0.036, 0.052, 8, 14);

  const leftEyeGroup = new THREE.Group();
  const leftEyeMesh = new THREE.Mesh(eyeGeo, eyePorcelainMat);
  leftEyeMesh.scale.set(0.95, 1.0, 0.46);
  const leftEyeBacking = new THREE.Mesh(eyeBackingGeo, eyeShadowMat);
  leftEyeBacking.scale.set(1.0, 1.0, 0.35);
  leftEyeBacking.position.z = -0.006;
  leftEyeGroup.add(leftEyeBacking, leftEyeMesh);
  leftEyeGroup.position.set(-0.092, 0.03, 0.0);
  leftEyeGroup.rotation.z = 0.04;

  const rightEyeGroup = new THREE.Group();
  const rightEyeMesh = new THREE.Mesh(eyeGeo, eyePorcelainMat);
  rightEyeMesh.scale.set(0.95, 1.0, 0.46);
  const rightEyeBacking = new THREE.Mesh(eyeBackingGeo, eyeShadowMat);
  rightEyeBacking.scale.set(1.0, 1.0, 0.35);
  rightEyeBacking.position.z = -0.006;
  rightEyeGroup.add(rightEyeBacking, rightEyeMesh);
  rightEyeGroup.position.set(0.092, 0.03, 0.0);
  rightEyeGroup.rotation.z = -0.04;

  const beakMat = new THREE.MeshPhysicalMaterial({
    color: 0xfbfaf6,
    emissive: 0xfefdf9,
    emissiveIntensity: 0.08,
    roughness: 0.22,
    clearcoat: 0.6,
  });
  const beak = createBeakMesh(beakMat);
  beak.position.set(0, -0.012, 0.01);

  const blushTex = getSoftBlushTexture();
  const blushMat = new THREE.MeshBasicMaterial({
    map: blushTex,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const blushPlane = new THREE.PlaneGeometry(0.14, 0.081);
  const leftBlush = new THREE.Mesh(blushPlane, blushMat);
  leftBlush.position.set(-0.132, -0.052, 0.002);
  leftBlush.rotation.set(-0.08, -0.18, 0.24);

  const rightBlush = new THREE.Mesh(blushPlane, blushMat);
  rightBlush.position.set(0.132, -0.052, 0.002);
  rightBlush.rotation.set(-0.08, 0.18, -0.24);

  faceGroup.add(leftEyeGroup, rightEyeGroup, beak, leftBlush, rightBlush);
  faceGroup.position.set(0, 0.002, 0.258);

  // 4. Chrome Antenna + Signature Porcelain Mood Orb + Running Arc
  const antennaPivot = new THREE.Group();
  antennaPivot.position.set(0, 0.238, 0);

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe3e8ee,
    metalness: 0.88,
    roughness: 0.16,
  });
  const collarBase = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.084, 0.018, 28), chromeMat);
  collarBase.position.set(0, 0.006, 0);
  const collarRing = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.01, 10, 24), chromeMat);
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.set(0, 0.016, 0);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.017, 0.195, 18), chromeMat);
  stem.position.set(0, 0.112, 0);
  stem.castShadow = true;

  const orbGroup = new THREE.Group();
  orbGroup.scale.setScalar(0.84);
  orbGroup.position.set(0, 0.3, 0);

  const orbMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f6f5,
    emissive: 0xd8ece9,
    emissiveIntensity: 0.22,
    roughness: 0.16,
    metalness: 0.05,
    clearcoat: 0.82,
    clearcoatRoughness: 0.12,
  });
  const moodOrb = new THREE.Mesh(new THREE.SphereGeometry(0.124, 28, 22), orbMat);
  moodOrb.castShadow = true;

  // View-independent crisp white rim halo matching official mascot PNGs
  const orbHaloShell = new THREE.Mesh(
    new THREE.SphereGeometry(0.133, 28, 22),
    new THREE.MeshBasicMaterial({ color: 0xfafcfc, side: THREE.BackSide }),
  );

  const orbGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: opts.glowTex,
      color: 0x67f5f0,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  orbGlow.scale.set(0.56, 0.56, 1);

  // Running progress arc with rounded end-caps (matches bifang-*-running.png)
  const runningArcGroup = new THREE.Group();
  const arcMat = new THREE.MeshBasicMaterial({ color: 0x4f8bff });
  const arcRadius = 0.172;
  const arcTube = 0.011;
  const arcSpan = Math.PI * 0.62;
  const runningArc = new THREE.Mesh(new THREE.TorusGeometry(arcRadius, arcTube, 10, 28, arcSpan), arcMat);
  const capGeo = new THREE.SphereGeometry(arcTube, 10, 8);
  const capStart = new THREE.Mesh(capGeo, arcMat);
  capStart.position.set(arcRadius, 0, 0);
  const capEnd = new THREE.Mesh(capGeo, arcMat);
  capEnd.position.set(Math.cos(arcSpan) * arcRadius, Math.sin(arcSpan) * arcRadius, 0);
  runningArc.add(capStart, capEnd);
  runningArcGroup.add(runningArc);
  runningArcGroup.visible = false;

  // Awaiting approval halo ring
  const awaitingHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.175, 0.012, 8, 28),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.9 }),
  );
  awaitingHalo.rotation.x = Math.PI / 2;
  awaitingHalo.visible = false;

  const accessoryRoot = new THREE.Group();
  const orbRoot = new THREE.Group();
  const faceRoot = new THREE.Group();

  orbGroup.add(moodOrb, orbHaloShell, orbGlow, runningArcGroup, awaitingHalo, orbRoot);
  antennaPivot.add(collarBase, collarRing, stem, orbGroup);
  faceGroup.add(faceRoot);

  visual.add(smoothBody, plushGroup, faceGroup, antennaPivot, accessoryRoot);

  const hitMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.365, 16, 12),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  visual.add(hitMesh);

  let blinkTimer = 2.6;
  let antennaTiltX = 0;
  let antennaTiltZ = 0;
  let prevVelX = 0;
  let prevVelZ = 0;

  function applyAppearance(input: {
    colorHex: string;
    bottomColorHex?: string;
    finish: BifangFinish;
    mood: BifangMood;
    idleOrbOverride?: { base: string; emissive: string; emissiveIntensity?: number };
  }) {
    const col = new THREE.Color(input.colorHex);
    const bottomCol = input.bottomColorHex ? new THREE.Color(input.bottomColorHex) : undefined;
    smoothMat.color.copy(col);
    plush.setColor(col, bottomCol);
    const isPlush = input.finish === "plush";
    plushGroup.visible = isPlush;
    smoothBody.visible = !isPlush;
    collarBase.visible = !isPlush;
    collarRing.visible = !isPlush;
    faceGroup.position.z = isPlush ? 0.275 : 0.258;
    leftBlush.position.z = isPlush ? 0.005 : 0.002;
    rightBlush.position.z = isPlush ? 0.005 : 0.002;
    antennaPivot.position.y = isPlush ? 0.254 : 0.245;

    const baseSpec = MOOD_ORB_COLORS[input.mood] ?? MOOD_ORB_COLORS.idle;
    const orbSpec =
      input.mood === "idle" && input.idleOrbOverride
        ? {
            base: input.idleOrbOverride.base,
            emissive: input.idleOrbOverride.emissive,
            emissiveIntensity: input.idleOrbOverride.emissiveIntensity ?? baseSpec.emissiveIntensity,
          }
        : baseSpec;
    orbMat.color.set(orbSpec.base);
    orbMat.emissive.set(orbSpec.emissive);
    orbMat.emissiveIntensity = orbSpec.emissiveIntensity;
    (orbGlow.material as THREE.SpriteMaterial).color.set(orbSpec.emissive);
    (orbGlow.material as THREE.SpriteMaterial).opacity =
      input.mood === "sleeping" ? 0.08 : input.mood === "idle" ? 0.28 : 0.45;
    runningArcGroup.visible = input.mood === "running";
    awaitingHalo.visible = input.mood === "awaiting";
  }

  let springX = 0,
    springZ = 0;
  let blinkTime = 0;
  let doubleBlink = false;
  let pressure = 0;
  const arcRotation = new THREE.Quaternion();
  const eyeRest = eyeGeo.attributes.position.clone();
  const backingRest = eyeBackingGeo.attributes.position.clone();
  let lastCurve = 0;
  function curveEye(
    geo: THREE.BufferGeometry,
    rest: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
    curve: number,
  ) {
    // Bend both capsule lids at the corners as they close into smiles or sleepy arcs.
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = rest.getX(i) / 0.032;
      pos.setY(i, rest.getY(i) + curve * (0.048 - 0.109 * x * x));
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  }

  function updateAnimation(params: {
    dt: number;
    nowSec: number;
    camera: THREE.Camera;
    worldVelX: number;
    worldVelZ: number;
    gesture: Gesture;
    mood: BifangMood;
    sun: THREE.DirectionalLight;
    hemi: THREE.HemisphereLight;
    lampPos: THREE.Vector3;
    lampColor: THREE.Color;
    lampIntensity: number;
    rimColor: THREE.Color;
    touch: THREE.Vector3 | null;
    close: boolean;
    scale: number;
    speaking: boolean;
    drowsiness: number;
  }) {
    const { dt, nowSec: time, camera, worldVelX, worldVelZ, gesture, mood, sun, hemi, touch } = params;
    const asleep = params.drowsiness;
    pressure = THREE.MathUtils.damp(pressure, touch ? 1 : 0, touch ? 17 : 10, dt);
    const breath = Math.sin(time * 2.48) * (0.023 + 0.017 * asleep);
    const stretch = gesture.stretch + breath - pressure * 0.115 - 0.065 * asleep;
    const size = params.scale;
    visual.scale.set(size * (1 - stretch * 0.48), size * (1 + stretch), size * (1 - stretch * 0.48));

    // A damped spring lets the tip lag the head, overshoot, then settle.
    const ax = (worldVelX - prevVelX) / Math.max(0.008, dt);
    const az = (worldVelZ - prevVelZ) / Math.max(0.008, dt);
    prevVelX = worldVelX;
    prevVelZ = worldVelZ;
    const lean = THREE.MathUtils.clamp(-worldVelX * 0.11 - ax * 0.008, -0.27, 0.27);
    const pitch = THREE.MathUtils.clamp(worldVelZ * 0.11 + az * 0.008, -0.27, 0.27);
    const targetZ = lean + gesture.flick - gesture.tilt + Math.sin(time * 2.4) * 0.042 - pressure * 0.24;
    const targetX = pitch + Math.cos(time * 2.1) * 0.044 + gesture.squash * 0.24 + 0.29 * asleep;
    for (let remaining = dt; remaining > 0; remaining -= 1 / 120) {
      const h = Math.min(remaining, 1 / 120);
      springZ += ((targetZ - antennaTiltZ) * 215 - 12 * springZ) * h;
      springX += ((targetX - antennaTiltX) * 215 - 12 * springX) * h;
      antennaTiltZ += springZ * h;
      antennaTiltX += springX * h;
    }
    antennaPivot.rotation.set(antennaTiltX, 0, antennaTiltZ);
    orbGlow.scale.setScalar(0.54 + 0.045 * Math.sin(time * 3) + gesture.joy * 0.25);

    if (plushGroup.visible) {
      plush.update({
        dt,
        now: time,
        sun,
        hemi,
        lampPos: params.lampPos,
        lampColor: params.lampColor,
        lampIntensity: params.lampIntensity,
        rimColor: params.rimColor,
        close: params.close,
        drowsiness: asleep,
        touch,
        scale: size,
        worldVelX,
        worldVelZ,
      });
    }
    if (runningArcGroup.visible) {
      orbGroup.getWorldQuaternion(arcRotation);
      runningArcGroup.quaternion.copy(arcRotation.invert()).multiply(camera.quaternion);
      runningArc.rotation.z = -time * 3.4;
    }
    if (awaitingHalo.visible) awaitingHalo.scale.setScalar(1 + Math.sin(time * 5.2) * 0.09);

    blinkTimer -= dt;
    if (blinkTimer <= 0) {
      blinkTime = 0.19;
      blinkTimer = doubleBlink ? 0.29 : 2.6 + Math.random() * 2.7;
      doubleBlink = !doubleBlink && Math.random() < 0.28;
    }
    const blink = Math.sin((Math.PI * blinkTime) / 0.19) ** 2;
    blinkTime = Math.max(0, blinkTime - dt);
    const face = expression(mood, gesture.joy, blink, pressure, time, asleep);
    if (Math.abs(lastCurve - face.curve) > 0.002) {
      curveEye(eyeGeo, eyeRest, face.curve);
      curveEye(eyeBackingGeo, backingRest, face.curve);
      lastCurve = face.curve;
    }
    leftEyeGroup.scale.set(face.width, face.openness, 1);
    rightEyeGroup.scale.set(face.width, face.openness * (1 + face.raised), 1);
    rightEyeGroup.position.y = 0.03 + face.raised * 0.052;
    leftEyeGroup.rotation.z = 0.04 - face.raised;
    rightEyeGroup.rotation.z = -0.04 + face.raised;
    const chirp = params.speaking ? Math.max(0, Math.sin(time * 19)) : 0;
    beak.scale.set(1 + face.happy * 0.12, 0.92 + chirp * 0.43 + face.raised, 1);
    beak.rotation.x = chirp * 0.32;
    beak.position.y = -0.013 + face.happy * 0.012 - chirp * 0.007;
    blushMat.opacity = 0.87 + face.happy * 0.13;
    leftBlush.scale.setScalar(1 + face.happy * 0.28);
    rightBlush.scale.copy(leftBlush.scale);
  }

  return {
    visual,
    hitMesh,
    moodOrb,
    accessoryRoot,
    orbRoot,
    faceRoot,
    antennaPivot,
    applyAppearance,
    updateAnimation,
  };
}
