import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export const span = 5.5;

// A single open sea plane surrounds the unified island. Two corner dock
// lanterns softly frame the front edges while keeping sightlines clear.
export function passage() {
  const root = new T.Group();
  root.name = "shared-world-passage";

  const geometry = new T.PlaneGeometry(34, 34, 96, 96);
  const points = geometry.getAttribute("position");
  const colors = [];
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), y = points.getY(i);
    const depth = Math.cos(y * 1.4 + Math.sin(x * 0.9)) * 0.04;
    const edge = Math.max(Math.abs(x) / 17, Math.abs(y) / 17);
    colors.push(0.45 + depth, 0.81 + depth, 0.78 + depth, 1 - T.MathUtils.smoothstep(edge, 0.48, 1));
  }
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 4));
  const surface = new T.Mesh(geometry, new T.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.72, depthWrite: false,
  }));
  surface.userData.mode = 30;
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = -0.20;
  root.add(surface);

  const postMat = new T.MeshStandardMaterial({ color: 0x6b513c, roughness: 0.88 });
  const capMat = new T.MeshStandardMaterial({ color: 0x4d3728, roughness: 0.84 });
  const glowMat = new T.MeshStandardMaterial({
    color: 0xffe4b3,
    emissive: 0xffb45e,
    emissiveIntensity: 0.31,
    roughness: 0.3,
  });
  for (const side of [-1, 1] as const) {
    const x = side * 3.56;
    const z = 2.15;
    const pad = new T.Mesh(new T.CylinderGeometry(0.20, 0.24, 0.14, 10), capMat);
    pad.position.set(x, -0.14, z);
    pad.receiveShadow = true;
    const post = new T.Mesh(new T.CylinderGeometry(0.055, 0.072, 0.56, 8), postMat);
    post.position.set(x, 0.16, z);
    post.castShadow = true;
    const collar = new T.Mesh(new RoundedBoxGeometry(0.18, 0.04, 0.18, 2, 0.01), capMat);
    collar.position.set(x, 0.45, z);
    const lamp = new T.Mesh(new T.SphereGeometry(0.095, 12, 8), glowMat);
    lamp.position.set(x, 0.55, z);
    lamp.userData.mode = 3;
    const roof = new T.Mesh(new T.ConeGeometry(0.15, 0.09, 6), capMat);
    roof.position.set(x, 0.66, z);
    root.add(pad, post, collar, lamp, roof);
  }

  // Weathered timber pier pilings anchoring the front corners into the water.
  const pilingMat = new T.MeshStandardMaterial({ color: 0x624934, roughness: 0.90 });
  for (const [px, pz, h] of [
    [-3.40, 3.22, 0.36],
    [3.40, 3.22, 0.36],
    [-3.40, 1.35, 0.32],
    [3.40, 1.35, 0.32],
  ] as const) {
    const piling = new T.Mesh(new T.CylinderGeometry(0.072, 0.088, h, 8), pilingMat);
    piling.position.set(px, -0.10, pz);
    piling.castShadow = true;
    piling.receiveShadow = true;
    const cap = new T.Mesh(new T.CylinderGeometry(0.082, 0.082, 0.035, 8), capMat);
    cap.position.set(px, -0.10 + h * 0.5, pz);
    root.add(piling, cap);
  }

  // Floating storybook lily pads & tiny lotus blossoms around the island shore.
  const padMatA = new T.MeshStandardMaterial({ color: 0x5c9b66, roughness: 0.78, side: T.DoubleSide });
  const padMatB = new T.MeshStandardMaterial({ color: 0x73b078, roughness: 0.78, side: T.DoubleSide });
  const lotusCenterMat = new T.MeshStandardMaterial({ color: 0xf7cf65, roughness: 0.6 });
  const makeLilyPad = (radius: number, rotY: number, mat: T.Material) => {
    const shape = new T.Shape();
    shape.moveTo(0, 0);
    shape.absarc(0, 0, radius, 0.24, Math.PI * 2 - 0.24, false);
    shape.lineTo(0, 0);
    const geo = new T.ShapeGeometry(shape, 12);
    const mesh = new T.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = rotY;
    mesh.receiveShadow = false;
    return mesh;
  };
  const addLotus = (x: number, z: number, color: number) => {
    const petalMat = new T.MeshStandardMaterial({ color, roughness: 0.58 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const petal = new T.Mesh(new T.SphereGeometry(0.042, 6, 5), petalMat);
      petal.scale.set(1.35, 0.42, 0.62);
      petal.position.set(x + Math.cos(a) * 0.045, -0.155, z + Math.sin(a) * 0.045);
      petal.rotation.y = -a;
      petal.rotation.z = 0.26;
      root.add(petal);
    }
    const core = new T.Mesh(new T.SphereGeometry(0.025, 6, 5), lotusCenterMat);
    core.scale.set(1, 0.55, 1);
    core.position.set(x, -0.15, z);
    root.add(core);
  };

  const lilyClusters: ReadonlyArray<readonly [number, number, number, number, boolean]> = [
    [-3.82, 3.02, 0.22, 0.4, true],
    [-4.14, 2.74, 0.16, 2.1, false],
    [-3.56, 3.36, 0.14, -1.2, false],
    [1.85, 3.82, 0.24, 1.3, true],
    [2.22, 3.96, 0.15, -0.6, false],
    [1.52, 4.02, 0.13, 2.7, false],
    [4.02, 0.92, 0.21, -2.0, false],
    [4.28, 1.24, 0.15, 0.9, false],
    [3.86, 0.60, 0.12, 1.8, false],
  ];
  lilyClusters.forEach(([lx, lz, r, rot, alt], i) => {
    const pad = makeLilyPad(r, rot, alt ? padMatB : padMatA);
    pad.position.set(lx, -0.175, lz);
    root.add(pad);
    if (i === 0) addLotus(lx + 0.02, lz - 0.01, 0xffd6e4);
    if (i === 3) addLotus(lx - 0.02, lz + 0.01, 0xfff3d4);
  });

  return root;
}
