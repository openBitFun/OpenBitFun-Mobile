import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { TimeOfDay } from "../domain/world.ts";

export interface AiOfficeScene {
  officeRoot: THREE.Group;
  updateTimeOfDay: (timeOfDay: TimeOfDay) => void;
  updateAnim: (nowSec: number) => void;
}

function makeCanvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Rich caramel honey-oak chevron parquet (warm mid-tone so white & pastel chibis pop vividly)
function makeCaramelParquetTexture(): THREE.CanvasTexture {
  const tex = makeCanvasTexture(512, 512, ctx => {
    ctx.fillStyle = "#b8824d";
    ctx.fillRect(0, 0, 512, 512);
    const cols = 8;
    const colW = 512 / cols;
    const rowH = 32;
    const shades = ["#c48f58", "#ad7744", "#bb8550", "#a46f3d", "#cb9762"];
    for (let c = 0; c < cols; c++) {
      const x = c * colW;
      const offset = (c % 2) * 16;
      for (let r = -1; r < 512 / rowH + 1; r++) {
        const y = r * rowH + offset;
        ctx.fillStyle = shades[(c * 3 + r * 5 + 12) % shades.length];
        ctx.beginPath();
        if (c % 2 === 0) {
          ctx.moveTo(x, y);
          ctx.lineTo(x + colW, y + 12);
          ctx.lineTo(x + colW, y + rowH + 12);
          ctx.lineTo(x, y + rowH);
        } else {
          ctx.moveTo(x, y + 12);
          ctx.lineTo(x + colW, y);
          ctx.lineTo(x + colW, y + rowH);
          ctx.lineTo(x, y + rowH + 12);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "rgba(68, 40, 18, 0.24)";
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Warm wood grain lines
        ctx.fillStyle = "rgba(82, 48, 22, 0.11)";
        for (let g = 0; g < 3; g++) {
          ctx.fillRect(x + 8 + g * 18, y + 8 + ((c + r + g) % 3) * 6, 18, 1.5);
        }
        // Subtle sunlit edge highlight
        ctx.fillStyle = "rgba(255, 232, 198, 0.08)";
        ctx.fillRect(x + 4, y + 4, colW - 8, 2);
      }
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.8, 2.2);
  return tex;
}

// Warm oatmeal-terracotta & muted-sage checkerboard café stone tile
function makeCafeTileTexture(): THREE.CanvasTexture {
  const tex = makeCanvasTexture(512, 512, ctx => {
    ctx.fillStyle = "#c8b9a6"; // warm grout
    ctx.fillRect(0, 0, 512, 512);
    const cells = 4;
    const sz = 512 / cells;
    for (let r = 0; r < cells; r++) {
      for (let c = 0; c < cells; c++) {
        const alt = (r + c) % 2 === 0;
        ctx.fillStyle = alt ? "#e5d5bf" : "#b8a895";
        ctx.fillRect(c * sz + 3, r * sz + 3, sz - 6, sz - 6);
        // Subtle ceramic glaze speckle
        for (let s = 0; s < 14; s++) {
          ctx.fillStyle = s % 2 === 0 ? "rgba(120,88,58,0.08)" : "rgba(255,250,242,0.12)";
          ctx.fillRect(
            c * sz + 8 + ((s * 37 + r * 19 + c * 13) % (sz - 18)),
            r * sz + 8 + ((s * 29 + r * 11 + c * 23) % (sz - 18)),
            4 + (s % 4),
            3 + (s % 3),
          );
        }
      }
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.6, 2.6);
  return tex;
}

// Warm teak exterior decking for 18F Sky-Terrace balcony
function makeTeakDeckTexture(): THREE.CanvasTexture {
  const tex = makeCanvasTexture(512, 256, ctx => {
    ctx.fillStyle = "#5c3b22";
    ctx.fillRect(0, 0, 512, 256);
    const planks = 6;
    const ph = 256 / planks;
    const shades = ["#9d6d43", "#8e6039", "#a6754b", "#96663f"];
    for (let p = 0; p < planks; p++) {
      ctx.fillStyle = shades[p % shades.length];
      ctx.fillRect(0, p * ph + 2, 512, ph - 4);
      ctx.fillStyle = "rgba(60, 34, 16, 0.16)";
      ctx.fillRect(128 + (p % 2) * 140, p * ph + 2, 2, ph - 4);
      ctx.fillStyle = "rgba(255, 224, 186, 0.08)";
      ctx.fillRect(0, p * ph + 3, 512, 3);
      for (let g = 0; g < 6; g++) {
        ctx.fillStyle = "rgba(70, 40, 18, 0.10)";
        ctx.fillRect((g * 83 + p * 31) % 480, p * ph + 10 + (g % 3) * 8, 42, 1.5);
      }
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.4, 1);
  return tex;
}

// Toasted-linen painterly plaster with warm lower-wall AO shading
function makeWarmPlasterTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(256, 256, ctx => {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "#f5ead9");
    grad.addColorStop(0.55, "#eadbc5");
    grad.addColorStop(1, "#d9c5aa");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 110; i++) {
      const px = (i * 73 + 11) % 256;
      const py = (i * 47 + 19) % 256;
      const r = 10 + (i % 18);
      ctx.fillStyle = i % 2 === 0 ? "rgba(255,248,236,0.14)" : "rgba(164,132,96,0.08)";
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

// Rich sage-teal & terracotta woven kilim rug (high contrast under white chibis!)
function makeKilimRugTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(256, 256, ctx => {
    ctx.fillStyle = "#5b7f78";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#d99d73";
    ctx.lineWidth = 12;
    ctx.strokeRect(12, 12, 232, 232);
    ctx.strokeStyle = "#f2e5d0";
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 24, 208, 208);
    // Warm kilim diamond medallions
    for (let y = 64; y <= 192; y += 64) {
      for (let x = 64; x <= 192; x += 64) {
        ctx.fillStyle = "#d9a074";
        ctx.beginPath();
        ctx.moveTo(x, y - 22);
        ctx.lineTo(x + 22, y);
        ctx.lineTo(x, y + 22);
        ctx.lineTo(x - 22, y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#f4e9d8";
        ctx.beginPath();
        ctx.moveTo(x, y - 10);
        ctx.lineTo(x + 10, y);
        ctx.lineTo(x, y + 10);
        ctx.lineTo(x - 10, y);
        ctx.closePath();
        ctx.fill();
      }
    }
  });
}

function makeBrandingTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(320, 112, ctx => {
    ctx.fillStyle = "#3f3026";
    ctx.fillRect(0, 0, 320, 112);
    ctx.strokeStyle = "#d4b078";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 314, 106);
    ctx.fillStyle = "#2e8c86";
    ctx.beginPath();
    ctx.arc(54, 56, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ebd09c";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#fffaf0";
    ctx.font = "bold 24px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("✦", 54, 57);
    ctx.textAlign = "left";
    ctx.fillStyle = "#fdf5e8";
    ctx.font = "700 28px Georgia, serif";
    ctx.fillText("OpenBitFun", 92, 45);
    ctx.fillStyle = "#d4b88e";
    ctx.font = "600 12px -apple-system, sans-serif";
    ctx.fillText("18F · SKY-TERRACE LOFT", 94, 74);
  });
}

function makeCafeMenuTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(220, 160, ctx => {
    ctx.fillStyle = "#2c302e";
    ctx.fillRect(0, 0, 220, 160);
    ctx.strokeStyle = "#a67c52";
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 212, 152);
    ctx.fillStyle = "#f4cf8e";
    ctx.font = "bold 16px Georgia, serif";
    ctx.fillText("BITFUN CAFÉ", 22, 34);
    ctx.strokeStyle = "rgba(244,207,142,0.5)";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(22, 44); ctx.lineTo(196, 44); ctx.stroke();
    const items: ReadonlyArray<[string, string]> = [
      ["Oat Latte", "HOT"],
      ["Uji Matcha", "ICED"],
      ["Cold Brew", "BAR"],
      ["Macaron Set", "NEW"],
    ];
    items.forEach(([name, tag], i) => {
      const y = 70 + i * 22;
      ctx.fillStyle = "#f2ece1";
      ctx.font = "500 13px -apple-system, sans-serif";
      ctx.fillText(name, 22, y);
      ctx.fillStyle = i === 1 ? "#86efac" : i === 3 ? "#fda4af" : "#fcd34d";
      ctx.font = "700 10px -apple-system, sans-serif";
      ctx.fillText(tag, 162, y);
    });
  });
}

function makeClockTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(128, 128, ctx => {
    ctx.clearRect(0, 0, 128, 128);
    ctx.fillStyle = "#faf4ea";
    ctx.beginPath(); ctx.arc(64, 64, 58, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#b88d56";
    ctx.lineWidth = 8;
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.strokeStyle = i % 3 === 0 ? "#3f3026" : "#8c745c";
      ctx.lineWidth = i % 3 === 0 ? 4 : 2;
      ctx.beginPath();
      ctx.moveTo(64 + Math.cos(a) * 42, 64 + Math.sin(a) * 42);
      ctx.lineTo(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50);
      ctx.stroke();
    }
    ctx.strokeStyle = "#3f3026";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(64, 34); ctx.stroke();
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(88, 72); ctx.stroke();
    ctx.fillStyle = "#cc7f61";
    ctx.beginPath(); ctx.arc(64, 64, 5, 0, Math.PI * 2); ctx.fill();
  });
}

function makePosterTexture(variant: number): THREE.CanvasTexture {
  return makeCanvasTexture(160, 200, ctx => {
    ctx.fillStyle = variant === 0 ? "#f4ebe0" : "#e8efe9";
    ctx.fillRect(0, 0, 160, 200);
    if (variant === 0) {
      // Mid-century terracotta sun & sage arch print
      ctx.fillStyle = "#cb7456";
      ctx.beginPath(); ctx.arc(80, 74, 34, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#4d7f74";
      ctx.beginPath();
      ctx.moveTo(30, 174); ctx.lineTo(30, 128);
      ctx.arc(80, 128, 50, Math.PI, 0);
      ctx.lineTo(130, 174); ctx.closePath(); ctx.fill();
    } else {
      // Minimalist mountain & moon print
      ctx.fillStyle = "#d99d6a";
      ctx.beginPath(); ctx.arc(108, 56, 20, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#5c7a72";
      ctx.beginPath(); ctx.moveTo(14, 174); ctx.lineTo(64, 92); ctx.lineTo(118, 174); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#3f5b55";
      ctx.beginPath(); ctx.moveTo(58, 174); ctx.lineTo(108, 108); ctx.lineTo(150, 174); ctx.closePath(); ctx.fill();
    }
  });
}

function makeKanbanTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(512, 320, ctx => {
    ctx.fillStyle = "#fffcf6";
    ctx.fillRect(0, 0, 512, 320);
    const cols = [
      { label: "PLAN", color: "#c98e59", cards: ["#fde7c8", "#fbd4c1", "#f4ecd9"] },
      { label: "ACTIVE", color: "#3d857e", cards: ["#d0ece6", "#dbe9fb", "#eae0fa"] },
      { label: "SHIPPED", color: "#689861", cards: ["#ddf0d4", "#f8ecc8"] },
    ];
    cols.forEach((col, ci) => {
      const x = 18 + ci * 162;
      ctx.fillStyle = "#f2ebe0";
      ctx.beginPath(); ctx.roundRect(x, 18, 150, 224, 12); ctx.fill();
      ctx.fillStyle = col.color;
      ctx.beginPath(); ctx.roundRect(x, 18, 150, 32, [12, 12, 0, 0]); ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.font = "bold 14px -apple-system, sans-serif";
      ctx.fillText(col.label, x + 16, 39);
      col.cards.forEach((bg, ri) => {
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.roundRect(x + 12, 62 + ri * 54, 126, 44, 8); ctx.fill();
        ctx.fillStyle = "rgba(63,48,38,0.34)";
        ctx.fillRect(x + 22, 76 + ri * 54, 72, 5);
        ctx.fillRect(x + 22, 88 + ri * 54, 46, 4);
      });
    });
    // Sprint burndown sparkline strip at bottom
    ctx.fillStyle = "#f2ebe0";
    ctx.beginPath(); ctx.roundRect(18, 256, 476, 46, 10); ctx.fill();
    ctx.strokeStyle = "#3d857e";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(38, 288);
    ctx.lineTo(120, 276);
    ctx.lineTo(205, 282);
    ctx.lineTo(295, 268);
    ctx.lineTo(390, 272);
    ctx.lineTo(472, 264);
    ctx.stroke();
  });
}

function makeMonitorTexture(seed: number): THREE.CanvasTexture {
  return makeCanvasTexture(256, 160, ctx => {
    const isLight = seed === 1;
    ctx.fillStyle = isLight ? "#f8f4ed" : "#1c2230";
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = isLight ? "#e5dccd" : "#283044";
    ctx.fillRect(0, 0, 256, 20);
    ctx.fillStyle = "#f28482"; ctx.beginPath(); ctx.arc(14, 10, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#f6bd60"; ctx.beginPath(); ctx.arc(28, 10, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#84a59d"; ctx.beginPath(); ctx.arc(42, 10, 4.5, 0, Math.PI * 2); ctx.fill();

    if (seed % 2 === 0) {
      // File sidebar + syntax-highlighted editor
      ctx.fillStyle = "#161b26";
      ctx.fillRect(0, 20, 52, 140);
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = i === 1 ? "#38bdf8" : "rgba(255,255,255,0.28)";
        ctx.fillRect(10, 34 + i * 16, 30 - (i % 2) * 8, 5);
      }
      const colors = ["#7ee8c9", "#f7b267", "#cdb4db", "#7dd3fc", "#fca5a5"];
      for (let i = 0; i < 10; i++) {
        ctx.fillStyle = colors[(i + seed) % colors.length];
        const indent = ((i + seed) % 3) * 14;
        ctx.beginPath();
        ctx.roundRect(66 + indent, 30 + i * 12, 42 + ((i * 29 + seed * 17) % 102), 6, 3);
        ctx.fill();
      }
    } else if (seed === 1) {
      // Warm Agent graph
      const nodes: ReadonlyArray<[number, number, string]> = [
        [52, 92, "#3d857e"], [126, 56, "#d98952"], [126, 126, "#8e7cd6"], [206, 92, "#639c62"],
      ];
      ctx.strokeStyle = "rgba(63,48,38,0.28)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(52, 92); ctx.lineTo(126, 56); ctx.lineTo(206, 92);
      ctx.moveTo(52, 92); ctx.lineTo(126, 126); ctx.lineTo(206, 92);
      ctx.stroke();
      for (const [nx, ny, col] of nodes) {
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(nx, ny, 15, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(nx, ny, 6, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      // Live GPU telemetry bars
      const bars = [42, 68, 56, 92, 74, 84, 62, 98];
      bars.forEach((bh, i) => {
        ctx.fillStyle = i % 2 === 0 ? "#2dd4bf" : "#a78bfa";
        ctx.beginPath();
        ctx.roundRect(22 + i * 27, 140 - bh, 18, bh, [4, 4, 0, 0]);
        ctx.fill();
      });
    }
  });
}

function makeApprovalTabletTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(128, 96, ctx => {
    ctx.fillStyle = "#fff7e8";
    ctx.fillRect(0, 0, 128, 96);
    ctx.fillStyle = "#d97706";
    ctx.fillRect(0, 0, 128, 22);
    ctx.fillStyle = "#fff";
    ctx.font = "bold 11px sans-serif";
    ctx.fillText("APPROVAL", 12, 15);
    ctx.fillStyle = "#4b3c31";
    ctx.fillRect(14, 34, 84, 6);
    ctx.fillRect(14, 48, 62, 5);
    ctx.fillStyle = "#2e8c86";
    ctx.beginPath(); ctx.roundRect(14, 66, 44, 18, 6); ctx.fill();
    ctx.fillStyle = "#e5e7eb";
    ctx.beginPath(); ctx.roundRect(68, 66, 44, 18, 6); ctx.fill();
  });
}

function makeElevatorBadgeTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(128, 44, ctx => {
    ctx.fillStyle = "#362a21";
    ctx.fillRect(0, 0, 128, 44);
    ctx.strokeStyle = "#d4b078";
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, 124, 40);
    ctx.fillStyle = "#f4cf8e";
    ctx.font = "bold 20px Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("18F ▲", 64, 23);
  });
}

function drawDreamySkyline(canvas: HTMLCanvasElement, timeOfDay: TimeOfDay) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d")!;

  const palettes: Record<
    TimeOfDay,
    {
      sky: [string, string, string];
      cloud: string;
      far: string;
      mid: string;
      near: string;
      litColors: string[];
      litRatio: number;
      stars: boolean;
      sun?: [number, number, number, string];
      haze: string;
    }
  > = {
    morning: {
      sky: ["#84bfe8", "#d2e5f5", "#fde1c4"],
      cloud: "rgba(255,248,238,0.88)",
      far: "#a9bdd2",
      mid: "#8aa4be",
      near: "#6f89a3",
      litColors: ["#fff6d8", "#ffe7b8"],
      litRatio: 0.22,
      stars: false,
      sun: [760, 118, 95, "#fff4d1"],
      haze: "rgba(255,232,206,0.48)",
    },
    afternoon: {
      sky: ["#55a4e3", "#9ad0f5", "#ffefd9"],
      cloud: "rgba(255,253,248,0.92)",
      far: "#8fb3d1",
      mid: "#6f98b8",
      near: "#537a99",
      litColors: ["#fff8e8", "#e0f2fe"],
      litRatio: 0.18,
      stars: false,
      sun: [680, 88, 95, "#fff8db"],
      haze: "rgba(255,244,226,0.44)",
    },
    evening: {
      sky: ["#4a4378", "#d27772", "#f9c585"],
      cloud: "rgba(255,208,166,0.72)",
      far: "#6f5270",
      mid: "#514062",
      near: "#3d304e",
      litColors: ["#ffe099", "#ffcb73", "#fff0c4"],
      litRatio: 0.62,
      stars: false,
      sun: [500, 260, 140, "#ffd28a"],
      haze: "rgba(255,176,108,0.38)",
    },
    night: {
      sky: ["#0d1330", "#1b244c", "#39305e"],
      cloud: "rgba(110,120,175,0.22)",
      far: "#1a2244",
      mid: "#141b39",
      near: "#0f152c",
      litColors: ["#fde68a", "#fbbf24", "#93c5fd", "#fca5a5"],
      litRatio: 0.72,
      stars: true,
      haze: "rgba(244,186,120,0.20)",
    },
  };
  const p = palettes[timeOfDay];

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, p.sky[0]);
  grad.addColorStop(0.56, p.sky[1]);
  grad.addColorStop(1, p.sky[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  if (p.stars) {
    ctx.fillStyle = "#fff9e6";
    for (let i = 0; i < 110; i++) {
      const sx = (i * 173 + 29) % w;
      const sy = (i * 89 + 17) % Math.floor(h * 0.62);
      ctx.globalAlpha = 0.28 + (i % 5) * 0.16;
      const r = i % 7 === 0 ? 2.8 : 1.5;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(254,243,199,0.24)";
    ctx.beginPath(); ctx.arc(820, 88, 50, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fef3c7";
    ctx.beginPath(); ctx.arc(820, 88, 28, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = p.sky[0];
    ctx.beginPath(); ctx.arc(832, 80, 24, 0, Math.PI * 2); ctx.fill();
  } else if (p.sun) {
    const [sx, sy, sr, sc] = p.sun;
    const sg = ctx.createRadialGradient(sx, sy, 10, sx, sy, sr);
    sg.addColorStop(0, sc);
    sg.addColorStop(1, "rgba(255,244,209,0)");
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
  }

  const clouds: ReadonlyArray<[number, number, number]> = [
    [130, 104, 48], [194, 92, 60], [268, 108, 42],
    [540, 128, 40], [600, 114, 54], [664, 132, 36],
    [870, 148, 44], [932, 138, 50],
  ];
  ctx.fillStyle = p.cloud;
  for (const [cx, cy, r] of clouds) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 1.48, r * 0.54, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const farTowers: ReadonlyArray<[number, number, number]> = [
    [18, 206, 74], [108, 150, 86], [208, 220, 68], [296, 128, 92],
    [402, 182, 82], [500, 108, 78], [596, 194, 76], [690, 144, 88],
    [796, 174, 84], [898, 122, 94],
  ];
  farTowers.forEach(([x, top, tw], idx) => {
    ctx.fillStyle = p.far;
    ctx.fillRect(x, top, tw, h - top);
    if (idx === 5) {
      ctx.beginPath();
      ctx.moveTo(x + tw * 0.25, top);
      ctx.lineTo(x + tw * 0.5, top - 66);
      ctx.lineTo(x + tw * 0.75, top);
      ctx.closePath();
      ctx.fill();
      if (timeOfDay === "night") {
        ctx.fillStyle = "#fca5a5";
        ctx.beginPath(); ctx.arc(x + tw * 0.5, top - 68, 4.5, 0, Math.PI * 2); ctx.fill();
      }
    }
  });

  const midTowers: ReadonlyArray<[number, number, number]> = [
    [0, 228, 92], [86, 194, 84], [186, 244, 96], [312, 182, 102],
    [442, 216, 90], [560, 164, 98], [678, 222, 88], [784, 192, 102], [908, 214, 116],
  ];
  midTowers.forEach(([x, top, tw], idx) => {
    ctx.fillStyle = p.mid;
    ctx.fillRect(x, top, tw, h - top);
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(x, top, tw, 4);
    const cols = Math.floor((tw - 18) / 14);
    const rows = Math.floor((h - top - 16) / 18);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const s = (idx * 73 + r * 31 + c * 17) % 100;
        if (s / 100 < p.litRatio) {
          ctx.fillStyle = p.litColors[s % p.litColors.length];
          ctx.globalAlpha = timeOfDay === "night" ? 0.88 : 0.44;
          ctx.fillRect(x + 10 + c * 14, top + 12 + r * 18, 8, 10);
        }
      }
    }
    ctx.globalAlpha = 1;
  });

  const haze = ctx.createLinearGradient(0, h * 0.62, 0, h);
  haze.addColorStop(0, "rgba(255,255,255,0)");
  haze.addColorStop(1, p.haze);
  ctx.fillStyle = haze;
  ctx.fillRect(0, h * 0.62, w, h * 0.38);
}

export function buildAiOfficeScene(options: {
  glowTex: THREE.Texture;
  contactTex: THREE.CanvasTexture;
}): AiOfficeScene {
  const { contactTex } = options;
  const officeRoot = new THREE.Group();
  officeRoot.name = "ai-office-root";
  const FY = 0.03;

  // High-contrast warm boutique materials (strictly MeshStandardMaterial / MeshBasicMaterial)
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x3e3026, roughness: 0.80, metalness: 0.06 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc9a46d, roughness: 0.28, metalness: 0.65 });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: 0x564334, roughness: 0.42, metalness: 0.45 });
  const walnutMat = new THREE.MeshStandardMaterial({ color: 0x6f4a2e, roughness: 0.68, metalness: 0.04 });
  const honeyOakMat = new THREE.MeshStandardMaterial({ color: 0xc89562, roughness: 0.66, metalness: 0.02 });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xf7efe4, roughness: 0.84, metalness: 0.0 });
  const marbleDarkMat = new THREE.MeshStandardMaterial({ color: 0x4d433c, roughness: 0.34, metalness: 0.08 });
  const travertineMat = new THREE.MeshStandardMaterial({ color: 0xede2d2, roughness: 0.40, metalness: 0.02 });
  const sageFeltMat = new THREE.MeshStandardMaterial({ color: 0x6e8f83, roughness: 0.94, metalness: 0.0 });
  const sageMachineMat = new THREE.MeshStandardMaterial({ color: 0x5d8278, roughness: 0.30, metalness: 0.36 });
  const cognacLeatherMat = new THREE.MeshStandardMaterial({ color: 0xa86036, roughness: 0.62, metalness: 0.05 });
  const terracottaMat = new THREE.MeshStandardMaterial({ color: 0xc57353, roughness: 0.86, metalness: 0.0 });
  const forestMat = new THREE.MeshStandardMaterial({ color: 0x3f6458, roughness: 0.90, metalness: 0.0 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdce0e5, roughness: 0.22, metalness: 0.72 });
  const darkSlateMat = new THREE.MeshStandardMaterial({ color: 0x2f2c2a, roughness: 0.52, metalness: 0.24 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xe6f4f1, roughness: 0.12, transparent: true, opacity: 0.32, side: THREE.DoubleSide,
  });
  const curtainMat = new THREE.MeshStandardMaterial({
    color: 0xfcf4e8, roughness: 0.92, transparent: true, opacity: 0.78, side: THREE.DoubleSide,
  });
  const leafDark = new THREE.MeshStandardMaterial({ color: 0x3f6e47, roughness: 0.72, side: THREE.DoubleSide });
  const leafMid = new THREE.MeshStandardMaterial({ color: 0x558958, roughness: 0.70, side: THREE.DoubleSide });
  const leafLight = new THREE.MeshStandardMaterial({ color: 0x6fa166, roughness: 0.68, side: THREE.DoubleSide });
  const lavenderMat = new THREE.MeshStandardMaterial({ color: 0xb89be6, roughness: 0.85 });
  const warmGlowMat = new THREE.MeshBasicMaterial({ color: 0xffebb8 });
  const milkGlassMat = new THREE.MeshBasicMaterial({ color: 0xfff3d4 });
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xfffaf2, roughness: 0.96, metalness: 0.0 });

  const wallMat = new THREE.MeshStandardMaterial({ map: makeWarmPlasterTexture(), roughness: 0.90, metalness: 0.0 });
  const parquetMat = new THREE.MeshStandardMaterial({ map: makeCaramelParquetTexture(), roughness: 0.70, metalness: 0.02 });
  const cafeTileMat = new THREE.MeshStandardMaterial({ map: makeCafeTileTexture(), roughness: 0.62, metalness: 0.02 });
  const teakDeckMat = new THREE.MeshStandardMaterial({ map: makeTeakDeckTexture(), roughness: 0.78, metalness: 0.02 });
  const rugMat = new THREE.MeshStandardMaterial({ map: makeKilimRugTexture(), roughness: 0.94, metalness: 0.0 });

  function addShadow(x: number, z: number, sx: number, sz: number, y = FY + 0.005, opacity = 0.30) {
    const s = new THREE.Mesh(
      new THREE.PlaneGeometry(sx, sz),
      new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, opacity, depthWrite: false }),
    );
    s.rotation.x = -Math.PI / 2;
    s.position.set(x, y, z);
    officeRoot.add(s);
  }

  function addBotanicalPlant(x: number, z: number, scale = 1, potColor: THREE.Material = terracottaMat) {
    addShadow(x, z, 0.56 * scale, 0.56 * scale, FY + 0.004, 0.28);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.19 * scale, 0.14 * scale, 0.28 * scale, 16), potColor);
    pot.position.set(x, FY + 0.14 * scale, z);
    pot.castShadow = true;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.185 * scale, 0.022 * scale, 8, 18), potColor);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(x, FY + 0.275 * scale, z);
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.165 * scale, 0.165 * scale, 0.02 * scale, 12), plinthMat);
    soil.position.set(x, FY + 0.275 * scale, z);
    officeRoot.add(pot, rim, soil);
    const leafMats = [leafDark, leafMid, leafLight];
    for (let i = 0; i < 13; i++) {
      const ang = (i / 13) * Math.PI * 2 + (i % 3) * 0.22;
      const tier = i < 4 ? 0.88 : i < 9 ? 0.68 : 0.48;
      const reach = (i < 4 ? 0.09 : i < 9 ? 0.19 : 0.26) * scale;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008 * scale, 0.012 * scale, tier * 0.52 * scale, 6), leafDark);
      stem.position.set(x + Math.cos(ang) * reach * 0.42, FY + (0.26 + tier * 0.24) * scale, z + Math.sin(ang) * reach * 0.42);
      stem.rotation.z = -Math.cos(ang) * 0.34;
      stem.rotation.x = Math.sin(ang) * 0.34;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.125 * scale, 10, 6), leafMats[i % leafMats.length]);
      leaf.scale.set(0.66, 0.15, 1.38);
      leaf.position.set(x + Math.cos(ang) * reach, FY + (0.26 + tier * 0.52) * scale, z + Math.sin(ang) * reach);
      leaf.rotation.order = "YXZ";
      leaf.rotation.y = -ang + Math.PI / 2;
      leaf.rotation.x = 0.26 + (i % 3) * 0.18;
      leaf.castShadow = true;
      officeRoot.add(stem, leaf);
    }
  }

  function addSwivelChair(parent: THREE.Group, x: number, z: number, ry: number, cushionMat: THREE.Material) {
    const chair = new THREE.Group();
    chair.position.set(x, 0, z);
    chair.rotation.y = ry;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.24, 8), bronzeMat);
    stem.position.y = 0.14;
    for (let a = 0; a < 5; a++) {
      const ang = (a / 5) * Math.PI * 2;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.022, 0.026), bronzeMat);
      leg.position.set(Math.cos(ang) * 0.095, 0.035, Math.sin(ang) * 0.095);
      leg.rotation.y = -ang;
      const wheel = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 6), darkSlateMat);
      wheel.position.set(Math.cos(ang) * 0.18, 0.018, Math.sin(ang) * 0.18);
      chair.add(leg, wheel);
    }
    const seat = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.065, 0.34, 3, 0.026), cushionMat);
    seat.position.y = 0.30;
    seat.castShadow = true;
    const shell = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.26, 0.055, 3, 0.024), walnutMat);
    shell.position.set(0, 0.48, 0.14);
    shell.rotation.x = -0.10;
    shell.castShadow = true;
    const pad = new THREE.Mesh(new RoundedBoxGeometry(0.30, 0.20, 0.025, 2, 0.012), cushionMat);
    pad.position.set(0, 0.48, 0.115);
    pad.rotation.x = -0.10;
    chair.add(stem, seat, shell, pad);
    parent.add(chair);
  }

  function addBankerLamp(parent: THREE.Group, x: number, y: number, z: number) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.022, 12), brassMat);
    base.position.set(x, y + 0.011, z);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.18, 8), brassMat);
    stem.position.set(x, y + 0.10, z);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.075, 14), forestMat);
    shade.position.set(x, y + 0.20, z);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), milkGlassMat);
    bulb.position.set(x, y + 0.165, z);
    bulb.userData.mode = 3;
    parent.add(base, stem, shade, bulb);
  }

  function addDeskClutter(parent: THREE.Group, x: number, y: number, z: number, seed: number) {
    // Dark felt desk mat
    const mat = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.006, 0.22), darkSlateMat);
    mat.position.set(x, y + 0.003, z);
    // Mechanical keyboard with pastel accent ESC/Enter keys
    const kb = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.018, 0.10, 1, 0.004), creamMat);
    kb.position.set(x - 0.06, y + 0.014, z);
    const esc = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.01, 0.024), terracottaMat);
    esc.position.set(x - 0.18, y + 0.024, z - 0.026);
    const enter = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.01, 0.024), sageFeltMat);
    enter.position.set(x + 0.04, y + 0.024, z + 0.012);
    // Ergonomic mouse
    const mouse = new THREE.Mesh(new RoundedBoxGeometry(0.048, 0.018, 0.076, 2, 0.008), seed % 2 === 0 ? creamMat : sageFeltMat);
    mouse.position.set(x + 0.18, y + 0.014, z);
    // Tiny ceramic coffee mug
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.030, 0.068, 10), seed % 2 === 0 ? terracottaMat : creamMat);
    mug.position.set(x - 0.34, y + 0.034, z - 0.04);
    parent.add(mat, kb, esc, enter, mouse, mug);

    if (seed % 2 === 0) {
      // Tiny potted desk succulent
      const spot = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.032, 0.055, 8), creamMat);
      spot.position.set(x + 0.34, y + 0.028, z - 0.06);
      const sleaf = new THREE.Mesh(new THREE.DodecahedronGeometry(0.042, 0), leafLight);
      sleaf.position.set(x + 0.34, y + 0.068, z - 0.06);
      parent.add(spot, sleaf);
    } else {
      // Open spiral notebook + brass pen
      const nb = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.01, 0.18), creamMat);
      nb.position.set(x + 0.34, y + 0.006, z - 0.01);
      nb.rotation.y = 0.22;
      const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.14, 6), brassMat);
      pen.rotation.z = Math.PI / 2;
      pen.rotation.y = -0.35;
      pen.position.set(x + 0.35, y + 0.015, z + 0.02);
      parent.add(nb, pen);
    }
  }

  // =========================================================================
  // 1. Stepped Walnut Plinth & 3-Zone Textured Floor (6.76 × 6.76 footprint)
  // =========================================================================
  const plinth = new THREE.Mesh(new RoundedBoxGeometry(6.76, 0.42, 6.76, 2, 0.05), plinthMat);
  plinth.position.set(0, -0.21, 0);
  plinth.receiveShadow = true;
  plinth.castShadow = true;
  const plinthTrim = new THREE.Mesh(new RoundedBoxGeometry(6.82, 0.04, 6.82, 2, 0.012), brassMat);
  plinthTrim.position.set(0, -0.022, 0);
  const apron = new THREE.Mesh(new RoundedBoxGeometry(6.58, 0.08, 6.58, 2, 0.02), bronzeMat);
  apron.position.set(0, -0.44, 0);
  officeRoot.add(plinth, plinthTrim, apron);

  // Zone A (Work Wing): Rich caramel honey-oak parquet
  const workFloor = new THREE.Mesh(new THREE.PlaneGeometry(3.57, 5.17), parquetMat);
  workFloor.rotation.x = -Math.PI / 2;
  workFloor.position.set(1.365, FY, -0.565);
  workFloor.receiveShadow = true;

  // Zone B (Café & Lounge Wing): Warm checkerboard stone tiles
  const loungeFloor = new THREE.Mesh(new THREE.PlaneGeometry(2.73, 5.17), cafeTileMat);
  loungeFloor.rotation.x = -Math.PI / 2;
  loungeFloor.position.set(-1.785, FY, -0.565);
  loungeFloor.receiveShadow = true;

  // Woven warm-oatmeal desk floor mat under front-right sprint desk
  const deskMatFloor = new THREE.Mesh(
    new RoundedBoxGeometry(1.78, 0.012, 1.32, 1, 0.004),
    new THREE.MeshStandardMaterial({ color: 0xe6dac8, roughness: 0.96, metalness: 0.0 }),
  );
  deskMatFloor.position.set(1.48, FY + 0.006, 0.96);
  deskMatFloor.receiveShadow = true;
  officeRoot.add(deskMatFloor);

  // Zone C (Front 18F Sky-Terrace Balcony): Warm teak decking planks
  const terraceDeck = new THREE.Mesh(new THREE.PlaneGeometry(6.30, 1.12), teakDeckMat);
  terraceDeck.rotation.x = -Math.PI / 2;
  terraceDeck.position.set(0, 0.022, 2.58);
  terraceDeck.receiveShadow = true;

  // Brushed champagne-brass zoning strips + terrace slider bronze track
  const brassInlay = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.008, 5.15), brassMat);
  brassInlay.position.set(-0.42, FY + 0.004, -0.565);
  const terraceTrack = new THREE.Mesh(new THREE.BoxGeometry(6.30, 0.022, 0.075), bronzeMat);
  terraceTrack.position.set(0, 0.026, 2.02);
  // Subtle sunlit window glow patches on the caramel parquet
  const sunPatchA = new THREE.Mesh(
    new THREE.PlaneGeometry(1.45, 1.9),
    new THREE.MeshBasicMaterial({ color: 0xffe8b8, transparent: true, opacity: 0.14, depthWrite: false }),
  );
  sunPatchA.rotation.x = -Math.PI / 2;
  sunPatchA.position.set(0.85, FY + 0.003, -2.05);
  const sunPatchB = new THREE.Mesh(
    new THREE.PlaneGeometry(1.25, 1.35),
    new THREE.MeshBasicMaterial({ color: 0xffebbf, transparent: true, opacity: 0.11, depthWrite: false }),
  );
  sunPatchB.rotation.x = -Math.PI / 2;
  sunPatchB.position.set(1.85, FY + 0.003, -1.65);
  officeRoot.add(workFloor, loungeFloor, terraceDeck, brassInlay, terraceTrack, sunPatchA, sunPatchB);

  // =========================================================================
  // 2. Hero 18F Sky-Terrace Glass Balustrade, Organic Planters & Fairy Lights
  // =========================================================================
  // Slim bronze wall-edge jamb posts only (removed center-slicing glass panel!)
  for (const jx of [-3.06, 3.06]) {
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.56, 0.055), bronzeMat);
    jamb.position.set(jx, 0.30, 2.02);
    officeRoot.add(jamb);
  }

  // Low frameless glass & brass balcony railing along +Z front & front-right corner
  const railH = 0.36;
  const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(6.14, railH, 0.024), glassMat);
  frontGlass.position.set(0, 0.02 + railH / 2, 3.08);
  const frontRail = new THREE.Mesh(new RoundedBoxGeometry(6.24, 0.042, 0.068, 2, 0.012), honeyOakMat);
  frontRail.position.set(0, 0.02 + railH + 0.015, 3.08);
  officeRoot.add(frontGlass, frontRail);
  for (const bx of [-3.06, -1.55, 0, 1.55, 3.06]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, railH + 0.02, 8), brassMat);
    post.position.set(bx, 0.02 + railH / 2, 3.08);
    officeRoot.add(post);
  }
  const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.024, railH, 1.06), glassMat);
  sideGlass.position.set(3.08, 0.02 + railH / 2, 2.55);
  const sideRail = new THREE.Mesh(new RoundedBoxGeometry(0.068, 0.042, 1.10, 2, 0.012), honeyOakMat);
  sideRail.position.set(3.08, 0.02 + railH + 0.015, 2.55);
  officeRoot.add(sideGlass, sideRail);

  // Built-in cedar terrace planter boxes with organic foliage, lavender stalks & trailing ivy
  for (const px of [-0.95, 1.85]) {
    const box = new THREE.Mesh(new RoundedBoxGeometry(1.18, 0.22, 0.30, 2, 0.018), walnutMat);
    box.position.set(px, 0.13, 2.90);
    box.castShadow = true;
    const soil = new THREE.Mesh(new THREE.BoxGeometry(1.10, 0.03, 0.22), plinthMat);
    soil.position.set(px, 0.235, 2.90);
    officeRoot.add(box, soil);
    const leafMats = [leafDark, leafMid, leafLight];
    for (let i = 0; i < 11; i++) {
      const fx = px - 0.48 + i * 0.096;
      const fz = 2.89 + (i % 2 === 0 ? 0.04 : -0.04);
      // Multi-blade botanical leaf fan matching indoor potted plants
      for (let b = 0; b < 3; b++) {
        const ang = (i * 0.9 + b * 2.1);
        const tilt = 0.28 + (b % 3) * 0.22;
        const bladeLen = 0.11 + ((i + b) % 3) * 0.025;
        const blade = new THREE.Mesh(
          new THREE.SphereGeometry(bladeLen, 7, 5),
          leafMats[(i + b) % 3],
        );
        blade.scale.set(0.52, 0.14, 1.36);
        blade.position.set(
          fx + Math.cos(ang) * 0.045,
          0.275 + (b === 0 ? 0.065 : b === 1 ? 0.035 : 0.015) + (i % 2) * 0.018,
          fz + Math.sin(ang) * 0.045,
        );
        blade.rotation.order = "YXZ";
        blade.rotation.y = -ang + Math.PI / 2;
        blade.rotation.x = tilt;
        blade.castShadow = true;
        officeRoot.add(blade);
      }
      if (i % 2 === 1) {
        // Tall layered lavender flower spike with 3 florets
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.008, 0.26, 5), leafDark);
        stalk.position.set(fx, 0.36, fz);
        const lean = i % 4 === 1 ? 0.12 : -0.10;
        stalk.rotation.z = lean;
        const dir = i % 4 === 1 ? -1 : 1;
        const budA = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 5), lavenderMat);
        budA.position.set(fx + dir * 0.008, 0.44, fz);
        const budB = new THREE.Mesh(new THREE.SphereGeometry(0.021, 6, 5), new THREE.MeshStandardMaterial({ color: 0xa78bfa, roughness: 0.8 }));
        budB.position.set(fx + dir * 0.015, 0.482, fz);
        const budC = new THREE.Mesh(new THREE.SphereGeometry(0.015, 6, 5), new THREE.MeshStandardMaterial({ color: 0xd8c8fa, roughness: 0.8 }));
        budC.position.set(fx + dir * 0.020, 0.518, fz);
        officeRoot.add(stalk, budA, budB, budC);
      }
      if (i % 3 === 0) {
        // Cascading diamond-shaped trailing ivy vine over front rim
        const ivyA = new THREE.Mesh(new THREE.SphereGeometry(0.046, 6, 4), leafLight);
        ivyA.scale.set(0.75, 0.34, 1.25);
        ivyA.position.set(fx, 0.22, 2.73);
        ivyA.rotation.x = 0.65;
        const ivyB = new THREE.Mesh(new THREE.SphereGeometry(0.036, 6, 4), leafMid);
        ivyB.scale.set(0.70, 0.32, 1.15);
        ivyB.position.set(fx + 0.03, 0.145, 2.71);
        ivyB.rotation.x = 0.82;
        officeRoot.add(ivyA, ivyB);
      }
    }
  }

  // Helper: catenary Edison fairy string lights with subtle warm halos
  const wireMat = new THREE.MeshStandardMaterial({ color: 0x3b312a, roughness: 0.85 });
  const fairyHaloMat = new THREE.MeshBasicMaterial({
    color: 0xffd98a,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  });
  function addFairyStrand(pts: THREE.Vector3[], bulbCount: number) {
    const curve = new THREE.CatmullRomCurve3(pts);
    const wire = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.006, 5, false), wireMat);
    officeRoot.add(wire);
    for (let i = 1; i <= bulbCount; i++) {
      const p = curve.getPoint(i / (bulbCount + 1));
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 7, 6), warmGlowMat);
      bulb.position.set(p.x, p.y - 0.028, p.z);
      bulb.userData.mode = 3;
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.056, 7, 6), fairyHaloMat);
      halo.position.copy(bulb.position);
      officeRoot.add(halo, bulb);
    }
  }
  // Balcony handrail fairy string lights
  addFairyStrand([
    new THREE.Vector3(-2.95, 0.37, 3.04),
    new THREE.Vector3(-1.55, 0.29, 3.04),
    new THREE.Vector3(0.0, 0.35, 3.04),
    new THREE.Vector3(1.55, 0.28, 3.04),
    new THREE.Vector3(2.95, 0.37, 3.04),
  ], 11);
  // Cozy overhead café corner fairy lights
  addFairyStrand([
    new THREE.Vector3(-2.98, 2.18, -1.25),
    new THREE.Vector3(-2.12, 1.98, -2.05),
    new THREE.Vector3(-1.12, 2.22, -2.98),
  ], 7);

  // 2 glowing terrace bollard lanterns
  for (const lx of [-2.90, 2.90]) {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.058, 0.34, 10), bronzeMat);
    body.position.set(lx, 0.19, 2.86);
    const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.10, 10), warmGlowMat);
    bulb.position.set(lx, 0.38, 2.86);
    bulb.userData.mode = 3;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.072, 0.05, 10), bronzeMat);
    cap.position.set(lx, 0.45, 2.86);
    officeRoot.add(body, bulb, cap);
  }
  // Outdoor bistro table + jute rug + hurricane candle + watering can + 2 French café wire chairs
  const juteMat = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.56, 0.008, 24),
    new THREE.MeshStandardMaterial({ color: 0xdccab2, roughness: 0.96, metalness: 0.0 }),
  );
  juteMat.position.set(-2.30, 0.026, 2.54);
  juteMat.receiveShadow = true;
  const btStem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.36, 8), bronzeMat);
  btStem.position.set(-2.30, 0.20, 2.54);
  const btBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.02, 12), bronzeMat);
  btBase.position.set(-2.30, 0.03, 2.54);
  const btTop = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.028, 16), travertineMat);
  btTop.position.set(-2.30, 0.39, 2.54);
  const btSaucer = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.044, 0.01, 10), creamMat);
  btSaucer.position.set(-2.24, 0.41, 2.52);
  const btCup = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.028, 0.055, 8), creamMat);
  btCup.position.set(-2.24, 0.44, 2.52);
  const btBook = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.016, 0.14), terracottaMat);
  btBook.position.set(-2.36, 0.412, 2.57);
  btBook.rotation.y = 0.4;
  // Miniature glowing glass hurricane candle
  const hcGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.068, 10), glassMat);
  hcGlass.position.set(-2.22, 0.44, 2.59);
  const hcWax = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.036, 8), creamMat);
  hcWax.position.set(-2.22, 0.424, 2.59);
  const hcFlame = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), warmGlowMat);
  hcFlame.position.set(-2.22, 0.452, 2.59);
  hcFlame.userData.mode = 3;
  // Vintage brass watering can tucked beside left planter box
  const wcGroup = new THREE.Group();
  wcGroup.position.set(-0.18, 0.022, 2.82);
  wcGroup.rotation.y = 0.55;
  const wcBody = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.13, 12), brassMat);
  wcBody.position.y = 0.065;
  wcBody.castShadow = true;
  const wcSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.018, 0.15, 7), brassMat);
  wcSpout.position.set(0.09, 0.105, 0);
  wcSpout.rotation.z = -0.82;
  const wcRose = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.012, 0.018, 8), brassMat);
  wcRose.position.set(0.145, 0.158, 0);
  wcRose.rotation.z = -0.82;
  const wcHandle = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.008, 6, 12, Math.PI * 1.15), brassMat);
  wcHandle.position.set(-0.068, 0.08, 0);
  wcHandle.rotation.z = Math.PI * 0.45;
  wcGroup.add(wcBody, wcSpout, wcRose, wcHandle);
  officeRoot.add(juteMat, btStem, btBase, btTop, btSaucer, btCup, btBook, hcGlass, hcWax, hcFlame, wcGroup);
  for (const [cx, cz, ry] of [[-2.68, 2.54, Math.PI / 2], [-1.92, 2.54, -Math.PI / 2]] as const) {
    const ch = new THREE.Group();
    ch.position.set(cx, 0.022, cz);
    ch.rotation.y = ry;
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.025, 12), sageFeltMat);
    seat.position.y = 0.26;
    const back = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.012, 6, 12, Math.PI), bronzeMat);
    back.position.set(0, 0.37, -0.11);
    for (const [lx, lz] of [[-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]] as const) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.008, 0.26, 5), bronzeMat);
      l.position.set(lx, 0.13, lz);
      ch.add(l);
    }
    ch.add(seat, back);
    officeRoot.add(ch);
  }

  // Soft 6-puff drifting high-altitude clouds flanking the 18F slab
  const floatingClouds: Array<{ group: THREE.Group; base: THREE.Vector3; speed: number }> = [];
  const cloudDefs: ReadonlyArray<[number, number, number, number]> = [
    [-4.05, 0.15, 0.85, 0.92],
    [4.05, 0.25, -1.35, 1.05],
  ];
  const cloudShadowMat = new THREE.MeshStandardMaterial({ color: 0xebe4da, roughness: 0.96, metalness: 0.0 });
  for (const [cx, cy, cz, sc] of cloudDefs) {
    const cg = new THREE.Group();
    const puffs: ReadonlyArray<[number, number, number, number, boolean]> = [
      [0, 0.04, 0, 0.34, false],
      [0.32, -0.03, 0.06, 0.24, false],
      [-0.30, -0.04, -0.05, 0.25, false],
      [0.12, 0.16, -0.04, 0.22, false],
      [-0.14, 0.12, 0.08, 0.20, false],
      [0.02, -0.10, 0.0, 0.30, true],
    ];
    for (const [px, py, pz, r, isUnder] of puffs) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r * sc, 10, 8), isUnder ? cloudShadowMat : cloudMat);
      m.position.set(px * sc, py * sc, pz * sc);
      m.scale.set(1.28, 0.62, 0.96);
      cg.add(m);
    }
    cg.position.set(cx, cy, cz);
    officeRoot.add(cg);
    floatingClouds.push({ group: cg, base: new THREE.Vector3(cx, cy, cz), speed: 0.32 + sc * 0.12 });
  }

  // =========================================================================
  // 3. Toasted-Linen Plaster Walls, Walnut Wainscot, Sconces, Clock & Posters
  // =========================================================================
  const wallH = 2.44;
  const wallT = 0.22;

  const wallX = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallH, 6.52), wallMat);
  wallX.position.set(-3.15, wallH / 2, 0);
  wallX.receiveShadow = true;
  wallX.castShadow = true;
  const wainX = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.72, 6.32), walnutMat);
  wainX.position.set(-3.03, 0.36, 0);
  const railX = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.045, 6.32), brassMat);
  railX.position.set(-3.025, 0.73, 0);
  const crownX = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 6.62), walnutMat);
  crownX.position.set(-3.15, wallH + 0.035, 0);
  officeRoot.add(wallX, wainX, railX, crownX);

  const wallZBottom = new THREE.Mesh(new THREE.BoxGeometry(6.52, 0.56, wallT), wallMat);
  wallZBottom.position.set(0, 0.28, -3.15);
  const wallZTop = new THREE.Mesh(new THREE.BoxGeometry(6.52, 0.26, wallT), wallMat);
  wallZTop.position.set(0, wallH - 0.13, -3.15);
  const wallZLeft = new THREE.Mesh(new THREE.BoxGeometry(1.02, wallH, wallT), wallMat);
  wallZLeft.position.set(-2.74, wallH / 2, -3.15);
  const wallZRight = new THREE.Mesh(new THREE.BoxGeometry(0.86, wallH, wallT), wallMat);
  wallZRight.position.set(2.82, wallH / 2, -3.15);
  const wainZ = new THREE.Mesh(new THREE.BoxGeometry(6.32, 0.54, 0.04), walnutMat);
  wainZ.position.set(0, 0.27, -3.025);
  const crownZ = new THREE.Mesh(new THREE.BoxGeometry(6.62, 0.09, 0.28), walnutMat);
  crownZ.position.set(0, wallH + 0.035, -3.15);
  officeRoot.add(wallZBottom, wallZTop, wallZLeft, wallZRight, wainZ, crownZ);

  // Vertical walnut acoustic slats cleanly clear of the BITFUN CAFÉ menu board
  for (let i = 0; i < 5; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.56, 0.052), walnutMat);
    slat.position.set(-3.02, 1.52, -2.90 + i * 0.115);
    officeRoot.add(slat);
  }

  // 8 exposed walnut ceiling rafters + glowing cove strips
  for (const rx of [-2.35, -1.20, -0.05, 1.10, 2.25]) {
    const r = new THREE.Mesh(new RoundedBoxGeometry(0.088, 0.105, 0.44, 2, 0.015), walnutMat);
    r.position.set(rx, wallH - 0.035, -2.92);
    r.castShadow = true;
    officeRoot.add(r);
  }
  for (const rz of [-2.15, -0.85, 0.45, 1.75]) {
    const r = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.105, 0.088, 2, 0.015), walnutMat);
    r.position.set(-2.92, wallH - 0.035, rz);
    r.castShadow = true;
    officeRoot.add(r);
  }
  const coveZ = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.035, 0.05), warmGlowMat);
  coveZ.position.set(0, wallH - 0.14, -2.98);
  coveZ.userData.mode = 3;
  const coveX = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 5.6), warmGlowMat);
  coveX.position.set(-2.98, wallH - 0.14, 0);
  coveX.userData.mode = 3;
  officeRoot.add(coveZ, coveX);

  // Brass analog studio wall clock + 2 framed minimalist art posters
  const clockDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.20, 24),
    new THREE.MeshBasicMaterial({ map: makeClockTexture() }),
  );
  clockDisc.rotation.y = Math.PI / 2;
  clockDisc.position.set(-3.01, 2.02, 0.85);
  officeRoot.add(clockDisc);

  for (const [pz, py, v] of [[-2.62, 1.80, 0], [2.72, 1.78, 1]] as const) {
    const isBack = pz < 0;
    const frame = new THREE.Mesh(new RoundedBoxGeometry(isBack ? 0.56 : 0.04, 0.68, isBack ? 0.04 : 0.56, 1, 0.01), walnutMat);
    const art = new THREE.Mesh(
      new THREE.PlaneGeometry(0.48, 0.60),
      new THREE.MeshBasicMaterial({ map: makePosterTexture(v) }),
    );
    if (isBack) {
      frame.position.set(-2.68, py, -3.02);
      art.position.set(-2.68, py, -2.996);
    } else {
      frame.position.set(-3.02, py, pz);
      art.rotation.y = Math.PI / 2;
      art.position.set(-2.996, py, pz);
    }
    officeRoot.add(frame, art);
  }

  // 2 glowing brass & milk-glass wall sconces on -X wall
  for (const sz of [0.35, 2.38]) {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.025, 12), brassMat);
    plate.rotation.z = Math.PI / 2;
    plate.position.set(-3.02, 1.56, sz);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), milkGlassMat);
    orb.position.set(-2.94, 1.56, sz);
    orb.userData.mode = 3;
    officeRoot.add(plate, orb);
  }

  // Dreamy 1024×384 panoramic skyline window + oak bench cushions + sheer drapes
  const skyCanvas = document.createElement("canvas");
  skyCanvas.width = 1024;
  skyCanvas.height = 384;
  drawDreamySkyline(skyCanvas, "afternoon");
  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const skyline = new THREE.Mesh(
    new THREE.PlaneGeometry(4.64, 1.62),
    new THREE.MeshBasicMaterial({ map: skyTex }),
  );
  skyline.position.set(0.08, 1.37, -3.12);
  skyline.userData.officeSky = true;
  officeRoot.add(skyline);

  // Diagonal translucent glass reflection streaks across panoramic curtain wall
  for (const rx of [-1.45, 0.55, 1.85]) {
    const streak = new THREE.Mesh(
      new THREE.PlaneGeometry(0.28, 1.52),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, depthWrite: false }),
    );
    streak.position.set(rx, 1.38, -3.09);
    streak.rotation.z = -0.32;
    officeRoot.add(streak);
  }
  const ledge = new THREE.Mesh(new RoundedBoxGeometry(4.78, 0.065, 0.34, 2, 0.012), honeyOakMat);
  ledge.position.set(0.08, 0.56, -2.99);
  officeRoot.add(ledge);
  for (const cx of [-0.45, 1.15]) {
    const seatCush = new THREE.Mesh(new RoundedBoxGeometry(0.76, 0.055, 0.28, 2, 0.02), cx < 0 ? sageFeltMat : terracottaMat);
    seatCush.position.set(cx, 0.62, -2.98);
    officeRoot.add(seatCush);
  }
  // Leaning terracotta pillow + stacked design magazines on window bench
  const benchPillow = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.22, 0.09, 2, 0.03), creamMat);
  benchPillow.position.set(-0.74, 0.74, -2.98);
  benchPillow.rotation.set(-0.22, 0.22, 0.12);
  const magA = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.024, 0.18), terracottaMat);
  magA.position.set(0.35, 0.605, -2.98);
  const magB = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.022, 0.16), sageFeltMat);
  magB.position.set(0.36, 0.628, -2.98);
  magB.rotation.y = 0.22;
  officeRoot.add(benchPillow, magA, magB);
  for (const mx of [-2.22, -1.06, 0.08, 1.24, 2.38]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.66, 0.08), walnutMat);
    m.position.set(mx, 1.37, -3.05);
    officeRoot.add(m);
  }
  const brassTransom = new THREE.Mesh(new THREE.BoxGeometry(4.68, 0.032, 0.05), brassMat);
  brassTransom.position.set(0.08, 2.16, -3.05);
  // Sleek brushed-brass curtain rod with decorative sphere finials
  const curtainRod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 4.76, 8), brassMat);
  curtainRod.rotation.z = Math.PI / 2;
  curtainRod.position.set(0.08, 2.16, -2.97);
  for (const fx of [-2.30, 2.46]) {
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), brassMat);
    finial.position.set(fx, 2.16, -2.97);
    officeRoot.add(finial);
  }
  // Right window ledge trio of mini succulents + ceramic pour-over mug
  const sillMug = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.030, 0.072, 10), creamMat);
  sillMug.position.set(1.66, 0.628, -2.98);
  const sillHandle = new THREE.Mesh(new THREE.TorusGeometry(0.020, 0.006, 5, 8, Math.PI), creamMat);
  sillHandle.rotation.z = -Math.PI / 2;
  sillHandle.position.set(1.696, 0.628, -2.98);
  officeRoot.add(brassTransom, curtainRod, sillMug, sillHandle);
  const miniPots: ReadonlyArray<[number, number, THREE.Material]> = [
    [1.88, 0.034, terracottaMat],
    [1.98, 0.040, creamMat],
    [2.08, 0.032, sageFeltMat],
  ];
  miniPots.forEach(([sx, r, mat], idx) => {
    const mp = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.78, 0.064, 10), mat);
    mp.position.set(sx, 0.624, -2.98);
    officeRoot.add(mp);
    for (let b = 0; b < 5; b++) {
      const ang = (b / 5) * Math.PI * 2 + idx * 0.5;
      const sp = new THREE.Mesh(
        new THREE.SphereGeometry(r * 0.85, 6, 4),
        (b + idx) % 2 === 0 ? leafLight : leafMid,
      );
      sp.scale.set(0.46, 0.22, 1.32);
      sp.position.set(sx + Math.cos(ang) * r * 0.45, 0.668 + (b % 2) * 0.014, -2.98 + Math.sin(ang) * r * 0.45);
      sp.rotation.order = "YXZ";
      sp.rotation.y = -ang + Math.PI / 2;
      sp.rotation.x = 0.45;
      officeRoot.add(sp);
    }
  });
  // Hanging macramé pothos planter suspended from ceiling beam near panoramic window
  const hangingPlanter = new THREE.Group();
  hangingPlanter.position.set(1.76, 2.38, -2.70);
  const hpRing = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 6, 12), brassMat);
  hangingPlanter.add(hpRing);
  for (let c = 0; c < 3; c++) {
    const ang = (c / 3) * Math.PI * 2;
    const cordCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(Math.cos(ang) * 0.115, -0.52, Math.sin(ang) * 0.115),
    ]);
    const cord = new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 6, 0.005, 4, false), creamMat);
    hangingPlanter.add(cord);
  }
  const hpPot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.085, 0.13, 14), creamMat);
  hpPot.position.y = -0.56;
  hpPot.castShadow = true;
  hangingPlanter.add(hpPot);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.075, 7, 5), i % 2 === 0 ? leafMid : leafLight);
    leaf.scale.set(0.58, 0.18, 1.38);
    leaf.position.set(Math.cos(ang) * 0.09, -0.49 + (i % 2) * 0.02, Math.sin(ang) * 0.09);
    leaf.rotation.order = "YXZ";
    leaf.rotation.y = -ang + Math.PI / 2;
    leaf.rotation.x = 0.42;
    hangingPlanter.add(leaf);
  }
  for (let v = 0; v < 4; v++) {
    const ang = v * 1.57 + 0.4;
    for (let s = 0; s < 3; s++) {
      const vl = new THREE.Mesh(new THREE.SphereGeometry(0.044 - s * 0.006, 6, 4), s % 2 === 0 ? leafLight : leafMid);
      vl.scale.set(0.70, 0.28, 1.25);
      vl.position.set(
        Math.cos(ang) * (0.12 + s * 0.014),
        -0.58 - s * 0.09 - (v % 2) * 0.03,
        Math.sin(ang) * (0.12 + s * 0.014),
      );
      vl.rotation.x = 0.72;
      hangingPlanter.add(vl);
    }
  }
  officeRoot.add(hangingPlanter);
  for (const [cx, tilt] of [[-2.05, 0.04], [2.22, -0.04]] as const) {
    for (let f = 0; f < 3; f++) {
      const drape = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.115, 1.68, 10), curtainMat);
      drape.position.set(cx + (f - 1) * 0.085, 1.38, -2.90);
      drape.rotation.z = tilt;
      drape.scale.set(0.95, 1, 0.36);
      officeRoot.add(drape);
    }
  }

  // Branding plaque + high-res Kanban sprint board + approval briefing stand
  const brandBoard = new THREE.Mesh(
    new THREE.PlaneGeometry(1.36, 0.48),
    new THREE.MeshBasicMaterial({ map: makeBrandingTexture() }),
  );
  brandBoard.rotation.y = Math.PI / 2;
  brandBoard.position.set(-3.025, 1.94, -0.62);
  officeRoot.add(brandBoard);

  const kbFrame = new THREE.Mesh(new RoundedBoxGeometry(0.055, 0.98, 1.58, 2, 0.015), walnutMat);
  kbFrame.position.set(-3.02, 1.18, -0.62);
  const kbFace = new THREE.Mesh(
    new THREE.PlaneGeometry(1.48, 0.88),
    new THREE.MeshBasicMaterial({ map: makeKanbanTexture() }),
  );
  kbFace.rotation.y = Math.PI / 2;
  kbFace.position.set(-2.988, 1.18, -0.62);
  const kbTray = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.026, 1.24), walnutMat);
  kbTray.position.set(-2.97, 0.72, -0.62);
  officeRoot.add(kbFrame, kbFace, kbTray);
  // Colored whiteboard markers & felt eraser resting on Kanban tray
  for (const [mz, col] of [[-0.94, 0xcc7f61], [-0.76, 0x3d857e], [-0.58, 0x2f2c2a]] as const) {
    const marker = new THREE.Mesh(
      new THREE.CylinderGeometry(0.010, 0.010, 0.115, 6),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.48 }),
    );
    marker.rotation.x = Math.PI / 2;
    marker.position.set(-2.955, 0.744, mz);
    officeRoot.add(marker);
  }
  const eraserBody = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.020, 0.11), walnutMat);
  eraserBody.position.set(-2.955, 0.748, -0.26);
  const eraserFelt = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.010, 0.106), creamMat);
  eraserFelt.position.set(-2.955, 0.735, -0.26);
  officeRoot.add(eraserBody, eraserFelt);

  // Round walnut-and-brass approval briefing stand with glowing tablet
  addShadow(-1.68, -0.22, 0.58, 0.58, FY + 0.005, 0.26);
  const bBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 0.032, 16), brassMat);
  bBase.position.set(-1.68, FY + 0.016, -0.22);
  const bStem = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.034, 0.68, 10), walnutMat);
  bStem.position.set(-1.68, FY + 0.36, -0.22);
  const bTop = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.038, 18), travertineMat);
  bTop.position.set(-1.68, FY + 0.71, -0.22);
  const tablet = new THREE.Mesh(
    new THREE.PlaneGeometry(0.22, 0.165),
    new THREE.MeshBasicMaterial({ map: makeApprovalTabletTexture() }),
  );
  tablet.position.set(-1.66, FY + 0.75, -0.22);
  tablet.rotation.set(-0.9, 0.4, 0);
  officeRoot.add(bBase, bStem, bTop, tablet);

  // =========================================================================
  // 4. Artisan Espresso & Matcha Bar (-2.02, -2.04) with Stools & Macarons
  // =========================================================================
  addShadow(-2.02, -2.04, 1.76, 0.88, FY + 0.005, 0.30);
  const barBase = new THREE.Mesh(new RoundedBoxGeometry(1.58, 0.74, 0.64, 2, 0.03), walnutMat);
  barBase.position.set(-2.02, FY + 0.37, -2.04);
  barBase.castShadow = true;
  for (let i = 0; i < 12; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.66, 0.026), honeyOakMat);
    slat.position.set(-2.70 + i * 0.123, FY + 0.37, -1.71);
    officeRoot.add(slat);
  }
  const footRail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.46, 8), brassMat);
  footRail.rotation.z = Math.PI / 2;
  footRail.position.set(-2.02, FY + 0.16, -1.62);
  const barTop = new THREE.Mesh(new RoundedBoxGeometry(1.66, 0.058, 0.72, 2, 0.018), marbleDarkMat);
  barTop.position.set(-2.02, FY + 0.765, -2.04);
  barTop.castShadow = true;
  // Warm glowing under-counter LED strip beneath marble overhang
  const barGlow = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.022, 0.026), warmGlowMat);
  barGlow.position.set(-2.02, FY + 0.724, -1.69);
  barGlow.userData.mode = 3;
  officeRoot.add(barBase, footRail, barTop, barGlow);

  // 2 round oak & cognac-leather café bar stools with brass footrest rings
  for (const sx of [-2.35, -1.68]) {
    const stool = new THREE.Group();
    stool.position.set(sx, FY, -1.38);
    for (const [lx, lz] of [[-0.09, -0.09], [0.09, -0.09], [-0.09, 0.09], [0.09, 0.09]] as const) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.011, 0.44, 6), walnutMat);
      leg.position.set(lx, 0.22, lz);
      stool.add(leg);
    }
    const fRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.009, 6, 16), brassMat);
    fRing.rotation.x = Math.PI / 2;
    fRing.position.y = 0.16;
    const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.14, 0.06, 16), cognacLeatherMat);
    cushion.position.y = 0.46;
    cushion.castShadow = true;
    stool.add(fRing, cushion);
    officeRoot.add(stool);
  }

  // Detailed Italian sage-and-chrome espresso machine (+ pressure gauge, drip tray, pitcher, tiny cup)
  const espBody = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.34, 0.30, 3, 0.03), sageMachineMat);
  espBody.position.set(-2.36, FY + 0.96, -2.04);
  espBody.castShadow = true;
  const espFront = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.18, 0.04), chromeMat);
  espFront.position.set(-2.36, FY + 0.94, -1.88);
  const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.018, 12), creamMat);
  gauge.rotation.x = Math.PI / 2;
  gauge.position.set(-2.36, FY + 1.00, -1.855);
  const dripTray = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.028, 0.10), chromeMat);
  dripTray.position.set(-2.36, FY + 0.808, -1.84);
  const espCup = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.018, 0.04, 8), creamMat);
  espCup.position.set(-2.36, FY + 0.84, -1.84);
  const pitcher = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.036, 0.075, 10), chromeMat);
  pitcher.position.set(-2.06, FY + 0.835, -1.94);
  const hopper = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.04, 0.14, 12), glassMat);
  hopper.position.set(-2.46, FY + 1.18, -2.02);
  const beans = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.036, 0.09, 10), plinthMat);
  beans.position.set(-2.46, FY + 1.16, -2.02);
  for (const gx of [-2.43, -2.29]) {
    const porta = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.11, 6), walnutMat);
    porta.rotation.x = Math.PI / 2;
    porta.position.set(gx, FY + 0.90, -1.82);
    officeRoot.add(porta);
  }
  const cupRail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.14), creamMat);
  cupRail.position.set(-2.26, FY + 1.155, -2.04);
  // Stacked ceramic saucers, walnut-and-brass tamper & tabletop easel menu card
  const saucerA = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.038, 0.012, 12), creamMat);
  saucerA.position.set(-2.14, FY + 0.800, -2.12);
  const saucerB = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.038, 0.012, 12), creamMat);
  saucerB.position.set(-2.14, FY + 0.814, -2.12);
  const tamperBase = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.022, 10), brassMat);
  tamperBase.position.set(-2.18, FY + 0.805, -1.86);
  const tamperKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.014, 0.048, 10), walnutMat);
  tamperKnob.position.set(-2.18, FY + 0.838, -1.86);
  const easelFrame = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.13, 0.016, 1, 0.004), walnutMat);
  easelFrame.position.set(-1.84, FY + 0.855, -1.78);
  easelFrame.rotation.set(-0.22, 0.30, 0);
  const easelCard = new THREE.Mesh(new THREE.PlaneGeometry(0.088, 0.106), creamMat);
  easelCard.position.set(-1.838, FY + 0.858, -1.771);
  easelCard.rotation.set(-0.22, 0.30, 0);
  // 3 animated subtle coffee steam wisps rising from espresso cup
  const coffeeSteam: THREE.Mesh[] = [];
  for (let s = 0; s < 3; s++) {
    const wisp = new THREE.Mesh(
      new THREE.SphereGeometry(0.018 + s * 0.003, 7, 6),
      new THREE.MeshBasicMaterial({ color: 0xfffaf0, transparent: true, opacity: 0.34, depthWrite: false }),
    );
    wisp.position.set(-2.36, FY + 0.88 + s * 0.055, -1.84);
    coffeeSteam.push(wisp);
    officeRoot.add(wisp);
  }
  officeRoot.add(
    espBody, espFront, gauge, dripTray, espCup, pitcher, hopper, beans, cupRail,
    saucerA, saucerB, tamperBase, tamperKnob, easelFrame, easelCard,
  );

  // Glass pastry cloche with croissant & pastel macarons
  const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.024, 16), honeyOakMat);
  tray.position.set(-1.58, FY + 0.806, -1.96);
  const croissant = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.021, 8, 12, Math.PI * 1.25), new THREE.MeshStandardMaterial({ color: 0xd99b52, roughness: 0.78 }));
  croissant.position.set(-1.62, FY + 0.84, -1.95);
  croissant.rotation.x = Math.PI / 2;
  const macPink = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.024, 10), new THREE.MeshStandardMaterial({ color: 0xf4a9b8, roughness: 0.7 }));
  macPink.position.set(-1.52, FY + 0.83, -1.98);
  const macGreen = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.024, 10), leafLight);
  macGreen.position.set(-1.54, FY + 0.83, -1.91);
  const cloche = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), glassMat);
  cloche.position.set(-1.58, FY + 0.818, -1.96);
  officeRoot.add(tray, croissant, macPink, macGreen, cloche);

  // Framed chalkboard Café Menu cleanly unobstructed + floating walnut café shelf beneath
  const menuBoard = new THREE.Mesh(
    new THREE.PlaneGeometry(0.84, 0.60),
    new THREE.MeshBasicMaterial({ map: makeCafeMenuTexture() }),
  );
  menuBoard.rotation.y = Math.PI / 2;
  menuBoard.position.set(-3.01, 1.56, -1.94);
  const cafeShelf = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.036, 0.92, 2, 0.01), walnutMat);
  cafeShelf.position.set(-2.92, 1.08, -1.94);
  officeRoot.add(menuBoard, cafeShelf);
  for (const [jz, col] of [[-2.24, 0x6b4f3a], [-2.06, 0xc8a97e], [-1.88, 0x73947a]] as const) {
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.11, 10), new THREE.MeshStandardMaterial({ color: col, roughness: 0.45 }));
    jar.position.set(-2.92, 1.155, jz);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.02, 10), brassMat);
    lid.position.set(-2.92, 1.22, jz);
    officeRoot.add(jar, lid);
  }
  const kettle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, 0.10, 10), brassMat);
  kettle.position.set(-2.92, 1.15, -1.66);
  officeRoot.add(kettle);

  // 2 ribbed amber-glass brass pendant lamps over espresso bar
  const pendantGlobes: THREE.Mesh[] = [];
  for (const px of [-2.36, -1.68]) {
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.64, 6), brassMat);
    cord.position.set(px, 2.08, -1.98);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.062, 0.048, 12), brassMat);
    cap.position.set(px, 1.80, -1.98);
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 12), milkGlassMat);
    globe.position.set(px, 1.71, -1.98);
    globe.userData.mode = 3;
    pendantGlobes.push(globe);
    officeRoot.add(cord, cap, globe);
  }

  // =========================================================================
  // 5. Hero Collaborative Studio Workbench Island (1.22, -0.96)
  // =========================================================================
  const monitorTextures = [0, 1, 2, 3].map(makeMonitorTexture);
  const island = new THREE.Group();
  island.position.set(1.22, FY, -0.96);
  addShadow(1.22, -0.96, 2.82, 1.24, FY + 0.005, 0.34);

  const islandTop = new THREE.Mesh(new RoundedBoxGeometry(2.60, 0.072, 1.00, 3, 0.025), walnutMat);
  islandTop.position.set(0, 0.54, 0);
  islandTop.castShadow = true;
  islandTop.receiveShadow = true;
  island.add(islandTop);

  // Dark bronze & brass trestle legs + rolling oak drawer pedestals
  for (const lx of [-1.08, 1.08]) {
    for (const lz of [-0.36, 0.36]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.022, 0.52, 10), bronzeMat);
      leg.position.set(lx, 0.26, lz);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.024, 0.09, 10), brassMat);
      cap.position.set(lx, 0.045, lz);
      island.add(leg, cap);
    }
    const ped = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.42, 0.44, 2, 0.02), honeyOakMat);
    ped.position.set(lx * 0.72, 0.22, 0);
    ped.castShadow = true;
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.016, 0.02), brassMat);
    handle.position.set(lx * 0.72, 0.34, 0.225);
    island.add(ped, handle);
  }
  // Sage felt central acoustic divider with pinned mini sticky notes!
  const divider = new THREE.Mesh(new RoundedBoxGeometry(2.14, 0.24, 0.038, 2, 0.012), sageFeltMat);
  divider.position.set(0, 0.69, 0);
  island.add(divider);
  const noteColors = [0xfde68a, 0xfbcfe8, 0xbae6fd, 0xbbf7d0];
  [-0.78, -0.56, 0.22, 0.72].forEach((nx, i) => {
    const sn = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, 0.01), new THREE.MeshBasicMaterial({ color: noteColors[i] }));
    sn.position.set(nx, 0.71, 0.024);
    sn.rotation.z = (i % 2 === 0 ? 0.08 : -0.06);
    island.add(sn);
  });

  // 3 rich workstation setups
  const monConfigs: ReadonlyArray<[number, number, number, number]> = [
    [-0.64, -0.18, Math.PI, 0],
    [0.64, -0.18, Math.PI, 1],
    [0.36, 0.18, 0, 2],
  ];
  for (const [mx, mz, ry, seed] of monConfigs) {
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.032), chromeMat);
    stand.position.set(mx, 0.64, mz);
    const bezel = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.29, 0.024, 2, 0.008), darkSlateMat);
    bezel.position.set(mx, 0.79, mz);
    bezel.rotation.y = ry;
    bezel.castShadow = true;
    const scr = new THREE.Mesh(
      new THREE.PlaneGeometry(0.44, 0.25),
      new THREE.MeshBasicMaterial({ map: monitorTextures[seed] }),
    );
    scr.position.set(mx, 0.79, mz + (ry === 0 ? 0.014 : -0.014));
    scr.rotation.y = ry;
    island.add(stand, bezel, scr);
    addDeskClutter(island, mx, 0.576, mz + (ry === 0 ? 0.18 : -0.18), seed);
  }
  addBankerLamp(island, -0.16, 0.576, 0.16);
  // Headphone stand with over-ear headphones + open silver laptop on angled stand
  const hpStand = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.04, 0.18, 8), walnutMat);
  hpStand.position.set(-0.98, 0.66, 0.20);
  const hpBand = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.012, 6, 12, Math.PI), darkSlateMat);
  hpBand.position.set(-0.98, 0.72, 0.20);
  const lapBase = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.018, 0.22, 1, 0.004), chromeMat);
  lapBase.position.set(-0.56, 0.62, 0.22);
  lapBase.rotation.x = 0.18;
  const lapLid = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.22, 0.014, 1, 0.004), chromeMat);
  lapLid.position.set(-0.56, 0.73, 0.11);
  lapLid.rotation.x = -0.22;
  const lapScr = new THREE.Mesh(new THREE.PlaneGeometry(0.29, 0.19), new THREE.MeshBasicMaterial({ map: monitorTextures[1] }));
  lapScr.position.set(-0.56, 0.73, 0.119);
  lapScr.rotation.x = -0.22;
  // Ceramic pen cup with colored pencils
  const penCup = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.075, 10), creamMat);
  penCup.position.set(0.98, 0.614, 0.16);
  for (const [pi, col] of [0xcc7f61, 0x3d857e, 0xfbbf24].entries()) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.11, 5), new THREE.MeshBasicMaterial({ color: col }));
    p.position.set(0.97 + pi * 0.012, 0.655, 0.16 + (pi === 1 ? 0.01 : -0.01));
    p.rotation.z = (pi - 1) * 0.16;
    island.add(p);
  }
  island.add(hpStand, hpBand, lapBase, lapLid, lapScr, penCup);

  addSwivelChair(island, -0.64, -0.72, Math.PI, creamMat);
  addSwivelChair(island, 0.64, -0.72, Math.PI, cognacLeatherMat);
  addSwivelChair(island, 0.36, 0.74, 0, sageFeltMat);
  officeRoot.add(island);

  // Suspended architectural brass linear pendant light
  const barLight = new THREE.Mesh(new RoundedBoxGeometry(1.86, 0.048, 0.08, 2, 0.015), brassMat);
  barLight.position.set(1.22, 2.00, -0.96);
  const barDiffuser = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.02, 0.058), milkGlassMat);
  barDiffuser.position.set(1.22, 1.974, -0.96);
  barDiffuser.userData.mode = 3;
  for (const dx of [-0.66, 0.66]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.48, 6), brassMat);
    rod.position.set(1.22 + dx, 2.24, -0.96);
    officeRoot.add(rod);
  }
  officeRoot.add(barLight, barDiffuser);

  // =========================================================================
  // 6. Front-Right Deep-Focus Sprint Desk (1.48, 0.88) & Tall Studio Library
  // =========================================================================
  const pod = new THREE.Group();
  pod.position.set(1.48, FY, 0.88);
  addShadow(1.48, 0.88, 1.46, 0.90, FY + 0.005, 0.30);
  const podTop = new THREE.Mesh(new RoundedBoxGeometry(1.26, 0.064, 0.68, 3, 0.022), walnutMat);
  podTop.position.set(0, 0.54, 0);
  podTop.castShadow = true;
  pod.add(podTop);
  for (const [lx, lz] of [[-0.52, -0.24], [0.52, -0.24], [-0.52, 0.24], [0.52, 0.24]] as const) {
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.020, 0.52, 8), bronzeMat);
    l.position.set(lx, 0.26, lz);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.020, 0.07, 8), brassMat);
    cap.position.set(lx, 0.035, lz);
    pod.add(l, cap);
  }
  // Dual ultrawide + vertical code monitor with solid articulated stands & warm bias glow
  const uBase = new THREE.Mesh(new RoundedBoxGeometry(0.20, 0.016, 0.13, 1, 0.004), darkSlateMat);
  uBase.position.set(-0.08, 0.580, -0.17);
  const uStem = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.18, 0.026), chromeMat);
  uStem.position.set(-0.08, 0.67, -0.17);
  const uBezel = new THREE.Mesh(new RoundedBoxGeometry(0.58, 0.30, 0.024, 2, 0.008), darkSlateMat);
  uBezel.position.set(-0.08, 0.77, -0.15);
  const uScr = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.26), new THREE.MeshBasicMaterial({ map: monitorTextures[3] }));
  uScr.position.set(-0.08, 0.77, -0.136);
  const uBiasGlow = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.022, 0.018), warmGlowMat);
  uBiasGlow.position.set(-0.08, 0.76, -0.172);
  uBiasGlow.userData.mode = 3;
  const vBase = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.016, 0.12, 1, 0.004), darkSlateMat);
  vBase.position.set(0.36, 0.580, -0.14);
  vBase.rotation.y = -0.28;
  const vStem = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.19, 0.022), chromeMat);
  vStem.position.set(0.36, 0.675, -0.14);
  vStem.rotation.y = -0.28;
  const vBezel = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.36, 0.022, 2, 0.006), darkSlateMat);
  vBezel.position.set(0.36, 0.79, -0.12);
  vBezel.rotation.y = -0.28;
  const vScr = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.32), new THREE.MeshBasicMaterial({ map: monitorTextures[0] }));
  vScr.position.set(0.355, 0.79, -0.106);
  vScr.rotation.y = -0.28;
  // Recognizable chibi Bifang desk figurine
  const bfGroup = new THREE.Group();
  bfGroup.position.set(-0.46, 0.572, -0.12);
  bfGroup.rotation.y = 0.25;
  const bfBody = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), sageMachineMat);
  bfBody.position.y = 0.046;
  bfBody.scale.set(1, 1.05, 0.94);
  const bfBelly = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), creamMat);
  bfBelly.position.set(0, 0.038, 0.020);
  const bfBeak = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.026, 6), brassMat);
  bfBeak.rotation.x = Math.PI / 2;
  bfBeak.position.set(0, 0.056, 0.046);
  const bfEyeMat = new THREE.MeshBasicMaterial({ color: 0x24201c });
  const bfEyeL = new THREE.Mesh(new THREE.SphereGeometry(0.006, 6, 5), bfEyeMat);
  bfEyeL.position.set(-0.015, 0.064, 0.037);
  const bfEyeR = new THREE.Mesh(new THREE.SphereGeometry(0.006, 6, 5), bfEyeMat);
  bfEyeR.position.set(0.015, 0.064, 0.037);
  const bfCrest = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.034, 6), terracottaMat);
  bfCrest.position.set(0, 0.098, -0.004);
  bfCrest.rotation.x = -0.28;
  bfGroup.add(bfBody, bfBelly, bfBeak, bfEyeL, bfEyeR, bfCrest);
  // Slatted walnut wastebasket tucked beside sprint desk
  const wasteBasket = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.085, 0.24, 12), walnutMat);
  wasteBasket.position.set(0.62, 0.12, 0.24);
  wasteBasket.castShadow = true;
  const wasteRim = new THREE.Mesh(new THREE.TorusGeometry(0.108, 0.009, 6, 14), brassMat);
  wasteRim.rotation.x = Math.PI / 2;
  wasteRim.position.set(0.62, 0.24, 0.24);
  pod.add(uBase, uStem, uBezel, uScr, uBiasGlow, vBase, vStem, vBezel, vScr, bfGroup, wasteBasket, wasteRim);
  addDeskClutter(pod, -0.02, 0.572, 0.12, 3);
  addBankerLamp(pod, -0.44, 0.572, 0.08);
  addSwivelChair(pod, 0.04, 0.54, 0, cognacLeatherMat);
  officeRoot.add(pod);

  // Stocked 4-tier walnut & brass studio library on right edge (2.74, -0.45)
  const shelf = new THREE.Group();
  shelf.position.set(2.74, FY, -0.45);
  addShadow(2.74, -0.45, 0.60, 1.62, FY + 0.005, 0.28);
  for (const lz of [-0.70, 0.70]) {
    for (const lx of [-0.17, 0.17]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.54, 8), brassMat);
      post.position.set(lx, 0.77, lz);
      shelf.add(post);
    }
  }
  for (const sy of [0.16, 0.58, 1.00, 1.42]) {
    const board = new THREE.Mesh(new RoundedBoxGeometry(0.40, 0.038, 1.46, 2, 0.01), walnutMat);
    board.position.set(0, sy, 0);
    board.castShadow = true;
    shelf.add(board);
    if (sy > 0.2) {
      // Warm under-shelf LED light strips inside all 3 upper bays
      const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.014, 1.32), warmGlowMat);
      ledStrip.position.set(-0.10, sy - 0.025, 0);
      ledStrip.userData.mode = 3;
      shelf.add(ledStrip);
    }
  }
  const bookCols = [0xc57353, 0x3d857e, 0xe8c47c, 0x5c738f, 0xf2e6d0, 0x8f7ba8, 0x6f9664];
  for (let i = 0; i < 7; i++) {
    const bh = 0.22 + (i % 3) * 0.035;
    const b = new THREE.Mesh(new RoundedBoxGeometry(0.22, bh, 0.075, 1, 0.01), new THREE.MeshStandardMaterial({ color: bookCols[i], roughness: 0.84 }));
    b.position.set(0, 0.60 + bh / 2, -0.52 + i * 0.095);
    shelf.add(b);
  }
  // Leaning diagonal book + tiny brass desk globe
  const leanBook = new THREE.Mesh(new RoundedBoxGeometry(0.20, 0.24, 0.06, 1, 0.01), terracottaMat);
  leanBook.position.set(0, 0.72, 0.22);
  leanBook.rotation.x = 0.28;
  const gStand = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.08, 10), brassMat);
  gStand.position.set(0, 1.06, 0.42);
  const gOrb = new THREE.Mesh(new THREE.SphereGeometry(0.078, 12, 10), sageMachineMat);
  gOrb.position.set(0, 1.17, 0.42);
  shelf.add(leanBook, gStand, gOrb);
  // Celadon & terracotta vases + leaning books on top shelf
  const vaseA = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.068, 0.20, 12), sageFeltMat);
  vaseA.position.set(0, 1.12, -0.34);
  const vaseB = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.042, 0.14, 10), terracottaMat);
  vaseB.position.set(0, 1.09, 0.18);
  // Woven storage baskets on bottom shelf + detailed mini AI server tower
  const basket = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.22, 0.36, 2, 0.03), honeyOakMat);
  basket.position.set(0, 0.29, -0.32);
  const srv = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.28, 0.38, 2, 0.02), darkSlateMat);
  srv.position.set(0, 0.32, 0.30);
  const srvLeds: THREE.Mesh[] = [];
  for (let l = 0; l < 3; l++) {
    const led = new THREE.Mesh(
      new THREE.BoxGeometry(0.016, 0.018, 0.20),
      new THREE.MeshBasicMaterial({
        color: l === 0 ? 0x4fd1c5 : l === 1 ? 0xfbbf24 : 0x86efac,
        transparent: true,
        opacity: 0.9,
      }),
    );
    led.position.set(-0.142, 0.26 + l * 0.055, 0.30);
    led.userData.mode = 3;
    srvLeds.push(led);
    shelf.add(led);
  }
  // Top shelf curated display: terracotta pot anchoring pothos vine, stacked art books + brass ring, warm glass lantern
  const topPot = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.068, 0.12, 12), terracottaMat);
  topPot.position.set(0, 1.50, 0.54);
  topPot.castShadow = true;
  shelf.add(topPot);
  for (let b = 0; b < 4; b++) {
    const ang = (b / 4) * Math.PI * 2 + 0.3;
    const crownLeaf = new THREE.Mesh(new THREE.SphereGeometry(0.062, 7, 5), b % 2 === 0 ? leafLight : leafMid);
    crownLeaf.scale.set(0.58, 0.18, 1.32);
    crownLeaf.position.set(Math.cos(ang) * 0.06, 1.575, 0.54 + Math.sin(ang) * 0.06);
    crownLeaf.rotation.order = "YXZ";
    crownLeaf.rotation.y = -ang + Math.PI / 2;
    crownLeaf.rotation.x = 0.38;
    shelf.add(crownLeaf);
  }
  // Horizontal stack of 3 hardcover art books topped with a brass sculpture ring
  const artBooks: ReadonlyArray<[number, number, number, number, number]> = [
    [0.26, 0.032, 0.30, 0, 0xc57353],
    [0.24, 0.028, 0.27, 0.08, 0x3d857e],
    [0.22, 0.026, 0.24, -0.05, 0xf2e6d0],
  ];
  let bookY = 1.44;
  for (const [bw, bh, bd, ry, col] of artBooks) {
    const bk = new THREE.Mesh(
      new RoundedBoxGeometry(bw, bh, bd, 1, 0.006),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.82 }),
    );
    bk.position.set(0, bookY + bh / 2, -0.36);
    bk.rotation.y = ry;
    shelf.add(bk);
    bookY += bh;
  }
  const brassRing = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.01, 8, 16), brassMat);
  brassRing.position.set(0, bookY + 0.05, -0.36);
  brassRing.rotation.y = 0.55;
  shelf.add(brassRing);
  // Warm glass lantern / terrarium lamp on top shelf
  const lanBase = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.078, 0.028, 12), walnutMat);
  lanBase.position.set(0, 1.454, 0.08);
  const lanGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.145, 12), glassMat);
  lanGlass.position.set(0, 1.54, 0.08);
  const lanCap = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.022, 12), brassMat);
  lanCap.position.set(0, 1.622, 0.08);
  const lanHandle = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.006, 6, 12, Math.PI), brassMat);
  lanHandle.position.set(0, 1.632, 0.08);
  const lanFilament = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), warmGlowMat);
  lanFilament.position.set(0, 1.535, 0.08);
  lanFilament.userData.mode = 3;
  shelf.add(lanBase, lanGlass, lanCap, lanHandle, lanFilament);
  // Cascading green pothos vine draping down front edge of top shelf
  for (let v = 0; v < 6; v++) {
    const vine = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), v % 2 === 0 ? leafMid : leafLight);
    vine.scale.set(0.75, 0.45, 1.15);
    vine.position.set(-0.19, 1.40 - v * 0.11, 0.56 + Math.sin(v) * 0.05);
    shelf.add(vine);
  }
  shelf.add(vaseA, vaseB, basket, srv);
  officeRoot.add(shelf);

  // =========================================================================
  // 7. Rich Cognac-Leather Cozy Lounge (-1.45, 0.92) & Arc Floor Lamp
  // =========================================================================
  const loungeRug = new THREE.Mesh(new RoundedBoxGeometry(2.08, 0.022, 1.78, 2, 0.008), rugMat);
  loungeRug.position.set(-1.38, FY + 0.011, 0.98);
  loungeRug.receiveShadow = true;
  officeRoot.add(loungeRug);

  // Cognac-camel leather curved sofa placed at LEFT edge facing +X (zero obstruction!)
  const sofa = new THREE.Group();
  sofa.position.set(-2.32, FY + 0.02, 0.95);
  sofa.rotation.y = Math.PI / 2;
  addShadow(-2.32, 0.95, 0.80, 1.56, FY + 0.024, 0.30);
  const sBase = new THREE.Mesh(new RoundedBoxGeometry(1.42, 0.26, 0.62, 4, 0.07), cognacLeatherMat);
  sBase.position.set(0, 0.17, 0);
  sBase.castShadow = true;
  const sBack = new THREE.Mesh(new RoundedBoxGeometry(1.42, 0.38, 0.20, 4, 0.07), cognacLeatherMat);
  sBack.position.set(0, 0.40, -0.23);
  sBack.castShadow = true;
  for (const ax of [-0.65, 0.65]) {
    const arm = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.34, 0.62, 4, 0.06), cognacLeatherMat);
    arm.position.set(ax, 0.28, 0);
    arm.castShadow = true;
    sofa.add(arm);
  }
  const pCream = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.25, 0.11, 3, 0.04), creamMat);
  pCream.position.set(-0.38, 0.40, -0.05);
  pCream.rotation.set(-0.24, 0.28, 0.12);
  const pForest = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.25, 0.11, 3, 0.04), forestMat);
  pForest.position.set(0.38, 0.40, -0.05);
  pForest.rotation.set(-0.24, -0.24, -0.10);
  // Tapered walnut legs with brass caps under sofa
  for (const [lx, lz] of [[-0.56, -0.22], [0.56, -0.22], [-0.56, 0.22], [0.56, 0.22]] as const) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.015, 0.08, 8), walnutMat);
    leg.position.set(lx, 0.04, lz);
    sofa.add(leg);
  }
  // Subtle tufted leather cushion buttons on sofa backrest
  for (const bx of [-0.36, 0.0, 0.36]) {
    const btn = new THREE.Mesh(new THREE.SphereGeometry(0.018, 7, 5), bronzeMat);
    btn.scale.set(1, 1, 0.55);
    btn.position.set(bx, 0.42, -0.128);
    sofa.add(btn);
  }
  // Draped knit terracotta throw blanket + filled woven magazine basket beside sofa
  const blanket = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.28, 0.24, 2, 0.04), terracottaMat);
  blanket.position.set(0.42, 0.26, 0.20);
  sofa.add(sBase, sBack, pCream, pForest, blanket);
  const magBasket = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.22, 0.22, 2, 0.03), honeyOakMat);
  magBasket.position.set(-2.30, FY + 0.12, 1.82);
  officeRoot.add(sofa, magBasket);
  const basketMags: ReadonlyArray<[number, number, THREE.Material]> = [
    [-0.06, -0.14, creamMat],
    [0.0, 0.06, terracottaMat],
    [0.06, 0.18, sageFeltMat],
  ];
  for (const [mx, tilt, mat] of basketMags) {
    const mg = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.24, 0.16), mat);
    mg.position.set(-2.30 + mx, FY + 0.20, 1.82);
    mg.rotation.z = tilt;
    mg.rotation.y = tilt * 0.5;
    officeRoot.add(mg);
  }

  // True curved brass arc floor lamp arching gracefully over the cognac sofa
  const fBase = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.036, 16), travertineMat);
  fBase.position.set(-2.42, FY + 0.018, 0.02);
  const arcCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-2.42, FY + 0.03, 0.02),
    new THREE.Vector3(-2.42, FY + 1.05, 0.02),
    new THREE.Vector3(-2.22, FY + 1.54, 0.18),
    new THREE.Vector3(-1.90, FY + 1.48, 0.34),
  ]);
  const fStem = new THREE.Mesh(new THREE.TubeGeometry(arcCurve, 22, 0.015, 8, false), brassMat);
  const fShade = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.19, 0.21, 16), milkGlassMat);
  fShade.position.set(-1.90, FY + 1.38, 0.34);
  fShade.userData.mode = 3;
  officeRoot.add(fBase, fStem, fShade);

  // Round walnut-and-brass coffee table with saucer+macaron & 3-stem tulip bouquet
  const ltTop = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.038, 22), walnutMat);
  ltTop.position.set(-1.38, FY + 0.29, 1.02);
  ltTop.castShadow = true;
  officeRoot.add(ltTop);
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.014, 0.27, 8), brassMat);
    leg.position.set(-1.38 + Math.cos(ang) * 0.21, FY + 0.14, 1.02 + Math.sin(ang) * 0.21);
    officeRoot.add(leg);
  }
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.034, 0.064, 12), creamMat);
  cup.position.set(-1.46, FY + 0.34, 0.96);
  const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.052, 0.012, 12), creamMat);
  saucer.position.set(-1.46, FY + 0.312, 0.96);
  const miniBook = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.018, 0.12), sageFeltMat);
  miniBook.position.set(-1.42, FY + 0.318, 1.16);
  miniBook.rotation.y = 0.32;
  const budVase = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.044, 0.10, 10), glassMat);
  budVase.position.set(-1.26, FY + 0.36, 1.04);
  for (const [ox, oz, col] of [[-0.015, 0.01, 0xf28482], [0.018, -0.01, 0xfff3d6], [0, 0.015, 0xe09f67]] as const) {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.11, 5), leafDark);
    st.position.set(-1.26 + ox * 0.6, FY + 0.43, 1.04 + oz * 0.6);
    const bl = new THREE.Mesh(new THREE.SphereGeometry(0.028, 7, 6), new THREE.MeshStandardMaterial({ color: col, roughness: 0.7 }));
    bl.position.set(-1.26 + ox, FY + 0.49, 1.04 + oz);
    officeRoot.add(st, bl);
  }
  officeRoot.add(cup, saucer, miniBook, budVase);

  // Recessed walnut & bronze twin elevator portal with center seam, kickplates & welcome mat
  const elevFrame = new THREE.Mesh(new RoundedBoxGeometry(0.09, 1.94, 1.04, 2, 0.02), walnutMat);
  elevFrame.position.set(-3.03, FY + 0.97, 2.04);
  const elevL = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.84, 0.44), brassMat);
  elevL.position.set(-2.98, FY + 0.92, 1.80);
  const elevR = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.84, 0.44), brassMat);
  elevR.position.set(-2.98, FY + 0.92, 2.28);
  const elevSeam = new THREE.Mesh(new THREE.BoxGeometry(0.036, 1.84, 0.022), plinthMat);
  elevSeam.position.set(-2.976, FY + 0.92, 2.04);
  const kickPlate = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.10, 0.92), chromeMat);
  kickPlate.position.set(-2.975, FY + 0.05, 2.04);
  const welcomeMat = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.014, 0.96, 1, 0.004), darkSlateMat);
  welcomeMat.position.set(-2.68, 0.029, 2.04);
  const elevBadge = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.15),
    new THREE.MeshBasicMaterial({ map: makeElevatorBadgeTexture() }),
  );
  elevBadge.rotation.y = Math.PI / 2;
  elevBadge.position.set(-2.97, FY + 2.08, 2.04);
  const callPlate = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12, 0.055), darkSlateMat);
  callPlate.position.set(-2.98, FY + 0.98, 2.62);
  const callDot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), warmGlowMat);
  callDot.position.set(-2.968, FY + 0.99, 2.62);
  callDot.userData.mode = 3;
  officeRoot.add(elevFrame, elevL, elevR, elevSeam, kickPlate, welcomeMat, elevBadge, callPlate, callDot);

  // Lush multi-layered botanical leaf plants
  addBotanicalPlant(2.74, -2.56, 1.06, terracottaMat);
  addBotanicalPlant(-1.06, -2.56, 0.88, creamMat);
  addBotanicalPlant(2.68, 1.48, 0.86, creamMat);

  // Warm ambient studio interior key light
  const officeKey = new THREE.PointLight(0xffe7c2, 2.1, 9.5, 1.35);
  officeKey.position.set(0.2, 2.15, -0.35);
  officeRoot.add(officeKey);

  let currentTime: TimeOfDay = "afternoon";
  function updateTimeOfDay(timeOfDay: TimeOfDay) {
    if (currentTime === timeOfDay) return;
    currentTime = timeOfDay;
    drawDreamySkyline(skyCanvas, timeOfDay);
    skyTex.needsUpdate = true;
    const isNight = timeOfDay === "night";
    const isEvening = timeOfDay === "evening";
    officeKey.intensity = isNight ? 3.5 : isEvening ? 2.6 : 1.8;
    officeKey.color.setHex(isNight ? 0xffd296 : isEvening ? 0xffd8ad : 0xfff3e0);
    sunPatchA.visible = !isNight && timeOfDay !== "evening";
    sunPatchB.visible = !isNight && timeOfDay !== "evening";
    warmGlowMat.color.setHex(isNight ? 0xffe49e : 0xffebb8);
    milkGlassMat.color.setHex(isNight ? 0xffd88c : 0xfff3d4);
    fairyHaloMat.opacity = isNight ? 0.36 : isEvening ? 0.28 : 0.14;
    cloudMat.color.setHex(isNight ? 0x9eb0db : isEvening ? 0xf7cfa8 : 0xfffaf2);
    cloudMat.emissive.setHex(isNight ? 0x5c6d9c : isEvening ? 0x6b4738 : 0x000000);
    cloudMat.emissiveIntensity = isNight ? 0.55 : isEvening ? 0.22 : 0;
    cloudShadowMat.color.setHex(isNight ? 0x6c7daa : isEvening ? 0xdfad8a : 0xebe4da);
    cloudShadowMat.emissive.setHex(isNight ? 0x3b476e : isEvening ? 0x452d24 : 0x000000);
    cloudShadowMat.emissiveIntensity = isNight ? 0.42 : isEvening ? 0.16 : 0;
  }

  function updateAnim(nowSec: number) {
    const sway = Math.sin(nowSec * 1.3) * 0.01;
    pendantGlobes.forEach((g, idx) => {
      g.position.x = (idx === 0 ? -2.36 : -1.68) + sway * (idx === 0 ? 1 : -1);
    });
    hangingPlanter.rotation.z = Math.sin(nowSec * 0.95) * 0.032;
    coffeeSteam.forEach((wisp, idx) => {
      const cyc = (nowSec * 0.42 + idx * 0.33) % 1;
      wisp.position.set(
        -2.36 + Math.sin(nowSec * 1.8 + idx * 2.1) * 0.018,
        FY + 0.87 + cyc * 0.20,
        -1.84 + Math.cos(nowSec * 1.4 + idx * 1.7) * 0.012,
      );
      wisp.scale.setScalar(0.65 + cyc * 0.85);
      (wisp.material as THREE.MeshBasicMaterial).opacity = Math.sin(cyc * Math.PI) * 0.34;
    });
    srvLeds.forEach((led, idx) => {
      const pulse = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(nowSec * (2.6 + idx * 0.9) + idx * 1.7));
      (led.material as THREE.MeshBasicMaterial).opacity = pulse;
    });
    for (const c of floatingClouds) {
      c.group.position.x = c.base.x + Math.sin(nowSec * c.speed) * 0.16;
      c.group.position.y = c.base.y + Math.sin(nowSec * c.speed * 0.7) * 0.04;
    }
  }

  return { officeRoot, updateTimeOfDay, updateAnim };
}
