import * as THREE from "three";
import { windowLight } from "./cabinLight.ts";

// One shared superellipsoid for the velour backing and the fibre roots.
function surface(x: number, y: number, z: number, out: THREE.Vector3) {
  const p = 3.05;
  const r = (Math.abs(x) ** p + Math.abs(y) ** p + Math.abs(z) ** p) ** (-1 / p);
  return out.set(0.258 * r * x, 0.242 * r * y, 0.254 * r * z);
}

function groom() {
  // One tapered, curved ribbon per strand. A low-discrepancy ordering keeps
  // the whole coat covered even when only the first few thousand are drawn.
  const ribbons = new THREE.InstancedBufferGeometry();
  ribbons.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [-1, 0, 0, 1, 0, 0, -1, 0.48, 0, 1, 0.48, 0, -1, 0.8, 0, 1, 0.8, 0, 0, 1, 0],
      3,
    ),
  );
  ribbons.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]);
  const count = 32000;
  const roots = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const comb = new Float32Array(count * 4);
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const signedPow = (v: number) => Math.sign(v) * Math.abs(v) ** 2.05;
  const random = THREE.MathUtils.seededRandom;
  random(7821);
  for (let i = 0; i < count; i++) {
    const y = 2 * ((i * 0.75487766625 + 0.5) % 1) - 1;
    const phi = 2 * Math.PI * ((i * 0.569840291 + 0.5) % 1);
    const radius = Math.sqrt(1 - y * y);
    const x = radius * Math.cos(phi),
      z = radius * Math.sin(phi);
    surface(x, y, z, point).toArray(roots, 3 * i);
    normal
      .set(signedPow(x) / 0.258, signedPow(y) / 0.242, signedPow(z) / 0.254)
      .normalize()
      .toArray(normals, 3 * i);
    // Neighbouring fibres share a parting, with flyaways and a softer fringe.
    const swirl = Math.sin(15 * y + 7 * z + Math.sin(23 * x));
    const tuft = Math.cos(19 * x - 8 * z + 3 * swirl);
    comb[4 * i] = 0.33 * swirl + 0.52 * x + 0.48 * (random() - 0.5);
    comb[4 * i + 1] = -0.63 + 0.35 * tuft + 0.45 * (random() - 0.5);
    comb[4 * i + 2] = 0.32 * tuft - 0.2 + 0.5 * (random() - 0.5);
    comb[4 * i + 3] = random();
  }
  ribbons.setAttribute("root", new THREE.InstancedBufferAttribute(roots, 3));
  ribbons.setAttribute("outward", new THREE.InstancedBufferAttribute(normals, 3));
  ribbons.setAttribute("comb", new THREE.InstancedBufferAttribute(comb, 4));
  ribbons.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.47);
  return ribbons;
}

const vertexShader = /* glsl */ `
  #ifdef STRANDS
    attribute vec3 root, outward;
    attribute vec4 comb;
    uniform float width;
    uniform vec3 sway;
    uniform vec3 touch;
    uniform float pressure;
  #endif
  ${windowLight}
  uniform vec3 tint, sun, sunlight, ambient, lampPos, lampColor, floorBounce;
  varying vec3 vColor;
  void main() {
    #ifdef STRANDS
      vec3 base = root, n = outward;
      float t = position.y;
      float seed = comb.w;
    #else
      vec3 base = position, n = normal;
      float t = 0.0, seed = 0.48;
    #endif
    vec3 dir = normalize(base);
    float face = smoothstep(0.5,0.88,dir.z) *
      (1.0 - smoothstep(0.64,1.0,length(base.xy * vec2(4.2,5.4))));
    float socket = smoothstep(0.90,1.0,dir.y);
    vec3 p = base;
    vec3 view = (modelViewMatrix * vec4(p, 1.0)).xyz;
    vec3 vn = normalize(normalMatrix * n);
    vec3 V = normalize(-view);
    float rim = pow(1.0 - clamp(dot(vn,V),0.0,1.0), 2.4);
    #ifdef STRANDS
      float stroke = pressure * smoothstep(0.5,0.99,dot(dir,touch));
      float height = (0.034 + 0.035 * seed + 0.009 * comb.x) *
        (1.0 - 0.88 * face) * (1.0 - 0.89 * socket) * (1.0 - 0.83 * stroke);
      vec3 bend = comb.xyz + sway - vec3(0.0,face * 0.95,0.0);
      bend -= n * dot(n,bend);
      vec3 tangent = n + bend * (0.12 + 0.98*t);
      p += height * t * (n + bend * (0.12 + 0.49*t));
      p += 0.018 * stroke * t * (dir-touch);
      vec3 side = cross(mat3(modelViewMatrix) * tangent, V);
      view = (modelViewMatrix * vec4(p,1.0)).xyz;
      view += side * inversesqrt(0.00001 + dot(side,side)) *
        width * (0.9 - 0.63*t) * position.x * length(modelMatrix[0].xyz);
    #endif
    vec3 N = normalize(mat3(modelMatrix)*n);
    float diffuse = smoothstep(-0.7, 1.0, dot(N,sun));
    float cavity = 1.0 - 0.48 * socket;
    float fibre = mix((0.66 + 0.60*t) * (0.80 + seed*0.4), 0.82 + 0.10*t, face*0.85);
    vec3 world = (modelMatrix * vec4(p,1.0)).xyz;
    vec3 lamp = lampPos - world;
    float dist2 = dot(lamp,lamp);
    float wrap = smoothstep(-0.58,1.0,dot(N, normalize(lamp)));
    vec3 local = lampColor * (1.0 - smoothstep(6.0,17.64,dist2)) / (1.1 + dist2);
    vec3 light = ambient * (0.74 + N.y*0.38) + sunlight * diffuse + floorBounce*(0.62 - N.y*0.56);
    light += local * (0.33 + 1.1*wrap);
    light += paneLight * panes(world) * (0.26 + 0.56*max(-N.z,0.0));
    vec3 sheen = mix(tint,vec3(1.0),0.36);
    vec3 reflection = local * (0.044 + 0.86*rim) * wrap * (0.65 + 0.35*t);
    float ground = 0.59 + 0.41*smoothstep(0.0,0.53,world.y);
    vec3 coat = mix(tint, vec3(dot(tint,vec3(0.21,0.72,0.07))),0.11);
    vColor = ((coat * fibre + sheen * (0.14*rim + 0.05*t*t)) * light + reflection) * cavity * ground;
    gl_Position = projectionMatrix * vec4(view,1.0);
  }
`;

export function createPlush(initialColor: THREE.Color) {
  const group = new THREE.Group();
  const backing = new THREE.SphereGeometry(1, 56, 44);
  const pos = backing.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    surface(pos.getX(i), pos.getY(i), pos.getZ(i), v);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  backing.computeVertexNormals();
  const uniforms = {
    paneLight: { value: new THREE.Color() },
    lampPos: { value: new THREE.Vector3() },
    floorBounce: { value: new THREE.Color() },
    lampColor: { value: new THREE.Color() },
    tint: { value: initialColor.clone() },
    sun: { value: new THREE.Vector3() },
    sunlight: { value: new THREE.Color() },
    ambient: { value: new THREE.Color() },
    width: { value: 0.005 },
    sway: { value: new THREE.Vector3() },
    touch: { value: new THREE.Vector3() },
    pressure: { value: 0 },
  };
  const fragmentShader = /* glsl */ `
    varying vec3 vColor;
    void main() {
      gl_FragColor = vec4(vColor, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `;
  const core = new THREE.Mesh(backing, new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader }));
  core.castShadow = true;
  const strands = groom();
  const fur = new THREE.Mesh(
    strands,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      defines: { STRANDS: 1 },
      side: THREE.DoubleSide,
    }),
  );
  group.add(core, fur);
  function setDetail(close: boolean) {
    strands.instanceCount = close ? 32000 : 9400;
    uniforms.width.value = close ? 0.00265 : 0.0058;
  }
  setDetail(false);
  return { group, uniforms, setDetail };
}
