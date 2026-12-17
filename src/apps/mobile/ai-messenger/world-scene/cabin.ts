import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { TimeOfDay } from "../domain/world.ts";

type XYZ = [number, number, number];

// Stitch the static miniature props into one vertex-coloured mesh. Interactive
// items and fabrics that change with the selected theme stay independent.
export function furnishCabin(root: THREE.Group, glow: THREE.Texture, curtain: THREE.Material) {
  const pieces: THREE.BufferGeometry[] = [];
  const cream = 0xfff0d6,
    amber = 0xe29b45,
    walnut = 0x744329,
    moss = 0x608352,
    jade = 0x398781;
  function piece(geometry: THREE.BufferGeometry, color: number, at: XYZ, scale: XYZ, rotation: XYZ) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const c = new THREE.Color(color);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.scale(...scale);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
    pieces.push(g.translate(...at));
  }
  function box(at: XYZ, size: XYZ, color: number, rotation: XYZ = [0, 0, 0]) {
    piece(new THREE.BoxGeometry(...size), color, at, [1, 1, 1], rotation);
  }
  function oval(at: XYZ, size: XYZ, color: number, rotation: XYZ = [0, 0, 0]) {
    piece(new THREE.SphereGeometry(1, 12, 8), color, at, size, rotation);
  }
  function pot(at: XYZ, radius: number, h: number, color: number) {
    piece(new THREE.CylinderGeometry(radius, radius * 0.8, h, 16), color, at, [1, 1, 1], [0, 0, 0]);
  }
  function curve(points: XYZ[], radius: number, color: number) {
    const path = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    piece(new THREE.TubeGeometry(path, 16, radius, 6, false), color, [0, 0, 0], [1, 1, 1], [0, 0, 0]);
  }

  // Short loop pile echoes the coat, with fixed geometry for the tiny props.
  function felt(at: XYZ, size: XYZ, color: number, count: number) {
    oval(at, size, color);
    const fibers = new THREE.BufferGeometry();
    const vertices = new Float32Array(count * 9);
    const normals = new Float32Array(count * 9);
    const n = new THREE.Vector3(),
      p = new THREE.Vector3(),
      side = new THREE.Vector3();
    const radius = new THREE.Vector3(...size);
    for (let i = 0; i < count; i++) {
      const y = (i / count) * 1.7 - 0.7,
        a = i * 2.39996;
      const r = Math.sqrt(1 - y * y);
      n.set(r * Math.cos(a), y, r * Math.sin(a));
      p.copy(n).multiply(radius);
      n.divide(radius).normalize();
      side.set(Math.cos(i), 0, Math.sin(i)).multiplyScalar(0.013);
      p.clone()
        .sub(side)
        .toArray(vertices, 9 * i);
      p.clone()
        .add(side)
        .toArray(vertices, 9 * i + 3);
      p.addScaledVector(n, 0.015 + 0.008 * Math.cos(i * 0.4)).toArray(vertices, 9 * i + 6);
      for (let j = 0; j < 3; j++) {
        const fuzz = 0.22 * Math.sin(i + j);
        normals.set([n.x + fuzz, n.y - fuzz, n.z], 9 * i + 3 * j);
      }
    }
    fibers.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
    fibers.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    fibers.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(count * 6), 2));
    piece(fibers, color, at, [1, 1, 1], [0, 0, 0]);
  }

  // The wardrobe glass is angled across the room. Small feet anchor the frame.
  for (const side of [-1, 1]) {
    box([-1.27 + side * 0.14, 0.052, 1.85 - side * 0.226], [0.22, 0.103, 0.07], walnut, [0, -0.55, 0]);
  }

  // A sewing basket, balls of mohair and a loose end trailing onto the boards.
  const bx = -1.66,
    bz = 0.53;
  pot([bx, 0.146, bz], 0.306, 0.28, 0xab6336);
  for (let j = 0; j < 5; j++) {
    piece(
      new THREE.TorusGeometry(0.251 + j * 0.014, 0.018, 6, 32),
      j % 2 ? 0xdd9954 : 0xeab36f,
      [bx, 0.04 + j * 0.062, bz],
      [1, 1, 1],
      [Math.PI / 2, 0, 0],
    );
  }
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094;
    const center: XYZ = [bx + Math.cos(a) * 0.135, 0.334 + i * 0.021, bz + Math.sin(a) * 0.135];
    felt(center, [0.133, 0.133, 0.133], [0x459b91, 0xe7865c, cream][i], 840);
    for (let j = 0; j < 4; j++) {
      piece(
        new THREE.TorusGeometry(0.133, 0.008, 5, 18),
        [0x73bfb1, 0xf99d6c, 0xf5d5b2][i],
        center,
        [1, 1, 1],
        [i * 1.15 + 0.22 * j, 0.31 + i, 0.15],
      );
    }
  }
  curve(
    [
      [bx + 0.19, 0.39, bz],
      [bx + 0.33, 0.31, bz],
      [bx + 0.4, 0.035, bz + 0.04],
      [bx + 0.59, 0.025, bz + 0.21],
      [bx + 0.56, 0.022, bz + 0.42],
      [bx + 0.71, 0.022, bz + 0.49],
    ],
    0.014,
    0x48988e,
  );
  for (const dx of [-0.13, 0.02]) {
    curve(
      [
        [bx + 0.04, 0.24, bz - 0.1],
        [bx + dx, 0.67, bz - 0.14],
      ],
      0.013,
      walnut,
    );
    oval([bx + dx, 0.67, bz - 0.14], [0.028, 0.028, 0.028], amber);
  }

  // Ceramic tea service, fruit and a little open book.
  const x = 0.32,
    z = 0.53;
  oval([x, 0.45, z], [0.108, 0.091, 0.108], cream);
  pot([x, 0.53, z], 0.071, 0.018, jade);
  oval([x, 0.55, z], [0.024, 0.022, 0.024], amber);
  curve(
    [
      [x - 0.07, 0.49, z],
      [x - 0.16, 0.5, z],
      [x - 0.16, 0.43, z],
      [x - 0.08, 0.42, z],
    ],
    0.014,
    jade,
  );
  curve(
    [
      [x + 0.07, 0.44, z],
      [x + 0.13, 0.48, z],
      [x + 0.16, 0.52, z],
    ],
    0.023,
    cream,
  );
  pot([0.62, 0.37, 0.46], 0.09, 0.016, cream);
  pot([0.62, 0.416, 0.46], 0.052, 0.08, jade);
  pot([0.62, 0.458, 0.46], 0.042, 0.005, walnut);
  for (const sign of [-1, 1]) {
    box([0.5 + sign * 0.067, 0.38, 0.74], [0.14, 0.026, 0.17], 0xa75334, [0, 0, sign * 0.13]);
    box([0.5 + sign * 0.063, 0.399, 0.74], [0.123, 0.018, 0.157], cream, [0, 0, sign * 0.13]);
    for (let i = 0; i < 3; i++)
      box([0.5 + sign * 0.064, 0.41, 0.7 + i * 0.03], [0.073, 0.003, 0.009], 0xbf9170, [0, 0, sign * 0.13]);
  }
  oval([0.43, 0.413, 0.3], [0.054, 0.054, 0.054], 0xe88828);
  oval([0.45, 0.47, 0.3], [0.035, 0.012, 0.014], moss, [0, 0, 0.4]);

  // Timber beading, sill, drawer pulls and a little bedside reading lamp.
  for (let i = 0; i < 15; i++) {
    const u = -2.13 + i * 0.31;
    box([-2.284, 0.355, u], [0.016, 0.67, 0.026], 0xb79670);
    box([u, 0.355, -2.284], [0.026, 0.67, 0.016], 0xb79670);
  }
  box([1.05, 0.77, -2.22], [2.06, 0.078, 0.23], walnut);
  box([1.05, 1.56, -2.26], [1.77, 0.038, 0.06], walnut);
  for (const y of [0.14, 0.352]) {
    box([-0.35, y, -1.75], [0.384, 0.167, 0.035], 0xac6a40);
    oval([-0.35, y, -1.72], [0.03, 0.026, 0.023], amber);
  }
  box([-0.35, 0.49, -1.98], [0.49, 0.038, 0.49], walnut);
  pot([-0.35, 0.586, -2.02], 0.021, 0.17, amber);
  const shade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.113, 0.186, 0.19, 24),
    new THREE.MeshStandardMaterial({ color: cream, emissive: 0xffb858 }),
  );
  shade.position.set(-0.35, 0.756, -2.02);
  root.add(shade);

  // A low bookshelf on the back wall with a trailing pothos.
  box([-1.34, 1.41, -2.19], [1.59, 0.07, 0.29], walnut);
  for (const px of [-1.94, -0.77]) box([px, 1.3, -2.235], [0.052, 0.22, 0.13], walnut);
  [jade, cream, amber, 0x9c5142, 0x724752].forEach((color, i) => {
    const h = 0.26 + 0.08 * Math.cos(i * 3);
    const px = -1.96 + i * 0.092;
    box([px, 1.445 + h / 2, -2.19], [0.08, h, 0.18], color);
    box([px, 1.49, -2.096], [0.079, 0.022, 0.009], cream);
  });
  box([-1.255, 1.65, -2.19], [0.36, 0.424, 0.047], 0x754328);
  box([-1.255, 1.65, -2.16], [0.308, 0.38, 0.017], cream);
  oval([-1.255, 1.7, -2.144], [0.083, 0.083, 0.012], 0xea8953);
  oval([-1.255, 1.565, -2.14], [0.136, 0.037, 0.012], moss);
  pot([-0.8, 1.536, -2.16], 0.146, 0.18, 0xbd653f);
  pot([-0.8, 1.618, -2.16], 0.162, 0.046, 0xd57e4f);
  for (let i = 0; i < 8; i++) {
    const a = i * 2.4;
    oval(
      [-0.8 + Math.sin(a) * 0.127, 1.735 + 0.04 * Math.cos(a), -2.14 + 0.09 * Math.cos(a)],
      [0.073, 0.163, 0.041],
      i % 2 ? moss : 0x96ae69,
      [0.23, a, 0.86],
    );
  }
  for (let i = 0; i < 7; i++) {
    oval(
      [-0.7 + 0.052 * Math.sin(i * 3.8), 1.6 - i * 0.068, -1.994],
      [0.058, 0.068, 0.032],
      i % 2 ? moss : 0x96ae69,
      [0, 0, Math.cos(i) * 0.7],
    );
  }

  // Soft gathered linen, pinched by the two tiebacks.
  for (const sign of [-1, 1]) {
    const fabric = new THREE.PlaneGeometry(1, 1, 42, 24);
    const p = fabric.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i),
        v = p.getY(i) + 0.5;
      const band = Math.exp(-((v - 0.33) ** 2) * 38);
      const wave = Math.sin(23 * u + v * 1.26);
      p.setXYZ(
        i,
        1.05 + sign * (0.87 + 0.1 * band + u * (0.46 - 0.31 * band)),
        0.45 + v * 1.7 + (1 - v) * 0.028 * wave,
        -2.054 + 0.066 * wave * (1 - 0.64 * band) - 0.06 * v,
      );
    }
    fabric.computeVertexNormals();
    const panel = new THREE.Mesh(fabric, curtain);
    panel.castShadow = true;
    root.add(panel);
    oval([1.05 + sign * 0.97, 1.01, -2.053], [0.107, 0.041, 0.076], amber);
  }

  // A scalloped strand of warm lights over the memo wall.
  const wire = (u: number): XYZ => [-2.18, 2.28 - 0.255 * Math.abs(Math.sin(2 * Math.PI * u)), 2.27 - 4.48 * u];
  curve(
    Array.from({ length: 25 }, (_, i) => wire(i / 24)),
    0.009,
    walnut,
  );
  const bulb = new THREE.SphereGeometry(0.043, 10, 8);
  const bulbs = new THREE.InstancedMesh(bulb, new THREE.MeshBasicMaterial({ color: 0xffefac }), 14);
  const halo = new THREE.SpriteMaterial({
    color: 0xffbf64,
    map: glow,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let i = 0; i < 14; i++) {
    const [bx, by, bz] = wire((i + 0.5) / 14);
    bulbs.setMatrixAt(i, new THREE.Matrix4().makeTranslation(bx, by - 0.046, bz));
    const light = new THREE.Sprite(halo);
    light.position.set(bx + 0.034, by - 0.046, bz);
    light.scale.setScalar(0.32);
    root.add(light);
  }
  root.add(bulbs);
  const lampGlow = new THREE.Sprite(halo.clone());
  lampGlow.position.set(-0.25, 0.76, -1.89);
  lampGlow.scale.setScalar(0.91);
  root.add(lampGlow);

  // A woven floor cushion with a seam, button and braided rug fringe.
  pot([1.26, 0.12, 1.39], 0.328, 0.066, 0xa15333);
  felt([1.26, 0.147, 1.39], [0.338, 0.125, 0.338], 0xe49a59, 4300);
  oval([1.26, 0.281, 1.39], [0.046, 0.016, 0.046], 0xbb603d);
  for (let i = 0; i < 25; i++) {
    for (const sign of [-1, 1]) {
      box([-0.74 + i * 0.09, 0.014, 0.55 + sign * 1.004], [0.04, 0.014, 0.092], cream, [0, Math.sin(i) * 0.08, 0]);
    }
  }
  const mesh = new THREE.Mesh(
    mergeGeometries(pieces),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.79 }),
  );
  mesh.receiveShadow = mesh.castShadow = true;
  root.add(mesh);
  return (time: TimeOfDay) => {
    const dark = time === "evening" || time === "night";
    halo.opacity = dark ? 0.95 : 0.34;
    lampGlow.material.opacity = dark ? 0.81 : 0.2;
    shade.material.emissiveIntensity = dark ? 1.86 : 0.31;
  };
}

// Mountains, a low sun and spruce silhouettes beyond the glazing.
export function drawWindow(time: TimeOfDay, top: number, bottom: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 448;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const sky = ctx.createLinearGradient(0, 0, 0, 340);
  sky.addColorStop(0, "#" + top.toString(16).padStart(6, "0"));
  sky.addColorStop(1, "#" + bottom.toString(16).padStart(6, "0"));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 640, 448);
  const night = time === "night",
    dusk = time === "evening";
  ctx.fillStyle = night ? "#fff7d6" : "#fff4bc";
  ctx.beginPath();
  ctx.arc(204, dusk ? 218 : 99, 42, 0, Math.PI * 2);
  ctx.fill();
  if (night) {
    for (let i = 0; i < 58; i++) ctx.fillRect((i * 139) % 640, (i * i * 61) % 232, 3, 3);
  } else {
    for (const [x, y] of [
      [148, 138],
      [432, 77],
      [555, 174],
    ]) {
      ctx.fillStyle = "#fff9e696";
      for (let j = 0; j < 4; j++) {
        ctx.beginPath();
        ctx.ellipse(x + 32 * j, y, 53, 10 + 13 * Math.sin(j), 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const hills = night
    ? ["#405377", "#2b395d", "#172844"]
    : dusk
      ? ["#cd8a87", "#895978", "#554667"]
      : ["#9abac3", "#6d9c99", "#477776"];
  hills.forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 448);
    for (let x = 0; x <= 640; x += 8) {
      const y = 243 + 65 * i + Math.sin(x * 0.014 + i * 2.3) * 42 + Math.cos(x * 0.021) * 21;
      ctx.lineTo(x, y);
      if (i === 2 && x % 24 === 0) {
        const h = 23 + 48 * Math.abs(Math.sin(x * 29.27));
        for (const v of [0.45, 0.72, 1]) {
          ctx.lineTo(x + 5 * v, y - h * v);
          ctx.lineTo(x + 5 * v + 4, y - h * v + 3);
        }
        ctx.lineTo(x + 14, y - h * 0.53);
        ctx.lineTo(x + 11, y - h * 0.56);
        ctx.lineTo(x + 20, y);
      }
    }
    ctx.lineTo(640, 448);
    ctx.fill();
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Plump centre, stitched channels and small folds along the duvet edge.
export function quiltGeometry() {
  const geo = new THREE.BoxGeometry(1.26, 0.2, 1.2, 44, 6, 32);
  const edge = new THREE.Vector3(0.55, 0.02, 0.52);
  const center = new THREE.Vector3(),
    pt = new THREE.Vector3();
  const colors = new Float32Array(geo.attributes.position.count * 3);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    pt.fromBufferAttribute(p, i);
    center.set(
      THREE.MathUtils.clamp(pt.x, -edge.x, edge.x),
      THREE.MathUtils.clamp(pt.y, -edge.y, edge.y),
      THREE.MathUtils.clamp(pt.z, -edge.z, edge.z),
    );
    const { x, y, z } = pt.sub(center).setLength(0.08).add(center);
    const top = THREE.MathUtils.smoothstep(y, -0.01, 0.1);
    const channel = Math.cos(x * 19) ** 8;
    const fold = Math.sin(x * 30 + 3 * z) * Math.cos(z * 14);
    const rise = 0.105 * (1 - (x / 0.64) ** 2) * (1 - (z / 0.61) ** 2);
    const shade = 0.84 + 0.16 * top - 0.3 * channel;
    colors.fill(shade, 3 * i, 3 * i + 3);
    p.setXYZ(i, x, y + top * (rise - 0.023 * channel + 0.012 * fold), z);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function ginghamTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff8eb";
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = "rgba(164, 71, 32, 0.31)";
  for (let i = 0; i < 256; i += 64) {
    ctx.fillRect(i, 0, 32, 256);
    ctx.fillRect(0, i, 256, 32);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function mirrorTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 180;
  canvas.height = 420;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const gradient = ctx.createLinearGradient(0, 0, 60, 420);
  gradient.addColorStop(0, "#9cbec8");
  gradient.addColorStop(0.62, "#dbe4de");
  gradient.addColorStop(1, "#f1cfaf");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 180, 420);
  ctx.rotate(-0.72);
  ctx.fillStyle = "#ffffff78";
  ctx.fillRect(-240, 130, 450, 52);
  ctx.fillRect(-240, 198, 450, 13);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
