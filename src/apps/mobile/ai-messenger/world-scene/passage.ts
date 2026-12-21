import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export const span = 5.5;

// A single open sea plane surrounds the unified island. Two corner dock
// lanterns softly frame the front edges while keeping sightlines clear.
export function passage() {
  const root = new T.Group();
  root.name = "shared-world-passage";
  root.userData.mode = 30;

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

  const postMat = new T.MeshStandardMaterial({ color: 0x5c4635, roughness: 0.88 });
  const capMat = new T.MeshStandardMaterial({ color: 0x453224, roughness: 0.84 });
  const glowMat = new T.MeshStandardMaterial({
    color: 0xffdda1,
    emissive: 0xffb45e,
    emissiveIntensity: 0.6,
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
    const roof = new T.Mesh(new T.ConeGeometry(0.15, 0.09, 6), capMat);
    roof.position.set(x, 0.66, z);
    root.add(pad, post, collar, lamp, roof);
  }

  return root;
}
