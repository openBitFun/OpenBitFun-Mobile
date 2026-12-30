import * as THREE from "three";

export interface TexturePair {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export interface StylizedTextureLibrary {
  grass: TexturePair;
  plazaStone: TexturePair;
  pathStone: TexturePair;
  wood: TexturePair;
  roofTile: TexturePair;
  plaster: TexturePair;
  sand: TexturePair;
  fabric: TexturePair;
  foliage: TexturePair;
}

function seeded(seedInit: number): () => number {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function finalizeTex(canvas: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makePair(size: number, draw: (c: CanvasRenderingContext2D, b: CanvasRenderingContext2D) => void): TexturePair {
  const cCanvas = document.createElement("canvas");
  cCanvas.width = cCanvas.height = size;
  const bCanvas = document.createElement("canvas");
  bCanvas.width = bCanvas.height = size;
  draw(cCanvas.getContext("2d")!, bCanvas.getContext("2d")!);
  return {
    map: finalizeTex(cCanvas, true),
    bumpMap: finalizeTex(bCanvas, false),
  };
}

/**
 * Generates neutral bright-centered tileable 256px PBR textures so
 * `material.color` cleanly tints them for Warm Cove, Nordic Mist, and Starlight Foundry
 * while preserving painterly detail and bump relief at zero GLB payload cost.
 */
export function createStylizedTextures(): StylizedTextureLibrary {
  const S = 256;

  const grass = makePair(S, (c, b) => {
    const rnd = seeded(101);
    c.fillStyle = "#eceee8";
    c.fillRect(0, 0, S, S);
    b.fillStyle = "#808080";
    b.fillRect(0, 0, S, S);
    for (let i = 0; i < 64; i++) {
      const x = rnd() * S;
      const y = rnd() * S;
      const rx = 18 + rnd() * 34;
      const ry = 14 + rnd() * 26;
      const bright = i % 2 === 0;
      c.fillStyle = bright ? "rgba(255,255,245,0.22)" : "rgba(182,204,175,0.24)";
      c.beginPath();
      c.ellipse(x, y, rx, ry, rnd() * Math.PI, 0, Math.PI * 2);
      c.fill();
    }
    for (let i = 0; i < 220; i++) {
      const x = rnd() * S;
      const y = rnd() * S;
      const h = 5 + rnd() * 9;
      const lean = (rnd() - 0.5) * 6;
      c.strokeStyle = i % 3 === 0 ? "rgba(255,255,248,0.40)" : "rgba(155,180,145,0.34)";
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + lean * 0.5, y - h * 0.5, x + lean, y - h);
      c.stroke();

      b.strokeStyle = i % 2 === 0 ? "#a8a8a8" : "#666666";
      b.lineWidth = 1.4;
      b.beginPath();
      b.moveTo(x, y);
      b.lineTo(x + lean, y - h);
      b.stroke();
    }
  });

  const plazaStone = makePair(S, (c, b) => {
    const rnd = seeded(202);
    c.fillStyle = "#c8c4bc"; // mortar grout
    c.fillRect(0, 0, S, S);
    b.fillStyle = "#363636";
    b.fillRect(0, 0, S, S);
    const rows = 4;
    const rh = S / rows;
    for (let r = 0; r < rows; r++) {
      const cols = 4;
      const cw = S / cols;
      const offset = r % 2 === 0 ? 0 : cw * 0.5;
      for (let col = -1; col <= cols; col++) {
        const x = col * cw + offset + 3;
        const y = r * rh + 3;
        const w = cw - 6;
        const h = rh - 6;
        const v = 228 + Math.floor((rnd() - 0.5) * 26);
        c.fillStyle = `rgb(${v},${v - 2},${v - 5})`;
        c.beginPath();
        c.roundRect(x, y, w, h, 7);
        c.fill();
        c.strokeStyle = "rgba(255,255,252,0.45)";
        c.lineWidth = 2;
        c.beginPath();
        c.roundRect(x + 1, y + 1, w - 2, h - 2, 6);
        c.stroke();

        b.fillStyle = `rgb(${190 + Math.floor((rnd() - 0.5) * 30)},${190},${190})`;
        b.beginPath();
        b.roundRect(x, y, w, h, 7);
        b.fill();
      }
    }
    for (let i = 0; i < 320; i++) {
      c.fillStyle = i % 2 === 0 ? "rgba(110,104,96,0.09)" : "rgba(255,255,255,0.16)";
      c.fillRect(rnd() * S, rnd() * S, 2, 2);
    }
  });

  const pathStone = makePair(S, (c, b) => {
    const rnd = seeded(303);
    c.fillStyle = "#c2bbb0";
    c.fillRect(0, 0, S, S);
    b.fillStyle = "#484848";
    b.fillRect(0, 0, S, S);
    for (let r = 0; r < 2; r++) {
      for (let col = 0; col < 2; col++) {
        const x = col * 128 + 5;
        const y = r * 128 + 5;
        const v = 232 + Math.floor((rnd() - 0.5) * 24);
        c.fillStyle = `rgb(${v},${v - 3},${v - 6})`;
        c.beginPath();
        c.roundRect(x, y, 118, 118, 12);
        c.fill();
        b.fillStyle = "#c8c8c8";
        b.beginPath();
        b.roundRect(x, y, 118, 118, 12);
        b.fill();
      }
    }
  });

  const wood = makePair(S, (c, b) => {
    const rnd = seeded(404);
    c.fillStyle = "#e6ded4";
    c.fillRect(0, 0, S, S);
    b.fillStyle = "#888888";
    b.fillRect(0, 0, S, S);
    const plankH = 32;
    for (let r = 0; r < 8; r++) {
      const shade = 224 + Math.floor((rnd() - 0.5) * 26);
      c.fillStyle = `rgb(${shade},${shade - 4},${shade - 8})`;
      c.fillRect(0, r * plankH, S, plankH);
      c.fillStyle = "rgba(80,55,35,0.28)";
      c.fillRect(0, r * plankH, S, 2);
      b.fillStyle = "#343434";
      b.fillRect(0, r * plankH, S, 2);
      for (let g = 0; g < 4; g++) {
        const gy = r * plankH + 6 + g * 6.5;
        c.strokeStyle = g % 2 === 0 ? "rgba(105,78,52,0.12)" : "rgba(255,250,240,0.14)";
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(0, gy);
        c.bezierCurveTo(80, gy + 3, 176, gy - 3, S, gy);
        c.stroke();
        b.strokeStyle = g % 2 === 0 ? "#707070" : "#9c9c9c";
        b.beginPath();
        b.moveTo(0, gy);
        b.bezierCurveTo(80, gy + 3, 176, gy - 3, S, gy);
        b.stroke();
      }
    }
  });

  const roofTile = makePair(S, (c, b) => {
    c.fillStyle = "#ded8d0";
    c.fillRect(0, 0, S, S);
    b.fillStyle = "#505050";
    b.fillRect(0, 0, S, S);
    const rows = 8;
    const cols = 6;
    const rh = S / rows;
    const cw = S / cols;
    for (let r = -1; r <= rows; r++) {
      const off = r % 2 === 0 ? 0 : cw * 0.5;
      for (let col = -1; col <= cols; col++) {
        const cx = col * cw + off + cw * 0.5;
        const cy = r * rh;
        const v = 225 + ((r * 7 + col * 13) % 24) - 12;
        c.fillStyle = `rgb(${v},${v - 2},${v - 4})`;
        c.beginPath();
        c.arc(cx, cy + rh * 0.55, cw * 0.55, 0, Math.PI, false);
        c.lineTo(cx - cw * 0.55, cy);
        c.lineTo(cx + cw * 0.55, cy);
        c.closePath();
        c.fill();
        c.strokeStyle = "rgba(70,40,30,0.28)";
        c.lineWidth = 2;
        c.stroke();

        const bg = b.createLinearGradient(0, cy, 0, cy + rh);
        bg.addColorStop(0, "#757575");
        bg.addColorStop(0.8, "#d4d4d4");
        bg.addColorStop(1, "#383838");
        b.fillStyle = bg;
        b.beginPath();
        b.arc(cx, cy + rh * 0.55, cw * 0.54, 0, Math.PI, false);
        b.lineTo(cx - cw * 0.54, cy);
        b.lineTo(cx + cw * 0.54, cy);
        b.closePath();
        b.fill();
      }
    }
  });

  const plaster = makePair(S, (c, b) => {
    const rnd = seeded(505);
    c.fillStyle = "#f4f2ee";
    c.fillRect(0, 0, S, S);
    b.fillStyle = "#808080";
    b.fillRect(0, 0, S, S);
    for (let i = 0; i < 85; i++) {
      const x = rnd() * S;
      const y = rnd() * S;
      const r = 16 + rnd() * 34;
      c.fillStyle = i % 2 === 0 ? "rgba(220,214,205,0.18)" : "rgba(255,255,252,0.22)";
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
      b.fillStyle = i % 2 === 0 ? "rgba(110,110,110,0.16)" : "rgba(155,155,155,0.16)";
      b.beginPath();
      b.arc(x, y, r, 0, Math.PI * 2);
      b.fill();
    }
  });

  const sand = makePair(S, (c, b) => {
    const rnd = seeded(606);
    c.fillStyle = "#efeae0";
    c.fillRect(0, 0, S, S);
    b.fillStyle = "#808080";
    b.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 16) {
      c.strokeStyle = "rgba(210,198,175,0.34)";
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(0, y);
      c.bezierCurveTo(64, y + 6, 192, y - 6, S, y);
      c.stroke();

      b.strokeStyle = "#b4b4b4";
      b.lineWidth = 4;
      b.beginPath();
      b.moveTo(0, y);
      b.bezierCurveTo(64, y + 6, 192, y - 6, S, y);
      b.stroke();
    }
    for (let i = 0; i < 240; i++) {
      c.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.26)" : "rgba(170,152,126,0.18)";
      c.fillRect(rnd() * S, rnd() * S, 2, 2);
    }
  });

  const fabric = makePair(S, (c, b) => {
    c.fillStyle = "#ecebe6";
    c.fillRect(0, 0, S, S);
    b.fillStyle = "#808080";
    b.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 8) {
      c.fillStyle = y % 16 === 0 ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.10)";
      c.fillRect(0, y, S, 4);
      b.fillStyle = y % 16 === 0 ? "#6c6c6c" : "#989898";
      b.fillRect(0, y, S, 4);
    }
    for (let x = 0; x < S; x += 8) {
      c.fillStyle = x % 16 === 0 ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.05)";
      c.fillRect(x, 0, 4, S);
    }
  });

  const foliage = makePair(S, (c, b) => {
    const rnd = seeded(707);
    c.fillStyle = "#e6ece4";
    c.fillRect(0, 0, S, S);
    b.fillStyle = "#808080";
    b.fillRect(0, 0, S, S);
    for (let i = 0; i < 160; i++) {
      const x = rnd() * S;
      const y = rnd() * S;
      const r = 8 + rnd() * 14;
      c.fillStyle = i % 2 === 0 ? "rgba(255,255,248,0.28)" : "rgba(155,180,152,0.28)";
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
      b.fillStyle = i % 2 === 0 ? "rgba(175,175,175,0.3)" : "rgba(95,95,95,0.3)";
      b.beginPath();
      b.arc(x, y, r, 0, Math.PI * 2);
      b.fill();
    }
  });

  return { grass, plazaStone, pathStone, wood, roofTile, plaster, sand, fabric, foliage };
}

/** Draw crisp animated IDE / telemetry graphics for Studio workstation monitors. */
export function drawMonitorCodeScreen(
  canvas: HTMLCanvasElement,
  deskIdx: number,
  active: boolean,
  nowSec: number,
): void {
  const ctx = canvas.getContext("2d")!;
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = active ? "#0c192c" : "#151d2b";
  ctx.fillRect(0, 0, w, h);

  // Title bar
  ctx.fillStyle = active ? "#132944" : "#1f293b";
  ctx.fillRect(0, 0, w, 18);
  const dotColors = ["#fb7185", "#fbbf24", "#34d399"];
  dotColors.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(10 + i * 11, 9, 3, 0, Math.PI * 2);
    ctx.fill();
  });

  if (!active) {
    ctx.fillStyle = "rgba(148,163,184,0.28)";
    ctx.fillRect(28, 36, 104, 8);
    ctx.fillRect(28, 52, 72, 6);
    return;
  }

  // Animated code lines + live sparkline
  const accents = ["#38bdf8", "#34d399", "#c4b5fd", "#fbbf24"];
  const shift = Math.floor(nowSec * 1.4 + deskIdx) % 3;
  for (let i = 0; i < 6; i++) {
    const y = 26 + i * 10;
    const indent = ((i + deskIdx) % 2) * 10;
    const len = 34 + (((i * 23 + deskIdx * 17 + shift * 11) % 58));
    ctx.fillStyle = accents[(i + deskIdx) % accents.length];
    ctx.fillRect(10 + indent, y, len, 5);
  }
  // Mini bar telemetry on right
  const base = 108;
  for (let i = 0; i < 5; i++) {
    const bh = 12 + Math.abs(Math.sin(nowSec * 2.8 + i * 0.9 + deskIdx)) * 34;
    ctx.fillStyle = i % 2 === 0 ? "#22d3ee" : "#34d399";
    ctx.fillRect(base + i * 9, h - 10 - bh, 6, bh);
  }
  // Blinking cursor
  if (Math.sin(nowSec * 6.0) > 0) {
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(10 + 48, 26 + (shift + 2) * 10, 4, 6);
  }
}
