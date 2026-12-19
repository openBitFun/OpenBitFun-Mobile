import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export const span = 5.5;

// One shared shoreline carries all three rooms. The rooms still keep their
// authored cutaway walls, while this low deck, the two footbridges and the
// lantern markers make the gaps read as one lived-in place.
export function passage() {
  const root = new T.Group();
  root.name = "shared-world-passage";
  root.userData.mode = 30;

  const geometry = new T.PlaneGeometry(34, 13, 96, 36);
  const points = geometry.getAttribute("position");
  const colors = [];
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), y = points.getY(i);
    const depth = Math.cos(y * 2 + Math.sin(x)) * 0.04;
    const edge = Math.max(Math.abs(x) / 17, Math.abs(y) / 6.5);
    colors.push(0.45 + depth, 0.81 + depth, 0.78 + depth, 1 - T.MathUtils.smoothstep(edge, 0.55, 1));
  }
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 4));
  const surface = new T.Mesh(geometry, new T.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.7, depthWrite: false,
  }));
  surface.userData.mode = 30;
  surface.rotation.order = "YXZ";
  surface.rotation.y = Math.PI / 4;
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = -0.18;
  root.add(surface);

  const deckMat = new T.MeshStandardMaterial({ color: 0x496d70, roughness: 0.94, metalness: 0.02 });
  const deck = new T.Mesh(new RoundedBoxGeometry(18.4, 0.14, 7.15, 8, 0.18), deckMat);
  deck.name = "shared-low-shore-deck";
  deck.rotation.y = -Math.PI / 4;
  deck.position.set(0, -0.15, 0);
  deck.receiveShadow = true;
  root.add(deck);

  // A pair of short timber bridges. They intentionally stop at the room
  // skirts, leaving the transition readable while keeping the camera clear.
  const bridgeMat = new T.MeshStandardMaterial({ color: 0x80644b, roughness: 0.84 });
  const guideMat = new T.MeshStandardMaterial({ color: 0xb99b67, roughness: 0.7, emissive: 0x2a2014, emissiveIntensity: 0.18 });
  const diagonal = -Math.PI / 4;
  const directions = [-1, 1];
  for (const side of directions) {
    const bridge = new T.Group();
    bridge.name = side < 0 ? "bridge-to-studio" : "bridge-to-garden";
    bridge.rotation.y = diagonal;
    bridge.position.set(side * 3.55 / Math.SQRT2, -0.03, -side * 3.55 / Math.SQRT2);
    for (let i = -2; i <= 2; i++) {
      const plank = new T.Mesh(new RoundedBoxGeometry(0.78, 0.08, 0.58, 3, 0.035), bridgeMat);
      plank.position.set(i * 0.78, 0.02 + Math.abs(i) * 0.008, 0);
      plank.rotation.y = (i % 2) * 0.035;
      plank.castShadow = true;
      plank.receiveShadow = true;
      bridge.add(plank);
    }
    const railA = new T.Mesh(new RoundedBoxGeometry(4.25, 0.055, 0.055, 2, 0.018), guideMat);
    const railB = railA.clone();
    railA.position.set(0, 0.28, -0.33);
    railB.position.set(0, 0.28, 0.33);
    bridge.add(railA, railB);
    root.add(bridge);
  }

  // Small warm markers at the two thresholds make the route legible at night
  // without adding another navigation surface.
  const postMat = new T.MeshStandardMaterial({ color: 0x5c4635, roughness: 0.88 });
  const glowMat = new T.MeshStandardMaterial({ color: 0xffdda1, emissive: 0xffb45e, emissiveIntensity: 0.55, roughness: 0.3 });
  for (const side of directions) {
    const x = side * 4.95 / Math.SQRT2;
    const z = -side * 4.95 / Math.SQRT2;
    const post = new T.Mesh(new T.CylinderGeometry(0.045, 0.06, 0.48, 8), postMat);
    post.position.set(x + 0.42, 0.16, z - 0.42);
    post.castShadow = true;
    const lamp = new T.Mesh(new T.SphereGeometry(0.085, 12, 8), glowMat);
    lamp.position.set(post.position.x, 0.45, post.position.z);
    root.add(post, lamp);
  }

  return root;
}
