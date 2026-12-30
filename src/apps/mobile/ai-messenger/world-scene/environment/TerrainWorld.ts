import * as THREE from "three";
import type { RoomTheme, ScenePreset, TimeOfDay } from "../../domain/world.ts";
import { loadGlb } from "../engine/glbLoader.ts";
import { OBSTACLES, sampleTerrainY } from "../engine/NavWorld.ts";
import { createStylizedTextures, type StylizedTextureLibrary, type TexturePair } from "./StylizedTextures.ts";
import worldIslandUrl from "../assets/world_island.glb";

interface ThemeColors {
  M_Grass: number;
  M_Sand: number;
  M_Cliff: number;
  M_PlazaStone: number;
  M_PathStone: number;
  M_WoodWarm: number;
  M_WoodDark: number;
  M_PlasterWall: number;
  M_RoofTile: number;
  M_MetalTrim: number;
  M_GlassTint: number;
  M_DeskSurface: number;
  M_MonitorFrame: number;
  M_FabricAccent: number;
  M_CoralCanvas: number;
  M_IvoryCanvas: number;
  M_GlazedTeal: number;
  M_HoneyOak: number;
  M_Clay: number;
  M_Marigold: number;
  M_FoliageA: number;
  M_FoliageB: number;
  M_Trunk: number;
  M_LanternGlow: number;
  M_HoloAccent: number;
  M_WindowGlow: number;
}

const WARM_COVE_THEME: ThemeColors = {
  M_Grass: 0x79b965,
  M_Sand: 0xe6cfa2,
  M_Cliff: 0xb09679,
  M_PlazaStone: 0xdcd3c3,
  M_PathStone: 0xc9bba3,
  M_WoodWarm: 0xc08a54,
  M_WoodDark: 0x6b472f,
  M_PlasterWall: 0xf2e9dc,
  M_RoofTile: 0xd46b4c,
  M_MetalTrim: 0xd4a85d,
  M_GlassTint: 0xaedff0,
  M_DeskSurface: 0xe2d0b6,
  M_MonitorFrame: 0x333f52,
  M_FabricAccent: 0x378882,
  M_CoralCanvas: 0xd9583f,
  M_IvoryCanvas: 0xfff0cc,
  M_GlazedTeal: 0x206e73,
  M_HoneyOak: 0xbd7d47,
  M_Clay: 0xbc523b,
  M_Marigold: 0xffb541,
  M_FoliageA: 0x398d63,
  M_FoliageB: 0x79b760,
  M_Trunk: 0x825a3c,
  M_LanternGlow: 0xffe4a8,
  M_HoloAccent: 0x38bdf8,
  M_WindowGlow: 0xffdf9e,
};

const NORDIC_COVE_THEME: ThemeColors = {
  ...WARM_COVE_THEME,
  M_Grass: 0x7eab8f,
  M_PlazaStone: 0xe0e7ea,
  M_PathStone: 0xc2cfd6,
  M_WoodWarm: 0xc2ac92,
  M_WoodDark: 0x586670,
  M_RoofTile: 0x56828f,
  M_FabricAccent: 0x4a7882,
  M_CoralCanvas: 0xcd816f,
  M_IvoryCanvas: 0xf5ecdc,
  M_GlazedTeal: 0x416c76,
  M_HoneyOak: 0xc69875,
  M_Clay: 0xbc6d54,
  M_Marigold: 0xeab36d,
  M_FoliageA: 0x5b8f78,
  M_FoliageB: 0x7ea893,
};

const STARLIGHT_FOUNDRY_THEME: ThemeColors = {
  M_Grass: 0x2d615a,
  M_Sand: 0x5d6578,
  M_Cliff: 0x30394f,
  M_PlazaStone: 0x434f69,
  M_PathStone: 0x536280,
  M_WoodWarm: 0x7d5a42,
  M_WoodDark: 0x222938,
  M_PlasterWall: 0xc8d2e3,
  M_RoofTile: 0x465887,
  M_MetalTrim: 0x7dd3fc,
  M_GlassTint: 0x38bdf8,
  M_DeskSurface: 0x353f57,
  M_MonitorFrame: 0x161c28,
  M_FabricAccent: 0x2dd4bf,
  M_CoralCanvas: 0xcc7691,
  M_IvoryCanvas: 0xc9d9ed,
  M_GlazedTeal: 0x326883,
  M_HoneyOak: 0xa7785e,
  M_Clay: 0xba6774,
  M_Marigold: 0xf9b967,
  M_FoliageA: 0x29756b,
  M_FoliageB: 0x429c91,
  M_Trunk: 0x4a3e3c,
  M_LanternGlow: 0xffd07a,
  M_HoloAccent: 0x22d3ee,
  M_WindowGlow: 0xffcf70,
};

function loadGlbFromUrl(url: string): Promise<THREE.Group> {
  return loadGlb(url).then(gltf => gltf.scene);
}

function textureForMaterial(name: string, lib: StylizedTextureLibrary): { pair: TexturePair; bump: number } | null {
  switch (name) {
    case "M_Grass":
      return { pair: lib.grass, bump: 0.045 };
    case "M_Sand":
      return { pair: lib.sand, bump: 0.05 };
    case "M_Cliff":
    case "M_PathStone":
      return { pair: lib.pathStone, bump: 0.065 };
    case "M_PlazaStone":
      return { pair: lib.plazaStone, bump: 0.075 };
    case "M_HoneyOak":
    case "M_WoodWarm":
    case "M_WoodDark":
    case "M_DeskSurface":
    case "M_Trunk":
      return { pair: lib.wood, bump: 0.055 };
    case "M_RoofTile":
      return { pair: lib.roofTile, bump: 0.11 };
    case "M_PlasterWall":
      return { pair: lib.plaster, bump: 0.04 };
    case "M_CoralCanvas":
    case "M_IvoryCanvas":
    case "M_FabricAccent":
      return { pair: lib.fabric, bump: 0.05 };
    case "M_FoliageA":
    case "M_FoliageB":
      return { pair: lib.foliage, bump: 0.045 };
    default:
      return null;
  }
}

export class TerrainWorld {
  readonly group = new THREE.Group();
  readonly ready: Promise<void>;
  readonly terrainMeshes: THREE.Object3D[] = [];
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly textures: StylizedTextureLibrary;
  private readonly waterMat: THREE.ShaderMaterial;
  private readonly grassMesh: THREE.InstancedMesh;
  private readonly flowersMesh: THREE.InstancedMesh;
  private rowboat: THREE.Object3D | null = null;
  private rowboatBaseY = -0.26;
  private readonly ripples: Array<{ mesh: THREE.Mesh; age: number; maxAge: number; active: boolean }> = [];
  private rippleCursor = 0;
  private currentPreset: ScenePreset = "cozy-cabin";
  private currentRoomTheme: RoomTheme = "warm-wood";
  private currentTime: TimeOfDay = "afternoon";

  constructor() {
    this.group.name = "terrain-world";
    this.textures = createStylizedTextures();

    // Rich coastal ocean shader: 3-tier depth gradient + shallow caustics + shoreline foam + sun glints
    const waterGeo = new THREE.CircleGeometry(82, 56);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMat = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
        uShallowColor: { value: new THREE.Color(0x52d1d9) },
        uWaterColor: { value: new THREE.Color(0x2ca9c4) },
        uDeepColor: { value: new THREE.Color(0x165f87) },
        uFoamColor: { value: new THREE.Color(0xf4fcff) },
        uHorizonColor: { value: new THREE.Color(0xd5ecf9) },
        uSunDir: { value: new THREE.Vector3(0.5, 0.72, 0.4).normalize() },
      },
      vertexShader: `
        uniform float uTime;
        varying vec2 vXZ;
        varying float vWave;
        varying vec3 vWorldPos;
        void main() {
          vec3 p = position;
          float wave = sin(p.x * 0.25 + uTime * 1.1) * cos(p.z * 0.22 + uTime * 0.85) * 0.05;
          p.y += wave;
          vXZ = p.xz;
          vWave = wave;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uShallowColor;
        uniform vec3 uWaterColor;
        uniform vec3 uDeepColor;
        uniform vec3 uFoamColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        varying vec2 vXZ;
        varying float vWave;
        varying vec3 vWorldPos;
        void main() {
          float r = length(vXZ);
          float shore = smoothstep(10.8, 15.8, r);
          float deep = smoothstep(15.5, 38.0, r);
          vec3 col = mix(uShallowColor, uWaterColor, shore);
          col = mix(col, uDeepColor, deep);

          // Procedural animated shallow-water caustic net near the cove rim
          float caustMask = 1.0 - smoothstep(11.4, 18.8, r);
          vec2 cUv = vXZ * 0.62;
          float c1 = sin(cUv.x * 2.4 + uTime * 1.1 + sin(cUv.y * 1.9 - uTime * 0.7));
          float c2 = cos(cUv.y * 2.6 - uTime * 0.9 + cos(cUv.x * 2.1 + uTime * 0.6));
          float caustic = smoothstep(0.68, 1.0, (c1 * c2 + 1.0) * 0.5) * caustMask * 0.34;
          col += uFoamColor * caustic;

          // Organic shoreline foam rings
          float ang = atan(vXZ.y, vXZ.x);
          float ring1 = smoothstep(0.20, 0.0, abs(r - 12.1 + sin(ang * 5.0 + uTime * 1.3) * 0.28));
          float ring2 = smoothstep(0.24, 0.0, abs(r - 13.05 - sin(uTime * 1.1 + r * 0.8) * 0.18)) * 0.45;
          float ring3 = smoothstep(0.16, 0.0, abs(length(vXZ - vec2(2.45, 10.45)) - 1.25 - sin(uTime * 2.0) * 0.08)) * 0.42;

          // Sun specular sparkle glints
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 N = normalize(vec3(cos(vXZ.x * 0.4 + uTime) * 0.06, 1.0, sin(vXZ.y * 0.4 + uTime * 0.8) * 0.06));
          vec3 H = normalize(normalize(uSunDir) + V);
          float spec = pow(max(dot(N, H), 0.0), 48.0) * 0.48;
          float crest = smoothstep(0.036, 0.05, vWave) * 0.16;

          col = mix(col, uFoamColor, clamp(ring1 * 0.80 + ring2 + ring3 + crest, 0.0, 0.86));
          col += vec3(1.0, 0.96, 0.88) * spec;
          float horizonFade = smoothstep(24.0, 68.0, r);
          col = mix(col, uHorizonColor, horizonFade);
          float alpha = mix(0.78, 0.98, deep);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const water = new THREE.Mesh(waterGeo, this.waterMat);
    water.position.y = -0.34;
    water.receiveShadow = false;
    this.group.add(water);

    // Instanced swaying grass tufts & tiny pastel wildflowers
    const tuftGeo = new THREE.ConeGeometry(0.052, 0.26, 5);
    tuftGeo.translate(0, 0.13, 0);
    const tuftMat = new THREE.MeshStandardMaterial({ color: 0x6eb860, roughness: 0.86 });
    const flowerGeo = new THREE.SphereGeometry(0.056, 6, 5);
    flowerGeo.scale(1.15, 0.55, 1.15);
    const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.68 });

    const tuftCount = 175;
    const flowerCount = 68;
    this.grassMesh = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
    this.flowersMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
    this.scatterMeadow(tuftCount, flowerCount);
    this.group.add(this.grassMesh, this.flowersMesh);

    // Tap-to-move expanding ground ripple pool
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.28, 0.024, 6, 28),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
      this.group.add(ring);
      this.ripples.push({ mesh: ring, age: 0, maxAge: 0.72, active: false });
    }

    // Load Blender-generated 3D island GLB (with TEXCOORD_0 + COLOR_0 AO)
    this.ready = loadGlbFromUrl(worldIslandUrl)
      .then(gltfRoot => {
        gltfRoot.traverse(obj => {
          if (!(obj as THREE.Mesh).isMesh) return;
          const mesh = obj as THREE.Mesh;
          const hasVColor = Boolean(mesh.geometry.attributes.color);
          const hasUv = Boolean(mesh.geometry.attributes.uv);
          mesh.castShadow = mesh.name !== "Terrain_Island";
          mesh.receiveShadow = true;

          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          const replaced = mats.map(raw => {
            const name = raw.name || "";
            if (this.materials.has(name)) return this.materials.get(name)!;
            const std = (raw as THREE.MeshStandardMaterial).clone();
            const isSpecial =
              name === "M_GlassTint" || name === "M_LanternGlow" || name === "M_HoloAccent" || name === "M_WindowGlow";

            if (hasVColor && !isSpecial) {
              std.vertexColors = true;
            }
            if (hasUv) {
              const texEntry = textureForMaterial(name, this.textures);
              if (texEntry) {
                std.map = texEntry.pair.map;
                std.bumpMap = texEntry.pair.bumpMap;
                std.bumpScale = texEntry.bump;
              }
            }
            if (name === "M_GlassTint") {
              std.transparent = true;
              std.opacity = 0.44;
              std.depthWrite = false;
              std.side = THREE.DoubleSide;
            } else if (name === "M_LanternGlow" || name === "M_HoloAccent" || name === "M_WindowGlow") {
              std.emissive.copy(std.color);
              std.emissiveIntensity = name === "M_WindowGlow" ? 0.65 : 1.1;
            }
            std.needsUpdate = true;
            this.materials.set(name, std);
            return std;
          });
          mesh.material = Array.isArray(mesh.material) ? replaced : replaced[0];

          if (
            mesh.name.includes("Terrain_Island") ||
            mesh.name.includes("Env_PlazaAndPaths") ||
            (mesh.parent && mesh.parent.name.includes("Env_PlazaAndPaths"))
          ) {
            this.terrainMeshes.push(mesh);
          }
        });
        const boat = gltfRoot.getObjectByName("Prop_Rowboat");
        if (boat) {
          this.rowboat = boat;
          this.rowboatBaseY = boat.position.y;
        }
        this.group.add(gltfRoot);
        this.applyTheme(this.currentPreset, this.currentRoomTheme, this.currentTime);
      })
      .catch(err => {
        console.error("[TerrainWorld] Failed to load world_island.glb:", err);
      });
  }

  private scatterMeadow(tuftCount: number, flowerCount: number): void {
    let seed = 9187;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const dummy = new THREE.Object3D();
    const flowerColors = [0xffebd2, 0xffb3c1, 0xfde047, 0xc4b5fd, 0x99f6e4];
    const tmpColor = new THREE.Color();

    let placed = 0;
    let attempts = 0;
    while (placed < tuftCount && attempts < 1600) {
      attempts++;
      const a = rnd() * Math.PI * 2;
      const r = 5.3 + rnd() * 5.0;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (Math.abs(x) < 1.3 && z > 6.8) continue;
      if (Math.hypot(x - -4.6, z - -4.0) < 3.6) continue;
      if (Math.hypot(x - 4.8, z - -3.6) < 4.0) continue;
      if (OBSTACLES.some(o => Math.hypot(x - o.x, z - o.z) < o.r + 0.35)) continue;
      const y = sampleTerrainY(x, z);
      if (y < -0.08) continue;
      dummy.position.set(x, y, z);
      dummy.rotation.set((rnd() - 0.5) * 0.25, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.25);
      const s = 0.72 + rnd() * 0.65;
      dummy.scale.set(s, s * (0.8 + rnd() * 0.5), s);
      dummy.updateMatrix();
      this.grassMesh.setMatrixAt(placed, dummy.matrix);
      placed++;
    }
    this.grassMesh.count = placed;
    this.grassMesh.instanceMatrix.needsUpdate = true;

    let fPlaced = 0;
    attempts = 0;
    while (fPlaced < flowerCount && attempts < 900) {
      attempts++;
      const a = rnd() * Math.PI * 2;
      const r = 5.4 + rnd() * 4.5;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (Math.abs(x) < 1.4 && z > 6.8) continue;
      if (Math.hypot(x - -4.6, z - -4.0) < 3.7) continue;
      if (Math.hypot(x - 4.8, z - -3.6) < 4.1) continue;
      if (OBSTACLES.some(o => Math.hypot(x - o.x, z - o.z) < o.r + 0.45)) continue;
      const y = sampleTerrainY(x, z);
      if (y < -0.05) continue;
      dummy.position.set(x, y + 0.08, z);
      dummy.rotation.set(0, rnd() * Math.PI * 2, 0);
      dummy.scale.setScalar(0.85 + rnd() * 0.45);
      dummy.updateMatrix();
      this.flowersMesh.setMatrixAt(fPlaced, dummy.matrix);
      tmpColor.setHex(flowerColors[fPlaced % flowerColors.length]);
      this.flowersMesh.setColorAt(fPlaced, tmpColor);
      fPlaced++;
    }
    this.flowersMesh.count = fPlaced;
    this.flowersMesh.instanceMatrix.needsUpdate = true;
    if (this.flowersMesh.instanceColor) this.flowersMesh.instanceColor.needsUpdate = true;
  }

  applyTheme(preset: ScenePreset, roomTheme: RoomTheme, timeOfDay: TimeOfDay): void {
    this.currentPreset = preset;
    this.currentRoomTheme = roomTheme;
    this.currentTime = timeOfDay;

    const palette =
      preset === "ai-office" || roomTheme === "midnight-studio"
        ? STARLIGHT_FOUNDRY_THEME
        : roomTheme === "nordic-mist"
          ? NORDIC_COVE_THEME
          : WARM_COVE_THEME;

    const isDark = timeOfDay === "night" || timeOfDay === "evening";
    const isStarlight = preset === "ai-office" || roomTheme === "midnight-studio";

    for (const [key, hex] of Object.entries(palette) as Array<[keyof ThemeColors, number]>) {
      const mat = this.materials.get(key);
      if (!mat) continue;
      mat.color.setHex(hex);
      if (key === "M_LanternGlow") {
        mat.emissive.setHex(hex);
        mat.emissiveIntensity = isDark ? 2.5 : 0.75;
      } else if (key === "M_WindowGlow") {
        mat.emissive.setHex(hex);
        mat.emissiveIntensity = isDark ? 2.1 : 0.35;
      } else if (key === "M_HoloAccent") {
        mat.emissive.setHex(isStarlight ? 0x22d3ee : 0x38bdf8);
        mat.emissiveIntensity = isStarlight ? (isDark ? 2.5 : 1.45) : isDark ? 1.55 : 0.6;
      }
    }
    (this.grassMesh.material as THREE.MeshStandardMaterial).color.setHex(
      isStarlight ? 0x2e7d70 : roomTheme === "nordic-mist" ? 0x7ba88d : 0x6eb860,
    );
  }

  getFoliageTextures(): TexturePair {
    return this.textures.foliage;
  }

  setWaterPalette(waterHex: number, foamHex: number, sunDir?: THREE.Vector3, horizonHex?: number): void {
    this.waterMat.uniforms.uWaterColor.value.setHex(waterHex);
    this.waterMat.uniforms.uShallowColor.value.setHex(waterHex).lerp(new THREE.Color(0x6ee7e0), 0.36);
    this.waterMat.uniforms.uDeepColor.value.setHex(waterHex).multiplyScalar(0.55);
    this.waterMat.uniforms.uFoamColor.value.setHex(foamHex);
    if (horizonHex !== undefined) this.waterMat.uniforms.uHorizonColor.value.setHex(horizonHex);
    if (sunDir) this.waterMat.uniforms.uSunDir.value.copy(sunDir).normalize();
  }

  spawnMoveRipple(x: number, y: number, z: number, colorHex = 0x22d3ee): void {
    const r = this.ripples[this.rippleCursor % this.ripples.length];
    this.rippleCursor++;
    r.active = true;
    r.age = 0;
    r.mesh.visible = true;
    r.mesh.position.set(x, y + 0.045, z);
    r.mesh.scale.setScalar(0.45);
    const mat = r.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(colorHex);
    mat.opacity = 0.88;
  }

  update(dt: number, nowSec: number): void {
    this.waterMat.uniforms.uTime.value = nowSec;
    if (this.rowboat) {
      this.rowboat.position.y = this.rowboatBaseY + Math.sin(nowSec * 1.45) * 0.045;
      this.rowboat.rotation.x = Math.sin(nowSec * 1.15 + 0.6) * 0.036;
      this.rowboat.rotation.z = Math.cos(nowSec * 1.32) * 0.042;
    }
    for (const r of this.ripples) {
      if (!r.active) continue;
      r.age += dt;
      const p = r.age / r.maxAge;
      if (p >= 1) {
        r.active = false;
        r.mesh.visible = false;
      } else {
        r.mesh.scale.setScalar(0.45 + p * 2.1);
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85;
      }
    }
  }
}
