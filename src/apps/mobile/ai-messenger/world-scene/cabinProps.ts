import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Routine, poseAt } from "./cabinLife.ts";

// Each root is a separate rigid joint. Keep the mode IDs in sync with
// native/src/cabin.wgsl. All geometry is exported in joint-local coordinates.
export function createCabinProps(scene: THREE.Scene) {
  const roots = [11, 12, 13, 14, 15].map(mode => {
    const joint = new THREE.Group();
    joint.userData.mode = mode;
    scene.add(joint);
    return joint;
  });
  const [book, leaf, letter, volume, note] = roots;
  const cream = 0xffefd0, brass = 0xfcb84e, pine = 0x106c71;
  function box(parent: THREE.Group, color: number, x: number, y: number, z: number,
      width: number, height: number, depth: number, angle = 0) {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(width, height, depth, 2, 0.016),
      new THREE.MeshStandardMaterial({ color, roughness: 0.83 }));
    mesh.position.set(x, y, z);
    mesh.rotation.z = angle;
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }
  for (const side of [-1, 1]) {
    const x = side * 0.204;
    box(book, pine, x, 0, -0.045, 0.411, 0.48, 0.056);
    box(book, cream, x, 0, 0, 0.382, 0.431, 0.06);
    for (let i = 0; i < 4; i++) {
      box(book, i ? 0xb89a73 : 0xb85837, x, 0.145 - i * 0.082, 0.033,
        i === 3 ? 0.17 : 0.28, 0.018, 0.006);
    }
  }
  box(book, brass, -0.09, -0.205, 0.045, 0.06, 0.18, 0.015);
  box(leaf, 0xfff8dc, 0.195, 0, 0, 0.382, 0.428, 0.014);
  for (let i = 0; i < 3; i++) box(leaf, 0xb79368, 0.19, 0.123 - i * 0.089, 0.008, 0.24, 0.018, 0.005);
  box(letter, cream, 0, 0, 0, 0.727, 0.446, 0.072);
  for (const sign of [-1, 1]) {
    box(letter, 0xc48846, sign * 0.17, 0.084, 0.039, 0.407, 0.022, 0.013, sign * 0.59);
  }
  const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.097, 0.102, 0.055, 18),
    new THREE.MeshStandardMaterial({color: 0xe23520}));
  seal.rotation.x = Math.PI / 2;
  seal.position.z = 0.068;
  letter.add(seal);
  box(letter, brass, 0, 0, 0.101, 0.075, 0.075, 0.012, Math.PI / 4);

  box(volume, cream, 0, 0, 0, 0.407, 0.572, 0.097);
  for (const sign of [-1, 1]) box(volume, pine, 0, 0, 0.059 * sign, 0.442, 0.61, 0.031);
  box(volume, 0x95492d, -0.196, 0, 0, 0.075, 0.609, 0.157);
  for (const y of [-0.21, 0.21]) box(volume, brass, -0.196, y, 0, 0.083, 0.038, 0.163);
  box(volume, brass, 0.02, 0, 0.078, 0.188, 0.188, 0.012, Math.PI / 4);
  box(volume, cream, 0.02, 0, 0.086, 0.092, 0.092, 0.008, Math.PI / 4);
  // A narrow leather spine remains between the row of books and the photo.
  const filed = new THREE.Group();
  scene.add(filed);
  box(filed, 0x95492d, -2.286, 1.645, -2.938, 0.084, 0.335, 0.22);
  for (const y of [1.53, 1.76]) box(filed, brass, -2.286, y, -2.825, 0.084, 0.024, 0.009);
  const paper = box(note, 0xffffff, 0, 0, 0, 0.453, 0.452, 0.018);
  box(note, 0x115c48, -0.086, -0.044, 0.015, 0.151, 0.042, 0.014, -0.78);
  box(note, 0x115c48, 0.058, 0.011, 0.015, 0.277, 0.042, 0.014, 0.87);

  function update(action: Routine | null, p: ReturnType<typeof poseAt>, color: string, delivered: boolean) {
    const placing = action === "deliver" || action === "file";
    filed.visible = delivered && !placing;
    const current = action === "read" ? book : action === "letter" ? letter :
      placing ? volume : action === "check" ? note : null;
    for (const root of roots) root.visible = p.scale > 0 && (root === current || (current === book && root === leaf));
    if (!current) return null;
    current.position.set(...p.prop);
    current.rotation.set(p.lean, p.turn, p.twist, "YXZ");
    current.scale.setScalar(p.scale);
    if (current === book) {
      leaf.position.copy(book.position);
      leaf.quaternion.copy(book.quaternion);
      leaf.scale.copy(book.scale);
      leaf.translateZ(0.055 * p.scale);
      leaf.rotateY(p.page);
    }
    if (current === note) paper.material.color.set(color);
    return current;
  }
  return { roots, filed, paper, update };
}
