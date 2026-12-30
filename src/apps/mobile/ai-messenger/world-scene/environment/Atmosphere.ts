import * as THREE from "three";
import type { ScenePreset, TimeOfDay } from "../../domain/world.ts";

export interface AtmosphereMood {
  skyTop: number;
  skyMid: number;
  skyBot: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  sunDir: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  envIntensity: number;
  exposure: number;
  lampColor: number;
  lampIntensity: number;
  rimColor: number;
  cloudColor: number;
  starOpacity: number;
  fireflyOpacity: number;
  moteOpacity: number;
  haloOpacity: number;
  waterColor: number;
  waterFoam: number;
  sunDiscOpacity: number;
  moonDiscOpacity: number;
  campfireLight: number;
  holoLight: number;
  cabinLight: number;
}

const WARM_MOODS: Record<TimeOfDay, AtmosphereMood> = {
  morning: {
    skyTop: 0x56a3e3,
    skyMid: 0xb9ddf8,
    skyBot: 0xffedd1,
    fogColor: 0xe3eef5,
    fogDensity: 0.0105,
    sunColor: 0xfff0cc,
    sunIntensity: 2.15,
    sunDir: [14, 15, 8],
    hemiSky: 0xd4ecff,
    hemiGround: 0x809c62,
    hemiIntensity: 0.96,
    envIntensity: 0.50,
    exposure: 1.0,
    lampColor: 0xffd180,
    lampIntensity: 0.25,
    rimColor: 0xfff3d1,
    cloudColor: 0xfff9f0,
    starOpacity: 0.0,
    fireflyOpacity: 0.0,
    moteOpacity: 0.45,
    haloOpacity: 0.14,
    waterColor: 0x36b2c7,
    waterFoam: 0xeefbff,
    sunDiscOpacity: 0.92,
    moonDiscOpacity: 0.0,
    campfireLight: 0.45,
    holoLight: 0.3,
    cabinLight: 0.25,
  },
  afternoon: {
    skyTop: 0x3a8fd9,
    skyMid: 0x97cef8,
    skyBot: 0xe7f4ff,
    fogColor: 0xd5ecf9,
    fogDensity: 0.009,
    sunColor: 0xfff3da,
    sunIntensity: 2.0,
    sunDir: [12, 18, 9],
    hemiSky: 0xd6edff,
    hemiGround: 0x76995d,
    hemiIntensity: 0.94,
    envIntensity: 0.48,
    exposure: 0.98,
    lampColor: 0xffd180,
    lampIntensity: 0.12,
    rimColor: 0xdcf4ff,
    cloudColor: 0xffffff,
    starOpacity: 0.0,
    fireflyOpacity: 0.0,
    moteOpacity: 0.34,
    haloOpacity: 0.08,
    waterColor: 0x2ba4c2,
    waterFoam: 0xf4fcff,
    sunDiscOpacity: 0.95,
    moonDiscOpacity: 0.0,
    campfireLight: 0.35,
    holoLight: 0.32,
    cabinLight: 0.18,
  },
  evening: {
    skyTop: 0x363b73,
    skyMid: 0x9e5e80,
    skyBot: 0xfcab75,
    fogColor: 0xc99482,
    fogDensity: 0.0125,
    sunColor: 0xff9e61,
    sunIntensity: 1.9,
    sunDir: [-15, 7.2, 9],
    hemiSky: 0xffc09d,
    hemiGround: 0x544033,
    hemiIntensity: 0.88,
    envIntensity: 0.38,
    exposure: 1.0,
    lampColor: 0xffb857,
    lampIntensity: 2.2,
    rimColor: 0xffbd80,
    cloudColor: 0xffcca8,
    starOpacity: 0.42,
    fireflyOpacity: 0.72,
    moteOpacity: 0.16,
    haloOpacity: 0.56,
    waterColor: 0x2e5e82,
    waterFoam: 0xffe0c4,
    sunDiscOpacity: 0.76,
    moonDiscOpacity: 0.28,
    campfireLight: 2.6,
    holoLight: 1.35,
    cabinLight: 1.65,
  },
  night: {
    skyTop: 0x0b142c,
    skyMid: 0x192a52,
    skyBot: 0x2d416b,
    fogColor: 0x1a2947,
    fogDensity: 0.0145,
    sunColor: 0xa6c4ff,
    sunIntensity: 1.02,
    sunDir: [-10, 14, -9],
    hemiSky: 0x486aa6,
    hemiGround: 0x2e2c36,
    hemiIntensity: 0.90,
    envIntensity: 0.26,
    exposure: 1.06,
    lampColor: 0xffc66e,
    lampIntensity: 3.3,
    rimColor: 0x8cc2ff,
    cloudColor: 0x4a5f8c,
    starOpacity: 0.96,
    fireflyOpacity: 0.95,
    moteOpacity: 0.0,
    haloOpacity: 0.78,
    waterColor: 0x142f54,
    waterFoam: 0x8fbce6,
    sunDiscOpacity: 0.0,
    moonDiscOpacity: 0.95,
    campfireLight: 3.2,
    holoLight: 2.1,
    cabinLight: 2.2,
  },
};

const STARLIGHT_MOODS: Record<TimeOfDay, AtmosphereMood> = {
  morning: {
    ...WARM_MOODS.morning,
    skyTop: 0x3c6da8,
    skyMid: 0x84b6dc,
    skyBot: 0xd9e8f5,
    fogColor: 0xcbe0f0,
    sunColor: 0xe6f2ff,
    sunIntensity: 2.05,
    rimColor: 0x7dd3fc,
    waterColor: 0x1e7699,
    holoLight: 1.1,
  },
  afternoon: {
    ...WARM_MOODS.afternoon,
    skyTop: 0x2b5a94,
    skyMid: 0x6ea6d4,
    skyBot: 0xcce2f5,
    fogColor: 0xbad6ec,
    sunColor: 0xf0f7ff,
    sunIntensity: 2.1,
    rimColor: 0x67e8f9,
    waterColor: 0x1c6f94,
    holoLight: 1.2,
  },
  evening: {
    ...WARM_MOODS.evening,
    skyTop: 0x191d42,
    skyMid: 0x41326e,
    skyBot: 0x8f5b9e,
    fogColor: 0x3a2f63,
    sunColor: 0xc4b5fd,
    sunIntensity: 1.55,
    lampColor: 0x38bdf8,
    lampIntensity: 2.6,
    rimColor: 0x67e8f9,
    cloudColor: 0x6e599c,
    starOpacity: 0.78,
    fireflyOpacity: 0.88,
    haloOpacity: 0.68,
    waterColor: 0x183863,
    campfireLight: 2.2,
    holoLight: 2.4,
    cabinLight: 1.6,
  },
  night: {
    skyTop: 0x060a18,
    skyMid: 0x0f1a38,
    skyBot: 0x1c2954,
    fogColor: 0x101a33,
    fogDensity: 0.0145,
    sunColor: 0x93c5fd,
    sunIntensity: 1.1,
    sunDir: [-11, 15, -10],
    hemiSky: 0x3d5e9e,
    hemiGround: 0x212438,
    hemiIntensity: 0.96,
    envIntensity: 0.28,
    exposure: 1.08,
    lampColor: 0x38bdf8,
    lampIntensity: 3.4,
    rimColor: 0x67e8f9,
    cloudColor: 0x293b6b,
    starOpacity: 1.0,
    fireflyOpacity: 1.0,
    moteOpacity: 0.0,
    haloOpacity: 0.86,
    waterColor: 0x0f2547,
    waterFoam: 0x67e8f9,
    sunDiscOpacity: 0.0,
    moonDiscOpacity: 1.0,
    campfireLight: 2.8,
    holoLight: 3.2,
    cabinLight: 2.1,
  },
};

export class Atmosphere {
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly campfirePointLight: THREE.PointLight;
  readonly holoPointLight: THREE.PointLight;
  readonly cabinPointLight: THREE.PointLight;
  readonly localLampPos = new THREE.Vector3(1.6, 1.8, -1.6);
  readonly localLampColor = new THREE.Color(0xffc873);
  readonly rimColor = new THREE.Color(0xdcf4ff);
  lampIntensity = 0.2;
  haloOpacity = 0.1;

  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly skyUniforms: {
    topColor: { value: THREE.Color };
    midColor: { value: THREE.Color };
    botColor: { value: THREE.Color };
    sunDir: { value: THREE.Vector3 };
    sunOpacity: { value: number };
    moonOpacity: { value: number };
  };
  private readonly starsMat: THREE.PointsMaterial;
  private readonly cloudMat: THREE.MeshStandardMaterial;
  private readonly cloudsGroup = new THREE.Group();
  private readonly firefliesMat: THREE.PointsMaterial;
  private readonly firefliesGeo: THREE.BufferGeometry;
  private readonly fireflyPhases: Float32Array;
  private readonly motesMat: THREE.PointsMaterial;
  private readonly motesGeo: THREE.BufferGeometry;
  private readonly motePhases: Float32Array;
  private readonly fog: THREE.FogExp2;
  private readonly sunOffset = new THREE.Vector3(12, 18, 9);
  private currentPreset: ScenePreset = "cozy-cabin";
  private currentTime: TimeOfDay = "afternoon";
  private targetMood: AtmosphereMood = WARM_MOODS.afternoon;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, glowTex: THREE.CanvasTexture) {
    this.scene = scene;
    this.renderer = renderer;

    this.fog = new THREE.FogExp2(0xd5ecf9, 0.009);
    scene.fog = this.fog;

    this.skyUniforms = {
      topColor: { value: new THREE.Color(0x3a8fd9) },
      midColor: { value: new THREE.Color(0x97cef8) },
      botColor: { value: new THREE.Color(0xe7f4ff) },
      sunDir: { value: new THREE.Vector3(0.5, 0.72, 0.4).normalize() },
      sunOpacity: { value: 0.9 },
      moonOpacity: { value: 0.0 },
    };
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(95, 28, 18),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: this.skyUniforms,
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 topColor;
          uniform vec3 midColor;
          uniform vec3 botColor;
          uniform vec3 sunDir;
          uniform float sunOpacity;
          uniform float moonOpacity;
          varying vec3 vDir;
          void main() {
            float h = clamp(vDir.y, 0.0, 1.0);
            vec3 col = mix(botColor, midColor, smoothstep(0.0, 0.34, h));
            col = mix(col, topColor, smoothstep(0.28, 0.88, h));
            float sd = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
            float sunDisc = smoothstep(0.9965, 0.999, sd) * sunOpacity;
            float sunHalo = pow(sd, 12.0) * 0.28 * sunOpacity;
            float moonDisc = smoothstep(0.9972, 0.9992, sd) * moonOpacity;
            float moonHalo = pow(sd, 18.0) * 0.20 * moonOpacity;
            col += vec3(1.0, 0.94, 0.78) * (sunDisc * 1.15 + sunHalo);
            col += vec3(0.76, 0.87, 1.0) * (moonDisc * 1.05 + moonHalo);
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    );
    scene.add(sky);

    // Soft glowing stars
    const starCount = 240;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = ((i * 137.508) % 360) * (Math.PI / 180);
      const y = 0.14 + ((i * 0.6180339) % 1) * 0.84;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const dist = 76;
      starPos[i * 3] = Math.cos(theta) * r * dist;
      starPos[i * 3 + 1] = y * dist;
      starPos[i * 3 + 2] = Math.sin(theta) * r * dist;
    }
    const starsGeo = new THREE.BufferGeometry();
    starsGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    this.starsMat = new THREE.PointsMaterial({
      color: 0xf1f5ff,
      map: glowTex,
      size: 4.5,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    });
    scene.add(new THREE.Points(starsGeo, this.starsMat));

    // Stylized drifting clouds tinted by time-of-day
    this.cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0,
      transparent: true,
      opacity: 0.88,
    });
    const puffGeo = new THREE.SphereGeometry(1, 10, 8);
    for (let i = 0; i < 8; i++) {
      const cluster = new THREE.Group();
      const ang = (i / 8) * Math.PI * 2;
      const rad = 26 + (i % 3) * 8;
      cluster.position.set(Math.cos(ang) * rad, 13.5 + (i % 3) * 2.8, Math.sin(ang) * rad);
      cluster.scale.setScalar(0.9 + (i % 2) * 0.35);
      for (const [ox, oy, oz, sx, sy, sz] of [
        [0, 0, 0, 2.2, 1.05, 1.4],
        [-1.6, -0.2, 0.2, 1.4, 0.78, 1.1],
        [1.5, -0.15, -0.2, 1.5, 0.85, 1.15],
      ] as const) {
        const m = new THREE.Mesh(puffGeo, this.cloudMat);
        m.position.set(ox, oy, oz);
        m.scale.set(sx, sy, sz);
        cluster.add(m);
      }
      cluster.userData.baseAngle = ang;
      cluster.userData.radius = rad;
      cluster.userData.speed = 0.014 + (i % 3) * 0.006;
      this.cloudsGroup.add(cluster);
    }
    scene.add(this.cloudsGroup);

    // Directional Sun / Moon light with shadow frustum tracking Bifang
    this.sunLight = new THREE.DirectionalLight(0xfff3da, 2.0);
    this.sunLight.position.set(12, 18, 9);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 52;
    const frustum = 15.0;
    this.sunLight.shadow.camera.left = -frustum;
    this.sunLight.shadow.camera.right = frustum;
    this.sunLight.shadow.camera.top = frustum;
    this.sunLight.shadow.camera.bottom = -frustum;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    scene.add(this.sunLight, this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0xd6edff, 0x76995d, 0.94);
    scene.add(this.hemiLight);

    // 3 Real-time Local Atmosphere PointLights (no shadows, smooth distance falloff)
    this.campfirePointLight = new THREE.PointLight(0xff9238, 0.35, 9.5, 1.6);
    this.campfirePointLight.position.set(-3.6, 0.9, 4.8);
    this.holoPointLight = new THREE.PointLight(0x38bdf8, 0.32, 9.0, 1.6);
    this.holoPointLight.position.set(1.6, 1.85, -1.6);
    this.cabinPointLight = new THREE.PointLight(0xffcf7a, 0.18, 8.5, 1.6);
    this.cabinPointLight.position.set(-4.6, 2.2, -3.5);
    scene.add(this.campfirePointLight, this.holoPointLight, this.cabinPointLight);

    // Floating night fireflies
    const ffCount = 38;
    const ffPos = new Float32Array(ffCount * 3);
    this.fireflyPhases = new Float32Array(ffCount);
    for (let i = 0; i < ffCount; i++) {
      const a = (i / ffCount) * Math.PI * 2 * 3.1;
      const r = 2.2 + ((i * 7.3) % 8.4);
      ffPos[i * 3] = Math.cos(a) * r;
      ffPos[i * 3 + 1] = 0.65 + (i % 5) * 0.45;
      ffPos[i * 3 + 2] = Math.sin(a) * r;
      this.fireflyPhases[i] = i * 1.17;
    }
    this.firefliesGeo = new THREE.BufferGeometry();
    this.firefliesGeo.setAttribute("position", new THREE.BufferAttribute(ffPos, 3));
    this.firefliesMat = new THREE.PointsMaterial({
      color: 0xffe484,
      map: glowTex,
      size: 0.42,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    scene.add(new THREE.Points(this.firefliesGeo, this.firefliesMat));

    // Gentle sunlit pollen/dust motes
    const moteCount = 30;
    const motePos = new Float32Array(moteCount * 3);
    this.motePhases = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i++) {
      const a = i * 2.39996;
      const r = 1.5 + ((i * 3.7) % 8.5);
      motePos[i * 3] = Math.cos(a) * r;
      motePos[i * 3 + 1] = 0.8 + (i % 6) * 0.55;
      motePos[i * 3 + 2] = Math.sin(a) * r;
      this.motePhases[i] = i * 0.83;
    }
    this.motesGeo = new THREE.BufferGeometry();
    this.motesGeo.setAttribute("position", new THREE.BufferAttribute(motePos, 3));
    this.motesMat = new THREE.PointsMaterial({
      color: 0xfff8df,
      map: glowTex,
      size: 0.26,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    scene.add(new THREE.Points(this.motesGeo, this.motesMat));

    this.apply(this.currentPreset, this.currentTime, true);
  }

  getMood(): AtmosphereMood {
    return this.targetMood;
  }

  getSunDirection(): THREE.Vector3 {
    return this.skyUniforms.sunDir.value;
  }

  apply(preset: ScenePreset, timeOfDay: TimeOfDay, immediate = false): AtmosphereMood {
    this.currentPreset = preset;
    this.currentTime = timeOfDay;
    const bank = preset === "ai-office" ? STARLIGHT_MOODS : WARM_MOODS;
    const m = bank[timeOfDay];
    this.targetMood = m;
    this.sunOffset.set(m.sunDir[0], m.sunDir[1], m.sunDir[2]);
    this.skyUniforms.sunDir.value.copy(this.sunOffset).normalize();

    if (immediate) {
      this.skyUniforms.topColor.value.setHex(m.skyTop);
      this.skyUniforms.midColor.value.setHex(m.skyMid);
      this.skyUniforms.botColor.value.setHex(m.skyBot);
      this.skyUniforms.sunOpacity.value = m.sunDiscOpacity;
      this.skyUniforms.moonOpacity.value = m.moonDiscOpacity;
      this.fog.color.setHex(m.fogColor);
      this.fog.density = m.fogDensity;
      this.sunLight.color.setHex(m.sunColor);
      this.sunLight.intensity = m.sunIntensity;
      this.hemiLight.color.setHex(m.hemiSky);
      this.hemiLight.groundColor.setHex(m.hemiGround);
      this.hemiLight.intensity = m.hemiIntensity;
      this.cloudMat.color.setHex(m.cloudColor);
      this.scene.environmentIntensity = m.envIntensity;
      this.renderer.toneMappingExposure = m.exposure;
      this.localLampColor.setHex(m.lampColor);
      this.rimColor.setHex(m.rimColor);
      this.lampIntensity = m.lampIntensity;
      this.haloOpacity = m.haloOpacity;
      this.campfirePointLight.intensity = m.campfireLight;
      this.holoPointLight.intensity = m.holoLight;
      this.cabinPointLight.intensity = m.cabinLight;
      this.starsMat.opacity = m.starOpacity;
      this.firefliesMat.opacity = m.fireflyOpacity;
      this.motesMat.opacity = m.moteOpacity;
      this.firefliesMat.color.setHex(preset === "ai-office" ? 0x67e8f9 : 0xffe484);
    }
    return m;
  }

  update(dt: number, nowSec: number, focusPos: THREE.Vector3): void {
    const m = this.targetMood;
    const k = Math.min(1, dt * 3.8);
    this.skyUniforms.topColor.value.lerp(new THREE.Color(m.skyTop), k);
    this.skyUniforms.midColor.value.lerp(new THREE.Color(m.skyMid), k);
    this.skyUniforms.botColor.value.lerp(new THREE.Color(m.skyBot), k);
    this.skyUniforms.sunOpacity.value += (m.sunDiscOpacity - this.skyUniforms.sunOpacity.value) * k;
    this.skyUniforms.moonOpacity.value += (m.moonDiscOpacity - this.skyUniforms.moonOpacity.value) * k;
    this.fog.color.lerp(new THREE.Color(m.fogColor), k);
    this.fog.density += (m.fogDensity - this.fog.density) * k;
    this.sunLight.color.lerp(new THREE.Color(m.sunColor), k);
    this.sunLight.intensity += (m.sunIntensity - this.sunLight.intensity) * k;
    this.hemiLight.color.lerp(new THREE.Color(m.hemiSky), k);
    this.hemiLight.groundColor.lerp(new THREE.Color(m.hemiGround), k);
    this.hemiLight.intensity += (m.hemiIntensity - this.hemiLight.intensity) * k;
    this.cloudMat.color.lerp(new THREE.Color(m.cloudColor), k);
    this.scene.environmentIntensity += (m.envIntensity - this.scene.environmentIntensity) * k;
    this.renderer.toneMappingExposure += (m.exposure - this.renderer.toneMappingExposure) * k;
    this.localLampColor.lerp(new THREE.Color(m.lampColor), k);
    this.rimColor.lerp(new THREE.Color(m.rimColor), k);
    this.lampIntensity += (m.lampIntensity - this.lampIntensity) * k;
    this.haloOpacity += (m.haloOpacity - this.haloOpacity) * k;
    this.starsMat.opacity += (m.starOpacity - this.starsMat.opacity) * k;
    this.firefliesMat.opacity += (m.fireflyOpacity - this.firefliesMat.opacity) * k;
    this.motesMat.opacity += (m.moteOpacity - this.motesMat.opacity) * k;
    this.firefliesMat.color.setHex(this.currentPreset === "ai-office" ? 0x67e8f9 : 0xffe484);

    // Subtle organic flicker on campfire & gentle pulse on hologram light
    const flicker = 0.88 + Math.sin(nowSec * 9.5) * 0.08 + Math.cos(nowSec * 14.2) * 0.06;
    this.campfirePointLight.intensity += (m.campfireLight * flicker - this.campfirePointLight.intensity) * Math.min(1, dt * 10);
    this.holoPointLight.intensity += (m.holoLight * (0.9 + Math.sin(nowSec * 2.2) * 0.1) - this.holoPointLight.intensity) * k;
    this.cabinPointLight.intensity += (m.cabinLight - this.cabinPointLight.intensity) * k;

    this.sunLight.target.position.set(focusPos.x * 0.45, 0, focusPos.z * 0.45);
    this.sunLight.position.copy(this.sunLight.target.position).add(this.sunOffset);

    for (const c of this.cloudsGroup.children) {
      const base = c.userData.baseAngle as number;
      const rad = c.userData.radius as number;
      const spd = c.userData.speed as number;
      const a = base + nowSec * spd;
      c.position.x = Math.cos(a) * rad;
      c.position.z = Math.sin(a) * rad;
      c.rotation.y = -a;
    }

    const ff = this.firefliesGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < ff.count; i++) {
      const ph = this.fireflyPhases[i];
      ff.setY(i, ff.getY(i) + Math.sin(nowSec * 1.3 + ph) * dt * 0.14);
    }
    ff.needsUpdate = true;

    const mt = this.motesGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < mt.count; i++) {
      const ph = this.motePhases[i];
      mt.setY(i, mt.getY(i) + Math.sin(nowSec * 0.75 + ph) * dt * 0.06);
    }
    mt.needsUpdate = true;
  }
}
