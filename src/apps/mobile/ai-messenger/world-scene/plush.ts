import * as THREE from "three";

// One shared plump oblate puffball superellipsoid for the velour backing and the fibre roots.
function surface(x: number, y: number, z: number, out: THREE.Vector3) {
  const p = 2.14;
  const r = (Math.abs(x) ** p + Math.abs(y) ** p + Math.abs(z) ** p) ** (-1 / p);
  return out.set(0.268 * r * x, 0.252 * r * y, 0.262 * r * z);
}

interface SharedFurBuffers {
  position: THREE.Float32BufferAttribute;
  index: THREE.Uint16BufferAttribute;
  root: THREE.InstancedBufferAttribute;
  outward: THREE.InstancedBufferAttribute;
  comb: THREE.InstancedBufferAttribute;
  boundingSphere: THREE.Sphere;
}

let cachedBaseGeo: THREE.SphereGeometry | null = null;
let cachedFurBuffers: SharedFurBuffers | null = null;

function getSharedBaseGeo(): THREE.SphereGeometry {
  if (cachedBaseGeo) return cachedBaseGeo;
  const baseGeo = new THREE.SphereGeometry(1, 34, 24);
  const pos = baseGeo.attributes.position as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    surface(pos.getX(i), pos.getY(i), pos.getZ(i), p);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  baseGeo.computeVertexNormals();
  cachedBaseGeo = baseGeo;
  return baseGeo;
}

function getSharedFurBuffers(): SharedFurBuffers {
  if (cachedFurBuffers) return cachedFurBuffers;
  const position = new THREE.Float32BufferAttribute(
    [-1, 0, 0, 1, 0, 0, -1, 0.48, 0, 1, 0.48, 0, -1, 0.8, 0, 1, 0.8, 0, 0, 1, 0],
    3,
  );
  const index = new THREE.Uint16BufferAttribute([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6], 1);
  const count = 24000;
  const roots = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const comb = new Float32Array(count * 4);
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const signedPow = (v: number) => Math.sign(v) * Math.abs(v) ** 1.14;
  const random = THREE.MathUtils.seededRandom;
  random(7821);
  for (let i = 0; i < count; i++) {
    const y = 2 * ((i * 0.75487766625 + 0.5) % 1) - 1;
    const phi = 2 * Math.PI * ((i * 0.569840291 + 0.5) % 1);
    const radius = Math.sqrt(1 - y * y);
    const x = radius * Math.cos(phi);
    const z = radius * Math.sin(phi);
    surface(x, y, z, point).toArray(roots, 3 * i);
    normal
      .set(signedPow(x) / 0.268, signedPow(y) / 0.252, signedPow(z) / 0.262)
      .normalize()
      .toArray(normals, 3 * i);
    const swirl = Math.sin(15 * y + 7 * z + Math.sin(23 * x));
    const tuft = Math.cos(19 * x - 8 * z + 3 * swirl);
    comb[4 * i] = 0.33 * swirl + 0.52 * x + 0.48 * (random() - 0.5);
    comb[4 * i + 1] = -0.63 + 0.35 * tuft + 0.45 * (random() - 0.5);
    comb[4 * i + 2] = 0.32 * tuft - 0.2 + 0.5 * (random() - 0.5);
    comb[4 * i + 3] = random();
  }
  cachedFurBuffers = {
    position,
    index,
    root: new THREE.InstancedBufferAttribute(roots, 3),
    outward: new THREE.InstancedBufferAttribute(normals, 3),
    comb: new THREE.InstancedBufferAttribute(comb, 4),
    boundingSphere: new THREE.Sphere(new THREE.Vector3(), 0.54),
  };
  return cachedFurBuffers;
}

function createFurGeometry(): THREE.InstancedBufferGeometry {
  const shared = getSharedFurBuffers();
  const ribbons = new THREE.InstancedBufferGeometry();
  ribbons.setAttribute("position", shared.position);
  ribbons.setIndex(shared.index);
  ribbons.setAttribute("root", shared.root);
  ribbons.setAttribute("outward", shared.outward);
  ribbons.setAttribute("comb", shared.comb);
  ribbons.boundingSphere = shared.boundingSphere;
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
  uniform vec3 tint, tintBottom, sun, sunlight, ambient, lampPos, lampColor, floorBounce, rimBoost;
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
    float face = smoothstep(0.5, 0.88, dir.z) *
      (1.0 - smoothstep(0.64, 1.0, length(base.xy * vec2(4.2, 5.4))));
    float socket = smoothstep(0.90, 1.0, dir.y);
    vec3 p = base;
    vec3 view = (modelViewMatrix * vec4(p, 1.0)).xyz;
    vec3 vn = normalize(normalMatrix * n);
    vec3 V = normalize(-view);
    float rim = pow(1.0 - clamp(dot(vn, V), 0.0, 1.0), 2.3);
    #ifdef STRANDS
      float stroke = pressure * smoothstep(0.5, 0.99, dot(dir, touch));
      float height = (0.044 + 0.046 * seed + 0.011 * comb.x) *
        (1.0 - 0.88 * face) * (1.0 - 0.89 * socket) * (1.0 - 0.83 * stroke);
      vec3 bend = comb.xyz + sway - vec3(0.0, face * 0.95, 0.0);
      bend -= n * dot(n, bend);
      vec3 tangent = n + bend * (0.08 + 0.78 * t);
      p += height * t * (n + bend * (0.08 + 0.36 * t));
      p += 0.018 * stroke * t * (dir - touch);
      vec3 side = cross(mat3(modelViewMatrix) * tangent, V);
      view = (modelViewMatrix * vec4(p, 1.0)).xyz;
      view += side * inversesqrt(0.00001 + dot(side, side)) *
        width * (0.9 - 0.63 * t) * position.x * length(modelMatrix[0].xyz);
    #endif
    vec3 N = normalize(mat3(modelMatrix) * n);
    float diffuse = smoothstep(-0.65, 1.0, dot(N, sun));
    float cavity = 1.0 - 0.46 * socket;
    float fibre = mix((0.68 + 0.58 * t) * (0.82 + seed * 0.38), 0.84 + 0.10 * t, face * 0.85);
    vec3 world = (modelMatrix * vec4(p, 1.0)).xyz;
    vec3 lamp = lampPos - world;
    float dist2 = dot(lamp, lamp);
    float wrap = smoothstep(-0.55, 1.0, dot(N, normalize(lamp + vec3(0.0001))));
    vec3 local = lampColor * (1.0 - smoothstep(4.0, 22.0, dist2)) / (1.0 + dist2 * 0.55);
    vec3 light = ambient * (0.76 + N.y * 0.34)
      + sunlight * diffuse * 0.95
      + floorBounce * (0.58 - N.y * 0.50);
    light += local * (0.30 + 0.85 * wrap);
    float ombre = smoothstep(-0.72, 0.56, dir.y);
    vec3 baseTint = mix(tintBottom, tint, ombre);
    vec3 sheen = mix(baseTint, vec3(1.0), 0.38) + rimBoost * 0.25;
    vec3 reflection = local * (0.04 + 0.72 * rim) * wrap * (0.65 + 0.35 * t);
    float skyFresnel = rim * (0.28 + 0.22 * max(N.y, 0.0));
    vec3 coat = mix(baseTint, vec3(dot(baseTint, vec3(0.21, 0.72, 0.07))), 0.08);
    vColor = ((coat * fibre + sheen * (0.16 * rim + 0.06 * t * t + skyFresnel * 0.45)) * light + reflection) * cavity;
    gl_Position = projectionMatrix * vec4(view, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vColor;
  void main() {
    gl_FragColor = vec4(vColor, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface PlushOptions {
  normalStrands?: number;
  closeStrands?: number;
  normalWidth?: number;
  closeWidth?: number;
}

export function createPlush(initialColor: THREE.Color, opts?: PlushOptions) {
  const normalStrands = opts?.normalStrands ?? 7500;
  const closeStrands = opts?.closeStrands ?? 24000;
  const normalWidth = opts?.normalWidth ?? 0.015;
  const closeWidth = opts?.closeWidth ?? 0.0086;

  const uniforms = {
    tint: { value: initialColor.clone() },
    tintBottom: { value: initialColor.clone() },
    sun: { value: new THREE.Vector3(0.55, 0.75, 0.35) },
    sunlight: { value: new THREE.Color(0xfff1d6) },
    ambient: { value: new THREE.Color(0xdbeafe) },
    floorBounce: { value: new THREE.Color(0xb8c99a) },
    lampPos: { value: new THREE.Vector3(0, 3, 0) },
    lampColor: { value: new THREE.Color(0xffe0a8).multiplyScalar(0.3) },
    rimBoost: { value: new THREE.Color(0xa5f3fc) },
    width: { value: 0.0082 },
    sway: { value: new THREE.Vector3() },
    touch: { value: new THREE.Vector3(0, 1, 0) },
    pressure: { value: 0 },
  };
  const group = new THREE.Group();
  const baseGeo = getSharedBaseGeo();
  const core = new THREE.Mesh(
    baseGeo,
    new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms }),
  );
  core.castShadow = true;
  core.receiveShadow = true;
  const furGeo = createFurGeometry();
  const fur = new THREE.Mesh(
    furGeo,
    new THREE.ShaderMaterial({
      vertexShader: "#define STRANDS\n" + vertexShader,
      fragmentShader,
      uniforms,
      side: THREE.DoubleSide,
    }),
  );
  fur.frustumCulled = false;
  group.add(core, fur);

  const sway = new THREE.Vector3();
  const motion = new THREE.Vector3();
  const target = new THREE.Vector3();
  const wake = new THREE.Vector3();
  const bounce = new THREE.Color();
  const sunDir = new THREE.Vector3();
  let pressure = 0;

  return {
    group,
    setColor(color: THREE.Color, bottomColor?: THREE.Color) {
      uniforms.tint.value.copy(color);
      uniforms.tintBottom.value.copy(bottomColor ?? color);
    },
    update(opts: {
      dt: number;
      now: number;
      sun: THREE.DirectionalLight;
      hemi: THREE.HemisphereLight;
      lampPos: THREE.Vector3;
      lampColor: THREE.Color;
      lampIntensity: number;
      rimColor: THREE.Color;
      close: boolean;
      drowsiness: number;
      touch: THREE.Vector3 | null;
      scale: number;
      worldVelX: number;
      worldVelZ: number;
    }) {
      const { dt, now, sun, hemi, lampPos, lampColor, lampIntensity, rimColor, close, drowsiness, touch } = opts;
      furGeo.instanceCount = close ? closeStrands : normalStrands;
      uniforms.width.value = close ? closeWidth : normalWidth;
      sunDir.copy(sun.position).sub(sun.target.position).normalize();
      uniforms.sun.value.copy(sunDir);
      uniforms.sunlight.value.copy(sun.color).multiplyScalar(sun.intensity * 0.56);
      uniforms.ambient.value.copy(hemi.color).multiplyScalar(hemi.intensity * 0.72);
      bounce.copy(hemi.groundColor).multiplyScalar(hemi.intensity * 0.52);
      uniforms.floorBounce.value.copy(bounce);
      uniforms.lampPos.value.copy(lampPos);
      uniforms.lampColor.value.copy(lampColor).multiplyScalar(lampIntensity * 0.45);
      uniforms.rimBoost.value.copy(rimColor);

      const moveSwayX = -Math.max(-0.5, Math.min(0.5, opts.worldVelX * 0.14));
      const moveSwayZ = -Math.max(-0.5, Math.min(0.5, opts.worldVelZ * 0.14));
      wake.set(
        Math.sin(now * 2.1) * 0.18 * drowsiness + moveSwayX,
        0.12 * drowsiness,
        Math.cos(now * 1.7) * 0.14 * drowsiness + moveSwayZ,
      );
      target.set(
        Math.sin(now * 1.65) * 0.075,
        Math.sin(now * 2.05) * 0.055,
        Math.cos(now * 1.45) * 0.075,
      ).add(wake);
      const spring = 1 - Math.exp(-dt * 9);
      motion.lerp(target, spring);
      sway.lerp(motion, spring);
      uniforms.sway.value.copy(sway);

      if (touch) {
        uniforms.touch.value.copy(touch).normalize();
        pressure = THREE.MathUtils.damp(pressure, 1, 14, dt);
      } else {
        pressure = THREE.MathUtils.damp(pressure, 0, 8, dt);
      }
      uniforms.pressure.value = pressure;
    },
  };
}
