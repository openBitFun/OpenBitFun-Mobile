import { passage, span } from "./passage.ts";
import * as THREE from "three";
import { CabinLife, bakeLife } from "./cabinLife.ts";
import { furnishStations, stations } from "./cabinStations.ts";
import { createPaws } from "./paws.ts";
import { createCabinProps } from "./cabinProps.ts";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type {
  AppToWorldMessage,
  BifangWorldActivity,
  CabinMarkers,
  RoomId,
  RoomTheme,
  ScenePreset,
  TimeOfDay,
  WorldInteractTarget,
  WorldSnapshot,
  WorldToAppMessage,
} from "../domain/world.ts";
import { BIFANG_COLORS, type BifangColor } from "../domain/appearance.ts";
import { createCadence } from "./cadence.ts";
import { PET_DURATION, CELEBRATE_DURATION, sampleGesture } from "./motion.ts";
import { finishCabin, linen } from "./cabinLight.ts";
import { drawWindow, furnishCabin, ginghamTexture, mirrorTexture, quiltGeometry } from "./cabin.ts";
import { createBifangRig } from "./bifang.ts";
import { createMorphologyAsset, type MorphologyVariant } from "./morphology.ts";
import { createAgentNpcManager, createBifangChibiVisual, type AgentNpcDefinition } from "./npc.ts";
import { buildAiOfficeScene } from "./office.ts";

type MorphSceneId = "wind-platform" | "root-canopy" | "nest-cave" | "river-crossing" | "star-archipelago";

declare global {
  interface Window {
    nsh?: { postMessage: (data: string) => void };
    __BIFANG_WORLD_PREVIEW__?: boolean;
    __worldDebug?: {
      dispatch: (msg: AppToWorldMessage) => void;
      getSnapshot: () => WorldSnapshot;
      setCloseup?: (enabled: boolean) => void;
      getPose?: () => { bifang: number[]; target: number[]; roomX: number; morph: boolean };
    };
  }
}

const ROOM_X: Record<RoomId, number> = {
  cabin: 0,
  studio: 0,
  garden: 0,
};

const ZONE_FOCUS: Record<RoomId, readonly [number, number, number]> = {
  cabin: [0, 0.72, 0],
  studio: [1.45, 0.72, -1.15],
  garden: [0.55, 0.52, 1.45],
};

const BIFANG_COLOR_HEX: Record<BifangColor, string> = Object.fromEntries(
  BIFANG_COLORS.map(c => [c.key, c.hex]),
) as Record<BifangColor, string>;

const MOBILE_MORPH_ZOOM: Partial<Record<MorphologyVariant, number>> = {
  crown: 0.44,
  nest: 0.50,
  orbit: 0.52,
  spine: 0.44,
  river: 0.56,
  constellation: 0.50,
  tactile: 0.56,
  book: 0.54,
  caravan: 0.48,
  cocoon: 0.50,
  archipelago: 0.50,
};

const THEME_PALETTES: Record<
  RoomTheme,
  {
    wall: number;
    wainscot: number;
    cap: number;
    floorA: string;
    floorB: string;
    trim: number;
    plinth: number;
    rugBase: string;
    rugBorder: string;
    quilt: number;
    quiltAccent: number;
    deskWood: number;
    curtain: number;
  }
> = {
  "warm-wood": {
    wall: 0xf4ecdf,
    wainscot: 0xdcc5a8,
    cap: 0xfaf7f2,
    floorA: "#c3905e",
    floorB: "#ae7b4b",
    trim: 0x6f4a2b,
    plinth: 0x4d3420,
    rugBase: "#dfd2be",
    rugBorder: "#a15a3f",
    quilt: 0xd8754e,
    quiltAccent: 0xf2e0cd,
    deskWood: 0x8b5c3a,
    curtain: 0xf5efe4,
  },
  "nordic-mist": {
    wall: 0xedf2f4,
    wainscot: 0xcbd8dd,
    cap: 0xf8fbfc,
    floorA: "#d3c3ab",
    floorB: "#c3b298",
    trim: 0x5c6d75,
    plinth: 0x3b474d,
    rugBase: "#d6e0e3",
    rugBorder: "#4e7c85",
    quilt: 0x568994,
    quiltAccent: 0xeaf1f3,
    deskWood: 0x9b8772,
    curtain: 0xf6f9fa,
  },
  "midnight-studio": {
    wall: 0x353945,
    wainscot: 0x262933,
    cap: 0x4b5161,
    floorA: "#685445",
    floorB: "#574538",
    trim: 0x1e2028,
    plinth: 0x15171d,
    rugBase: "#3c4352",
    rugBorder: "#2ec4b6",
    quilt: 0x396c76,
    quiltAccent: 0x5b6375,
    deskWood: 0x4b3b30,
    curtain: 0x4d5668,
  },
};

const TIME_ATMOSPHERES: Record<
  TimeOfDay,
  {
    bgTop: number;
    bgBottom: number;
    winSkyTop: number;
    winSkyBot: number;
    sunColor: number;
    sunIntensity: number;
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    envIntensity: number;
    lampIntensity: number;
    sunbeamOpacity: number;
    fireflyOpacity: number;
  }
> = {
  morning: {
    bgTop: 0xd9ecfb,
    bgBottom: 0xf7ead7,
    winSkyTop: 0x6db6ef,
    winSkyBot: 0xfde2b4,
    sunColor: 0xfff0d4,
    sunIntensity: 2.15,
    hemiSky: 0xeaf5ff,
    hemiGround: 0x8f7154,
    hemiIntensity: 1.05,
    envIntensity: 0.56,
    lampIntensity: 0.9,
    sunbeamOpacity: 0.14,
    fireflyOpacity: 0.0,
  },
  afternoon: {
    bgTop: 0xcbe5fb,
    bgBottom: 0xf2f0eb,
    winSkyTop: 0x72b6dc,
    winSkyBot: 0xffebbe,
    sunColor: 0xffebd0,
    sunIntensity: 2.3,
    hemiSky: 0xedf6ff,
    hemiGround: 0x94785d,
    hemiIntensity: 1.15,
    envIntensity: 0.62,
    lampIntensity: 0.6,
    sunbeamOpacity: 0.10,
    fireflyOpacity: 0.0,
  },
  evening: {
    bgTop: 0x5a5888,
    bgBottom: 0xd9ab98,
    winSkyTop: 0x433b72,
    winSkyBot: 0xf79468,
    sunColor: 0xffa06b,
    sunIntensity: 1.65,
    hemiSky: 0xffc09d,
    hemiGround: 0x5a4036,
    hemiIntensity: 0.92,
    envIntensity: 0.38,
    lampIntensity: 2.1,
    sunbeamOpacity: 0.11,
    fireflyOpacity: 0.55,
  },
  night: {
    bgTop: 0x18233d,
    bgBottom: 0x2c3b5e,
    winSkyTop: 0x0d1528,
    winSkyBot: 0x233357,
    sunColor: 0x9cbaff,
    sunIntensity: 0.85,
    hemiSky: 0x5870a6,
    hemiGround: 0x3b3029,
    hemiIntensity: 0.95,
    envIntensity: 0.25,
    lampIntensity: 3.1,
    sunbeamOpacity: 0.0,
    fireflyOpacity: 0.95,
  },
};

const STICKY_HEX: Record<WorldSnapshot["environment"]["notes"][number]["color"], string> = {
  amber: "#fbd38d",
  teal: "#81e6d9",
  coral: "#feb2b2",
  lavender: "#d6bcfa",
};

function postToApp(msg: WorldToAppMessage) {
  const payload = JSON.stringify(msg);
  if (window.nsh && typeof window.nsh.postMessage === "function") {
    window.nsh.postMessage(payload);
  }
}

function makeContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, "rgba(18, 12, 8, 0.42)");
  grad.addColorStop(0.55, "rgba(18, 12, 8, 0.14)");
  grad.addColorStop(1, "rgba(18, 12, 8, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGlowSpriteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, "rgba(255, 248, 225, 0.92)");
  grad.addColorStop(0.35, "rgba(255, 232, 185, 0.35)");
  grad.addColorStop(1, "rgba(255, 220, 160, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSunbeamTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "rgba(255, 242, 204, 0.65)");
  grad.addColorStop(0.65, "rgba(255, 242, 204, 0.18)");
  grad.addColorStop(1, "rgba(255, 242, 204, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const edge = ctx.createLinearGradient(0, 0, 256, 0);
  edge.addColorStop(0, "rgba(0,0,0,1)");
  edge.addColorStop(0.22, "rgba(0,0,0,0)");
  edge.addColorStop(0.78, "rgba(0,0,0,0)");
  edge.addColorStop(1, "rgba(0,0,0,1)");
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWoodTextures(colorA: string, colorB: string) {
  const mapCanvas = document.createElement("canvas");
  mapCanvas.width = 512;
  mapCanvas.height = 512;
  const ctx = mapCanvas.getContext("2d", { willReadFrequently: true })!;
  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bctx = bumpCanvas.getContext("2d", { willReadFrequently: true })!;

  ctx.fillStyle = colorA;
  ctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = "#8a8a8a";
  bctx.fillRect(0, 0, 512, 512);

  const plankH = 64;
  for (let row = 0; row < 8; row++) {
    ctx.fillStyle = row % 2 === 0 ? colorA : colorB;
    ctx.fillRect(0, row * plankH, 512, plankH);
    ctx.fillStyle = "rgba(42,24,10,0.20)";
    ctx.fillRect(0, row * plankH, 512, 2);
    bctx.fillStyle = "#303030";
    bctx.fillRect(0, row * plankH, 512, 2);
    const seamX = ((row * 173 + 90) % 420) + 40;
    ctx.fillRect(seamX, row * plankH, 2, plankH);
    bctx.fillRect(seamX, row * plankH, 2, plankH);

    for (let g = 0; g < 6; g++) {
      const gy = row * plankH + 10 + g * 9;
      ctx.strokeStyle = g % 2 === 0 ? "rgba(55,30,12,0.08)" : "rgba(255,235,205,0.06)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(150, gy + 5, 350, gy - 5, 512, gy);
      ctx.stroke();

      bctx.strokeStyle = g % 2 === 0 ? "#767676" : "#9c9c9c";
      bctx.lineWidth = 1.2;
      bctx.beginPath();
      bctx.moveTo(0, gy);
      bctx.bezierCurveTo(150, gy + 5, 350, gy - 5, 512, gy);
      bctx.stroke();
    }
  }
  // A restrained grain across the boards, visible mainly at close range.
  const boards = ctx.getImageData(0,0,512,512);
  THREE.MathUtils.seededRandom(191);
  for (let j = 0; j < 512; j++) {
    for (let i = 0; i < 512; i++) {
      const offset = 4 * (j*512+i);
      const grain = 6 * Math.sin(j*1.7 + Math.sin(i*0.04) + Math.cos(j*0.15))
        + 15 * (THREE.MathUtils.seededRandom()-0.5);
      for (let c = 0; c < 3; c++) boards.data[offset+c] += grain;
    }
  }
  ctx.putImageData(boards,0,0);
  const map = new THREE.CanvasTexture(mapCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2.4, 2.4);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(2.4, 2.4);
  return { map, bump };
}

function makeRugTexture(base: string, border: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = border;
  ctx.lineWidth = 19;
  ctx.strokeRect(26, 26, 460, 460);
  ctx.lineWidth = 5;
  ctx.strokeStyle = "rgba(255,255,255,0.48)";
  ctx.strokeRect(56, 56, 400, 400);
  ctx.fillStyle = border;
  for (let i = 0; i < 8; i++) {
    for (const edge of [72,440]) {
      const along = 88 + 48*i;
      for (const [x,y] of [[edge,along],[along,edge]]) {
        ctx.save();
        ctx.translate(x,y);
        ctx.rotate(Math.PI/4);
        ctx.fillRect(-7,-7,14,14);
        ctx.restore();
      }
    }
  }
  for (let y = 0; y < 512; y += 5) {
    ctx.fillStyle = y % 10 === 0 ? "rgba(0,0,0,0.055)" : "rgba(255,255,255,0.12)";
    ctx.fillRect(0, y, 512, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeArtTexture(variant: "sunrise" | "botanical"): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 320;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#f7f3eb";
  ctx.fillRect(0, 0, 256, 320);
  if (variant === "sunrise") {
    const g = ctx.createLinearGradient(0, 28, 0, 220);
    g.addColorStop(0, "#f5d7b4");
    g.addColorStop(1, "#e79b73");
    ctx.fillStyle = g;
    ctx.fillRect(28, 28, 200, 264);
    ctx.fillStyle = "#fff5e2";
    ctx.beginPath();
    ctx.arc(152, 128, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#5c6f68";
    ctx.beginPath();
    ctx.moveTo(28, 292);
    ctx.lineTo(106, 178);
    ctx.lineTo(182, 245);
    ctx.lineTo(228, 198);
    ctx.lineTo(228, 292);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = "#eef2ec";
    ctx.fillRect(28, 28, 200, 264);
    ctx.strokeStyle = "#35665a";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(128, 260);
    ctx.quadraticCurveTo(122, 170, 134, 72);
    ctx.stroke();
    ctx.fillStyle = "#488574";
    for (let i = 0; i < 6; i++) {
      const y = 105 + i * 26;
      const side = i % 2 === 0 ? 1 : -1;
      ctx.save();
      ctx.translate(128, y);
      ctx.rotate(side * 0.55);
      ctx.beginPath();
      ctx.ellipse(side * 24, 0, 28, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGrassTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  let seed = 419;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  ctx.fillStyle = "#7cb368";
  ctx.fillRect(0, 0, 512, 512);

  // Layered organic watercolor meadow patches
  const patchColors = [
    "rgba(108,163,91,0.38)",
    "rgba(142,194,116,0.34)",
    "rgba(93,148,81,0.28)",
    "rgba(164,209,128,0.22)",
  ];
  for (let i = 0; i < 110; i++) {
    ctx.fillStyle = patchColors[i % patchColors.length];
    const x = rnd() * 512;
    const y = rnd() * 512;
    const rx = 24 + rnd() * 56;
    const ry = 18 + rnd() * 44;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Delicate painted grass-blade strokes
  for (let i = 0; i < 520; i++) {
    const x = rnd() * 512;
    const y = rnd() * 512;
    const h = 6 + rnd() * 12;
    const lean = (rnd() - 0.5) * 7;
    ctx.strokeStyle = i % 3 === 0 ? "rgba(182,224,142,0.42)" : "rgba(68,118,58,0.32)";
    ctx.lineWidth = 1.4 + rnd() * 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + lean * 0.5, y - h * 0.55, x + lean, y - h);
    ctx.stroke();
  }

  // Tiny clover clusters for storybook charm
  for (let i = 0; i < 36; i++) {
    const cx = rnd() * 512;
    const cy = rnd() * 512;
    const r = 3.2 + rnd() * 2.4;
    ctx.fillStyle = i % 2 === 0 ? "rgba(86,142,74,0.52)" : "rgba(124,178,96,0.50)";
    for (let p = 0; p < 3; p++) {
      const a = (p / 3) * Math.PI * 2 + rnd() * 0.4;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r * 0.72, cy + Math.sin(a) * r * 0.72, r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
    if (i % 5 === 0) {
      ctx.fillStyle = "rgba(255,250,224,0.65)";
      ctx.beginPath();
      ctx.arc(cx, cy, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePlasterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  let seed = 887;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  ctx.fillStyle = "#faf7f2";
  ctx.fillRect(0, 0, 512, 512);

  // Soft hand-troweled plaster variation (±5% value)
  for (let i = 0; i < 140; i++) {
    const x = rnd() * 512;
    const y = rnd() * 512;
    const rx = 28 + rnd() * 68;
    const ry = 20 + rnd() * 48;
    ctx.fillStyle = i % 2 === 0 ? "rgba(226,216,202,0.16)" : "rgba(255,253,249,0.24)";
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine warm paper/linen speckle grain
  const img = ctx.getImageData(0, 0, 512, 512);
  for (let j = 0; j < 512; j++) {
    for (let i = 0; i < 512; i++) {
      const idx = 4 * (j * 512 + i);
      const weave = 2.5 * Math.sin(i * 0.25) * Math.cos(j * 0.21);
      const grain = (rnd() - 0.5) * 10 + weave;
      img.data[idx] = Math.max(0, Math.min(255, img.data[idx] + grain));
      img.data[idx + 1] = Math.max(0, Math.min(255, img.data[idx + 1] + grain * 0.96));
      img.data[idx + 2] = Math.max(0, Math.min(255, img.data[idx + 2] + grain * 0.9));
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeStonePlinthTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  let seed = 1327;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  // Neutral warm light stone so plinthMat.color cleanly tints all 3 themes
  ctx.fillStyle = "#c8c0b4";
  ctx.fillRect(0, 0, 512, 512);

  const rows = 4;
  const rowH = 512 / rows;
  for (let r = 0; r < rows; r++) {
    let x = r % 2 === 0 ? 0 : -48;
    while (x < 512) {
      const w = 88 + Math.floor(rnd() * 68);
      const tone = 216 + Math.floor((rnd() - 0.5) * 28);
      ctx.fillStyle = `rgb(${tone}, ${tone - 5}, ${tone - 12})`;
      ctx.fillRect(x + 4, r * rowH + 4, w - 8, rowH - 8);
      // Soft top highlight and bottom shadow bevel
      ctx.fillStyle = "rgba(255,252,246,0.28)";
      ctx.fillRect(x + 4, r * rowH + 4, w - 8, 6);
      ctx.fillStyle = "rgba(80,68,54,0.22)";
      ctx.fillRect(x + 4, (r + 1) * rowH - 10, w - 8, 6);
      x += w;
    }
  }

  // Subtle pebble grain
  const img = ctx.getImageData(0, 0, 512, 512);
  for (let k = 0; k < img.data.length; k += 4) {
    const n = (rnd() - 0.5) * 14;
    img.data[k] = Math.max(0, Math.min(255, img.data[k] + n));
    img.data[k + 1] = Math.max(0, Math.min(255, img.data[k + 1] + n));
    img.data[k + 2] = Math.max(0, Math.min(255, img.data[k + 2] + n));
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function defaultSnapshot(): WorldSnapshot {
  const now = new Date();
  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const hour = now.getHours();
  const timeOfDay: TimeOfDay =
    hour >= 5 && hour <= 10 ? "morning" : hour >= 11 && hour <= 16 ? "afternoon" : hour >= 17 && hour <= 20 ? "evening" : "night";
  return {
    agents: [],
    encounters: [],
    bifang: {
      color: "bifang",
      finish: "plush",
      mood: "idle",
      activity: "idle",
      modelReady: false,
      statusLabel: "基础陪伴模式",
    },
    workstation: {
      modelReady: false,
      radio: "quiet", cartridge: "board",
      onlineDevicesCount: 0,
      runningSessionsCount: 0,
      runningCount: 0,
      waitingCount: 0,
      draftCount: 0,
      pendingApprovalsCount: 0,
      artifactCount: 0,
      latestArtifactTitle: null,
    },
    environment: {
      activeRoom: "cabin",
      scenePreset: "cozy-cabin",
      timeOfDay,
      bedtime: hour >= 23 || hour < 5,
      roomTheme: "warm-wood",
      plantStage: 1,
      notes: [
        { id: "n1", color: "amber", done: false },
        { id: "n2", color: "teal", done: false },
      ],
      dayOfMonth: now.getDate(),
      weekdayLabel: weekdays[now.getDay()],
    },
  };
}

function initDiorama() {
  const rootEl = document.getElementById("scene-root")!;
  const bubbleEl = document.getElementById("bifang-bubble")!;
  const toastEl = document.getElementById("world-toast")!;

  let snapshot: WorldSnapshot = defaultSnapshot();
  let paused = false;
  let rafId = 0;
  let lastTime = performance.now();

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  rootEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  function environmentMap() {
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04);
    room.dispose();
    return env;
  }
  let envMap = environmentMap();
  scene.environment = envMap.texture;
  renderer.domElement.addEventListener("webglcontextrestored", () => {
    envMap.dispose();
    envMap = environmentMap();
    scene.environment = envMap.texture;
  });
  scene.environmentIntensity = 0.55;

  // Fullscreen studio atmospheric gradient dome
  const bgUniforms = {
    topColor: { value: new THREE.Color(0xd9ecfb) },
    bottomColor: { value: new THREE.Color(0xf7ead7) },
  };
  const bgSphere = new THREE.Mesh(
    new THREE.SphereGeometry(55, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: bgUniforms,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPos;
        void main() {
          float h = clamp(normalize(vWorldPos).y * 0.8 + 0.5, 0.0, 1.0);
          gl_FragColor = vec4(mix(bottomColor, topColor, smoothstep(0.15, 0.85, h)), 1.0);
        }
      `,
    }),
  );
  scene.add(bgSphere);

  // Telephoto isometric camera + dynamic setViewOffset framing
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const baseFov = aspect < 0.75 ? 42 : 30;
  const camera = new THREE.PerspectiveCamera(baseFov, aspect, 0.5, 110);

  let currentRoomX = ROOM_X.cabin;
  let targetRoomX = ROOM_X.cabin;
  let fieldMode = false;
  let morphMode = false;
  let visibleRatio = 0.62;
  let smoothVisibleRatio = 0.62;
  let orbitYawOffset = 0;
  let orbitPitchOffset = 0;
  let dragging = false;

  // Lights
  const hemiLight = new THREE.HemisphereLight(0xeaf5ff, 0x8f7154, 1.05);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff0d4, 2.15);
  sunLight.position.set(5.5, 9.5, 4.5);
  sunLight.castShadow = true;
  sunLight.shadow.radius = 3;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 32;
  sunLight.shadow.camera.left = -6.5;
  sunLight.shadow.camera.right = 6.5;
  sunLight.shadow.camera.top = 6.5;
  sunLight.shadow.camera.bottom = -6.5;
  sunLight.shadow.bias = -0.0008;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const contactTex = makeContactShadowTexture();
  const glowTex = makeGlowSpriteTexture();

  function addContactShadow(parent: THREE.Object3D, x: number, z: number, sx: number, sz: number, y = 0.008, opacity = 0.78) {
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(sx, sz),
      new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, opacity, depthWrite: false }),
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(x, y, z);
    parent.add(plane);
    return plane;
  }

  // Interactive registry
  const interactiveMeshes: THREE.Object3D[] = [];
  function registerInteractive(obj: THREE.Object3D, target: WorldInteractTarget) {
    obj.userData.target = target;
    interactiveMeshes.push(obj);
  }

  // Shared Theme Materials
  const floorMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.04 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xf4ecdf, map: makePlasterTexture(), roughness: 0.88 });
  const wainscotMat = new THREE.MeshStandardMaterial({ color: 0xdcc5a8, roughness: 0.78 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xfaf7f2, roughness: 0.92 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x6f4a2b, roughness: 0.56 });
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x4d3420, map: makeStonePlinthTexture(), roughness: 0.72 });
  const rugMat = new THREE.MeshStandardMaterial({ roughness: 0.96 });
  const quiltMat = new THREE.MeshStandardMaterial({ color: 0xd8754e, roughness: 0.9, vertexColors: true, map: linen(0.53,0.53) });
  const quiltAccentMat = new THREE.MeshStandardMaterial({ color: 0xf2e0cd, roughness: 0.92 });
  const throwMat = new THREE.MeshStandardMaterial({ map: ginghamTexture(), roughness: 0.91 });
  const deskWoodMat = new THREE.MeshStandardMaterial({ color: 0x8b5c3a, roughness: 0.55 });
  const curtainMat = new THREE.MeshStandardMaterial({ color: 0xf5efe4, map: linen(0.32,1.5), roughness: 0.92, side: THREE.DoubleSide });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd6b36c, metalness: 0.78, roughness: 0.25 });


  // Helper to build an isometric cutaway diorama plinth + back corner walls (-X and -Z)
  function buildCutawayBase(root: THREE.Group, withWalls: boolean, size = 4.92) {
    // Soft drop shadow under floating island
    addContactShadow(root, 0, 0, size * 1.48, size * 1.48, -0.45, 0.34);

    const plinth = new THREE.Mesh(new RoundedBoxGeometry(size, 0.32, size, 4, 0.06), plinthMat);
    plinth.position.set(0, -0.17, 0);
    plinth.receiveShadow = true;
    root.add(plinth);

    const skirt = new THREE.Mesh(new RoundedBoxGeometry(size + 0.12, 0.08, size + 0.12, 3, 0.025), trimMat);
    skirt.position.set(0, -0.04, 0);
    skirt.receiveShadow = true;
    root.add(skirt);

    if (!withWalls) return;

    const wallH = 2.38;
    const wallThick = 0.14;
    const half = size * 0.5;
    if (size > 6.0) {
      // Unified multi-zone island: L-shaped cutaway framing the indoor living + studio loft,
      // leaving the front garden terrace completely open to the camera.
      const indoorLenZ = 4.42;
      const wallX = new THREE.Mesh(new THREE.BoxGeometry(wallThick, wallH, indoorLenZ), wallMat);
      wallX.position.set(-3.22, wallH / 2, -1.01);
      wallX.receiveShadow = true;
      wallX.castShadow = true;
      root.add(wallX);

      const wainX = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.70, indoorLenZ - 0.10), wainscotMat);
      wainX.position.set(-3.135, 0.38, -1.01);
      wainX.receiveShadow = true;
      const railX = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.045, indoorLenZ - 0.10), trimMat);
      railX.position.set(-3.13, 0.74, -1.01);
      const capX = new THREE.Mesh(new THREE.BoxGeometry(wallThick + 0.02, 0.04, indoorLenZ + 0.04), capMat);
      capX.position.set(-3.22, wallH + 0.01, -1.01);
      // Clean end-cap pilaster where the indoor wall meets the garden veranda
      const pilaster = new THREE.Mesh(new RoundedBoxGeometry(0.18, wallH + 0.02, 0.16, 2, 0.02), trimMat);
      pilaster.position.set(-3.21, wallH / 2, 1.20);
      root.add(wainX, railX, capX, pilaster);

      // Continuous grand back wall (-Z) spanning both Living and Studio wings
      const wallZ = new THREE.Mesh(new THREE.BoxGeometry(6.58, wallH, wallThick), wallMat);
      wallZ.position.set(0, wallH / 2, -3.22);
      wallZ.receiveShadow = true;
      wallZ.castShadow = true;
      root.add(wallZ);

      const wainZ = new THREE.Mesh(new THREE.BoxGeometry(6.30, 0.70, 0.03), wainscotMat);
      wainZ.position.set(0, 0.38, -3.135);
      wainZ.receiveShadow = true;
      const railZ = new THREE.Mesh(new THREE.BoxGeometry(6.30, 0.045, 0.05), trimMat);
      railZ.position.set(0, 0.74, -3.13);
      const capZ = new THREE.Mesh(new THREE.BoxGeometry(6.60, 0.04, wallThick + 0.02), capMat);
      capZ.position.set(0, wallH + 0.01, -3.22);
      const endPilasterZ = new THREE.Mesh(new RoundedBoxGeometry(0.16, wallH + 0.02, 0.18, 2, 0.02), trimMat);
      endPilasterZ.position.set(3.22, wallH / 2, -3.21);
      root.add(wainZ, railZ, capZ, endPilasterZ);

      // Storybook roof eaves, crown beams & exposed interior rafters (y >= 2.28)
      const eaveMat = new THREE.MeshStandardMaterial({ color: 0x8d5738, roughness: 0.74 });
      const crownX = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.11, 4.44, 2, 0.015), trimMat);
      crownX.position.set(-3.14, 2.34, -1.01);
      const crownZ = new THREE.Mesh(new RoundedBoxGeometry(6.56, 0.11, 0.12, 2, 0.015), trimMat);
      crownZ.position.set(0, 2.34, -3.14);
      const eaveX = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.075, 4.58, 2, 0.018), eaveMat);
      eaveX.position.set(-3.26, 2.45, -1.01);
      eaveX.rotation.z = 0.22;
      eaveX.castShadow = true;
      const eaveZ = new THREE.Mesh(new RoundedBoxGeometry(6.74, 0.075, 0.28, 2, 0.018), eaveMat);
      eaveZ.position.set(0, 2.45, -3.26);
      eaveZ.rotation.x = -0.22;
      eaveZ.castShadow = true;
      root.add(crownX, crownZ, eaveX, eaveZ);

      for (const rx of [-2.4, -1.35, -0.3, 0.75, 1.80, 2.75] as const) {
        const rafter = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.095, 0.36, 2, 0.012), trimMat);
        rafter.position.set(rx, 2.36, -2.96);
        rafter.castShadow = true;
        root.add(rafter);
      }
      for (const rz of [-2.35, -1.20, -0.05, 0.90] as const) {
        const rafter = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.095, 0.08, 2, 0.012), trimMat);
        rafter.position.set(-2.96, 2.36, rz);
        rafter.castShadow = true;
        root.add(rafter);
      }
      return;
    }

    // Back Left wall (-X) for compact study surfaces (fieldRoot)
    const wallX = new THREE.Mesh(new THREE.BoxGeometry(wallThick, wallH, size), wallMat);
    wallX.position.set(-half + wallThick / 2, wallH / 2, 0);
    wallX.receiveShadow = true;
    wallX.castShadow = true;
    root.add(wallX);

    const wainX = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.70, size - 0.14), wainscotMat);
    wainX.position.set(-half + wallThick + 0.015, 0.35, 0);
    wainX.receiveShadow = true;
    const railX = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.045, size - 0.14), trimMat);
    railX.position.set(-half + wallThick + 0.02, 0.71, 0);
    const capX = new THREE.Mesh(new THREE.BoxGeometry(wallThick + 0.02, 0.04, size + 0.02), capMat);
    capX.position.set(-half + wallThick / 2, wallH + 0.01, 0);
    root.add(wainX, railX, capX);

    const wallZ = new THREE.Mesh(new THREE.BoxGeometry(size, wallH, wallThick), wallMat);
    wallZ.position.set(0, wallH / 2, -half + wallThick / 2);
    wallZ.receiveShadow = true;
    wallZ.castShadow = true;
    root.add(wallZ);

    const wainZ = new THREE.Mesh(new THREE.BoxGeometry(size - 0.14, 0.70, 0.03), wainscotMat);
    wainZ.position.set(0, 0.35, -half + wallThick + 0.015);
    wainZ.receiveShadow = true;
    const railZ = new THREE.Mesh(new THREE.BoxGeometry(size - 0.14, 0.045, 0.05), trimMat);
    railZ.position.set(0, 0.71, -half + wallThick + 0.02);
    const capZ = new THREE.Mesh(new THREE.BoxGeometry(size + 0.02, 0.04, wallThick + 0.02), capMat);
    capZ.position.set(0, wallH + 0.01, -half + wallThick / 2);
    root.add(wainZ, railZ, capZ);
  }

  // =========================================================================
  // UNIFIED ISLAND — ZONE A: LIVING CABIN (x ∈ [-3.15, 1.25], z ∈ [-3.15, 1.18])
  // =========================================================================
  const cabinRoot = new THREE.Group();
  cabinRoot.position.set(0, 0, 0);
  scene.add(cabinRoot);
  buildCutawayBase(cabinRoot, true, 6.76);

  const cabinFloor = new THREE.Mesh(new THREE.PlaneGeometry(6.30, 4.33), floorMat);
  cabinFloor.rotation.x = -Math.PI / 2;
  cabinFloor.position.set(0, 0.03, -0.985);
  cabinFloor.receiveShadow = true;
  cabinRoot.add(cabinFloor);

  // Veranda oak step beam separating the indoor timber floor from the front garden meadow
  const stepBeam = new THREE.Mesh(new RoundedBoxGeometry(6.36, 0.05, 0.14, 2, 0.015), trimMat);
  stepBeam.position.set(0, 0.025, 1.18);
  stepBeam.receiveShadow = true;
  stepBeam.castShadow = true;
  cabinRoot.add(stepBeam);

  // Subtle brass floor inlay separating Living Cabin from the open-plan Studio Wing
  const studioInlay = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.008, 4.28), brassMat);
  studioInlay.position.set(1.25, 0.034, -0.98);
  cabinRoot.add(studioInlay);

  // Rug & Round Coffee Table
  const rugMesh = new THREE.Mesh(new RoundedBoxGeometry(2.25, 0.024, 1.85, 2, 0.01), rugMat);
  rugMesh.position.set(-0.45, 0.044, -0.25);
  rugMesh.receiveShadow = true;
  cabinRoot.add(rugMesh);

  addContactShadow(cabinRoot, -0.35, -0.25, 1.22, 1.22, 0.058, 0.72);
  const coffeeTable = new THREE.Group();
  const cTop = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.044, 24), deskWoodMat);
  cTop.position.y = 0.37;
  cTop.castShadow = true;
  coffeeTable.add(cTop);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.018, 0.34, 8), trimMat);
    leg.position.set(Math.cos(a) * 0.25, 0.20, Math.sin(a) * 0.25);
    coffeeTable.add(leg);
  }
  coffeeTable.position.set(-0.35, 0, -0.25);
  cabinRoot.add(coffeeTable);

  // Tiny cream ceramic teapot & pastry plate on the coffee table (clear of deskPost)
  const teaCeramicMat = new THREE.MeshStandardMaterial({ color: 0xf9f3e8, roughness: 0.28 });
  const teaLidMat = new THREE.MeshStandardMaterial({ color: 0xe29d7a, roughness: 0.36 });
  const teapotBody = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), teaCeramicMat);
  teapotBody.scale.set(1.0, 0.82, 1.0);
  teapotBody.position.set(-0.22, 0.448, -0.22);
  teapotBody.castShadow = true;
  const teapotLid = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), teaLidMat);
  teapotLid.scale.set(1.0, 0.55, 1.0);
  teapotLid.position.set(-0.22, 0.505, -0.22);
  const teapotKnob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), teaCeramicMat);
  teapotKnob.position.set(-0.22, 0.525, -0.22);
  const teapotSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.018, 0.068, 8), teaCeramicMat);
  teapotSpout.position.set(-0.145, 0.458, -0.20);
  teapotSpout.rotation.z = -0.82;
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.056, 0.014, 14), teaCeramicMat);
  plate.position.set(-0.16, 0.400, -0.07);
  const macaronBot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.034, 0.034, 0.016, 12),
    new THREE.MeshStandardMaterial({ color: 0xf3a8b8, roughness: 0.62 }),
  );
  macaronBot.position.set(-0.16, 0.415, -0.07);
  const macaronFill = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.008, 12),
    new THREE.MeshStandardMaterial({ color: 0xfff5db, roughness: 0.72 }),
  );
  macaronFill.position.set(-0.16, 0.426, -0.07);
  const macaronTop = new THREE.Mesh(
    new THREE.SphereGeometry(0.033, 12, 8),
    new THREE.MeshStandardMaterial({ color: 0xf5b4c2, roughness: 0.58 }),
  );
  macaronTop.scale.set(1.0, 0.48, 1.0);
  macaronTop.position.set(-0.16, 0.432, -0.07);
  cabinRoot.add(teapotBody, teapotLid, teapotKnob, teapotSpout, plate, macaronBot, macaronFill, macaronTop);

  // Second soft pastel floor cushion / pouf tucked near the coffee table
  addContactShadow(cabinRoot, -0.96, -0.82, 0.68, 0.68, 0.058, 0.65);
  const poufBody = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xe8b4a6, roughness: 0.92 }),
  );
  poufBody.scale.set(1.0, 0.42, 1.0);
  poufBody.position.set(-0.96, 0.145, -0.82);
  poufBody.castShadow = true;
  poufBody.receiveShadow = true;
  const poufPiping = new THREE.Mesh(
    new THREE.TorusGeometry(0.228, 0.015, 8, 22),
    new THREE.MeshStandardMaterial({ color: 0xf9f1e4, roughness: 0.88 }),
  );
  poufPiping.rotation.x = Math.PI / 2;
  poufPiping.position.set(-0.96, 0.145, -0.82);
  const poufBtn = new THREE.Mesh(
    new THREE.SphereGeometry(0.032, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xf9f1e4, roughness: 0.82 }),
  );
  poufBtn.scale.set(1.0, 0.45, 1.0);
  poufBtn.position.set(-0.96, 0.246, -0.82);
  cabinRoot.add(poufBody, poufPiping, poufBtn);

  addContactShadow(cabinRoot, 0.44, 0.56, 1.05, 1.05, 0.058);
  addContactShadow(cabinRoot, -2.55, -0.32, 1.26, 1.26, 0.034);
  const lightCabin = furnishCabin(cabinRoot, glowTex, curtainMat);

  // Cozy Bed in Back-Left Corner (-X, -Z)
  addContactShadow(cabinRoot, -2.08, -2.22, 2.38, 2.94, 0.034);
  const bedFrame = new THREE.Mesh(new RoundedBoxGeometry(1.30, 0.24, 1.88, 4, 0.04), trimMat);
  bedFrame.position.set(-2.12, 0.16, -2.12);
  bedFrame.castShadow = true;
  const headboard = new THREE.Mesh(new RoundedBoxGeometry(1.34, 0.84, 0.12, 4, 0.04), trimMat);
  headboard.position.set(-2.12, 0.47, -3.02);
  headboard.castShadow = true;
  const headCush = new THREE.Mesh(new RoundedBoxGeometry(1.16, 0.44, 0.06, 4, 0.02), quiltAccentMat);
  headCush.position.set(-2.12, 0.63, -2.94);
  const mattress = new THREE.Mesh(
    new RoundedBoxGeometry(1.18, 0.22, 1.76, 4, 0.05),
    new THREE.MeshStandardMaterial({ color: 0xf7f5ef, roughness: 0.92 }),
  );
  mattress.position.set(-2.12, 0.37, -2.10);
  mattress.castShadow = true;
  const quilt = new THREE.Mesh(quiltGeometry(), quiltMat);
  quilt.position.set(-2.12, 0.44, -1.78);
  quilt.castShadow = true;
  const throwBlanket = new THREE.Mesh(new RoundedBoxGeometry(1.275, 0.32, 0.34, 5, 0.067), throwMat);
  throwBlanket.position.set(-2.12, 0.463, -1.41);
  const pillowMat = new THREE.MeshStandardMaterial({ color: 0xfffaef, map: quiltMat.map, roughness: 0.88 });
  const p1 = new THREE.Mesh(new RoundedBoxGeometry(0.49, 0.21, 0.39, 5, 0.104), pillowMat);
  p1.position.set(-2.38, 0.578, -2.71);
  p1.rotation.set(0.21, 0.14, 0);
  const p2 = new THREE.Mesh(new RoundedBoxGeometry(0.49, 0.21, 0.39, 5, 0.104), pillowMat);
  p2.position.set(-1.86, 0.578, -2.71);
  p2.rotation.set(0.18, -0.10, 0);
  // Decorative accent bolster pillow in front of main pillows
  const bolster = new THREE.Mesh(
    new THREE.CylinderGeometry(0.088, 0.088, 0.48, 14),
    new THREE.MeshStandardMaterial({ color: 0xf4c77b, roughness: 0.86 }),
  );
  bolster.rotation.z = Math.PI / 2;
  bolster.position.set(-2.12, 0.59, -2.50);
  bolster.castShadow = true;
  const bolsterBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.092, 0.092, 0.08, 14),
    new THREE.MeshStandardMaterial({ color: 0x9bc7bd, roughness: 0.84 }),
  );
  bolsterBand.rotation.z = Math.PI / 2;
  bolsterBand.position.set(-2.12, 0.59, -2.50);
  cabinRoot.add(bedFrame, headboard, headCush, mattress, quilt, throwBlanket, p1, p2, bolster, bolsterBand);

  // Nightstand + Bedside Globe Lamp
  addContactShadow(cabinRoot, -1.15, -2.78, 0.60, 0.60, 0.034);
  const nightstand = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.48, 0.44, 3, 0.03), deskWoodMat);
  nightstand.position.set(-1.15, 0.27, -2.78);
  nightstand.castShadow = true;
  const globeBase = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.04, 12), brassMat);
  globeBase.position.set(-1.15, 0.565, -2.82);
  const bedsideLight = new THREE.PointLight(0xffd29d, 1.0, 4.5, 1.7);
  bedsideLight.position.set(-1.15, 0.74, -2.70);
  cabinRoot.add(nightstand, globeBase, bedsideLight);

  // Tea table correspondence envelope
  const deskPost = new THREE.Group();
  deskPost.position.set(-0.61, 0.57, -0.50);
  deskPost.rotation.y = 0.74;
  const sealMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const stationery = new THREE.MeshStandardMaterial({ color: 0xffe6ae });
  const envelope = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.235, 0.039, 2, 0.014), stationery);
  const flap = new THREE.Mesh(new THREE.ConeGeometry(0.204, 0.12, 3, 3), new THREE.MeshStandardMaterial({ color: 0xecac65 }));
  flap.scale.z = 0.12;
  flap.rotation.z = Math.PI;
  flap.position.set(0, 0.055, 0.023);
  const seal = new THREE.Mesh(new THREE.SphereGeometry(0.043, 12, 8), sealMat);
  seal.scale.z = 0.35;
  seal.position.set(0, 0, 0.05);
  deskPost.add(envelope, flap, seal);
  cabinRoot.add(deskPost);

  // Shared placement for touch volumes and pinned captions in both renderers.
  const tuneStations = furnishStations(cabinRoot);
  for (const { center: [x, , z] } of Object.values(stations)) {
    addContactShadow(cabinRoot, x, z, 1.18, 1.02, 0.034);
  }
  const cabinPins = {
    ...stations,
    corkboard: { center: [-3.05, 1.45, -0.45], size: [0.28, 0.85, 1.18] },
    bookshelf: { center: [-2.14, 1.61, -2.92], size: [1.65, 0.62, 0.40] },
    workbench: { center: [-0.35, 0.38, -0.25], size: [1.02, 0.64, 1.02] },
  } as const;
  for (const [key, pin] of Object.entries(cabinPins)) {
    const hit = new THREE.Mesh(new THREE.BoxGeometry(...pin.size), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.fromArray(pin.center);
    registerInteractive(hit, key as keyof typeof cabinPins);
    cabinRoot.add(hit);
  }
  const lastView = new THREE.Matrix4();
  const viewProjection = new THREE.Matrix4();
  let lastPinRoom: RoomId | undefined;
  let lastPins: CabinMarkers | undefined;
  let lastAspect = 0;
  function reportPins() {
    const room = snapshot.environment.activeRoom;
    if (!window.nsh || crossing || closeupDebug) {
      lastPinRoom = undefined;
      lastPins = undefined;
      return;
    }
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (room === lastPinRoom && viewProjection.equals(lastView)) return;
    if (room !== lastPinRoom) lastPins = undefined;
    lastView.copy(viewProjection);
    lastPinRoom = room;
    const project = (v: readonly number[]) => {
      const p = new THREE.Vector3(v[0], v[1], v[2]).project(camera);
      return { x: Math.round((1 + p.x) * 500) / 1000, y: Math.round((1 - p.y) * 500) / 1000 };
    };
    const positions = {
      corkboard: project(cabinPins.corkboard.center),
      workbench: project(cabinPins.workbench.center),
      bookshelf: project(cabinPins.bookshelf.center),
      leftExit: project([-1.85, -0.10, 3.42]),
      rightExit: project([3.42, -0.10, -0.95]),
    };
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    if (lastPins && aspect === lastAspect &&
        (Object.keys(positions) as (keyof CabinMarkers)[]).every(key =>
          lastPins![key].x === positions[key].x && lastPins![key].y === positions[key].y)) return;
    lastPins = positions;
    lastAspect = aspect;
    postToApp({ type: "markers", room, positions, aspect });
  }

  // Sunlit Picture Window on -Z Wall (x = 0.25, y = 1.45, z = -3.11)
  const winSkyMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  let windowTime: TimeOfDay | undefined;
  const winBackdrop = new THREE.Mesh(new THREE.PlaneGeometry(1.76, 1.24), winSkyMat);
  winBackdrop.position.set(0.25, 1.45, -3.11);
  cabinRoot.add(winBackdrop);

  for (const [w, h, wx, wy] of [
    [0.07, 1.32, -0.64, 1.45],
    [0.07, 1.32, 1.14, 1.45],
    [1.86, 0.07, 0.25, 2.08],
    [1.86, 0.08, 0.25, 0.82],
    [0.04, 1.24, 0.25, 1.45],
  ] as const) {
    const f = new THREE.Mesh(new RoundedBoxGeometry(w, h, 0.09, 2, 0.012), trimMat);
    f.position.set(wx, wy, -3.08);
    cabinRoot.add(f);
  }
  const cRod = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 2.24, 10), brassMat);
  cRod.rotation.z = Math.PI / 2;
  cRod.position.set(0.25, 2.19, -3.00);
  cabinRoot.add(cRod);
  const sunbeamMat = new THREE.MeshBasicMaterial({
    map: makeSunbeamTexture(),
    color: 0xffe8b0,
    transparent: true,
    opacity: 0.14,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const sunbeam = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 2.6), sunbeamMat);
  sunbeam.position.set(0.25, 0.98, -2.05);
  sunbeam.rotation.set(-0.62, 0.0, 0);
  cabinRoot.add(sunbeam);

  const windowHit = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.35, 0.25), new THREE.MeshBasicMaterial({ visible: false }));
  windowHit.position.set(0.25, 1.45, -3.06);
  registerInteractive(windowHit, "window");
  cabinRoot.add(windowHit);

  // Corkboard & Live Wall Calendar on -X Wall
  const corkFrame = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.78, 1.12, 2, 0.01), trimMat);
  corkFrame.position.set(-3.10, 1.45, -0.45);
  const corkSurf = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.68, 1.02),
    new THREE.MeshStandardMaterial({ color: 0xc59764, roughness: 0.92 }),
  );
  corkSurf.position.set(-3.09, 1.45, -0.45);
  cabinRoot.add(corkFrame, corkSurf);
  const postcard = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.39),
    new THREE.MeshBasicMaterial({ map: makeArtTexture("botanical") }));
  postcard.rotation.set(0.12, Math.PI / 2, 0);
  postcard.position.set(-3.038, 1.44, -0.177);
  cabinRoot.add(postcard);
  const stickyGroup = new THREE.Group();
  cabinRoot.add(stickyGroup);

  const calCanvas = document.createElement("canvas");
  calCanvas.width = 256;
  calCanvas.height = 320;
  const calCtx = calCanvas.getContext("2d", { willReadFrequently: true })!;
  const calTex = new THREE.CanvasTexture(calCanvas);
  calTex.colorSpace = THREE.SRGBColorSpace;
  const calPlane = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.56, 0.44), [
    new THREE.MeshBasicMaterial({ map: calTex }),
    new THREE.MeshStandardMaterial({ color: 0xf7f5ef }),
    new THREE.MeshStandardMaterial({ color: 0xf7f5ef }),
    new THREE.MeshStandardMaterial({ color: 0xf7f5ef }),
    new THREE.MeshStandardMaterial({ color: 0xf7f5ef }),
    new THREE.MeshStandardMaterial({ color: 0xf7f5ef }),
  ]);
  calPlane.position.set(-3.09, 1.49, 0.58);
  cabinRoot.add(calPlane);
  const calHit = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.66, 0.52), new THREE.MeshBasicMaterial({ visible: false }));
  calHit.position.set(-3.05, 1.49, 0.58);
  registerInteractive(calHit, "calendar");
  cabinRoot.add(calHit);

  // Standing Wardrobe Mirror in Living Front-Left
  addContactShadow(cabinRoot, -2.22, 0.90, 1.15, 0.80, 0.034);
  const mirrorFrame = new THREE.Mesh(new RoundedBoxGeometry(0.065, 1.56, 0.72, 3, 0.022), trimMat);
  mirrorFrame.position.set(-2.22, 0.85, 0.90);
  mirrorFrame.rotation.y = -0.55;
  mirrorFrame.castShadow = true;
  const mirrorGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.60, 1.42),
    new THREE.MeshStandardMaterial({ map: mirrorTexture(), roughness: 0.18, metalness: 0.13 }),
  );
  mirrorGlass.rotation.y = Math.PI / 2 - 0.55;
  mirrorGlass.position.set(-2.18, 0.85, 0.925);
  cabinRoot.add(mirrorFrame, mirrorGlass);
  const mirrorHit = new THREE.Mesh(new THREE.BoxGeometry(0.60, 1.65, 0.78), new THREE.MeshBasicMaterial({ visible: false }));
  mirrorHit.position.set(-2.22, 0.88, 0.90);
  registerInteractive(mirrorHit, "mirror");
  cabinRoot.add(mirrorHit);
  const paneLight = new THREE.Color();
  finishCabin(cabinRoot, paneLight);

  // =========================================================================
  // UNIFIED ISLAND — ZONE B: OPEN-PLAN STUDIO WING (x ∈ [1.25, 3.15], z ∈ [-3.15, 1.15])
  // =========================================================================
  const studioRoot = new THREE.Group();
  studioRoot.position.set(0, 0, 0);
  scene.add(studioRoot);

  // Subtle architectural divider post on the back wall between Living and Studio
  const dividerPost = new THREE.Mesh(new RoundedBoxGeometry(0.09, 2.38, 0.16, 2, 0.015), trimMat);
  dividerPost.position.set(1.25, 1.19, -3.08);
  dividerPost.castShadow = true;
  studioRoot.add(dividerPost);

  // Acoustic wood slats on -Z wall + Framed sunrise print
  for (let i = 0; i < 10; i++) {
    const slat = new THREE.Mesh(new RoundedBoxGeometry(0.06, 1.48, 0.035, 2, 0.006), trimMat);
    slat.position.set(1.42 + i * 0.145, 1.50, -3.12);
    studioRoot.add(slat);
  }
  const artFrame = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.62, 0.04, 2, 0.008), trimMat);
  artFrame.position.set(2.94, 1.52, -3.12);
  const artCanvas = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.54), new THREE.MeshBasicMaterial({ map: makeArtTexture("sunrise") }));
  artCanvas.position.z = 0.022;
  artFrame.add(artCanvas);
  studioRoot.add(artFrame);

  // Open-frame low Studio Bookcase along +X edge (airy slats so colorful book spines show from the camera)
  addContactShadow(studioRoot, 2.96, -0.10, 0.50, 1.16, 0.034);
  const shelf = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.05, 1.08, 2, 0.01), trimMat);
  shelf.position.set(2.96, 0.94, -0.10);
  shelf.castShadow = true;
  shelf.receiveShadow = true;
  studioRoot.add(shelf);
  registerInteractive(shelf, "bookshelf");
  for (const sy of [0.16, 0.55] as const) {
    const board = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.045, 1.08, 2, 0.01), trimMat);
    board.position.set(2.96, sy, -0.10);
    board.castShadow = true;
    board.receiveShadow = true;
    studioRoot.add(board);
  }
  for (const pz of [-0.60, 0.40] as const) {
    for (const px of [2.82, 3.10] as const) {
      const post = new THREE.Mesh(new RoundedBoxGeometry(0.045, 0.92, 0.045, 2, 0.008), trimMat);
      post.position.set(px, 0.49, pz);
      post.castShadow = true;
      studioRoot.add(post);
    }
  }
  const bookColors = [0x6da89e, 0xd9956a, 0x9b92c9, 0xd98780, 0x769ec4, 0xdcb970, 0x8fb085];
  const spineBandMat = new THREE.MeshStandardMaterial({ color: 0xf7f1e3, roughness: 0.8 });
  for (let r = 0; r < 2; r++) {
    for (let b = 0; b < 5; b++) {
      const h = 0.21 + ((b * 5 + r) % 4) * 0.03;
      const by = (r === 0 ? 0.185 : 0.575) + h / 2;
      const bz = -0.44 + b * 0.165;
      const book = new THREE.Mesh(
        new RoundedBoxGeometry(0.28, h, 0.115, 2, 0.008),
        new THREE.MeshStandardMaterial({ color: bookColors[(r * 3 + b) % bookColors.length], roughness: 0.72 }),
      );
      book.position.set(2.96, by, bz);
      book.castShadow = true;
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.284, 0.022, 0.119), spineBandMat);
      band.position.set(2.96, by - h * 0.24, bz);
      studioRoot.add(book, band);
    }
  }
  // Tiny tabletop succulent on top of the open bookcase
  const sPot = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.068, 0.12, 12), new THREE.MeshStandardMaterial({ color: 0xc9704d, roughness: 0.7 }));
  sPot.position.set(2.96, 1.025, 0.22);
  const sPlant = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), new THREE.MeshStandardMaterial({ color: 0x6ba368, roughness: 0.8 }));
  sPlant.scale.set(1.0, 0.72, 1.0);
  sPlant.position.set(2.96, 1.11, 0.22);
  studioRoot.add(sPot, sPlant);

  // Developer Workbench in Studio Wing (center 2.18, 0.03, -2.25)
  addContactShadow(studioRoot, 2.18, -2.25, 1.98, 1.05, 0.034);
  addContactShadow(studioRoot, 2.18, -1.42, 0.68, 0.68, 0.034);
  const deskTop = new THREE.Mesh(new RoundedBoxGeometry(1.80, 0.06, 0.84, 3, 0.018), deskWoodMat);
  deskTop.position.set(2.18, 0.79, -2.25);
  deskTop.castShadow = true;
  deskTop.receiveShadow = true;
  studioRoot.add(deskTop);
  for (const [lx, lz] of [
    [1.36, -2.58],
    [3.00, -2.58],
    [1.36, -1.92],
    [3.00, -1.92],
  ] as const) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.020, 0.74, 10), trimMat);
    leg.position.set(lx, 0.40, lz);
    leg.castShadow = true;
    studioRoot.add(leg);
  }

  const deskMat = new THREE.Mesh(
    new RoundedBoxGeometry(0.88, 0.008, 0.42, 2, 0.003),
    new THREE.MeshStandardMaterial({ color: 0x2c323a, roughness: 0.85 }),
  );
  deskMat.position.set(2.18, 0.824, -2.14);
  studioRoot.add(deskMat);

  // Widescreen Monitor
  const monBase = new THREE.Mesh(
    new RoundedBoxGeometry(0.28, 0.018, 0.18, 2, 0.006),
    new THREE.MeshStandardMaterial({ color: 0x9aa2ad, metalness: 0.65, roughness: 0.28 }),
  );
  monBase.position.set(2.18, 0.83, -2.44);
  const monNeck = new THREE.Mesh(
    new RoundedBoxGeometry(0.08, 0.22, 0.04, 2, 0.01),
    new THREE.MeshStandardMaterial({ color: 0x9aa2ad, metalness: 0.65, roughness: 0.28 }),
  );
  monNeck.position.set(2.18, 0.94, -2.47);
  const monitorFrame = new THREE.Mesh(
    new RoundedBoxGeometry(0.92, 0.56, 0.045, 3, 0.014),
    new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.3, metalness: 0.25 }),
  );
  monitorFrame.position.set(2.18, 1.23, -2.42);
  monitorFrame.castShadow = true;

  const screenCanvas = document.createElement("canvas");
  screenCanvas.width = 256;
  screenCanvas.height = 160;
  const screenCtx = screenCanvas.getContext("2d", { willReadFrequently: true })!;
  const screenTex = new THREE.CanvasTexture(screenCanvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  const monitorScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.50), new THREE.MeshBasicMaterial({ map: screenTex }));
  monitorScreen.position.set(2.18, 1.235, -2.394);

  const keyboard = new THREE.Mesh(
    new RoundedBoxGeometry(0.38, 0.02, 0.15, 2, 0.006),
    new THREE.MeshStandardMaterial({ color: 0xebe8e0, roughness: 0.45 }),
  );
  keyboard.position.set(2.12, 0.838, -2.14);
  const mouse = new THREE.Mesh(
    new RoundedBoxGeometry(0.055, 0.024, 0.085, 3, 0.012),
    new THREE.MeshStandardMaterial({ color: 0xebe8e0, roughness: 0.38 }),
  );
  mouse.position.set(2.44, 0.838, -2.14);

  // Mac Studio Host Cube with Live LED
  const macCube = new THREE.Mesh(
    new RoundedBoxGeometry(0.24, 0.10, 0.24, 4, 0.025),
    new THREE.MeshStandardMaterial({ color: 0xd5dbe0, metalness: 0.72, roughness: 0.24 }),
  );
  macCube.position.set(1.48, 0.87, -2.36);
  macCube.castShadow = true;
  const macLedMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8 });
  const macLed = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), macLedMat);
  macLed.position.set(1.55, 0.855, -2.238);

  // Architect Desk Lamp + Mug + Artifact Dossier
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.03, 14), trimMat);
  lampBase.position.set(2.88, 0.835, -2.40);
  const lampArm = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.48, 8), brassMat);
  lampArm.position.set(2.88, 1.07, -2.40);
  // Floating timber wall shelf above the monitor holding cozy studio knick-knacks
  const wallShelf = new THREE.Mesh(new RoundedBoxGeometry(1.22, 0.045, 0.22, 2, 0.01), trimMat);
  wallShelf.position.set(2.18, 1.94, -3.02);
  wallShelf.castShadow = true;
  wallShelf.receiveShadow = true;
  studioRoot.add(wallShelf);
  for (const bx of [1.74, 2.62] as const) {
    const brk = new THREE.Mesh(new RoundedBoxGeometry(0.04, 0.12, 0.16, 1, 0.006), trimMat);
    brk.position.set(bx, 1.87, -3.04);
    studioRoot.add(brk);
  }
  const shelfPot = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.052, 0.11, 12), new THREE.MeshStandardMaterial({ color: 0xdf9f7c, roughness: 0.7 }));
  shelfPot.position.set(1.74, 2.015, -3.00);
  studioRoot.add(shelfPot);
  const ivyLeafMatA = new THREE.MeshStandardMaterial({ color: 0x5da465, roughness: 0.82 });
  const ivyLeafMatB = new THREE.MeshStandardMaterial({ color: 0x82bf7d, roughness: 0.82 });
  for (let i = 0; i < 6; i++) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.046, 8, 6), i % 2 ? ivyLeafMatA : ivyLeafMatB);
    leaf.scale.set(1.1, 0.68, 0.9);
    leaf.position.set(1.74 + Math.sin(i * 1.4) * 0.055, 2.06 - Math.max(0, i - 2) * 0.065, -2.93 + (i > 2 ? 0.06 : 0));
    studioRoot.add(leaf);
  }
  const boxA = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.12, 0.16, 2, 0.012), new THREE.MeshStandardMaterial({ color: 0xa6c1bd, roughness: 0.84 }));
  boxA.position.set(2.14, 2.022, -3.01);
  const boxB = new THREE.Mesh(new RoundedBoxGeometry(0.19, 0.095, 0.14, 2, 0.012), new THREE.MeshStandardMaterial({ color: 0xebd3ad, roughness: 0.84 }));
  boxB.position.set(2.15, 2.13, -3.01);
  boxB.rotation.y = 0.12;
  const starBase = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.05, 0.035, 10), brassMat);
  starBase.position.set(2.58, 1.98, -3.00);
  const starFig = new THREE.Mesh(new THREE.OctahedronGeometry(0.062, 0), new THREE.MeshStandardMaterial({ color: 0xf4cc6e, metalness: 0.45, roughness: 0.28 }));
  starFig.position.set(2.58, 2.06, -3.00);
  studioRoot.add(boxA, boxB, starBase, starFig);

  const lampHead = new THREE.Mesh(
    new THREE.ConeGeometry(0.14, 0.16, 16),
    new THREE.MeshStandardMaterial({ color: 0xf4c97d, emissive: 0xffb347, emissiveIntensity: 0.31 }),
  );
  lampHead.position.set(2.76, 1.29, -2.38);
  lampHead.rotation.z = -0.45;
  lampHead.userData.mode = 3;
  const deskLampLight = new THREE.PointLight(0xffcb88, 1.3, 4.8, 1.6);
  deskLampLight.position.set(2.70, 1.28, -2.25);

  const ceramicMat = new THREE.MeshStandardMaterial({ color: 0xf4eee3, roughness: 0.24 });
  const deskMug = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.034, 0.085, 14), ceramicMat);
  deskMug.position.set(2.72, 0.865, -2.06);

  // Wooden headphone stand with pastel studio headphones at (2.84, 0.82, -2.14)
  const hpBase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.062, 0.018, 12), trimMat);
  hpBase.position.set(2.84, 0.829, -2.14);
  const hpStem = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.24, 8), trimMat);
  hpStem.position.set(2.84, 0.95, -2.14);
  const hpMat = new THREE.MeshStandardMaterial({ color: 0xaabfe0, roughness: 0.45 });
  const hpBand = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.013, 8, 18, Math.PI), hpMat);
  hpBand.position.set(2.84, 1.045, -2.14);
  hpBand.rotation.y = Math.PI * 0.22;
  const hpCupL = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.028, 12), hpMat);
  hpCupL.position.set(2.80, 0.985, -2.18);
  hpCupL.rotation.z = Math.PI / 2;
  const hpCupR = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.028, 12), hpMat);
  hpCupR.position.set(2.88, 0.985, -2.10);
  hpCupR.rotation.z = Math.PI / 2;
  studioRoot.add(hpBase, hpStem, hpBand, hpCupL, hpCupR);

  // Stacked pastel notebook + pen at (1.74, 0.82, -2.06)
  const nbBot = new THREE.Mesh(
    new RoundedBoxGeometry(0.16, 0.018, 0.21, 1, 0.004),
    new THREE.MeshStandardMaterial({ color: 0xdfd3c3, roughness: 0.82 }),
  );
  nbBot.position.set(1.74, 0.829, -2.06);
  nbBot.rotation.y = 0.14;
  const nbTop = new THREE.Mesh(
    new RoundedBoxGeometry(0.15, 0.016, 0.19, 1, 0.004),
    new THREE.MeshStandardMaterial({ color: 0xb7d4c8, roughness: 0.78 }),
  );
  nbTop.position.set(1.75, 0.846, -2.05);
  nbTop.rotation.y = -0.06;
  const pen = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.006, 0.15, 6),
    new THREE.MeshStandardMaterial({ color: 0xd98780, roughness: 0.4 }),
  );
  pen.rotation.x = Math.PI / 2;
  pen.rotation.z = 0.35;
  pen.position.set(1.78, 0.86, -2.04);
  studioRoot.add(nbBot, nbTop, pen);

  // Tiny ceramic succulent beside Mac Studio at (1.36, 0.82, -2.48)
  const miniPot = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.038, 0.068, 12), ceramicMat);
  miniPot.position.set(1.36, 0.854, -2.48);
  const miniSucc = new THREE.Mesh(new THREE.SphereGeometry(0.046, 10, 8), ivyLeafMatB);
  miniSucc.scale.set(1.05, 0.72, 1.05);
  miniSucc.position.set(1.36, 0.90, -2.48);
  studioRoot.add(miniPot, miniSucc);

  // Cozy round woven studio mat under the swivel chair
  const studioMat = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.57, 0.014, 28),
    new THREE.MeshStandardMaterial({ color: 0xd8d2be, roughness: 0.96 }),
  );
  studioMat.position.set(2.18, 0.036, -1.42);
  studioMat.receiveShadow = true;
  const studioMatRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.50, 0.012, 6, 32),
    new THREE.MeshStandardMaterial({ color: 0x8fb0a2, roughness: 0.94 }),
  );
  studioMatRing.rotation.x = Math.PI / 2;
  studioMatRing.position.set(2.18, 0.044, -1.42);
  studioRoot.add(studioMat, studioMatRing);

  const artifactGroup = new THREE.Group();
  const folder = new THREE.Mesh(
    new RoundedBoxGeometry(0.28, 0.03, 0.24, 2, 0.006),
    new THREE.MeshStandardMaterial({ color: 0x2ca59f, emissive: 0x10b981, emissiveIntensity: 0.25 }),
  );
  const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.034, 0.245), new THREE.MeshBasicMaterial({ color: 0xf6e05e }));
  artifactGroup.add(folder, ribbon);
  artifactGroup.position.set(1.52, 0.838, -2.04);
  artifactGroup.rotation.y = -0.22;
  artifactGroup.visible = false;

  // Swivel Chair
  const chairMat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const chairSeat = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.08, 0.46, 4, 0.03), chairMat);
  chairSeat.position.set(2.18, 0.51, -1.42);
  chairSeat.castShadow = true;
  const chairBack = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.42, 0.07, 4, 0.03), chairMat);
  chairBack.position.set(2.18, 0.74, -1.19);
  chairBack.castShadow = true;
  const chairPole = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.42, 10), brassMat);
  chairPole.position.set(2.18, 0.27, -1.42);
  const chairBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 5), trimMat);
  chairBase.position.set(2.18, 0.055, -1.42);

  studioRoot.add(
    monBase,
    monNeck,
    monitorFrame,
    monitorScreen,
    keyboard,
    mouse,
    macCube,
    macLed,
    lampBase,
    lampArm,
    lampHead,
    deskLampLight,
    deskMug,
    artifactGroup,
    chairSeat,
    chairBack,
    chairPole,
    chairBase,
  );

  const workbenchHit = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.35, 1.15), new THREE.MeshBasicMaterial({ visible: false }));
  workbenchHit.position.set(2.18, 1.0, -2.25);
  registerInteractive(workbenchHit, "workbench");
  studioRoot.add(workbenchHit);

  // =========================================================================
  // UNIFIED ISLAND — ZONE C: FRONT GARDEN TERRACE (x ∈ [-3.15, 3.15], z ∈ [1.18, 3.18])
  // =========================================================================
  const gardenRoot = new THREE.Group();
  gardenRoot.position.set(0, 0, 0);
  const waterSurface = passage();
  scene.add(waterSurface);
  const officeScene = buildAiOfficeScene({ glowTex, contactTex });
  officeScene.officeRoot.visible = false;
  scene.add(officeScene.officeRoot);
  let activeScenePreset: ScenePreset = "cozy-cabin";
  let showBifang = true;
  let hasReceivedSnapshot = false;
  scene.add(gardenRoot);

  // Lush meadow turf strip + warm wooden lounge deck + curving stone path
  const grassMesh = new THREE.Mesh(
    new RoundedBoxGeometry(6.30, 0.04, 2.02, 2, 0.012),
    new THREE.MeshStandardMaterial({ color: 0xffffff, map: makeGrassTexture(), roughness: 0.94 }),
  );
  grassMesh.position.set(0, -0.005, 2.19);
  grassMesh.receiveShadow = true;
  gardenRoot.add(grassMesh);

  const deckMesh = new THREE.Mesh(new RoundedBoxGeometry(1.95, 0.06, 1.65, 3, 0.02), deskWoodMat);
  deckMesh.position.set(-2.05, 0.025, 2.22);
  deckMesh.receiveShadow = true;
  gardenRoot.add(deckMesh);

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xcbc3b4, roughness: 0.85 });
  // Stepped flagstone threshold pad bridging veranda step beam to stepping stones
  const thresholdPad = new THREE.Mesh(new RoundedBoxGeometry(0.92, 0.04, 0.24, 2, 0.012), stoneMat);
  thresholdPad.position.set(0.05, 0.02, 1.28);
  thresholdPad.receiveShadow = true;
  gardenRoot.add(thresholdPad);
  for (const [sx, sz, r] of [
    [0.12, 1.48, 0.22],
    [0.48, 1.88, 0.20],
    [0.88, 2.28, 0.23],
    [1.36, 2.48, 0.19],
  ] as const) {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, 0.04, 9), stoneMat);
    st.position.set(sx, 0.018, sz);
    st.receiveShadow = true;
    gardenRoot.add(st);
  }

  // Open veranda left corner trellis framing the wall end without blocking
  // the right-side isometric sightline into the Studio & Cabin.
  const ivyMat = new THREE.MeshStandardMaterial({ color: 0x569658, roughness: 0.84 });
  const ivyLightMat = new THREE.MeshStandardMaterial({ color: 0x7cb970, roughness: 0.82 });
  const fairyMat = new THREE.MeshStandardMaterial({
    color: 0xffefbc,
    emissive: 0xffbe62,
    emissiveIntensity: 0.31,
    roughness: 0.28,
  });
  {
    const px = -3.12;
    const tPost = new THREE.Mesh(new RoundedBoxGeometry(0.11, 2.26, 0.11, 2, 0.018), trimMat);
    tPost.position.set(px, 1.13, 1.24);
    tPost.castShadow = true;
    const arm = new THREE.Mesh(new RoundedBoxGeometry(0.88, 0.08, 0.11, 2, 0.015), trimMat);
    arm.position.set(px + 0.44, 2.24, 1.24);
    arm.castShadow = true;
    const brace = new THREE.Mesh(new RoundedBoxGeometry(0.52, 0.055, 0.065, 1, 0.01), trimMat);
    brace.position.set(px + 0.20, 2.04, 1.24);
    brace.rotation.z = -0.78;
    gardenRoot.add(tPost, arm, brace);

    // Flattened organic climbing ivy leaf clusters + delicate fairy lights
    for (let i = 0; i < 7; i++) {
      const f = i / 6;
      const lx = px + 0.08 + f * 0.72;
      const ly = 2.26 - (i % 2) * 0.05 + (i === 0 ? -0.30 : 0);
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.068 + (i % 3) * 0.012, 8, 6), i % 2 ? ivyMat : ivyLightMat);
      leaf.scale.set(1.25, 0.46, 0.85);
      leaf.position.set(lx, ly, 1.25 + (i % 2 ? 0.045 : -0.045));
      leaf.rotation.set(0.18 * (i % 2 ? 1 : -1), i * 0.6, (i % 2 ? 0.35 : -0.32));
      gardenRoot.add(leaf);
    }
    for (let i = 0; i < 4; i++) {
      const bx = px + 0.16 + i * 0.21;
      const by = 2.13 - Math.sin((i / 3) * Math.PI) * 0.06;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), fairyMat);
      bulb.position.set(bx, by, 1.26);
      bulb.userData.mode = 3;
      gardenRoot.add(bulb);
    }

    // Low finished corner post on the right garden edge (+X) to keep the Studio sightline 100% open
    const rPost = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.66, 0.11, 2, 0.018), trimMat);
    rPost.position.set(3.12, 0.33, 1.24);
    rPost.castShadow = true;
    const rCap = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), brassMat);
    rCap.position.set(3.12, 0.69, 1.24);
    gardenRoot.add(rPost, rCap);
  }

  // Low Wooden Garden Side Rails along outer edges (-X and +X), leaving front edge open
  for (const rx of [-3.12, 3.12] as const) {
    const topRail = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.07, 1.92, 2, 0.01), trimMat);
    topRail.position.set(rx, 0.50, 2.17);
    const midRail = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.055, 1.92, 2, 0.01), trimMat);
    midRail.position.set(rx, 0.26, 2.17);
    gardenRoot.add(topRail, midRail);
    for (const pz of [1.26, 2.17, 3.08] as const) {
      const post = new THREE.Mesh(new RoundedBoxGeometry(0.095, 0.60, 0.095, 2, 0.015), trimMat);
      post.position.set(rx, 0.30, pz);
      gardenRoot.add(post);
    }
  }

  // Wooden rail flower boxes filled with miniature pastel blossoms
  const boxFlowerColors = [0xffb8cf, 0xfff0a8, 0xc7defa, 0xffd1b0];
  for (const [fx, fz, side] of [
    [-3.02, 1.72, 1],
    [3.02, 2.62, -1],
  ] as const) {
    const fBox = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.14, 0.64, 2, 0.015), deskWoodMat);
    fBox.position.set(fx, 0.52, fz);
    fBox.castShadow = true;
    gardenRoot.add(fBox);
    for (let i = 0; i < 4; i++) {
      const bz = fz - 0.20 + i * 0.135;
      const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.068, 7, 6), i % 2 ? ivyMat : ivyLightMat);
      tuft.scale.set(0.95, 0.72, 1.1);
      tuft.position.set(fx + side * 0.01, 0.61, bz);
      const blossom = new THREE.Mesh(
        new THREE.SphereGeometry(0.036, 7, 5),
        new THREE.MeshStandardMaterial({ color: boxFlowerColors[i % boxFlowerColors.length], roughness: 0.6 }),
      );
      blossom.position.set(fx + side * 0.025, 0.655, bz);
      gardenRoot.add(tuft, blossom);
    }
  }

  // Warm honey-oak slatted Garden Bench with 2 pastel throw cushions & teacup side stool
  addContactShadow(gardenRoot, -2.12, 2.58, 1.32, 0.72, 0.058);
  for (const sz of [2.46, 2.64] as const) {
    const slat = new THREE.Mesh(new RoundedBoxGeometry(1.18, 0.048, 0.16, 2, 0.012), deskWoodMat);
    slat.position.set(-2.12, 0.42, sz);
    slat.castShadow = true;
    gardenRoot.add(slat);
  }
  for (const by of [0.58, 0.73] as const) {
    const bSlat = new THREE.Mesh(new RoundedBoxGeometry(1.18, 0.11, 0.045, 2, 0.012), deskWoodMat);
    bSlat.position.set(-2.12, by, 2.78);
    bSlat.castShadow = true;
    gardenRoot.add(bSlat);
  }
  for (const bx of [-2.56, -1.68] as const) {
    const leg = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.40, 0.38, 2, 0.01), trimMat);
    leg.position.set(bx, 0.22, 2.58);
    const backPost = new THREE.Mesh(new RoundedBoxGeometry(0.07, 0.44, 0.06, 2, 0.01), trimMat);
    backPost.position.set(bx, 0.59, 2.78);
    gardenRoot.add(leg, backPost);
  }
  const cushSage = new THREE.Mesh(
    new RoundedBoxGeometry(0.28, 0.12, 0.24, 4, 0.045),
    new THREE.MeshStandardMaterial({ color: 0x8fb89d, roughness: 0.88 }),
  );
  cushSage.position.set(-2.40, 0.51, 2.58);
  cushSage.rotation.y = 0.14;
  cushSage.castShadow = true;
  const cushButter = new THREE.Mesh(
    new RoundedBoxGeometry(0.26, 0.11, 0.22, 4, 0.042),
    new THREE.MeshStandardMaterial({ color: 0xf7e6be, roughness: 0.88 }),
  );
  cushButter.position.set(-1.86, 0.505, 2.56);
  cushButter.rotation.y = -0.18;
  cushButter.castShadow = true;
  gardenRoot.add(cushSage, cushButter);

  // Tiny round wooden side stool with cream teacup tucked beside the bench on the left deck
  const stoolTop = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.032, 14), deskWoodMat);
  stoolTop.position.set(-2.46, 0.34, 2.02);
  stoolTop.castShadow = true;
  const stoolLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 0.28, 8), trimMat);
  stoolLeg.position.set(-2.46, 0.19, 2.02);
  const gCup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.038, 0.030, 0.068, 12),
    new THREE.MeshStandardMaterial({ color: 0xfbf4e8, roughness: 0.26 }),
  );
  gCup.position.set(-2.46, 0.39, 2.02);
  gardenRoot.add(stoolTop, stoolLeg, gCup);

  // Rounded storybook meadow shrubs / bushes tucked into corners
  const shrubMatA = new THREE.MeshStandardMaterial({ color: 0x4f9154, roughness: 0.88 });
  const shrubMatB = new THREE.MeshStandardMaterial({ color: 0x67a960, roughness: 0.86 });
  const addShrub = (cx: number, cz: number, scale: number, blossomHex: number) => {
    const bMat = new THREE.MeshStandardMaterial({ color: blossomHex, roughness: 0.62 });
    const puffs: ReadonlyArray<readonly [number, number, number, number, boolean]> = [
      [0, 0.18, 0, 0.24, false],
      [-0.14, 0.14, 0.08, 0.17, true],
      [0.15, 0.13, -0.06, 0.18, true],
      [0.04, 0.28, 0.02, 0.15, true],
    ];
    for (const [dx, dy, dz, r, light] of puffs) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r * scale, 10, 8), light ? shrubMatB : shrubMatA);
      m.scale.set(1.08, 0.84, 1.02);
      m.position.set(cx + dx * scale, dy * scale, cz + dz * scale);
      m.castShadow = true;
      gardenRoot.add(m);
    }
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + 0.5;
      const fl = new THREE.Mesh(new THREE.SphereGeometry(0.036 * scale, 7, 5), bMat);
      fl.position.set(cx + Math.cos(a) * 0.16 * scale, 0.26 * scale, cz + Math.sin(a) * 0.14 * scale);
      gardenRoot.add(fl);
    }
  };
  addShrub(-2.88, 2.94, 0.92, 0xffd1dc);
  addShrub(2.86, 2.86, 1.05, 0xfff0b2);
  addShrub(2.96, 2.15, 0.78, 0xd8ecff);

  // Small warm stone lantern on the right edge of the garden terrace
  addContactShadow(gardenRoot, 2.82, 1.45, 0.58, 0.58, 0.02);
  const lanternBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.20, 0.38, 6), stoneMat);
  lanternBase.position.set(2.82, 0.21, 1.45);
  const lanternGlow = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.20, 0.18),
    new THREE.MeshStandardMaterial({ color: 0xffe4ad, emissive: 0xffb347, emissiveIntensity: 0.31 }),
  );
  lanternGlow.position.set(2.82, 0.50, 1.45);
  lanternGlow.userData.mode = 3;
  const lanternRoof = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.16, 4), stoneMat);
  lanternRoof.rotation.y = Math.PI / 4;
  lanternRoof.position.set(2.82, 0.67, 1.45);
  const gardenLampLight = new THREE.PointLight(0xffc978, 1.2, 4.8, 1.6);
  gardenLampLight.position.set(2.82, 0.62, 1.45);
  gardenRoot.add(lanternBase, lanternGlow, lanternRoof, gardenLampLight);

  // Low fern/clover tufts around stepping stones & stone lantern base
  for (const [tx, tz] of [
    [2.56, 1.56], [2.98, 1.62], [-0.14, 1.62], [0.76, 1.72], [1.14, 2.52],
  ] as const) {
    for (let li = 0; li < 4; li++) {
      const a = (li / 4) * Math.PI * 2 + 0.3;
      const blade = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.018, 0.036, 1, 0.006), li % 2 ? ivyMat : ivyLightMat);
      blade.position.set(tx + Math.cos(a) * 0.04, 0.038, tz + Math.sin(a) * 0.04);
      blade.rotation.y = -a;
      blade.rotation.z = 0.42;
      gardenRoot.add(blade);
    }
  }

  // Centerpiece Goal Plant / Tree in Garden Terrace with glazed saucer & painted pot band
  addContactShadow(gardenRoot, 2.12, 2.08, 1.05, 1.05, 0.02);
  const plantGroup = new THREE.Group();
  plantGroup.position.set(2.12, 0.02, 2.08);
  const potMat = new THREE.MeshStandardMaterial({ color: 0xc97855, roughness: 0.62 });
  const potAccentMat = new THREE.MeshStandardMaterial({ color: 0xf4ead8, roughness: 0.46 });
  const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.27, 0.048, 22), potAccentMat);
  saucer.position.y = 0.024;
  saucer.receiveShadow = true;
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.23, 0.35, 22), potMat);
  pot.position.y = 0.205;
  pot.castShadow = true;
  const potBand = new THREE.Mesh(new THREE.CylinderGeometry(0.289, 0.274, 0.062, 22), potAccentMat);
  potBand.position.y = 0.22;
  const potRim = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.032, 10, 24), potMat);
  potRim.rotation.x = Math.PI / 2;
  potRim.position.y = 0.375;
  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.29, 0.29, 0.03, 18),
    new THREE.MeshStandardMaterial({ color: 0x4b3527, roughness: 0.95 }),
  );
  soil.position.y = 0.382;
  plantGroup.add(saucer, pot, potBand, potRim, soil);
  // Decorative painted dots around the cream band + moss/river pebbles on top of soil
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 5), potMat);
    dot.position.set(Math.cos(a) * 0.285, 0.22, Math.sin(a) * 0.285);
    plantGroup.add(dot);
  }
  const pebbleMat = new THREE.MeshStandardMaterial({ color: 0xc2b9a8, roughness: 0.85 });
  const mossMat = new THREE.MeshStandardMaterial({ color: 0x6ea95e, roughness: 0.92 });
  for (const [px, pz, r, isMoss] of [
    [-0.14, 0.12, 0.042, true], [0.16, -0.09, 0.038, true],
    [0.09, 0.15, 0.028, false], [-0.11, -0.14, 0.030, false],
  ] as const) {
    const pm = new THREE.Mesh(new THREE.SphereGeometry(r, 7, 5), isMoss ? mossMat : pebbleMat);
    pm.scale.set(1.25, 0.45, 1.0);
    pm.position.set(px, 0.402, pz);
    plantGroup.add(pm);
  }
  const foliageGroup = new THREE.Group();
  foliageGroup.position.y = 0.38;
  plantGroup.add(foliageGroup);
  gardenRoot.add(plantGroup);

  // Delicate multi-petal meadow daisies along the grass edges
  const leafClumpMat = new THREE.MeshStandardMaterial({ color: 0x518b4e, roughness: 0.92 });
  const centerMat = new THREE.MeshStandardMaterial({ color: 0xf6c453, roughness: 0.65 });
  const flowerColors = [0xffe0ec, 0xfff8dc, 0xd8ecff, 0xffe2c2];
  for (const [fx, fz, cIdx] of [
    [-0.78, 2.72, 0], [-0.52, 2.86, 1], [-0.30, 2.66, 2],
    [1.68, 2.82, 1], [1.96, 2.88, 3], [2.62, 2.66, 0],
    [2.78, 2.48, 2], [0.98, 1.56, 3], [1.32, 1.46, 0],
    [-0.72, 1.56, 1],
  ] as const) {
    const petalMat = new THREE.MeshStandardMaterial({ color: flowerColors[cIdx], roughness: 0.72 });
    for (let li = 0; li < 2; li++) {
      const blade = new THREE.Mesh(new RoundedBoxGeometry(0.09, 0.012, 0.032, 1, 0.005), leafClumpMat);
      blade.position.set(fx + (li ? 0.025 : -0.025), 0.022, fz);
      blade.rotation.y = li ? 0.65 : -0.55;
      gardenRoot.add(blade);
    }
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.075, 5), leafClumpMat);
    stem.position.set(fx, 0.055, fz);
    gardenRoot.add(stem);
    for (let pi = 0; pi < 5; pi++) {
      const pa = (pi / 5) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 5), petalMat);
      petal.scale.set(1.2, 0.35, 0.8);
      petal.position.set(fx + Math.cos(pa) * 0.032, 0.095, fz + Math.sin(pa) * 0.032);
      petal.rotation.y = -pa;
      gardenRoot.add(petal);
    }
    const disc = new THREE.Mesh(new THREE.SphereGeometry(0.020, 6, 5), centerMat);
    disc.scale.set(1, 0.5, 1);
    disc.position.set(fx, 0.10, fz);
    gardenRoot.add(disc);
  }

  const plantHit = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.45, 1.1), new THREE.MeshBasicMaterial({ visible: false }));
  plantHit.position.set(2.12, 0.75, 2.08);
  registerInteractive(plantHit, "plant");
  gardenRoot.add(plantHit);

  // =========================================================================
  // FIELD PROTOTYPE: a single continuous life surface, rendered with the same
  // studio-grade materials as the main world. This is a focused alternative
  // to room navigation, not a second low-fidelity UI layer.
  // =========================================================================
  const fieldRoot = new THREE.Group();
  fieldRoot.visible = false;
  scene.add(fieldRoot);
  buildCutawayBase(fieldRoot, true, 4.92);
  const fieldFloor = new THREE.Mesh(new THREE.PlaneGeometry(4.76, 4.76), floorMat);
  fieldFloor.rotation.x = -Math.PI / 2;
  fieldFloor.position.y = 0.002;
  fieldFloor.receiveShadow = true;
  fieldRoot.add(fieldFloor);

  const fieldRug = new THREE.Mesh(
    new THREE.CylinderGeometry(1.62, 1.62, 0.035, 40),
    new THREE.MeshStandardMaterial({ color: 0xd8c5a8, roughness: 0.96 }),
  );
  fieldRug.scale.z = 0.70;
  fieldRug.position.set(0.32, 0.028, 0.28);
  fieldRug.receiveShadow = true;
  fieldRoot.add(fieldRug);
  addContactShadow(fieldRoot, 0.30, 0.28, 3.0, 2.3, 0.045, 0.5);

  const fieldWindowMat = new THREE.MeshStandardMaterial({ color: 0x9fc8d2, roughness: 0.78 });
  const fieldWindow = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.18, 0.06), fieldWindowMat);
  fieldWindow.position.set(0.2, 1.66, -2.28);
  fieldRoot.add(fieldWindow);
  const fieldWindowFrame = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.25, 0.09), trimMat);
  fieldWindowFrame.position.set(0.2, 1.66, -2.22);
  const fieldWindowBar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.07, 0.09), trimMat);
  fieldWindowBar.position.set(0.2, 1.66, -2.22);
  fieldRoot.add(fieldWindowFrame, fieldWindowBar);
  const fieldHorizon = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.42, 0.02), new THREE.MeshStandardMaterial({ color: 0x89a879, roughness: 1 }));
  fieldHorizon.position.set(0.2, 1.20, -2.21);
  fieldRoot.add(fieldHorizon);

  const fieldDesk = new THREE.Group();
  fieldDesk.position.set(0.30, 0, 0.15);
  const fieldTop = new THREE.Mesh(new RoundedBoxGeometry(2.55, 0.15, 1.18, 5, 0.055), deskWoodMat);
  fieldTop.position.y = 0.47;
  fieldTop.castShadow = true;
  fieldDesk.add(fieldTop);
  for (const [x, z] of [[-1.03, -0.38], [1.03, -0.38], [-0.92, 0.42], [0.92, 0.42]] as const) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.46, 10), trimMat);
    leg.position.set(x, 0.23, z);
    fieldDesk.add(leg);
  }
  fieldRoot.add(fieldDesk);

  const fieldPaper = new THREE.Group();
  fieldPaper.position.set(-0.57, 0.60, 0.10);
  fieldPaper.rotation.y = -0.22;
  const fieldPaperMat = new THREE.MeshStandardMaterial({ color: 0xfff5d8, roughness: 0.88 });
  const paperBody = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.022, 0.78, 2, 0.015), fieldPaperMat);
  const paperLineMat = new THREE.MeshBasicMaterial({ color: 0xb26b56 });
  for (let i = 0; i < 3; i++) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.007, 0.018), paperLineMat);
    line.position.set(-0.04, 0.018, -0.16 + i * 0.13);
    fieldPaper.add(line);
  }
  const paperSeal = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), new THREE.MeshStandardMaterial({ color: 0xcf6d52, roughness: 0.54 }));
  paperSeal.scale.z = 0.34;
  paperSeal.position.set(0.20, 0.025, 0.23);
  fieldPaper.add(paperBody, paperSeal);
  fieldRoot.add(fieldPaper);
  registerInteractive(fieldPaper, "corkboard");

  const fieldMonitor = new THREE.Group();
  fieldMonitor.position.set(0.74, 0.60, -0.10);
  const fieldMonitorFrame = new THREE.Mesh(new RoundedBoxGeometry(0.92, 0.56, 0.09, 4, 0.045), new THREE.MeshStandardMaterial({ color: 0x35424a, roughness: 0.46, metalness: 0.22 }));
  const fieldMonitorScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.38), new THREE.MeshBasicMaterial({ color: 0x162431 }));
  fieldMonitorScreen.position.set(0, 0.02, 0.052);
  fieldMonitorScreen.rotation.x = -0.04;
  const monitorStand = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.26, 10), trimMat);
  monitorStand.position.y = -0.37;
  const monitorFoot = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.025, 0.20, 3, 0.012), trimMat);
  monitorFoot.position.y = -0.49;
  fieldMonitor.add(fieldMonitorFrame, fieldMonitorScreen, monitorStand, monitorFoot);
  fieldRoot.add(fieldMonitor);
  registerInteractive(fieldMonitor, "workbench");

  const fieldRadio = new THREE.Group();
  fieldRadio.position.set(-0.98, 0.60, -0.26);
  const radioBody = new THREE.Mesh(new RoundedBoxGeometry(0.52, 0.34, 0.22, 4, 0.045), new THREE.MeshStandardMaterial({ color: 0xc87552, roughness: 0.72 }));
  const radioGrille = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.025, 24), new THREE.MeshStandardMaterial({ color: 0x6e4538, roughness: 0.78 }));
  radioGrille.rotation.x = Math.PI / 2;
  radioGrille.position.set(-0.09, 0.02, 0.12);
  const radioKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 12), brassMat);
  radioKnob.rotation.x = Math.PI / 2;
  radioKnob.position.set(0.17, 0.03, 0.12);
  fieldRadio.add(radioBody, radioGrille, radioKnob);
  fieldRoot.add(fieldRadio);
  registerInteractive(fieldRadio, "radio");

  const fieldMemory = new THREE.Group();
  fieldMemory.position.set(1.22, 0.60, 0.45);
  const memoryBook = new THREE.Mesh(new RoundedBoxGeometry(0.55, 0.08, 0.42, 3, 0.025), new THREE.MeshStandardMaterial({ color: 0x8e6fa0, roughness: 0.84 }));
  memoryBook.rotation.y = -0.18;
  const memoryBand = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.09, 0.44), brassMat);
  memoryBand.position.x = -0.04;
  fieldMemory.add(memoryBook, memoryBand);
  fieldRoot.add(fieldMemory);
  registerInteractive(fieldMemory, "bookshelf");

  const fieldPlant = new THREE.Group();
  fieldPlant.position.set(-1.62, 0, -1.20);
  const fieldPot = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.18, 0.36, 18), new THREE.MeshStandardMaterial({ color: 0xd58b62, roughness: 0.92 }));
  fieldPot.position.y = 0.18;
  fieldPlant.add(fieldPot);
  for (const [x, y, z, scale] of [[0, 0.78, 0, 0.34], [-0.20, 0.60, 0.05, 0.23], [0.18, 0.64, -0.05, 0.25]] as const) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(scale, 12, 10), new THREE.MeshStandardMaterial({ color: 0x6f9b69, roughness: 0.94 }));
    leaf.scale.set(0.75, 1.12, 0.52);
    leaf.position.set(x, y, z);
    fieldPlant.add(leaf);
  }
  fieldRoot.add(fieldPlant);
  registerInteractive(fieldPlant, "plant");

  const FIELD_WAYPOINTS: Array<[number, number]> = [[1.56, -0.66], [0.62, -0.15], [-0.35, 0.32], [0.58, 0.72]];

  // Reusable morphology asset. It is deliberately kept separate from room dressing so
  // the same geometry can be ported to the native wgpu renderer later.
  const morphology = createMorphologyAsset({
    addContactShadow,
    registerInteractive,
  });
  const membraneRoot = morphology.root;
  scene.add(membraneRoot);
  const MORPH_WAYPOINTS = morphology.waypoints;
  let morphologyVariant: MorphologyVariant = "fan";

  // Standalone scene studies. These are deliberately separate from the room
  // roots so a shape can be judged inside a complete spatial composition.
  const morphSceneRoot = new THREE.Group();
  morphSceneRoot.name = "bifang-morphology-scene-root";
  morphSceneRoot.visible = false;
  scene.add(morphSceneRoot);
  const morphSceneGroups: Record<MorphSceneId, THREE.Group> = {
    "wind-platform": new THREE.Group(),
    "root-canopy": new THREE.Group(),
    "nest-cave": new THREE.Group(),
    "river-crossing": new THREE.Group(),
    "star-archipelago": new THREE.Group(),
  };
  Object.entries(morphSceneGroups).forEach(([id, group]) => { group.name = `bifang-scene-${id}`; group.visible = false; morphSceneRoot.add(group); });
  const sceneWood = new THREE.MeshStandardMaterial({ color: 0x8f6e50, roughness: 0.82 });
  const sceneWind = new THREE.MeshStandardMaterial({ color: 0x70a9a0, roughness: 0.68, transparent: true, opacity: 0.86 });
  const sceneRootMat = new THREE.MeshStandardMaterial({ color: 0x557b68, roughness: 0.86 });
  const sceneWarm = new THREE.MeshStandardMaterial({ color: 0x8d624d, roughness: 0.93 });
  const sceneWater = new THREE.MeshStandardMaterial({ color: 0x4c98a4, roughness: 0.42, metalness: 0.08, transparent: true, opacity: 0.88 });
  const scenePaper = new THREE.MeshStandardMaterial({ color: 0xd8b68d, roughness: 0.84 });
  const sceneStar = new THREE.MeshBasicMaterial({ color: 0xf6df9d });
  const sceneLine = new THREE.MeshBasicMaterial({ color: 0xd9bd7e, transparent: true, opacity: 0.72 });
  const sceneDark = new THREE.MeshStandardMaterial({ color: 0x18263a, roughness: 0.72 });
  function sceneTube(group: THREE.Group, points: THREE.Vector3[], radius: number, material: THREE.Material) {
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, radius, 8, false), material));
  }
  // 01 Wind platform
  const wind = morphSceneGroups["wind-platform"];
  const windDeck = new THREE.Mesh(new THREE.CylinderGeometry(2.48, 2.66, 0.16, 48), sceneWood);
  windDeck.scale.z = 0.72; windDeck.position.y = -0.08; wind.add(windDeck);
  for (let i = 0; i < 4; i++) {
    const vane = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.025, 2.35), sceneWind);
    vane.rotation.y = Math.PI / 4 + i * Math.PI / 2; vane.position.y = 0.02; wind.add(vane);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.52), new THREE.MeshStandardMaterial({ color: [0xd88968, 0x7d9eb1, 0xd3b66f, 0x8a79a8][i], side: THREE.DoubleSide, roughness: 0.74 }));
    flag.position.set(Math.sin(vane.rotation.y) * 2.25, 0.58, Math.cos(vane.rotation.y) * 1.48); flag.rotation.y = vane.rotation.y; wind.add(flag); registerInteractive(flag, (["corkboard","workbench","bookshelf","radio"] as const)[i]);
  }
  sceneTube(wind, [new THREE.Vector3(-2.9,0.04,-1.1), new THREE.Vector3(-1.55,0.20,-1.32), new THREE.Vector3(-0.2,0.08,-1.05), new THREE.Vector3(1.35,0.18,-1.30), new THREE.Vector3(2.9,0.04,-1.08)], 0.035, sceneLine);
  // 02 Root canopy
  const roots = morphSceneGroups["root-canopy"];
  for (const side of [-1, 1]) {
    sceneTube(roots, [new THREE.Vector3(side * 2.65,0,-1.15), new THREE.Vector3(side * 2.05,0.95,-0.96), new THREE.Vector3(side * 1.42,1.65,-0.88), new THREE.Vector3(side * 0.82,2.05,-0.84)], 0.13, sceneRootMat);
    sceneTube(roots, [new THREE.Vector3(side * 2.45,0,-0.34), new THREE.Vector3(side * 1.76,0.62,0.02), new THREE.Vector3(side * 1.18,1.38,0.12)], 0.075, sceneRootMat);
  }
  const puddle = new THREE.Mesh(new THREE.CircleGeometry(1.14, 32), sceneWater); puddle.rotation.x = -Math.PI / 2; puddle.position.set(0,0.006,-1.25); roots.add(puddle);
  for (let i = 0; i < 7; i++) { const seed = new THREE.Mesh(new THREE.SphereGeometry(0.09 + (i%2)*0.03, 10, 8), sceneStar); seed.position.set(-1.7 + i*0.56, 0.08 + (i%3)*0.22, -0.82 - (i%2)*0.14); roots.add(seed); registerInteractive(seed, i % 2 ? "workbench" : "bookshelf"); }
  // 03 Nest cave
  const cave = morphSceneGroups["nest-cave"];
  const caveFloor = new THREE.Mesh(new THREE.CircleGeometry(2.12, 40), sceneWarm); caveFloor.rotation.x = -Math.PI/2; caveFloor.position.y = -0.04; cave.add(caveFloor);
  for (let i = 0; i < 3; i++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(1.38 + i*0.34, 0.11 - i*0.018, 10, 48), sceneWarm); ring.rotation.x = Math.PI/2; ring.position.set(0,0.16 + i*0.11,-0.58 - i*0.06); ring.scale.z = 0.72; cave.add(ring); }
  const caveMouth = new THREE.Mesh(new THREE.TorusGeometry(1.48,0.12,12,48,Math.PI), new THREE.MeshStandardMaterial({ color:0x4f6570, roughness:0.9 })); caveMouth.position.set(0,0.86,-1.62); cave.add(caveMouth);
  const caveWallMat = new THREE.MeshStandardMaterial({ color: 0x354957, roughness: 0.94 });
  for (const x of [-1.42, 1.42]) { const wall = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.48, 0.42), caveWallMat); wall.position.set(x,0.64,-1.62); wall.rotation.z = x < 0 ? -0.10 : 0.10; cave.add(wall); }
  for (let i=0;i<3;i++){ const stone=new THREE.Mesh(new THREE.IcosahedronGeometry(0.22,1), new THREE.MeshStandardMaterial({color:[0xd6a36f,0x809ea1,0xa87986][i],roughness:0.72})); stone.scale.set(1.2,0.55,0.85); stone.position.set(-0.72+i*0.72,0.14,-1.02); cave.add(stone); registerInteractive(stone, (["corkboard","workbench","radio"] as const)[i]); }
  // 04 River crossing
  const river = morphSceneGroups["river-crossing"];
  sceneTube(river, [new THREE.Vector3(-3.0,0.03,-1.12),new THREE.Vector3(-1.8,0.10,-0.76),new THREE.Vector3(-0.72,0.04,-1.12),new THREE.Vector3(0.55,0.12,-0.72),new THREE.Vector3(2.95,0.03,-1.12)], 0.34, sceneWater);
  for (let i=0;i<5;i++){ const stone=new THREE.Mesh(new THREE.BoxGeometry(0.62,0.14,0.46), sceneDark); stone.position.set(-1.5+i*0.76,0.22,-0.25 + (i%2)*0.16); stone.rotation.y=(i%2?0.12:-0.14); river.add(stone); }
  for (let i=0;i<3;i++){ const page=new THREE.Mesh(new THREE.BoxGeometry(0.78,0.06,1.05), scenePaper); page.position.set(-1.2+i*1.2,0.18,0.72); page.rotation.y=(i-1)*0.18; page.rotation.z=(i-1)*0.08; river.add(page); registerInteractive(page, (["corkboard","bookshelf","workbench"] as const)[i]); }
  // 05 Star archipelago
  const stars = morphSceneGroups["star-archipelago"];
  const islands = [[-2.2,0.28,-0.72],[-1.1,0.42,0.70],[0.12,0.26,-0.54],[1.25,0.48,0.58],[2.28,0.30,-0.48]] as const;
  islands.forEach(([x,y,z],i)=>{ const island=new THREE.Mesh(new THREE.IcosahedronGeometry(0.55-(i%2)*0.07,1), sceneDark); island.scale.set(1.3,0.34,0.82); island.position.set(x,y,z); stars.add(island); const beacon=new THREE.Mesh(new THREE.SphereGeometry(0.08,10,8),sceneStar); beacon.position.set(x,y+0.31,z); stars.add(beacon); registerInteractive(beacon, (["radio","bookshelf","workbench","corkboard","radio"] as const)[i]); });
  for (let i=0;i<islands.length-1;i++){ const a=new THREE.Vector3(islands[i][0],0.46,islands[i][2]); const b=new THREE.Vector3(islands[i+1][0],0.46,islands[i+1][2]); stars.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(a,b),12,0.018,5,false),sceneLine)); }
  const starOrbit=new THREE.Mesh(new THREE.TorusGeometry(2.18,0.025,8,64,Math.PI*1.48),sceneLine); starOrbit.rotation.x=Math.PI/2; starOrbit.rotation.z=0.26; starOrbit.position.y=0.72; stars.add(starOrbit);
  let morphSceneId: MorphSceneId = "wind-platform";
  function setMorphScene(id: MorphSceneId) { morphSceneId = id; Object.values(morphSceneGroups).forEach(group => { group.visible = false; }); morphSceneGroups[id].visible = true; applyMorphSceneAtmosphere(id); }
  setMorphScene(morphSceneId);

  // Garden Fireflies / Pollen Motes
  const fireflyCount = 26;
  const ffGeo = new THREE.BufferGeometry();
  const ffPos = new Float32Array(fireflyCount * 3);
  const ffOff: number[] = [];
  for (let i = 0; i < fireflyCount; i++) {
    ffPos[i * 3] = (Math.random() - 0.5) * 5.8;
    ffPos[i * 3 + 1] = 0.4 + Math.random() * 1.4;
    ffPos[i * 3 + 2] = 1.2 + Math.random() * 1.9;
    ffOff.push(Math.random() * Math.PI * 2);
  }
  ffGeo.setAttribute("position", new THREE.BufferAttribute(ffPos, 3));
  const ffMat = new THREE.PointsMaterial({
    color: 0xffe48f,
    size: 0.05,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  scene.add(new THREE.Points(ffGeo, ffMat));

  // Indoor sunlit dust motes spanning living & studio wings
  const dustCount = 28;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(dustCount * 3);
  const dustOff: number[] = [];
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 5.6;
    dustPos[i * 3 + 1] = 0.35 + Math.random() * 1.9;
    dustPos[i * 3 + 2] = -2.6 + Math.random() * 3.4;
    dustOff.push(Math.random() * Math.PI * 2);
  }
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0xfff3d6,
    size: 0.026,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  scene.add(new THREE.Points(dustGeo, dustMat));

  // =========================================================================
  // STUDIO-GRADE 3D BIFANG RIG (Silky shell-fur + sculpted satin smooth)
  // =========================================================================
  const props = createCabinProps(scene);
  const paws = createPaws(scene);
  let life = new CabinLife();
  const bifangGroup = new THREE.Group();
  const bifangShadow = addContactShadow(scene, 0, 0, 0.86, 0.86, 0.012, 0.65);
  const bifangRig = createBifangRig({
    glowTex,
    initialColor: BIFANG_COLOR_HEX.bifang,
  });
  const bifangVisual = bifangRig.visual;
  registerInteractive(bifangRig.hitMesh, "bifang");
  registerInteractive(bifangRig.moodOrb, "bifang");
  bifangGroup.add(bifangVisual);
  bifangGroup.rotation.y = 0.50;
  bifangVisual.rotation.x = -0.27;
  bifangGroup.position.set(0.62, 0.735, -1.52);
  scene.add(bifangGroup);
  const bifangChibi = createBifangChibiVisual(camera);
  bifangChibi.root.visible = true;
  scene.add(bifangChibi.root);
  interactiveMeshes.push(bifangChibi.hitBox);

  // Unified island companions. All four provider chibis inhabit the same
  // open island alongside Bifang when no live projection overrides them.
  const defaultAgentNpcs: AgentNpcDefinition[] = [
    {
      id: "gpt",
      name: "GPT 龙娘",
      role: "构建代理",
      character: "gpt",
      color: "#22a06b",
      room: "studio",
      activity: "working",
      status: "整理 world runtime",
      localPosition: [2.15, -0.78],
      waypoints: [[2.15, -0.78], [1.75, -0.15]],
    },
    {
      id: "claude",
      name: "Claude 大小姐",
      role: "研究代理",
      character: "claude",
      color: "#e69a74",
      room: "cabin",
      activity: "talking",
      status: "审阅方案",
      localPosition: [-1.42, -0.35],
      waypoints: [[-1.42, -0.35]],
    },
    {
      id: "gemini",
      name: "Gemini 星娘",
      role: "视觉代理",
      character: "gemini",
      color: "#8a7cf6",
      room: "garden",
      activity: "walking",
      status: "巡游花园",
      localPosition: [0.35, 2.25],
      waypoints: [[0.35, 2.25], [-0.85, 2.15], [1.15, 1.98]],
    },
    {
      id: "deepseek",
      name: "DeepSeek 鲸鱼娘",
      role: "推理代理",
      character: "deepseek",
      color: "#3b82c4",
      room: "cabin",
      activity: "working",
      status: "深度推理中",
      localPosition: [0.68, -0.20],
      waypoints: [[0.68, -0.20], [1.05, -0.62]],
    },
  ];
  const npcManager = createAgentNpcManager({
    scene,
    camera,
    contactTex,
    anchorFor: id => id === "bifang" ? bifangGroup.position : undefined,
    onInteract: id => {
      const selected = snapshot.agents.find(agent => agent.id === id);
      if (window.nsh) postToApp({ type: "agent_interact", agentId: id });
      else showBubble(selected?.speech ?? selected?.statusLabel ?? `${id} 正在这里工作。`, 2.6);
    },
  });
  npcManager.sync(defaultAgentNpcs, []);
  interactiveMeshes.push(...npcManager.hitMeshes());

  function projectedNpcActivity(activity: string): AgentNpcDefinition["activity"] {
    switch (activity) {
      case "working":
        return "working";
      case "delegating":
        return "delegating";
      case "awaiting_approval":
        return "awaiting";
      case "talking":
        return "talking";
      case "celebrating":
        return "celebrating";
      case "failed":
        return "failed";
      case "offline":
        return "offline";
      case "sleeping":
        return "sleeping";
      case "walking":
        return "walking";
      default:
        return "idle";
    }
  }

  function syncProjectedNpcs(next: WorldSnapshot) {
    const projected = (next.agents ?? [])
      .filter(agent => agent.id !== "bifang" && agent.avatar !== "bifang")
      .map((agent, index): AgentNpcDefinition => {
        const activity = projectedNpcActivity(agent.activity);
        const colors = ["#7aa7ff", "#e7a16f", "#a78bfa", "#79d2b0", "#f6c453"];
        const localPosition: [number, number] = [
          (agent.position.x - 0.5) * 3.0,
          (agent.position.y - 0.5) * 3.0,
        ];
        const clampLocal = (value: number) => Math.max(-1.15, Math.min(1.15, value));
        return {
          id: agent.id,
          name: agent.name,
          role: agent.role,
          character: agent.character,
          color: colors[index % colors.length],
          room: agent.room,
          activity,
          status: agent.speech ?? agent.focus ?? agent.statusLabel,
          progress: agent.progress ?? undefined,
          targetAgentId: agent.targetAgentId,
          isSubagent: agent.isSubagent,
          parentNpcId: agent.parentNpcId,
          updatedAt: agent.updatedAt,
          localPosition,
          waypoints: [
            localPosition,
            [clampLocal(localPosition[0] + 0.58), clampLocal(localPosition[1] - 0.24)],
            [clampLocal(localPosition[0] - 0.42), clampLocal(localPosition[1] + 0.28)],
          ],
        };
      });
    // The projection can add or remove remote sessions. Refresh the raycast
    // registry together with the manager so newly arrived companions remain
    // tappable and removed ones cannot intercept taps.
    const definitions = hasReceivedSnapshot || projected.length > 0 || window.nsh ? projected : defaultAgentNpcs;
    npcManager.sync(definitions, next.encounters ?? []);
    for (let index = interactiveMeshes.length - 1; index >= 0; index--) {
      if (interactiveMeshes[index].userData.npcId) interactiveMeshes.splice(index, 1);
    }
    interactiveMeshes.push(...npcManager.hitMeshes());
  }

  const sparkleGeo = new THREE.OctahedronGeometry(0.046, 0);
  const sparkleMat = [0xffc243,0x62dbbc].map(color => new THREE.MeshBasicMaterial({color}));
  const sparkles: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; life: number }> = [];
  function spawnSparkles() {
    for (let i = 0; i < 14; i++) {
      const sp = new THREE.Mesh(sparkleGeo, sparkleMat[i % 2]);
      sp.position.copy(bifangGroup.position).add(new THREE.Vector3(0, 0.35, 0));
      scene.add(sp);
      const angle = (i / 14) * Math.PI * 2;
      sparkles.push({
        mesh: sp,
        vel: new THREE.Vector3(Math.cos(angle) * 1.57, 1.7 + Math.random() * 0.7, Math.sin(angle) * 1.57),
        life: 1.0,
      });
    }
  }

  let bubbleTimer = 0;
  function showBubble(text: string, duration = 3.2) {
    bubbleEl.textContent = text;
    bubbleEl.classList.add("visible");
    bubbleTimer = duration;
  }
  let toastTimer = 0;
  function showToast(text: string) {
    toastEl.textContent = text;
    toastEl.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl.classList.remove("visible"), 1600);
  }

  const ROOM_WAYPOINTS: Record<RoomId, Array<[number, number]>> = {
    cabin: [
      [0.62, -1.52],
      [0.62, -0.82],
      [0.24, -1.16],
      [-0.25, -1.62],
    ],
    studio: [
      [1.55, -0.35],
      [2.10, -0.78],
      [1.65, -1.15],
      [1.35, -0.25],
    ],
    garden: [
      [-0.15, 1.95],
      [0.65, 2.05],
      [-0.85, 1.85],
      [0.25, 1.62],
    ],
  };

  const bifangCtrl = {
    targetPos: new THREE.Vector3(0.62, 0.735, -1.52),
    pauseTimer: 6.8,
    hopTimer: 0,
    celebrateTimer: 0,
    speed: 0,
    height: 0.76,
    attention: 0,
    idleTime: 0,
    drowsiness: 0,
    waypointIdx: 0,
    lastRoom: "cabin" as RoomId,
  };

  // Dynamic Updaters
  let lastTheme: RoomTheme | null = null;
  let lastPlantStage = -1;
  let lastNoteKey = "";
  let lastCalKey = "";

  function updateMonitorCanvas(nowMs: number) {
    const ws = snapshot.workstation;
    screenCtx.fillStyle = "#0b1322";
    screenCtx.fillRect(0, 0, 256, 160);
    const accent =
      ws.pendingApprovalsCount > 0
        ? "#f59e0b"
        : ws.runningSessionsCount > 0 || snapshot.bifang.activity === "working"
          ? "#3b82f6"
          : ws.modelReady
            ? "#2fcfd8"
            : "#94a3b8";

    screenCtx.fillStyle = accent;
    screenCtx.fillRect(0, 0, 256, 22);
    screenCtx.fillStyle = "#0b1322";
    screenCtx.font = "bold 12px system-ui";
    screenCtx.fillText(
      ws.pendingApprovalsCount > 0
        ? "AWAITING APPROVAL"
        : ws.modelReady
          ? "BIFANG RUNTIME READY"
          : "OFFLINE WORKBENCH",
      12,
      15,
    );

    const phase = nowMs * 0.004;
    for (let i = 0; i < 14; i++) {
      const amp = ws.modelReady || ws.runningSessionsCount > 0 ? Math.abs(Math.sin(phase + i * 0.55)) * 46 + 12 : 12 + (i % 3) * 6;
      screenCtx.fillStyle = accent;
      screenCtx.globalAlpha = 0.82;
      screenCtx.fillRect(18 + i * 16, 118 - amp, 10, amp);
    }
    screenCtx.globalAlpha = 1;
    screenCtx.fillStyle = "#cbd5e1";
    screenCtx.font = "12px system-ui";
    screenCtx.fillText(
      ws.onlineDevicesCount > 0
        ? `Online: ${ws.onlineDevicesCount}  Artifacts: ${ws.artifactCount}`
        : `Artifacts: ${ws.artifactCount}  Tap to connect`,
      16,
      144,
    );
    screenTex.needsUpdate = true;
    macLedMat.color.setHex(ws.onlineDevicesCount > 0 ? 0x10b981 : 0x94a3b8);
  }

  function updateCalendarCanvas() {
    const { dayOfMonth, weekdayLabel } = snapshot.environment;
    const key = `${dayOfMonth}-${weekdayLabel}`;
    if (key === lastCalKey) return;
    lastCalKey = key;
    calCtx.fillStyle = "#fffdf8";
    calCtx.fillRect(0, 0, 256, 320);
    calCtx.fillStyle = "#d95d47";
    calCtx.fillRect(0, 0, 256, 76);
    calCtx.fillStyle = "#ffffff";
    calCtx.font = "bold 26px system-ui";
    calCtx.textAlign = "center";
    calCtx.fillText(weekdayLabel, 128, 48);
    calCtx.fillStyle = "#1f2937";
    calCtx.font = "bold 118px system-ui";
    calCtx.fillText(String(dayOfMonth), 128, 212);
    calCtx.fillStyle = "#6b7280";
    calCtx.font = "20px system-ui";
    calCtx.fillText("Bifang World", 128, 276);
    calTex.needsUpdate = true;
  }

  function rebuildStickyNotes() {
    const notes = snapshot.environment.notes;
    const key = notes.map(n => `${n.id}:${n.color}:${n.done}`).join("|");
    if (key === lastNoteKey) return;
    lastNoteKey = key;
    postcard.visible = notes.length < 3;
    stickyGroup.traverse(child => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        child.material.dispose();
      }
    });
    stickyGroup.clear();
    notes.slice(0, 8).forEach((note, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const paper = new THREE.Mesh(
        new THREE.BoxGeometry(0.014, 0.21, 0.21),
        new THREE.MeshStandardMaterial({
          color: STICKY_HEX[note.color],
          roughness: 0.85,
          opacity: note.done ? 0.68 : 1,
          transparent: note.done,
        }),
      );
      paper.position.set(-3.05, 1.59 - row * 0.28, -0.82 + col * 0.24);
      paper.rotation.x = ((idx % 3) - 1) * 0.08;
      stickyGroup.add(paper);
      const pin = new THREE.Mesh(
        new THREE.SphereGeometry(0.025, 8, 8),
        new THREE.MeshStandardMaterial({ color: note.done ? 0x10b981 : 0xc55238 }),
      );
      pin.position.set(-3.026, paper.position.y + 0.07, paper.position.z);
      stickyGroup.add(pin);
    });
  }

  function createCurvedLeafMesh(length: number, width: number, mat: THREE.Material) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.quadraticCurveTo(width, length * 0.42, 0, length);
    shape.quadraticCurveTo(-width, length * 0.42, 0, 0);
    const geo = new THREE.ShapeGeometry(shape, 8);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = y / length;
      pos.setZ(i, -t * t * length * 0.36);
    }
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, mat);
  }

  function rebuildPlant(stage: 0 | 1 | 2 | 3) {
    if (stage === lastPlantStage) return;
    lastPlantStage = stage;
    while (foliageGroup.children.length > 0) foliageGroup.remove(foliageGroup.children[0]);

    const stemMat = new THREE.MeshStandardMaterial({ color: 0x438f52, roughness: 0.72 });
    const leafDarkMat = new THREE.MeshStandardMaterial({ color: 0x438f52, roughness: 0.60, side: THREE.DoubleSide });
    const leafMidMat = new THREE.MeshStandardMaterial({ color: 0x5eb364, roughness: 0.56, side: THREE.DoubleSide });
    const leafLightMat = new THREE.MeshStandardMaterial({ color: 0x83ca76, roughness: 0.54, side: THREE.DoubleSide });
    const sakuraMat = new THREE.MeshStandardMaterial({ color: 0xffa8c2, roughness: 0.48 });
    const buttercupMat = new THREE.MeshStandardMaterial({ color: 0xfff0a8, roughness: 0.48 });
    const centerGoldMat = new THREE.MeshStandardMaterial({ color: 0xf6c453, roughness: 0.45 });
    const fairyBudMat = new THREE.MeshStandardMaterial({
      color: 0xfff2bd,
      emissive: 0xffc668,
      emissiveIntensity: 0.31,
      roughness: 0.3,
    });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5436, roughness: 0.85 });

    const addBlossom = (x: number, y: number, z: number, scale: number, mat: THREE.Material) => {
      const fl = new THREE.Group();
      fl.position.set(x, y, z);
      const center = new THREE.Mesh(new THREE.SphereGeometry(0.030 * scale, 7, 6), centerGoldMat);
      fl.add(center);
      for (let p = 0; p < 5; p++) {
        const pa = (p / 5) * Math.PI * 2;
        const petal = new THREE.Mesh(new THREE.SphereGeometry(0.038 * scale, 7, 5), mat);
        petal.scale.set(1.22, 0.42, 0.82);
        petal.position.set(Math.cos(pa) * 0.048 * scale, 0, Math.sin(pa) * 0.048 * scale);
        petal.rotation.y = -pa;
        fl.add(petal);
      }
      foliageGroup.add(fl);
    };

    if (stage === 0) {
      // Cute arching twin-leaf sprout with secondary basal leaf & glowing dewdrop bud
      const curvePts = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.02, 0.11, 0.01),
        new THREE.Vector3(-0.01, 0.24, 0.02),
      ];
      const stem = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curvePts), 10, 0.019, 7, false), stemMat);
      stem.castShadow = true;
      const l1 = createCurvedLeafMesh(0.25, 0.105, leafMidMat);
      l1.position.set(-0.01, 0.22, 0.02);
      l1.rotation.order = "YXZ";
      l1.rotation.set(0.92, 0.55, 0.14);
      const l2 = createCurvedLeafMesh(0.23, 0.098, leafLightMat);
      l2.position.set(-0.01, 0.22, 0.02);
      l2.rotation.order = "YXZ";
      l2.rotation.set(0.96, -2.55, -0.12);
      const basal = createCurvedLeafMesh(0.18, 0.068, leafDarkMat);
      basal.position.set(0.04, 0.05, -0.02);
      basal.rotation.order = "YXZ";
      basal.rotation.set(0.92, -0.85, 0);
      const dew = new THREE.Mesh(new THREE.SphereGeometry(0.030, 8, 8), fairyBudMat);
      dew.position.set(-0.01, 0.265, 0.025);
      dew.userData.mode = 3;
      foliageGroup.add(stem, l1, l2, basal, dew);
      return;
    }

    if (stage === 1) {
      // Layered two-tier rosette of 8 curved leaves in two greens + tiny buds
      for (let i = 0; i < 8; i++) {
        const outer = i < 5;
        const ang = (i / (outer ? 5 : 3)) * Math.PI * 2 + (outer ? 0.1 : 0.7);
        const len = outer ? 0.44 + (i % 2) * 0.06 : 0.34;
        const leaf = createCurvedLeafMesh(len, outer ? 0.115 : 0.095, outer ? leafDarkMat : leafLightMat);
        leaf.position.set(Math.cos(ang) * (outer ? 0.07 : 0.04), outer ? 0.02 : 0.11, Math.sin(ang) * (outer ? 0.07 : 0.04));
        leaf.rotation.order = "YXZ";
        leaf.rotation.y = ang;
        leaf.rotation.x = outer ? 0.62 + (i % 2) * 0.14 : 0.36;
        foliageGroup.add(leaf);
      }
      for (let b = 0; b < 3; b++) {
        const a = b * 2.1 + 0.4;
        const bStem = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.013, 0.28, 6), stemMat);
        bStem.position.set(Math.cos(a) * 0.06, 0.15, Math.sin(a) * 0.06);
        const bud = new THREE.Mesh(new THREE.SphereGeometry(0.032, 7, 6), b % 2 ? sakuraMat : buttercupMat);
        bud.position.set(Math.cos(a) * 0.06, 0.30, Math.sin(a) * 0.06);
        foliageGroup.add(bStem, bud);
      }
      return;
    }

    if (stage === 2) {
      // Lush 11-leaf foliage mound with 4 curving stems topped by layered pastel blossoms
      for (let i = 0; i < 11; i++) {
        const ang = (i / 11) * Math.PI * 2 + (i % 2) * 0.22;
        const tier = i % 3;
        const len = 0.48 + tier * 0.08;
        const mat = tier === 0 ? leafDarkMat : tier === 1 ? leafMidMat : leafLightMat;
        const leaf = createCurvedLeafMesh(len, 0.125, mat);
        leaf.position.set(Math.cos(ang) * 0.075, 0.03 + tier * 0.045, Math.sin(ang) * 0.075);
        leaf.rotation.order = "YXZ";
        leaf.rotation.y = ang;
        leaf.rotation.x = 0.44 + tier * 0.14;
        foliageGroup.add(leaf);
      }
      const blooms: ReadonlyArray<readonly [number, number, number, number, boolean]> = [
        [0.14, 0.56, 0.09, 1.15, true],
        [-0.16, 0.50, 0.11, 1.0, false],
        [0.02, 0.64, -0.14, 1.1, true],
        [-0.10, 0.46, -0.13, 0.92, false],
      ];
      for (const [bx, by, bz, sc, isPink] of blooms) {
        const st = new THREE.Mesh(
          new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([
              new THREE.Vector3(0, 0.02, 0),
              new THREE.Vector3(bx * 0.55, by * 0.55, bz * 0.55),
              new THREE.Vector3(bx, by, bz),
            ]),
            8,
            0.013,
            6,
            false,
          ),
          stemMat,
        );
        foliageGroup.add(st);
        addBlossom(bx, by, bz, sc, isPink ? sakuraMat : buttercupMat);
      }
      return;
    }

    // Stage 3: Organic miniature flowering tree with curved trunk, forked branches & fairy buds
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.03, 0.24, 0.02),
      new THREE.Vector3(-0.02, 0.52, -0.01),
      new THREE.Vector3(0.01, 0.72, 0.02),
    ]);
    const trunk = new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 12, 0.068, 9, false), trunkMat);
    trunk.castShadow = true;
    foliageGroup.add(trunk);
    for (const [bx, by, bz] of [[-0.22, 0.66, 0.10], [0.24, 0.68, -0.09]] as const) {
      const br = new THREE.Mesh(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.46, 0), new THREE.Vector3(bx * 0.6, 0.58, bz * 0.6), new THREE.Vector3(bx, by, bz)]),
          8,
          0.036,
          7,
          false,
        ),
        trunkMat,
      );
      br.castShadow = true;
      foliageGroup.add(br);
    }
    for (const [cx, cy, cz, r, mat] of [
      [0, 0.86, 0, 0.34, leafDarkMat],
      [-0.24, 0.74, 0.14, 0.26, leafMidMat],
      [0.24, 0.76, -0.12, 0.27, leafMidMat],
      [-0.12, 0.96, -0.10, 0.23, leafLightMat],
      [0.14, 0.94, 0.16, 0.22, leafLightMat],
      [0.02, 1.04, -0.02, 0.20, leafLightMat],
    ] as const) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 11, 9), mat);
      puff.scale.set(1.12, 0.82, 1.06);
      puff.position.set(cx, cy, cz);
      puff.castShadow = true;
      foliageGroup.add(puff);
    }
    for (const [fx, fy, fz, pink] of [
      [0.22, 0.92, 0.24, true],
      [-0.22, 0.86, 0.26, false],
      [-0.04, 1.12, 0.12, true],
      [0.32, 0.78, -0.02, false],
      [-0.32, 0.76, -0.04, true],
      [0.10, 1.04, -0.20, false],
      [-0.14, 0.96, -0.24, true],
    ] as const) {
      addBlossom(fx, fy, fz, 0.92, pink ? sakuraMat : buttercupMat);
    }
    for (const [gx, gy, gz] of [
      [0.08, 0.88, 0.30], [-0.18, 1.02, 0.14], [0.24, 0.84, -0.22],
    ] as const) {
      const bud = new THREE.Mesh(new THREE.SphereGeometry(0.030, 7, 6), fairyBudMat);
      bud.position.set(gx, gy, gz);
      bud.userData.mode = 3;
      foliageGroup.add(bud);
    }
  }

  function applySnapshot(next: WorldSnapshot) {
    snapshot = next;
    hasReceivedSnapshot = true;
    const nextPreset: ScenePreset = next.environment.scenePreset === "ai-office" ? "ai-office" : "cozy-cabin";
    activeScenePreset = nextPreset;
    const isOffice = nextPreset === "ai-office";
    cabinRoot.visible = !isOffice && !morphMode && !fieldMode;
    studioRoot.visible = !isOffice && !morphMode && !fieldMode;
    gardenRoot.visible = !isOffice && !morphMode && !fieldMode;
    waterSurface.visible = !isOffice && !morphMode;
    officeScene.officeRoot.visible = isOffice && !morphMode && !fieldMode;
    npcManager.setScenePreset(nextPreset);
    officeScene.updateTimeOfDay(next.environment.timeOfDay);
    showBifang =
      (next.agents ?? []).length === 0 ||
      (next.agents ?? []).some(a => a.id === "bifang" || a.avatar === "bifang");

    targetRoomX = ROOM_X[next.environment.activeRoom] ?? 0;
    syncProjectedNpcs(next);

    if (lastTheme !== next.environment.roomTheme) {
      lastTheme = next.environment.roomTheme;
      const p = THEME_PALETTES[lastTheme];
      wallMat.color.setHex(p.wall);
      wainscotMat.color.setHex(p.wainscot);
      capMat.color.setHex(p.cap);
      trimMat.color.setHex(p.trim);
      plinthMat.color.setHex(p.plinth);
      quiltMat.color.setHex(p.quilt);
      chairMat.color.copy(quiltMat.color);
      quiltAccentMat.color.setHex(p.quiltAccent);
      deskWoodMat.color.setHex(p.deskWood);
      curtainMat.color.setHex(p.curtain);
      throwMat.color.setHex(p.quiltAccent);
      floorMat.map?.dispose();
      floorMat.bumpMap?.dispose();
      rugMat.map?.dispose();
      const wood = makeWoodTextures(p.floorA, p.floorB);
      floorMat.map = wood.map;
      floorMat.bumpMap = wood.bump;
      floorMat.bumpScale = 0.012;
      floorMat.needsUpdate = true;
      rugMat.map = makeRugTexture(p.rugBase, p.rugBorder);
      rugMat.needsUpdate = true;
    }

    const atm = TIME_ATMOSPHERES[next.environment.timeOfDay];
    bgUniforms.topColor.value.setHex(atm.bgTop);
    bgUniforms.bottomColor.value.setHex(atm.bgBottom);
    if (windowTime !== next.environment.timeOfDay) {
      windowTime = next.environment.timeOfDay;
      winSkyMat.map?.dispose();
      winSkyMat.map = drawWindow(windowTime, atm.winSkyTop, atm.winSkyBot);
      winSkyMat.needsUpdate = true;
      lightCabin(windowTime);
    }
    paneLight.setHex(atm.sunColor).multiplyScalar(atm.sunbeamOpacity * 7.4);
    sunLight.color.setHex(atm.sunColor);
    sunLight.intensity = atm.sunIntensity * 0.97;
    hemiLight.color.setHex(atm.hemiSky);
    hemiLight.groundColor.setHex(atm.hemiGround);
    hemiLight.intensity = atm.hemiIntensity * 0.89;
    scene.environmentIntensity = atm.envIntensity * 0.60;
    deskLampLight.intensity = atm.lampIntensity;
    bedsideLight.intensity = atm.lampIntensity * 1.1;
    gardenLampLight.intensity = atm.lampIntensity * 1.1;
    sunbeamMat.opacity = atm.sunbeamOpacity;
    sunbeam.visible = activeScenePreset !== "ai-office" && atm.sunbeamOpacity > 0.01;
    ffMat.opacity = atm.fireflyOpacity;
    dustMat.opacity = next.environment.timeOfDay === "night" ? 0.06 : 0.28;

    const bodyHex = BIFANG_COLOR_HEX[next.bifang.color] ?? "#2E8C86";
    paws.appearance(bodyHex, next.bifang.finish === "smooth");
    bifangRig.applyAppearance({
      colorHex: bodyHex,
      finish: next.bifang.finish,
      mood: next.bifang.mood,
    });

    tuneStations(next.workstation);
    const { waitingCount, runningCount, draftCount } = next.workstation;
    deskPost.visible = activeScenePreset !== "ai-office" && !!(waitingCount || runningCount || draftCount);
    sealMat.color.setHex(waitingCount ? 0xe04f2f : runningCount ? 0x007e73 : 0x8769be);
    artifactGroup.visible = activeScenePreset !== "ai-office" && next.workstation.artifactCount > 0;
    rebuildPlant(next.environment.plantStage);
    rebuildStickyNotes();
    updateCalendarCanvas();
  }

  function applyMorphAtmosphere(enabled: boolean) {
    // The garden's shared water plane spans the whole three-room world. It is
    // useful in the diorama, but would read as an accidental floor in a
    // standalone form study.
    waterSurface.visible = !enabled;
    if (!enabled) {
      if (!bgSphere.parent) scene.add(bgSphere);
      bgSphere.visible = true;
      (bgSphere.material as THREE.ShaderMaterial).visible = true;
      renderer.setClearColor(0x000000, 0);
      scene.background = null;
      const atm = TIME_ATMOSPHERES[snapshot.environment.timeOfDay];
      bgUniforms.topColor.value.setHex(atm.bgTop);
      bgUniforms.bottomColor.value.setHex(atm.bgBottom);
      sunLight.color.setHex(atm.sunColor);
      sunLight.intensity = atm.sunIntensity * 0.97;
      hemiLight.color.setHex(atm.hemiSky);
      hemiLight.groundColor.setHex(atm.hemiGround);
      hemiLight.intensity = atm.hemiIntensity * 0.89;
      scene.environmentIntensity = atm.envIntensity * 0.60;
      return;
    }
    // The form lab uses a neutral dark study stage so silhouette differences stay
    // visible. The warm key light keeps the Bifang readable without a room context.
    scene.remove(bgSphere);
    bgSphere.visible = false;
    (bgSphere.material as THREE.ShaderMaterial).visible = false;
    renderer.setClearColor(0x0b121d, 1);
    scene.background = new THREE.Color(0x0b121d);
    bgUniforms.topColor.value.setHex(0x0b121d);
    bgUniforms.bottomColor.value.setHex(0x0f1a2a);
    sunLight.color.setHex(0xffe0b0);
    sunLight.intensity = 1.85;
    hemiLight.color.setHex(0x9bc7df);
    hemiLight.groundColor.setHex(0x0c1726);
    hemiLight.intensity = 0.94;
    scene.environmentIntensity = 0.32;
  }

  function applyMorphSceneAtmosphere(id: MorphSceneId) {
    const colors: Record<MorphSceneId, number> = {
      "wind-platform": 0x1b2835,
      "root-canopy": 0x142b2b,
      "nest-cave": 0x30232b,
      "river-crossing": 0x142d3d,
      "star-archipelago": 0x080f22,
    };
    const color = colors[id];
    renderer.setClearColor(color, 1);
    scene.background = new THREE.Color(color);
  }

  function handleMessage(raw: string) {
    let msg: AppToWorldMessage;
    try {
      msg = JSON.parse(raw) as AppToWorldMessage;
    } catch {
      return;
    }
    switch (msg.type) {
      case "set_field_mode": {
        fieldMode = Boolean((msg as AppToWorldMessage & { enabled?: boolean }).enabled);
        morphMode = false;
        applyMorphAtmosphere(false);
        morphSceneRoot.visible = false;
        fieldRoot.visible = fieldMode;
        membraneRoot.visible = false;
        cabinRoot.visible = !fieldMode;
        studioRoot.visible = !fieldMode;
        gardenRoot.visible = !fieldMode;
        currentRoomX = targetRoomX = 0;
        crossing = null;
        bifangCtrl.lastRoom = snapshot.environment.activeRoom;
        bifangCtrl.waypointIdx = 0;
        bifangCtrl.targetPos.set(...FIELD_WAYPOINTS[0], 0.76);
        bifangGroup.position.set(FIELD_WAYPOINTS[0][0], 0.76, FIELD_WAYPOINTS[0][1]);
        showToast(fieldMode ? "生活表面：毕方、工作、设备和记忆在同一处" : "回到箱庭空间");
        break;
      }
      case "set_morph_mode": {
        morphMode = Boolean((msg as AppToWorldMessage & { enabled?: boolean }).enabled);
        fieldMode = false;
        morphSceneRoot.visible = morphMode;
        morphology.setVariant(morphologyVariant);
        membraneRoot.visible = morphMode;
        fieldRoot.visible = false;
        cabinRoot.visible = !morphMode;
        studioRoot.visible = !morphMode;
        gardenRoot.visible = !morphMode;
        currentRoomX = targetRoomX = 0;
        crossing = null;
        bifangCtrl.lastRoom = snapshot.environment.activeRoom;
        bifangCtrl.waypointIdx = 0;
        bifangCtrl.targetPos.set(MORPH_WAYPOINTS[0][0], 0.76, MORPH_WAYPOINTS[0][1]);
        bifangGroup.position.set(MORPH_WAYPOINTS[0][0], 0.76, MORPH_WAYPOINTS[0][1]);
        applyMorphAtmosphere(morphMode);
        if (!morphMode) applySnapshot(snapshot);
        showToast(morphMode ? "形态实验：一枚会呼吸的羽膜世界" : "回到箱庭空间");
        break;
      }
      case "set_morph_variant": {
        const requested = (msg as AppToWorldMessage & { variant?: MorphologyVariant }).variant;
        if (requested && ["fan", "crown", "nest", "orbit", "spine", "river", "constellation", "tactile", "book", "caravan", "cocoon", "archipelago"].includes(requested)) {
          morphologyVariant = requested;
          morphology.setVariant(requested);
          membraneRoot.visible = morphMode;
          showToast(`形态方案：${{ fan: "羽膜", crown: "花冠", nest: "巢穴", orbit: "轨道", spine: "脊柱", river: "流带", constellation: "星簇", tactile: "触台", book: "折页", caravan: "迁徙", cocoon: "茧房", archipelago: "群岛" }[requested]}`);
        }
        break;
      }
      case "set_morph_scene": {
        const requested = (msg as AppToWorldMessage & { scene?: MorphSceneId }).scene;
        if (requested && requested in morphSceneGroups) {
          setMorphScene(requested);
          morphSceneRoot.visible = morphMode;
        }
        break;
      }
      case "sync_snapshot":
        applySnapshot(msg.snapshot);
        if (!positioned) {
          positioned = true;
          currentRoomX = targetRoomX;
        }
        break;
      case "set_room":
        targetRoomX = ROOM_X[msg.room] ?? 0;
        snapshot = { ...snapshot, environment: { ...snapshot.environment, activeRoom: msg.room } };
        break;
      case "set_stage_framing":
        visibleRatio = Math.max(0.15, Math.min(0.95, msg.visibleRatio));
        break;
      case "cabin_cue":
        life.pending = msg.cue.kind;
        life.queuedSlot = msg.cue.slot ?? 0;
        life.queuedColor = msg.cue.color ?? "amber";
        break;
      case "trigger_pet":
        if (bifangCtrl.hopTimer < PET_DURATION - 0.18) startHop();
        if (msg.speech) showBubble(msg.speech);
        break;
      case "trigger_celebrate":
        bifangCtrl.hopTimer = 0;
        bifangCtrl.celebrateTimer = CELEBRATE_DURATION;
        spawnSparkles();
        if (msg.speech) showBubble(msg.speech, 3.6);
        break;
      case "set_paused":
        paused = msg.paused;
        if (!paused) {
          lastTime = performance.now();
          if (!rafId) rafId = requestAnimationFrame(tick);
        } else if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        break;
    }
  }

  window.addEventListener("message", ev => {
    if (typeof ev.data === "string") handleMessage(ev.data);
  });

  // Gentle Elastic Orbit Inspection + Direct Tap Interaction (NO walking, NO joystick!)
  const raycaster = new THREE.Raycaster();
  let activePtrId: number | null = null;
  let lastX = 0;
  let lastY = 0;
  let movedDist = 0;
  let downTime = 0;

  let stroking = false;
  const touchDir = new THREE.Vector3();
  function pick(x: number, y: number) {
    raycaster.setFromCamera(new THREE.Vector2(2 * x / window.innerWidth - 1, 1 - 2 * y / window.innerHeight), camera);
    return raycaster.intersectObjects(interactiveMeshes, false)[0];
  }

  function startHop() {
    bifangCtrl.hopTimer = PET_DURATION;
    bifangCtrl.celebrateTimer = 0;
    bifangCtrl.attention = 2.1;
    bifangCtrl.pauseTimer = Math.max(3, bifangCtrl.pauseTimer);
  }

  renderer.domElement.addEventListener("touchstart", e => e.preventDefault(), { passive: false });
  renderer.domElement.addEventListener("touchmove", e => e.preventDefault(), { passive: false });

  renderer.domElement.addEventListener("pointerdown", e => {
    if (activePtrId !== null) return;
    activePtrId = e.pointerId;
    renderer.domElement.setPointerCapture(e.pointerId);
    const hit = pick(e.clientX, e.clientY);
    stroking = hit?.object.userData.target === "bifang";
    if (stroking) touchDir.copy(bifangVisual.worldToLocal(hit.point)).normalize();
    dragging = !stroking;
    lastX = e.clientX;
    lastY = e.clientY;
    movedDist = 0;
    downTime = performance.now();
  });

  renderer.domElement.addEventListener("pointermove", e => {
    if (e.pointerId !== activePtrId) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    movedDist += Math.hypot(dx, dy);
    lastX = e.clientX;
    lastY = e.clientY;
    if (stroking) {
      const hit = pick(e.clientX, e.clientY);
      if (hit?.object.userData.target === "bifang") touchDir.copy(bifangVisual.worldToLocal(hit.point)).normalize();
      return;
    }
    orbitYawOffset = Math.max(-0.42, Math.min(0.42, orbitYawOffset - dx * 0.0028));
    orbitPitchOffset = Math.max(-0.18, Math.min(0.18, orbitPitchOffset + dy * 0.0022));
  });

  let pulseObj: THREE.Object3D | null = null;
  let pulseBaseScale = 1;
  let pulseTimer = 0;

  function triggerObjectPulse(obj: THREE.Object3D) {
    if (pulseObj && pulseObj !== obj) {
      pulseObj.scale.setScalar(pulseBaseScale);
    }
    pulseObj = obj;
    pulseBaseScale = obj.scale.x || 1;
    pulseTimer = 0.38;
  }

  function handleTap(clientX: number, clientY: number) {
    const hit = pick(clientX, clientY);
    const npcId = hit?.object.userData.npcId as string | undefined;
    if (npcId) {
      npcManager.interact(npcId);
      return;
    }
    const target = hit?.object.userData.target as WorldInteractTarget | undefined;
    if (target && target !== "bifang") {
      triggerObjectPulse(hit.object);
      postToApp({ type: "interact", target });
      if (!window.nsh && (fieldMode || morphMode)) {
        const fieldSpeech: Partial<Record<WorldInteractTarget, string>> = {
          corkboard: morphMode ? "结构节点 A：触碰会让外缘向内收拢，再慢慢回到原位。" : "纸上有 3 条设计评审，毕方可以先帮你收成一段回复。",
          workbench: morphMode ? "结构节点 B：这里保留一拍呼吸，让相邻部件产生跟随的迟滞。" : "Mac 还在运行世界构建，剩 18 分钟。先别打断它。",
          radio: morphMode ? "结构节点 D：边缘触点响应拖动，轨迹会沿表面传递。" : "iPhone 2 分钟前同步，办公室 Mac 正在工作。",
          bookshelf: morphMode ? "结构节点 C：这一层记录材质和连接方式，靠近后才会显出细节。" : "这里保存着你今天删掉第三个房间的决定。",
          plant: "今天的状态有点满，先做一件小事。",
        };
        showBubble(fieldSpeech[target] ?? (morphMode ? "结构节点已响应。" : "毕方把这件事记住了。"), 3.6);
      } else if (!window.nsh && (target === "radio" || target === "cartridge")) {
        document.querySelector<HTMLButtonElement>(`[data-act="${target}"]`)?.click();
      } else if (!window.nsh) showToast(`互动：${target}`);
      return;
    }
    postToApp({ type: "background_tap" });
  }

  function finishPointer(e: PointerEvent, allowTap: boolean) {
    if (e.pointerId !== activePtrId) return;
    activePtrId = null;
    dragging = false;
    if (stroking) {
      stroking = false;
      if (allowTap) {
        startHop();
        postToApp({ type: "bifang_pet" });
        if (!window.nsh && !closeupDebug) showBubble(morphMode ? "表面有回应。" : "嘿嘿，再摸一下～", 1.6);
      }
      return;
    }
    const elapsed = performance.now() - downTime;
    if (allowTap && movedDist < 10 && elapsed < 320) {
      handleTap(e.clientX, e.clientY);
    }
  }

  renderer.domElement.addEventListener("pointerup", e => finishPointer(e, true));
  renderer.domElement.addEventListener("pointercancel", e => finishPointer(e, false));

  renderer.domElement.addEventListener("lostpointercapture", e => finishPointer(e, false));

  function updateCameraFraming() {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    const curAspect = w / h;
    camera.fov = curAspect < 0.75 ? 42 : 30;
    camera.aspect = curAspect;

    // Position the diorama cleanly inside the exposed upper viewport [0.08 .. smoothVisibleRatio]
    const topSafe = 0.08;
    const targetScreenY = topSafe + Math.max(0.16, (smoothVisibleRatio - topSafe) * 0.50)
      + (curAspect >= 0.75 ? 0.054 : 0);
    const offsetY = (0.5 - targetScreenY) * h;
    camera.setViewOffset(w, h, 0, offsetY, w, h);
  }

  window.addEventListener("resize", () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    updateCameraFraming();
  });

  function updateBifangFSM(dt: number, nowSec: number) {
    const room = snapshot.environment.activeRoom;
    const roomOriginX = (fieldMode || morphMode) ? 0 : (ROOM_X[room] ?? 0);
    const inTransit = crossing !== null;

    // Saved rooms start at rest. A crossing takes over the pose until arrival.
    if (room !== bifangCtrl.lastRoom) {
      if (room !== "cabin") life = new CabinLife();
      bifangCtrl.lastRoom = room;
      const wp = morphMode ? MORPH_WAYPOINTS[0] : fieldMode ? FIELD_WAYPOINTS[0] : ROOM_WAYPOINTS[room][0];
      if (!inTransit) bifangGroup.position.set(roomOriginX + wp[0], 0.52, wp[1] - roomOriginX);
      bifangCtrl.targetPos.set(roomOriginX + wp[0], 0.52, wp[1] - roomOriginX);
      bifangCtrl.pauseTimer = 5.2;
      bifangCtrl.waypointIdx = 0;
      bifangCtrl.speed = 0;
    }

    const act: BifangWorldActivity =
      bifangCtrl.celebrateTimer > 0 ? "celebrating" : snapshot.bifang.activity;

    if (bifangCtrl.celebrateTimer > 0) bifangCtrl.celebrateTimer = Math.max(0, bifangCtrl.celebrateTimer - dt);
    if (bifangCtrl.hopTimer > 0) bifangCtrl.hopTimer = Math.max(0, bifangCtrl.hopTimer - dt);

    bifangCtrl.attention = Math.max(0, bifangCtrl.attention - dt);
    const engaged = stroking || bifangCtrl.attention > 0 || bubbleTimer > 0 || closeupDebug;
    const cabin = !inTransit && !morphMode && (room === "cabin" || fieldMode);
    const routine = !fieldMode && !morphMode && snapshot.bifang.activity === "working" ? "read" : !fieldMode && !morphMode && snapshot.bifang.activity === "awaiting" ? "letter" : null;
    const pose = life.update(dt, cabin ? routine : null, cabin && snapshot.environment.bedtime, engaged, cabin && act === "resting");
    portraitGrip = life.action === "bed" ? 0 : Math.max(pose.left[3], pose.right[3]);
    const held = props.update(life.action, pose, STICKY_HEX[life.color as keyof typeof STICKY_HEX], snapshot.workstation.artifactCount > 0);
    if (activeScenePreset === "ai-office") {
      for (const r of props.roots) r.visible = false;
      props.filed.visible = false;
    }
    if (cabin && activeScenePreset !== "ai-office") {
      const w = snapshot.workstation;
      deskPost.visible = !!(w.waitingCount || w.runningCount || w.draftCount) &&
        !((life.action === "letter" || life.action === "read") && pose.scale > 0.35);
    } else if (activeScenePreset === "ai-office") {
      deskPost.visible = false;
    }
    const quiet = cabin && !life.action && !engaged;
    bifangCtrl.idleTime = quiet ? bifangCtrl.idleTime + dt : 0;
    const sleepy = pose.rest > 0 || (!cabin && act === "resting");
    const dozing = sleepy && !stroking && bifangCtrl.attention <= 0 && act !== "celebrating";
    bifangCtrl.drowsiness = THREE.MathUtils.damp(bifangCtrl.drowsiness, dozing ? pose.rest || 1 : 0, dozing ? 5 : 11, dt);
    const drowsiness = bifangCtrl.drowsiness;
    const atDesk = act === "working" && room === "studio";
    const still = engaged || act === "celebrating" || sleepy;
    if (cabin) {
      bifangCtrl.targetPos.set(...pose.pos);
    } else if (!still && atDesk) {
      bifangCtrl.targetPos.set(roomOriginX - 0.55, 0.54, -0.42 - roomOriginX);
    } else if (!still && act === "awaiting") {
      bifangCtrl.targetPos.set(roomOriginX + 0.35, 0.58, 0.45 - roomOriginX);
    } else if (!still) {
      const distWp = Math.hypot(
        bifangGroup.position.x - bifangCtrl.targetPos.x,
        bifangGroup.position.z - bifangCtrl.targetPos.z,
      );
      if (distWp < 0.08) {
        bifangCtrl.pauseTimer -= dt;
        if (bifangCtrl.pauseTimer <= 0) {
          const wps = morphMode ? MORPH_WAYPOINTS : fieldMode ? FIELD_WAYPOINTS : ROOM_WAYPOINTS[room];
          bifangCtrl.waypointIdx = (bifangCtrl.waypointIdx + 1) % wps.length;
          const [wx, wz] = wps[bifangCtrl.waypointIdx];
          bifangCtrl.targetPos.set(roomOriginX + wx, 0.52, wz - roomOriginX);
          bifangCtrl.pauseTimer = 4.5 + Math.random() * 3.4;
        }
      }
    }

    const toTarget = new THREE.Vector3(
      bifangCtrl.targetPos.x - bifangGroup.position.x,
      0,
      bifangCtrl.targetPos.z - bifangGroup.position.z,
    );
    const dist = toTarget.length();
    const moving = !inTransit && !still && dist > 0.045;
    const gesture = sampleGesture(bifangCtrl.hopTimer, bifangCtrl.celebrateTimer);
    gesture.joy = Math.max(gesture.joy, pose.joy);
    gesture.stretch += pose.stretch;
    const speed = moving ? Math.min(0.93, dist * 3.8) : 0;
    bifangCtrl.speed = THREE.MathUtils.damp(bifangCtrl.speed, speed, 7, dt);
    const step = cabin ? dist : moving ? Math.min(dist, dt * bifangCtrl.speed) : 0;
    toTarget.normalize();
    bifangGroup.position.addScaledVector(toTarget, step);
    const velX = toTarget.x * step / dt, velZ = toTarget.z * step / dt;

    // Float sideways in the cabin to keep the eyes readable from above.
    const glance = Math.sin(nowSec * 1.25) * 0.13 + Math.sin(nowSec * 0.53) * 0.11;
    const toViewer = Math.atan2(camera.position.x - bifangGroup.position.x, camera.position.z - bifangGroup.position.z);
    let yaw = toViewer + (engaged ? 0 : glance - 0.16);
    if (closeupDebug) yaw = toViewer + 0.22 * (1 - portraitGrip) + glance * 0.42;
    else if (crossing) yaw = toViewer + crossing.direction * Math.sin(Math.PI * crossing.t) * 0.55;
    else if (cabin) yaw = toViewer + pose.yaw + (life.action ? 0 : glance - 0.13);
    else if (moving) yaw = Math.atan2(toTarget.x, toTarget.z);
    else if (atDesk && !engaged) yaw = Math.PI;
    const diff = yaw - bifangGroup.rotation.y;
    bifangGroup.rotation.y += Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-dt * 7));
    const pitch = THREE.MathUtils.lerp(closeupDebug ? -0.08 : moving ? -0.1 : -0.31, 0.08, drowsiness);
    bifangVisual.rotation.x = THREE.MathUtils.damp(bifangVisual.rotation.x,
      pitch + (closeupDebug ? 0 : pose.pitch) + Math.sin(nowSec * 2) * 0.042 + gesture.squash * 0.18 + (stroking ? 0.15 : 0), 9, dt);
    // A short listening beat between slow breaths, followed by a head cock.
    const beat = quiet ? bifangCtrl.idleTime % 9 : 0;
    const listen = THREE.MathUtils.smoothstep(beat, 2.35, 2.78) - THREE.MathUtils.smoothstep(beat, 3.35, 4.1);
    const tilt = act === "awaiting" ? 0.19 : sleepy ? -0.14 : 0.045 * Math.sin(nowSec * 1.8) + listen * 0.16;
    bifangVisual.rotation.z = THREE.MathUtils.damp(bifangVisual.rotation.z,
      tilt + pose.roll + gesture.tilt - (velX - velZ) * (cabin ? 0.018 : 0.12) - (stroking ? touchDir.x * 0.28 : 0), 14, dt);

    const size = morphMode ? 2.06 : room === "cabin" || fieldMode ? 1.78 : 1.42;
    const rest = size * (0.396 - 0.078 * drowsiness);
    bifangCtrl.height = THREE.MathUtils.damp(bifangCtrl.height, rest - (stroking ? 0.09 : 0), 11, dt);
    const bob = Math.sin(nowSec * 2.35) * (sleepy ? 0.008 : 0.034);
    const hoverY = bifangCtrl.height + bob + gesture.lift + listen * 0.056 +
      (cabin ? pose.pos[1] - 0.705 : bifangCtrl.speed * 0.075);
    bifangGroup.position.y = hoverY;
    if (crossing) {
      const { t, start, finish } = crossing;
      const u = Math.min(1, t / 0.96);
      const k = u * u * (3 - 2 * u);
      bifangGroup.position.copy(start).lerp(finish, k);
      const drift = 4 * k * (1 - k);
      bifangGroup.position.x += 1.34 * drift;
      bifangGroup.position.z += 1.34 * drift;
      bifangGroup.position.y += 0.12 * drift;
    }
    const exportingAssets = "lab" in window;
    const bifangActive = exportingAssets || showBifang;
    bifangVisual.visible = exportingAssets;
    bifangChibi.root.visible = !exportingAssets && bifangActive && !morphMode && !fieldMode;
    bifangShadow.visible = bifangActive && !morphMode && !fieldMode;
    for (const root of paws.roots) root.visible = exportingAssets;

    if (activeScenePreset === "ai-office" && bifangChibi.root.visible) {
      bifangGroup.position.set(-0.92, 0.735, 1.15);
    }
    if (activeScenePreset === "ai-office") {
      officeScene.updateAnim(nowSec);
    }

    const bfFloorY = activeScenePreset === "ai-office" ? 0.032 : (cabin ? 0.032 + pose.floor : 0.032);
    bifangShadow.position.set(
      bifangGroup.position.x,
      activeScenePreset === "ai-office" ? 0.034 : (cabin ? 0.055 + pose.floor : 0.032),
      bifangGroup.position.z + 0.04,
    );
    bifangShadow.scale.setScalar((bifangChibi.root.visible ? 0.65 : 1.0) * size * (1.16 + 0.3 * (hoverY - rest)));
    (bifangShadow.material as THREE.MeshBasicMaterial).opacity = Math.min(1, Math.max(0.28, 0.99 - (hoverY - rest - pose.floor)));

    if (bifangChibi.root.visible) {
      bifangChibi.update(dt, bifangGroup.position, bfFloorY, nowSec, {
        sleeping: drowsiness > 0.5,
        petting: stroking || bifangCtrl.hopTimer > 0,
        jumpLift: Math.max(0, bifangGroup.position.y - (bfFloorY + 0.703)),
        moving: bifangCtrl.speed > 0.05 || !!crossing,
        working: snapshot.bifang.mood === "running" || life.action === "read" || life.action === "letter",
        awaiting: snapshot.bifang.mood === "awaiting",
        celebrating: snapshot.bifang.mood === "done" || bifangCtrl.celebrateTimer > 0,
      });
    }

    bifangRig.updateAnimation({
      dt, nowSec, camera, gesture, worldVelX: velX, worldVelZ: velZ,
      mood: snapshot.bifang.mood, drowsiness, sun: sunLight, hemi: hemiLight,
      paneLight, lamp: bedsideLight,
      close: closeupDebug, touch: stroking ? touchDir : null, scale: size, speaking: bubbleTimer > 0,
    });

    if (bifangVisual.visible) paws.update(life.action, pose, bifangVisual, held);
    if (bubbleTimer > 0) {
      bubbleTimer -= dt;
      if (bubbleTimer <= 0) {
        bubbleEl.classList.remove("visible");
      } else {
        const headWorld = new THREE.Vector3(
          bifangGroup.position.x,
          bifangGroup.position.y + size * 0.72,
          bifangGroup.position.z,
        );
        headWorld.project(camera);
        if (headWorld.z < 1) {
          const rawX = (headWorld.x * 0.5 + 0.5) * window.innerWidth;
          const rawY = (-headWorld.y * 0.5 + 0.5) * window.innerHeight;
          const maxBottom = Math.max(120, window.innerHeight * smoothVisibleRatio - 18);
          const sx = Math.max(118, Math.min(window.innerWidth - 118, rawX));
          const sy = Math.max(82, Math.min(maxBottom, rawY));
          bubbleEl.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px) translate(-50%, -100%)`;
        }
      }
    }
    npcManager.update(dt, {
      activeRoom: room,
      roomX: currentRoomX,
      fieldMode,
      morphMode,
      nowSec,
    });
  }

  let closeupDebug = false;
  let portraitGrip = 0;

  let sceneTime = 0;
  const shouldDraw = createCadence();
  function interacting() {
    return !!crossing || !!life.pending || life.action === "check" || life.action === "deliver" || life.action === "file" || dragging || stroking || bifangCtrl.hopTimer > 0 || bifangCtrl.celebrateTimer > 0 ||
      pulseTimer > 0 || Math.abs(currentRoomX - targetRoomX) > 0.002 ||
      Math.abs(visibleRatio - smoothVisibleRatio) > 0.002 ||
      Math.abs(orbitYawOffset) + Math.abs(orbitPitchOffset) > 0.003;
  }
  let positioned = !window.nsh;
  let crossing: null | {
    t: number; from: number; direction: number; start: THREE.Vector3; finish: THREE.Vector3;
  } = null;
  function tick(now: number) {
    if (paused) {
      rafId = 0;
      return;
    }
    rafId = requestAnimationFrame(tick);
    if (!shouldDraw(now, interacting())) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    sceneTime += dt;
    const nowSec = sceneTime;

    if (currentRoomX !== targetRoomX && !crossing) {
      if (Math.abs(currentRoomX - targetRoomX) > span || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        currentRoomX = targetRoomX;
      } else {
        const wp = ROOM_WAYPOINTS[snapshot.environment.activeRoom][0];
        crossing = {
          t: 0, from: currentRoomX, direction: Math.sign(targetRoomX - currentRoomX),
          start: bifangGroup.position.clone(), finish: new THREE.Vector3(targetRoomX + wp[0], 0.705, wp[1] - targetRoomX),
        };
      }
    }
    if (crossing) {
      const t = crossing.t = Math.min(1, crossing.t + dt / 1.55);
      const ease = THREE.MathUtils.smoothstep;
      currentRoomX = THREE.MathUtils.lerp(crossing.from, targetRoomX, ease(t, 0, 1));
      if (t === 1) {
        bifangGroup.position.copy(crossing.finish);
        crossing = null;
      }
    }
    smoothVisibleRatio += (visibleRatio - smoothVisibleRatio) * Math.min(1, dt * 8.5);
    if (!dragging) {
      orbitYawOffset *= Math.pow(0.08, dt);
      orbitPitchOffset *= Math.pow(0.08, dt);
    }

    if (closeupDebug) {
      const target = new THREE.Vector3(
        bifangGroup.position.x,
        bifangGroup.position.y + 0.34 - 0.2 * portraitGrip,
        bifangGroup.position.z,
      );
      camera.fov = 34;
      camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
      camera.clearViewOffset();
      camera.updateProjectionMatrix();
      const distance = Math.max(4.65, 2.68 / camera.aspect);
      camera.position.set(target.x + (0.15 + 0.53 * portraitGrip) * distance,
        target.y + (0.23 + 0.15 * portraitGrip) * distance, target.z + (1 - 0.26 * portraitGrip) * distance);
      camera.lookAt(target);
    } else {
      // Distance adapts smoothly across veil (0.34), ambient (0.62), and clean showcase (0.84)
      const aspect = window.innerWidth / Math.max(1, window.innerHeight);
      const baseDist = aspect < 0.75 ? Math.max(18.4, 11.6 / aspect) : Math.max(15.2, 13.7 / aspect);
      const tRatio = THREE.MathUtils.clamp((smoothVisibleRatio - 0.34) / (0.84 - 0.34), 0, 1);
      const distFactor = THREE.MathUtils.lerp(1.06, aspect < 0.75 ? 1 : 0.90, tRatio);
      // Morphology is presented as a form study. Keep the subject large enough
      // to inspect instead of leaving it as a distant thumbnail in the stage.
      // Keep the form study close enough to inspect. The regular world uses a
      // wide diorama framing, while the standalone morphology lab is a
      // catalogue of silhouettes. A closer camera makes the differences in
      // negative space, joints, and surface detail readable on a phone.
      // Fit the widest study (the four-wing fan) inside the comparison frame.
      // A closer value makes the phone preview crop the outer silhouette.
      // Leave a small breathing margin around the widest fan silhouette on
      // narrow screens. Narrow studies receive a closer framing so their
      // joints and surface details remain inspectable on a phone. The fan is
      // deliberately kept farther out because its horizontal wingspan is the
      // widest silhouette in the set.
      const morphologyZoom = !morphMode
        ? 1
        : aspect < 0.75
          ? (MOBILE_MORPH_ZOOM[morphologyVariant] ?? 0.66)
          : 0.66;
      const roomFocusZoom = snapshot.environment.activeRoom === "cabin" || fieldMode || morphMode ? 1 : 0.82;
      const dist = baseDist * distFactor * morphologyZoom * roomFocusZoom;

      const az = Math.PI / 4 + orbitYawOffset;
      const el = 0.50 + orbitPitchOffset;
      const focus = fieldMode || morphMode ? [0, 0.72, 0] : ZONE_FOCUS[snapshot.environment.activeRoom];
      const lookTarget = new THREE.Vector3(focus[0], focus[1], focus[2]);

      camera.position.set(
        lookTarget.x + dist * Math.sin(az) * Math.cos(el),
        lookTarget.y + dist * Math.sin(el),
        lookTarget.z + dist * Math.cos(az) * Math.cos(el),
      );
      camera.lookAt(lookTarget);
      updateCameraFraming();
    }

    // Sun shadow and gradient dome stay centered on the unified island
    bgSphere.position.set(0, 0, 0);
    sunLight.position.set(6.5, 8.2, -0.65);
    sunLight.target.position.set(0, 0.25, 0);

    // Garden fireflies & cabin/studio sunlit dust motes
    const fArr = ffGeo.attributes.position.array as Float32Array;
    for (let i = 0; i < fireflyCount; i++) {
      fArr[i * 3 + 1] += Math.sin(nowSec * 1.1 + ffOff[i]) * dt * 0.08;
    }
    ffGeo.attributes.position.needsUpdate = true;

    const dArr = dustGeo.attributes.position.array as Float32Array;
    for (let i = 0; i < dustCount; i++) {
      dArr[i * 3 + 1] += Math.sin(nowSec * 0.7 + dustOff[i]) * dt * 0.035;
      dArr[i * 3] += Math.cos(nowSec * 0.5 + dustOff[i]) * dt * 0.015;
    }
    dustGeo.attributes.position.needsUpdate = true;

    if (pulseTimer > 0 && pulseObj) {
      pulseTimer = Math.max(0, pulseTimer - dt);
      const s = pulseBaseScale * (1 + Math.sin((pulseTimer / 0.38) * Math.PI) * 0.08);
      pulseObj.scale.setScalar(s);
      if (pulseTimer === 0) {
        pulseObj.scale.setScalar(pulseBaseScale);
        pulseObj = null;
      }
    }

    for (let i = sparkles.length - 1; i >= 0; i--) {
      const s = sparkles[i];
      s.life -= dt * 1.1;
      s.vel.y -= dt * 3.2;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.y += dt * 6;
      s.mesh.scale.setScalar(Math.max(0.01, s.life));
      if (s.life <= 0) {
        scene.remove(s.mesh);
        sparkles.splice(i, 1);
      }
    }

    if (fieldMode || morphMode || Math.abs(currentRoomX - ROOM_X.studio) < 9) updateMonitorCanvas(now);
    morphology.update(nowSec, dt, morphMode);
    if (morphMode) {
      const windGroup = morphSceneGroups["wind-platform"];
      windGroup.rotation.y = Math.sin(nowSec * 0.22) * 0.018;
      windGroup.position.y = Math.sin(nowSec * 0.72) * 0.018;
      morphSceneGroups["root-canopy"].rotation.y = Math.sin(nowSec * 0.16) * 0.012;
      morphSceneGroups["nest-cave"].scale.setScalar(1 + Math.sin(nowSec * 0.78) * 0.008);
      morphSceneGroups["river-crossing"].position.z = Math.sin(nowSec * 0.46) * 0.026;
      morphSceneGroups["star-archipelago"].rotation.y = Math.sin(nowSec * 0.18) * 0.024;
      morphSceneGroups["star-archipelago"].position.y = Math.sin(nowSec * 0.42) * 0.016;
    }
    updateBifangFSM(dt, nowSec);
    renderer.render(scene, camera);
    reportPins();
  }

  applySnapshot(snapshot);
  window.__worldDebug = {
    dispatch: msg => handleMessage(JSON.stringify(msg)),
    getSnapshot: () => snapshot,
    getPose: () => ({ bifang: bifangGroup.position.toArray(), target: bifangCtrl.targetPos.toArray(), roomX: currentRoomX, morph: morphMode }),
    setCloseup: (enabled: boolean) => {
      closeupDebug = enabled;
    },
  };

  if (window.__BIFANG_WORLD_PREVIEW__) {
    initStandalonePreviewToolbar(handleMessage, () => snapshot, showBubble);
  }

  rafId = requestAnimationFrame(tick);
  postToApp({ type: "world_ready" });
}

function initStandalonePreviewToolbar(
  dispatch: (raw: string) => void,
  getSnap: () => WorldSnapshot,
  showPreviewBubble?: (text: string, durationSec?: number) => void,
) {
  if (window.nsh) return;
  const bar = document.createElement("div");
  bar.id = "preview-toolbar";
  bar.innerHTML = `
    <span class="tag">Diorama</span>
    <button data-act="field">生活表面</button>
    <button data-act="morph">形态实验</button>
    <button data-act="fan">羽膜</button>
    <button data-act="crown">花冠</button>
    <button data-act="nest">巢穴</button>
    <button data-act="orbit">轨道</button>
    <button data-act="spine">脊柱</button>
    <button data-act="river">流带</button>
    <button data-act="constellation">星簇</button>
    <button data-act="tactile">触台</button>
    <button data-act="book">折页</button>
    <button data-act="caravan">迁徙</button>
    <button data-act="cocoon">茧房</button>
    <button data-act="archipelago">群岛</button>
    <button data-act="cabin">小屋</button>
    <button data-act="studio">工作室</button>
    <button data-act="garden">花园</button>
    <button data-act="ambient">常规</button>
    <button data-act="veil">对话遮罩</button>
    <button data-act="clean">纯净</button>
    <button data-act="time">昼夜</button>
    <button data-act="finish">材质</button>
    <button data-act="plant">绿植</button>
    <button data-act="cartridge">换卡</button>
    <button data-act="radio">电台</button>
    <button data-act="work">工作</button>
    <button data-act="letter">等确认</button>
    <button data-act="deliver">交付</button>
    <button data-act="check">摘便签</button>
    <button data-act="close">看毕方</button>
    <button data-act="rest">打盹</button>
    <button data-act="cheer">庆祝</button>
    <button data-act="preset">切换场景</button>
    <button data-act="live">联调会话</button>
  `;
  document.body.appendChild(bar);
  const previewQuery = new URLSearchParams(window.location.search);
  const sceneOnly = previewQuery.has("scene");
  const morphologyOnly = previewQuery.has("morph") || previewQuery.has("form") || sceneOnly;
  if (morphologyOnly) {
    // The form study is intentionally a separate decision surface. Keep this
    // route focused on comparing silhouettes instead of exposing the product
    // room controls that belong to the main world preview.
    bar.innerHTML = `
      <span class="tag">${sceneOnly ? "场景探索" : "形态探索"}</span>
      <a href="${sceneOnly ? "scene-index.html" : "morphology-gallery.html"}" style="color:#3f5149;text-decoration:none;border:1px solid rgba(89,119,105,.20);background:rgba(255,255,255,.58);border-radius:10px;padding:5px 10px;font-size:12px">${sceneOnly ? "返回场景索引" : "返回画廊"}</a>
      ${sceneOnly ? `<button data-scene="wind-platform">风膜台</button><button data-scene="root-canopy">根冠林</button><button data-scene="nest-cave">巢光洞</button><button data-scene="river-crossing">溪页渡口</button><button data-scene="star-archipelago">星岛回廊</button>` : ""}
      <button data-act="close">回到初始</button>
      <button data-act="cheer">触发呼吸</button>
    `;
    if (sceneOnly) document.querySelector<HTMLElement>("#morph-overlay .kicker")?.replaceChildren("BIFANG / SCENE STUDY");
  }
  const morphInfo: Record<string, { title: string; copy: string; status: string }> = {
    fan: { title: "羽膜", copy: "四片柔性膜从核心向四向展开，先看它的低重心轮廓。", status: "基线 · 膜面 / 4 片" },
    crown: { title: "花冠", copy: "羽片只向上生长，顶部轮廓随呼吸轻轻起伏。", status: "竖向 · 羽片 / 3 层" },
    nest: { title: "巢穴", copy: "多重环弧向内包裹，中心会在收缩和探出之间变化。", status: "包裹 · 环弧 / 3 重" },
    orbit: { title: "轨道", copy: "两条不对称环轨围绕核心转动，节点打破绝对的圆。", status: "环绕 · 轨道 / 2 条" },
    spine: { title: "脊柱", copy: "骨节沿一条软轴连续延展，每一节都带一点跟随的迟滞。", status: "延展 · 骨节 / 5 枚" },
    river: { title: "流带", copy: "一条连续带体穿过核心，转向时留下柔软的回弹。", status: "流动 · 曲面 / 1 条" },
    constellation: { title: "星簇", copy: "稀疏节点用细线组成网络，靠近时才显出关系。", status: "连接 · 节点 / 6 枚" },
    tactile: { title: "触台", copy: "身体和低矮器台合成一个平面，局部起伏承担触碰反馈。", status: "平面 · 触点 / 4 个" },
    book: { title: "折页", copy: "两面页片围绕中缝开合，折痕把平面变成立体。", status: "开合 · 页片 / 2 面" },
    caravan: { title: "迁徙", copy: "多个单元沿着一条牵引线排成队列，停下时仍会传递余势。", status: "队列 · 单元 / 5 枚" },
    cocoon: { title: "茧房", copy: "三片半透明壳叶围住中心，开口伴随呼吸缓慢撑开。", status: "保护 · 壳叶 / 3 片" },
    archipelago: { title: "群岛", copy: "多个浮岛保持间距又互相牵引，连接线可以断开再重连。", status: "分散 · 浮岛 / 5 座" },
  };
  const sceneTitles: Record<string, string> = {
    "wind-platform": "风膜台", "root-canopy": "根冠林", "nest-cave": "巢光洞", "river-crossing": "溪页渡口", "star-archipelago": "星岛回廊",
  };
  const sceneInfo: Record<string, { copy: string; structure: string; motion: string; material: string }> = {
    "wind-platform": { copy: "悬空木台承住风道和风旗，四片膜面先成为空间里的受力器官。", structure: "环境 · 风道 / 4 条", motion: "动作 · 迎风 / 收拢", material: "材质 · 木台 / 薄膜" },
    "root-canopy": { copy: "根系穹顶从地面向上生长，花冠和脊柱第一次有了尺度关系。", structure: "环境 · 根系 / 穹顶", motion: "动作 · 抬头 / 跟随", material: "材质 · 根木 / 水洼" },
    "nest-cave": { copy: "洞口的冷光切进温暖巢室，巢环和壳叶围住一个可以探出的中心。", structure: "环境 · 巢环 / 洞口", motion: "动作 · 包裹 / 探出", material: "材质 · 土质 / 苔藓" },
    "river-crossing": { copy: "浅溪穿过石板和厚纸页，流带、折页与迁徙共享一条可以走过的路径。", structure: "环境 · 溪流 / 石板", motion: "动作 · 流动 / 停驻", material: "材质 · 水面 / 厚纸" },
    "star-archipelago": { copy: "五座浮岛围绕中央空洞分布，桥线只在靠近时把关系拉出来。", structure: "环境 · 浮岛 / 桥线", motion: "动作 · 漂移 / 连结", material: "材质 · 暗石 / 星光" },
  };
  if (previewQuery.has("gallery")) {
        // A standalone form stays clean. A scene study keeps the small rail so
        // the user can move between complete spaces without returning to cards.
        bar.style.display = sceneOnly ? "flex" : "none";
    document.getElementById("world-toast")?.style.setProperty("display", "none");
    document.getElementById("bifang-bubble")?.style.setProperty("display", "none");
    // Static gallery cells should show the functional stage at a useful scale.
    dispatch(JSON.stringify({ type: "set_stage_framing", visibleRatio: 0.82 }));
  }
  if (sceneOnly) {
    document.getElementById("world-toast")?.style.setProperty("display", "none");
    document.getElementById("bifang-bubble")?.style.setProperty("display", "none");
    // A complete spatial study needs more of the ground and foreground in view
    // than the close morphology plate. Keep the subject below the title panel.
    dispatch(JSON.stringify({ type: "set_stage_framing", visibleRatio: 0.74 }));
  }
  if (previewQuery.has("field")) {
    dispatch(JSON.stringify({ type: "set_field_mode", enabled: true }));
  } else if (previewQuery.has("form") || previewQuery.has("morph") || sceneOnly) {
    dispatch(JSON.stringify({ type: "set_morph_mode", enabled: true }));
    const sceneRequested = previewQuery.get("scene");
    if (sceneRequested && ["wind-platform", "root-canopy", "nest-cave", "river-crossing", "star-archipelago"].includes(sceneRequested)) {
      dispatch(JSON.stringify({ type: "set_morph_scene", scene: sceneRequested }));
    }
    const sceneMorph: Record<string, MorphologyVariant> = {
      "wind-platform": "fan",
      "root-canopy": "crown",
      "nest-cave": "nest",
      "river-crossing": "river",
      "star-archipelago": "constellation",
    };
    const requested = previewQuery.get("morph") ?? previewQuery.get("form") ?? (sceneRequested ? sceneMorph[sceneRequested] : undefined);
    if (requested && ["fan", "crown", "nest", "orbit", "spine", "river", "constellation", "tactile", "book", "caravan", "cocoon", "archipelago"].includes(requested)) {
      dispatch(JSON.stringify({ type: "set_morph_variant", variant: requested }));
      if (!previewQuery.has("gallery")) {
        const info = morphInfo[requested];
        const overlay = document.getElementById("morph-overlay");
        const title = document.getElementById("morph-overlay-title");
        const copy = document.getElementById("morph-overlay-copy");
        const status = document.getElementById("morph-overlay-structure");
        const motion = document.getElementById("morph-overlay-motion");
        const material = document.getElementById("morph-overlay-material");
        if (info && overlay && title && copy && status && motion && material) {
          title.textContent = sceneOnly && sceneRequested ? (sceneTitles[sceneRequested] ?? info.title) : info.title;
          const detail = sceneOnly && sceneRequested ? sceneInfo[sceneRequested] : undefined;
          copy.textContent = detail?.copy ?? info.copy;
          status.textContent = detail?.structure ?? info.status;
          motion.textContent = detail?.motion ?? "动作 · 呼吸 / 跟随";
          material.textContent = detail?.material ?? "材质 · 柔光 / 哑面";
          overlay.classList.add("visible");
        }
        bar.style.display = sceneOnly ? "flex" : "none";
      }
    }
  }
  const liveOverlay = document.createElement("div");
  liveOverlay.id = "openbitfun-live-panel";
  liveOverlay.style.cssText = [
    "position:fixed",
    "top:12px",
    "left:12px",
    "z-index:40",
    "display:none",
    "flex-direction:column",
    "gap:6px",
    "max-width:290px",
    "padding:10px 12px",
    "border-radius:14px",
    "background:rgba(255,252,247,0.88)",
    "backdrop-filter:blur(12px)",
    "-webkit-backdrop-filter:blur(12px)",
    "border:1px solid rgba(46,140,134,0.22)",
    "box-shadow:0 8px 24px rgba(32,48,42,0.12)",
    "font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif",
    "font-size:12px",
    "color:#24332d",
  ].join(";");
  document.body.appendChild(liveOverlay);

  let liveEnabled = previewQuery.get("live") === "1";
  let liveScenario = previewQuery.get("scenario") || "live";
  let previewPreset: ScenePreset = previewQuery.get("preset") === "ai-office" ? "ai-office" : "cozy-cabin";
  if (previewPreset === "ai-office") {
    const initialSnap = structuredClone(getSnap());
    initialSnap.environment.scenePreset = "ai-office";
    dispatch(JSON.stringify({ type: "sync_snapshot", snapshot: initialSnap }));
  }
  let liveTimer: number | undefined;
  let lastLiveError = "";

  const characterColor: Record<string, string> = {
    deepseek: "#3b82c4",
    gpt: "#22a06b",
    claude: "#d97745",
    gemini: "#7c6cf0",
    generic: "#2e8c86",
  };
  const activityColor: Record<string, string> = {
    awaiting_approval: "#d97706",
    failed: "#dc2626",
    working: "#2e8c86",
    celebrating: "#16a34a",
    delegating: "#2563eb",
    sleeping: "#64748b",
    offline: "#94a3b8",
    idle: "#475569",
  };

  function renderLivePanel(payload?: {
    openbitfunRunning?: boolean;
    sessionCount?: number;
    snapshot?: WorldSnapshot;
  }) {
    if (!liveEnabled) {
      liveOverlay.style.display = "none";
      return;
    }
    liveOverlay.style.display = "flex";
    const remoteAgents = (payload?.snapshot?.agents ?? []).filter(a => a.id !== "bifang" && a.avatar !== "bifang");
    const hasIdleBifang = (payload?.snapshot?.agents ?? []).some(a => a.id === "bifang" || a.avatar === "bifang");
    const groundCount = remoteAgents.filter(a => !a.isSubagent).length;
    const fairyCount = remoteAgents.filter(a => a.isSubagent).length;
    const statusDot = lastLiveError ? "#dc2626" : payload?.openbitfunRunning ? "#16a34a" : "#2e8c86";
    const headerText = lastLiveError
      ? `桥接未连接：${lastLiveError}`
      : groundCount === 0
        ? `OpenBitFun · 空闲（1 个待命）`
        : `OpenBitFun · ${groundCount} 会话${fairyCount ? ` + ${fairyCount} 精灵` : ""}`;
    const scenarios = [
      ["live", "实时"],
      ["idle", "空闲(0)"],
      ["busy", "并发态"],
      ["approval", "待确认"],
      ["night", "深夜"],
    ] as const;

    liveOverlay.innerHTML = "";
    const head = document.createElement("div");
    head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:600;";
    const headLeft = document.createElement("div");
    headLeft.style.cssText = "display:flex;align-items:center;gap:6px;";
    const dot = document.createElement("span");
    dot.style.cssText = `width:8px;height:8px;border-radius:999px;background:${statusDot};flex-shrink:0;`;
    const title = document.createElement("span");
    title.textContent = headerText;
    headLeft.append(dot, title);
    const closeBtn = document.createElement("button");
    closeBtn.textContent = "×";
    closeBtn.style.cssText = "border:none;background:transparent;font-size:15px;cursor:pointer;color:#556660;padding:0 2px;";
    closeBtn.addEventListener("click", () => {
      liveEnabled = false;
      if (liveTimer !== undefined) window.clearInterval(liveTimer);
      liveTimer = undefined;
      renderLivePanel();
    });
    head.append(headLeft, closeBtn);
    liveOverlay.appendChild(head);

    const tabs = document.createElement("div");
    tabs.style.cssText = "display:flex;gap:4px;flex-wrap:wrap;";
    for (const [key, label] of scenarios) {
      const btn = document.createElement("button");
      btn.textContent = label;
      const active = liveScenario === key;
      btn.style.cssText = [
        "border:1px solid " + (active ? "#2e8c86" : "rgba(46,140,134,0.22)"),
        "background:" + (active ? "#2e8c86" : "rgba(255,255,255,0.75)"),
        "color:" + (active ? "#fff" : "#2f443c"),
        "border-radius:999px",
        "padding:2px 8px",
        "font-size:11px",
        "cursor:pointer",
      ].join(";");
      btn.addEventListener("click", () => {
        liveScenario = key;
        void pollLiveBridge();
      });
      tabs.appendChild(btn);
    }
    liveOverlay.appendChild(tabs);

    const presetRow = document.createElement("div");
    presetRow.style.cssText = "display:flex;gap:4px;";
    for (const [pkey, plabel] of [["cozy-cabin", "毕方小屋"], ["ai-office", "公司大楼"]] as const) {
      const pbtn = document.createElement("button");
      pbtn.textContent = plabel;
      const pactive = previewPreset === pkey;
      pbtn.style.cssText = [
        "flex:1",
        "border:1px solid " + (pactive ? "#1e293b" : "rgba(30,41,59,0.20)"),
        "background:" + (pactive ? "#1e293b" : "rgba(255,255,255,0.72)"),
        "color:" + (pactive ? "#fff" : "#1e293b"),
        "border-radius:8px",
        "padding:3px 6px",
        "font-size:11px",
        "font-weight:600",
        "cursor:pointer",
      ].join(";");
      pbtn.addEventListener("click", () => {
        previewPreset = pkey;
        const s = structuredClone(getSnap());
        s.environment.scenePreset = pkey;
        dispatch(JSON.stringify({ type: "sync_snapshot", snapshot: s }));
        void pollLiveBridge();
      });
      presetRow.appendChild(pbtn);
    }
    liveOverlay.appendChild(presetRow);

    if (remoteAgents.length > 0 || hasIdleBifang) {
      const list = document.createElement("div");
      list.style.cssText = "display:flex;flex-direction:column;gap:4px;max-height:190px;overflow-y:auto;padding-top:2px;";
      const items = remoteAgents.length > 0 ? remoteAgents.slice(0, 8) : (payload?.snapshot?.agents ?? []);
      for (const agent of items) {
        const row = document.createElement("button");
        row.style.cssText = [
          "display:flex",
          "align-items:center",
          "justify-content:space-between",
          "gap:6px",
          "width:100%",
          "text-align:left",
          "border:1px solid rgba(46,140,134,0.14)",
          "background:" + (agent.isSubagent ? "rgba(241,245,255,0.78)" : "rgba(255,255,255,0.72)"),
          "border-radius:10px",
          "padding:5px 8px",
          "cursor:pointer",
          "color:#24332d",
          ...(agent.isSubagent ? ["padding-left:18px"] : []),
        ].join(";");
        const left = document.createElement("div");
        left.style.cssText = "display:flex;align-items:center;gap:6px;min-width:0;";
        const cDot = document.createElement("span");
        cDot.style.cssText = `width:7px;height:7px;border-radius:999px;background:${characterColor[agent.character ?? "generic"] ?? "#2e8c86"};flex-shrink:0;`;
        const nameEl = document.createElement("span");
        nameEl.textContent = agent.isSubagent ? `✦ ${agent.name}` : agent.name;
        nameEl.style.cssText = "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:500;";
        left.append(cDot, nameEl);

        const badge = document.createElement("span");
        badge.textContent = agent.statusLabel;
        badge.style.cssText = `font-size:10px;white-space:nowrap;color:${activityColor[agent.activity] ?? "#475569"};font-weight:600;`;
        row.append(left, badge);
        row.addEventListener("click", () => {
          showPreviewBubble?.(`${agent.name}：${agent.speech ?? agent.statusLabel}`, 3.0);
        });
        list.appendChild(row);
      }
      liveOverlay.appendChild(list);
    }
  }

  async function pollLiveBridge() {
    if (!liveEnabled) return;
    try {
      const resp = await fetch(
        `/api/openbitfun/snapshot?scenario=${encodeURIComponent(liveScenario)}&preset=${encodeURIComponent(previewPreset)}`,
        { cache: "no-store" },
      );
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json() as {
        openbitfunRunning?: boolean;
        sessionCount?: number;
        snapshot?: WorldSnapshot;
      };
      if (!data.snapshot) throw new Error("缺少 snapshot");
      lastLiveError = "";
      dispatch(JSON.stringify({ type: "sync_snapshot", snapshot: data.snapshot }));
      renderLivePanel(data);
    } catch (err) {
      lastLiveError = err instanceof Error ? err.message : String(err);
      renderLivePanel();
    }
  }

  function startLiveBridge() {
    liveEnabled = true;
    renderLivePanel();
    void pollLiveBridge();
    if (liveTimer !== undefined) window.clearInterval(liveTimer);
    liveTimer = window.setInterval(() => {
      void pollLiveBridge();
    }, 2000);
  }

  if (liveEnabled && !morphologyOnly) {
    startLiveBridge();
  }

  const times: TimeOfDay[] = ["morning", "afternoon", "evening", "night"];
  bar.addEventListener("click", e => {
    const btn = (e.target as HTMLElement).closest("button");
    if (!btn) return;
    const sceneAct = btn.getAttribute("data-scene") as MorphSceneId | null;
    if (sceneAct) {
      dispatch(JSON.stringify({ type: "set_morph_scene", scene: sceneAct }));
      const sceneMorph: Record<MorphSceneId, MorphologyVariant> = {
        "wind-platform": "fan", "root-canopy": "crown", "nest-cave": "nest", "river-crossing": "river", "star-archipelago": "constellation",
      };
      dispatch(JSON.stringify({ type: "set_morph_variant", variant: sceneMorph[sceneAct] }));
      const detail = sceneInfo[sceneAct];
      const title = document.getElementById("morph-overlay-title");
      const copy = document.getElementById("morph-overlay-copy");
      const status = document.getElementById("morph-overlay-structure");
      const motion = document.getElementById("morph-overlay-motion");
      const material = document.getElementById("morph-overlay-material");
      if (detail && title && copy && status && motion && material) {
        title.textContent = sceneTitles[sceneAct];
        copy.textContent = detail.copy;
        status.textContent = detail.structure;
        motion.textContent = detail.motion;
        material.textContent = detail.material;
      }
      return;
    }
    const snap = structuredClone(getSnap());
    const act = btn.getAttribute("data-act");
    if (act === "preset") {
      previewPreset = previewPreset === "cozy-cabin" ? "ai-office" : "cozy-cabin";
      snap.environment.scenePreset = previewPreset;
      dispatch(JSON.stringify({ type: "sync_snapshot", snapshot: snap }));
      if (liveEnabled) void pollLiveBridge();
      return;
    }
    if (act === "live") {
      if (liveEnabled) {
        liveEnabled = false;
        if (liveTimer !== undefined) window.clearInterval(liveTimer);
        liveTimer = undefined;
        renderLivePanel();
      } else {
        startLiveBridge();
      }
      return;
    }
    if (act === "field") {
      return dispatch(JSON.stringify({ type: "set_field_mode", enabled: true }));
    }
    if (act === "morph") {
      return dispatch(JSON.stringify({ type: "set_morph_mode", enabled: true }));
    }
    if (act === "fan" || act === "crown" || act === "nest" || act === "orbit" || act === "spine" || act === "river" || act === "constellation" || act === "tactile" || act === "book" || act === "caravan" || act === "cocoon" || act === "archipelago") {
      dispatch(JSON.stringify({ type: "set_morph_mode", enabled: true }));
      return dispatch(JSON.stringify({ type: "set_morph_variant", variant: act }));
    }
    if (act === "cabin" || act === "studio" || act === "garden") {
      snap.environment.activeRoom = act;
      dispatch(JSON.stringify({ type: "set_field_mode", enabled: false }));
      return dispatch(JSON.stringify({ type: "sync_snapshot", snapshot: snap }));
    }
    if (act === "ambient") return dispatch(JSON.stringify({ type: "set_stage_framing", visibleRatio: 0.62 }));
    if (act === "veil") return dispatch(JSON.stringify({ type: "set_stage_framing", visibleRatio: 0.34 }));
    if (act === "clean") return dispatch(JSON.stringify({ type: "set_stage_framing", visibleRatio: 0.84 }));
    if (act === "cartridge" || act === "radio") {
      const desk = snap.workstation;
      if (act === "cartridge") {
        const cards = ["board", "code", "star", "grid"] as const;
        desk.cartridge = cards[(cards.indexOf(desk.cartridge) + 1) % cards.length];
      } else {
        const lights = ["quiet", "online", "busy", "waiting"] as const;
        desk.radio = lights[(lights.indexOf(desk.radio) + 1) % lights.length];
        desk.onlineDevicesCount = desk.radio === "quiet" ? 0 : 1;
      }
      return dispatch(JSON.stringify({ type: "sync_snapshot", snapshot: snap }));
    }
    if (act === "close") {
      const close = btn.textContent === "看毕方";
      window.__worldDebug?.setCloseup?.(close);
      btn.textContent = close ? "全景" : "看毕方";
      return;
    }
    if (act === "cheer") return dispatch(JSON.stringify({ type: "trigger_celebrate" }));
    if (act === "deliver" || act === "check") {
      snap.bifang.activity = "idle";
      snap.bifang.mood = "idle";
      snap.workstation.runningCount = snap.workstation.waitingCount = 0;
      snap.environment.activeRoom = "cabin";
      if (act === "deliver") snap.workstation.artifactCount++;
      else snap.environment.notes.shift();
      dispatch(JSON.stringify({ type: "sync_snapshot", snapshot: snap }));
      return dispatch(JSON.stringify({ type: "cabin_cue", cue: { seq: Date.now(), kind: act, color: "teal" } }));
    } else if (act === "letter") {
      const wait = snap.bifang.activity !== "awaiting";
      snap.bifang.activity = wait ? "awaiting" : "idle";
      snap.bifang.mood = wait ? "awaiting" : "idle";
      snap.workstation.waitingCount = wait ? 1 : 0;
      snap.workstation.runningCount = 0;
    } else if (act === "rest") {
      snap.workstation.runningCount = snap.workstation.waitingCount = 0;
      const resting = snap.bifang.mood !== "sleeping";
      snap.bifang.activity = resting ? "resting" : "idle";
      snap.bifang.mood = resting ? "sleeping" : "idle";
    } else if (act === "time") {
      snap.environment.timeOfDay = times[(times.indexOf(snap.environment.timeOfDay) + 1) % times.length];
      snap.environment.bedtime = snap.environment.timeOfDay === "night";
    } else if (act === "finish") {
      snap.bifang.finish = snap.bifang.finish === "plush" ? "smooth" : "plush";
    } else if (act === "plant") {
      snap.environment.plantStage = ((snap.environment.plantStage + 1) % 4) as 0 | 1 | 2 | 3;
    } else if (act === "work") {
      const nextWorking = snap.bifang.activity !== "working";
      snap.bifang.activity = nextWorking ? "working" : "idle";
      snap.bifang.mood = nextWorking ? "running" : "idle";
      snap.workstation.modelReady = nextWorking;
      snap.workstation.onlineDevicesCount = nextWorking ? 1 : 0;
      snap.workstation.radio = nextWorking ? "busy" : "quiet";
      snap.workstation.runningSessionsCount = nextWorking ? 1 : 0;
      snap.workstation.runningCount = nextWorking ? 1 : 0;
      snap.workstation.waitingCount = 0;
    }
    dispatch(JSON.stringify({ type: "sync_snapshot", snapshot: snap }));
  });
}

initDiorama();
