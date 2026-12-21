import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { WorldSnapshot } from "../domain/world.ts";

type Point = [number, number, number];
type Signal = Pick<WorldSnapshot["workstation"], "radio" | "cartridge">;

// Place the two interactive devices flanking the front edge of the living zone,
// keeping the central rug and garden veranda open for Bifang and the agents.
export const stations = {
  radio: { center: [-1.10, 0.39, 0.94], size: [0.93, 0.83, 0.73] },
  cartridge: { center: [0.92, 0.39, 0.94], size: [0.76, 0.89, 0.94] },
} as const;

export function furnishStations(root: THREE.Group) {
  const parts: THREE.BufferGeometry[] = [];
  const variants: THREE.Mesh[] = [];
  const cream = 0xffedcb, ink = 0x1a3037, wood = 0x6c3729, brass = 0xfbb955;
  let origin = new THREE.Matrix4();
  function machine(name: keyof Signal, yaw: number) {
    const [x, , z] = stations[name].center;
    origin = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0.03, z);
  }
  function add(geometry: THREE.BufferGeometry, c: number, at: Point, rotation: Point = [0, 0, 0]) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const color = new THREE.Color(c);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
    parts.push(g.translate(...at).applyMatrix4(origin));
  }
  function block(at: Point, size: Point, c: number, radius = 0, angle = 0) {
    add(radius ? new RoundedBoxGeometry(...size, 2, radius) : new THREE.BoxGeometry(...size),
      c, at, [0, 0, angle]);
  }
  function disc(at: Point, radius: number, depth: number, c: number) {
    add(new THREE.CylinderGeometry(radius, radius, depth, 20), c, at, [Math.PI / 2, 0, 0]);
  }
  function ball(at: Point, radius: number, c: number) {
    add(new THREE.SphereGeometry(radius, 14, 10), c, at);
  }
  // Only one screen and one lamp are drawn. The same geometry and palette
  // are exported to wgpu, including the variants initially switched off.
  function batch<K extends keyof Signal>(key?: K, value?: Signal[K]) {
    const material = key ? new THREE.MeshBasicMaterial({ vertexColors: true })
      : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65 });
    const mesh = new THREE.Mesh(mergeGeometries(parts.splice(0)), material);
    if (key) {
      mesh.userData.station = { key, value };
      variants.push(mesh);
    } else mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  }

  machine("radio", 0.72);
  // Bakelite radio with a leather grip, brass dial and telescopic aerial.
  for (const x of [-0.26, 0.26]) {
    block([x, .062, 0], [.13, .10, .32], wood, .028);
    block([x, .644, 0], [.06, .142, .075], brass, .018);
  }
  block([0, .705, 0], [.56, .065, .082], wood, .03);
  block([0, .343, 0], [.85, .54, .42], 0xb0432a, .084);
  block([0, .343, .18], [.79, .48, .095], 0xe78547, .045);
  block([0, .343, .22], [.724, .408, .045], cream, .021);
  disc([-.143, .34, .249], .183, .032, brass);
  disc([-.143, .34, .265], .159, .021, 0x532e26);
  for (let i = -3; i <= 3; i++) {
    block([-.143, .34 + i * .041, .28], [2 * Math.sqrt(.158 ** 2 - (i * .041) ** 2), .016, .018], 0xda9156);
  }
  block([.19, .43, .249], [.236, .112, .03], ink, .014);
  disc([.195, .25, .269], .087, .06, wood);
  disc([.195, .25, .303], .067, .026, brass);
  block([.207, .276, .32], [.015, .053, .01], cream, 0, -.35);
  const end = new THREE.Vector3(.53, 1.01, -.052);
  add(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(.324, .57, -.052), end), 1, .016, 8), 0xffd68a, [0,0,0]);
  ball([.53, 1.01, -.052], .052, wood);
  batch();
  for (const [state, color] of [["quiet", 0x60706b], ["online", 0x50f2ab], ["busy", 0x53caff], ["waiting", 0xffae24]] as const) {
    for (let i = 0; i < 4; i++) {
      const h = state === "quiet" ? .016 : .022 + i * .016;
      block([.124 + i * .045, .395 + h/2, .269], [.028, h, .01], color);
    }
    ball([.53, 1.01, -.052], .059, color);
    batch("radio", state);
  }

  machine("cartridge", 0.35);
  // Enamel tabletop console. The inserted cartridge and its pixel art
  // share a draw call so changing the cartridge never rebuilds the room.
  block([0, .082, 0], [.68, .122, .395], wood, .055);
  block([0, .407, 0], [.795, .68, .47], 0x277d78, .099);
  block([0, .413, .156], [.764, .638, .211], cream, .085);
  block([0, .489, .259], [.632, .38, .068], ink, .033);
  block([0, .49, .294], [.551, .311, .014], 0x214a50);
  block([0, .747, -.019], [.465, .025, .137], ink, .011);
  for (const size of [[.154,.054,.032], [.054,.154,.032]] as Point[]) {
    block([-.205, .204, .274], size, ink, .013);
  }
  disc([.142,.186,.276], .047,.045,0xe68426);
  disc([.248,.23,.276], .05,.045,0xc94633);
  for (let i = -1; i <= 1; i++) block([i * .032,.179,.268],[.014,.055,.021],0xab8157,0,-.35);
  batch();
  for (const [card, color] of [["board",0xffb23c], ["code",0x5bdcc1], ["star",0xdf9aec], ["grid",0x87c6ff]] as const) {
    block([0,.806,-.019],[.385,.151,.091],color,.021);
    block([0,.815,.029],[.25,.076,.012],cream);
    if (card === "board") {
      block([0,.49,.306],[.29,.26,.01],color);
      for (let i = -1; i <= 1; i++) {
        block([i*.084,.49,.313],[.009,.24,.005],wood);
        block([0,.49+i*.084,.313],[.27,.009,.005],wood);
      }
      for (let i = -1; i <= 1; i++) disc([i*.084,.49+i*.084,.318],.038,.01,ink);
      for (const x of [-1,1]) disc([x*.084,.49,.318],.037,.01,cream);
    } else if (card === "code") {
      for (const x of [-1,1]) for (const y of [-1,1]) {
        block([.137*x,.49+.047*y,.312],[.045,.156,.015],color,0,x*y*.84);
      }
      block([0,.49,.312],[.032,.235,.014],cream,0,-.31);
    } else if (card === "star") {
      for (let i = -3; i <= 3; i++) block([0,.49+i*.039,.312],
        [[.28,.16,.076,.04][Math.abs(i)],.04,.016],brass);
      for (const x of [-1,1]) disc([.18*x,.49+.069*x,.312],.028,.012,color);
    } else {
      for (let i = 0; i < 4; i++) block([(i%2-.5)*.15,.49+(i<2?.07:-.07),.312],
        [.117,.113,.012],[brass,color,0xe599bc,0x5bdcc1][i]);
    }
    batch("cartridge", card);
  }
  return (state?: Signal) => {
    for (const mesh of variants) {
      const { key, value } = mesh.userData.station;
      mesh.visible = !state || state[key as keyof Signal] === value;
    }
  };
}
