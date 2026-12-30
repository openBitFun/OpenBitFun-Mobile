#!/usr/bin/env node
// Idempotent fetcher for CC0 1.0 stylized 3D assets (Kenney Furniture Kit & Space Station Kit)
// Raw source kits are cached under scripts/blender/.cc0-cache/ (gitignored) and baked into
// lightweight runtime assets by scripts/blender/build_cyber_loft.py.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cacheRoot = path.join(__dirname, ".cc0-cache");
const BASE_URL = "https://raw.githubusercontent.com/shorepine/kenney/main/3d";

const ASSETS = {
  furniture: [
    "desk.glb",
    "deskCorner.glb",
    "laptop.glb",
    "computerKeyboard.glb",
    "computerMouse.glb",
    "loungeDesignSofa.glb",
    "loungeDesignChair.glb",
    "kitchenBar.glb",
    "kitchenCoffeeMachine.glb",
    "bookcaseOpen.glb",
    "books.glb",
    "lampRoundFloor.glb",
    "lampSquareTable.glb",
    "chairDesk.glb",
  ],
  "space-station": [
    "table-display-planet.glb",
    "table-large.glb",
    "computer-wide.glb",
    "computer-system.glb",
    "computer-screen.glb",
    "display-wall-wide.glb",
    "display-wall.glb",
    "chair-armrest-headrest.glb",
    "balcony-rail.glb",
    "balcony-rail-corner.glb",
    "door-double-closed.glb",
    "stairs-handrail.glb",
  ],
  "mini-characters": [
    "Textures/colormap.png",
    "character-female-a.glb",
    "character-female-b.glb",
    "character-female-e.glb",
    "character-male-a.glb",
    "character-male-c.glb",
    "character-male-f.glb",
  ],
};

async function fetchOne(pack, file, attempt = 1) {
  const dir = path.join(cacheRoot, pack);
  const dest = path.join(dir, file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (fs.existsSync(dest) && fs.statSync(dest).size > 200) {
    return { pack, file, status: "cached", bytes: fs.statSync(dest).size };
  }
  const url = `${BASE_URL}/${pack}/${file}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) {
      return { pack, file, status: `http-${res.status}`, bytes: 0 };
    }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(dest, buf);
    return { pack, file, status: "downloaded", bytes: buf.length };
  } catch (err) {
    if (attempt < 3) {
      await new Promise(r => setTimeout(r, 600 * attempt));
      return fetchOne(pack, file, attempt + 1);
    }
    return { pack, file, status: `error:${err.message}`, bytes: 0 };
  }
}

const jobs = [];
for (const [pack, files] of Object.entries(ASSETS)) {
  for (const file of files) jobs.push([pack, file]);
}

const results = [];
const CONCURRENCY = 3;
for (let i = 0; i < jobs.length; i += CONCURRENCY) {
  const chunk = jobs.slice(i, i + CONCURRENCY);
  results.push(...(await Promise.all(chunk.map(([pack, file]) => fetchOne(pack, file)))));
}
let ok = 0;
let fail = 0;
for (const r of results) {
  if (r.status === "cached" || r.status === "downloaded") {
    ok++;
    console.log(`OK [${r.status}] ${r.pack}/${r.file} (${(r.bytes / 1024).toFixed(1)} KB)`);
  } else {
    fail++;
    console.warn(`MISS [${r.status}] ${r.pack}/${r.file}`);
  }
}
console.log(`\nSummary: ${ok}/${results.length} ready, ${fail} missing.`);
if (ok === 0) process.exit(1);
