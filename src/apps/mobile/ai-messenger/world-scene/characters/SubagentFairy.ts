import * as THREE from "three";
import type { WorldAgentCharacter } from "../../domain/worldAgents.ts";

const FAIRY_COLORS: Record<WorldAgentCharacter, number> = {
  deepseek: 0x67d4f8,
  gpt: 0x5eead4,
  claude: 0xfdba74,
  gemini: 0xc4b5fd,
  generic: 0x7de0cf,
};

export class SubagentFairy {
  readonly group = new THREE.Group();
  readonly hitMesh: THREE.Mesh;
  readonly tetherLine: THREE.Line;
  private readonly wingL: THREE.Mesh;
  private readonly wingR: THREE.Mesh;
  private readonly ring: THREE.Mesh;
  private readonly sparkles: THREE.Mesh[] = [];
  private readonly tetherPos = new Float32Array(2 * 3);
  private readonly tetherGeo = new THREE.BufferGeometry();
  private readonly phase: number;

  constructor(agentId: string, character: WorldAgentCharacter, phaseIndex: number) {
    this.phase = phaseIndex * 2.15;
    const hex = FAIRY_COLORS[character] ?? FAIRY_COLORS.generic;

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 14, 10),
      new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.55,
        roughness: 0.2,
      }),
    );
    const aura = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 12, 9),
      new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.24, depthWrite: false }),
    );
    this.group.add(core, aura);

    // Eyes
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1e1b2e });
    for (const side of [-1, 1] as const) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.02, 7, 6), eyeMat);
      e.position.set(side * 0.044, 0.01, 0.118);
      core.add(e);
    }

    // Translucent pixie wings
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.quadraticCurveTo(0.16, 0.18, 0.24, 0.06);
    shape.quadraticCurveTo(0.22, -0.06, 0.04, -0.03);
    shape.closePath();
    const wingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.wingL = new THREE.Mesh(new THREE.ShapeGeometry(shape), wingMat);
    this.wingL.position.set(-0.08, 0.02, -0.03);
    this.wingL.scale.x = -1;
    this.wingR = new THREE.Mesh(new THREE.ShapeGeometry(shape), wingMat);
    this.wingR.position.set(0.08, 0.02, -0.03);
    this.group.add(this.wingL, this.wingR);

    this.ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.12, 0.014, 6, 20),
      new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.92 }),
    );
    this.ring.rotation.x = Math.PI / 2;
    this.ring.position.y = 0.2;
    this.group.add(this.ring);

    for (let i = 0; i < 3; i++) {
      const s = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.032 - i * 0.006, 0),
        new THREE.MeshBasicMaterial({ color: i === 0 ? 0xfff3b0 : hex, transparent: true, opacity: 0.85 - i * 0.2 }),
      );
      this.group.add(s);
      this.sparkles.push(s);
    }

    this.hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 8, 6),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    this.hitMesh.userData.agentId = agentId;
    this.group.add(this.hitMesh);

    this.tetherGeo.setAttribute("position", new THREE.BufferAttribute(this.tetherPos, 3));
    this.tetherLine = new THREE.Line(
      this.tetherGeo,
      new THREE.LineBasicMaterial({ color: hex, transparent: true, opacity: 0.42 }),
    );
  }

  update(nowSec: number, parentPos: THREE.Vector3): void {
    const orbitA = nowSec * 1.15 + this.phase;
    const radius = 0.72;
    const fx = parentPos.x + Math.cos(orbitA) * radius;
    const fz = parentPos.z + Math.sin(orbitA) * radius;
    const fy = parentPos.y + 1.08 + Math.sin(nowSec * 2.7 + this.phase) * 0.14;
    this.group.position.set(fx, fy, fz);
    this.group.rotation.y = -orbitA;

    const flap = Math.sin(nowSec * 15 + this.phase) * 0.55;
    this.wingL.rotation.y = flap;
    this.wingR.rotation.y = -flap;
    this.ring.rotation.z = nowSec * 1.6;

    this.sparkles.forEach((s, i) => {
      const sa = nowSec * 2.4 + i * 2.09;
      s.position.set(Math.cos(sa) * 0.26, -0.06 + Math.sin(sa * 1.5) * 0.08, Math.sin(sa) * 0.26);
      s.rotation.y = sa;
    });

    this.tetherPos[0] = parentPos.x;
    this.tetherPos[1] = parentPos.y + 0.65;
    this.tetherPos[2] = parentPos.z;
    this.tetherPos[3] = fx;
    this.tetherPos[4] = fy;
    this.tetherPos[5] = fz;
    (this.tetherGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}
