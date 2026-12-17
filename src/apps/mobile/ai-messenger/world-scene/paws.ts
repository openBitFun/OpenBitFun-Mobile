import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Grip, Routine, poseAt } from "./cabinLife.ts";

// Geometry is in world units. The arm spans local +Z from shoulder to
// wrist. The mitten has its own rigid frame so reaching never stretches it.
function velvet(geometry: THREE.BufferGeometry, brightness: number) {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry;
  const v = geo.getAttribute("position");
  const color = new Float32Array(v.count * 3);
  for (let i = 0; i < v.count; i++) {
    const k = brightness * (1 + 0.12 * Math.sin(v.getX(i) * 157) * Math.cos(v.getY(i) * 183));
    color.set([k, k, k], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(color, 3));
  return geo;
}

const fibres = 960;
function mitten(side: number) {
  const palm = new THREE.SphereGeometry(1, 24, 16).scale(0.137, 0.117, 0.12);
  const thumb = new THREE.SphereGeometry(1, 14, 10).scale(0.065, 0.078, 0.067)
    .rotateZ(-side * 0.54).translate(-side * 0.092, 0.064, 0.027);
  // Low-discrepancy tapered fibres, combed from the wrist to the tip.
  // Fold them inside the palm for the smooth finish (UV.x tags fibres).
  const roots: number[] = [], normals: number[] = [], uv: number[] = [];
  for (let i = 0; i < fibres; i++) {
    const y = 2 * (i + 0.5) / fibres - 1, phi = i * 2.39996323 + 0.04 * Math.sin(i * 57);
    const r = Math.sqrt(1 - y * y);
    const n = new THREE.Vector3(r * Math.cos(phi), y, r * Math.sin(phi));
    const base = n.clone().multiply(new THREE.Vector3(0.134, 0.114, 0.117));
    const across = new THREE.Vector3(-n.z, 0, n.x).normalize().multiplyScalar(0.005);
    const tip = base.clone().addScaledVector(n, 0.013 + 0.006 * Math.sin(i * 17));
    tip.y -= 0.012 + 0.004 * Math.sin(phi * 7);
    tip.x -= side * 0.006;
    for (const p of [base.clone().sub(across), base.clone().add(across), tip]) {
      roots.push(p.x, p.y, p.z);
      normals.push(n.x, n.y, n.z);
      uv.push(2, 0);
    }
  }
  const fuzz = new THREE.BufferGeometry();
  fuzz.setAttribute("position", new THREE.Float32BufferAttribute(roots, 3));
  fuzz.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  fuzz.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return mergeGeometries([velvet(palm, 1.04), velvet(thumb, 1.24), velvet(fuzz, 1.22)]);
}

const forward = new THREE.Vector3(0, 0, 1);
export function createPaws(scene: THREE.Scene) {
  const coat = new THREE.MeshStandardMaterial({ roughness: 0.91, vertexColors: true, side: THREE.DoubleSide });
  // A shallow crook keeps the two forearms from reading as straight rods.
  const tube = new THREE.CylinderGeometry(0.077, 0.124, 1, 16, 10, true)
    .rotateX(Math.PI / 2).translate(0, 0, 0.5);
  const v = tube.attributes.position;
  for (let i = 0; i < v.count; i++) {
    const bend = Math.sin(Math.PI * v.getZ(i));
    v.setXY(i, v.getX(i) * (1 + 0.11 * bend), v.getY(i) - 0.076 * bend);
  }
  tube.computeVertexNormals();
  const sleeve = velvet(tube, 0.86);
  // Pairs 17/18 and 19/20 are also used by the GPU exporter.
  const roots = [sleeve, mitten(-1), sleeve, mitten(1)].map((geo, i) => {
    const root = new THREE.Group();
    root.userData.mode = 17 + i;
    const mesh = new THREE.Mesh(geo, coat);
    mesh.castShadow = true;
    root.add(mesh);
    scene.add(root);
    return root;
  });
  function appearance(color: string, smooth: boolean) {
    coat.color.set(color);
    for (const i of [1, 3]) {
      const geo = (roots[i].children[0] as THREE.Mesh).geometry;
      geo.setDrawRange(0, smooth ? geo.attributes.position.count - fibres * 3 : Infinity);
    }
  }

  const shoulder = new THREE.Vector3(), delta = new THREE.Vector3();
  function reach(i: number, side: number, grip: Grip, body: THREE.Object3D, target: THREE.Object3D) {
    const arm = roots[i], paw = roots[i + 1];
    const [x, y, z, w] = grip;
    arm.visible = paw.visible = w > 0.001;
    if (!arm.visible) return;
    shoulder.set(side * 0.207, -0.115, 0.154).applyMatrix4(body.matrixWorld);
    delta.set(x, y, z).applyMatrix4(target.matrixWorld).sub(shoulder).clampLength(0, 0.695);
    const distance = delta.length();
    delta.normalize();
    arm.position.copy(shoulder);
    arm.quaternion.setFromUnitVectors(forward, delta);
    arm.scale.set(w, w, w * distance);
    paw.position.copy(shoulder).addScaledVector(delta, w * distance);
    target.getWorldQuaternion(paw.quaternion);
    paw.scale.setScalar(w);
  }
  function update(action: Routine | null, p: ReturnType<typeof poseAt>, body: THREE.Object3D, prop: THREE.Object3D | null) {
    const target = action === "bed" ? body : prop;
    if (!target || (p.left[3] === 0 && p.right[3] === 0)) {
      for (const root of roots) root.visible = false;
      return;
    }
    body.updateWorldMatrix(true, false);
    if (target !== body) target.updateWorldMatrix(true, false);
    reach(0, -1, p.left, body, target);
    reach(2, 1, p.right, body, target);
  }
  return { roots, appearance, update };
}
