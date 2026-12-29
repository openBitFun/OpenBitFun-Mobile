import type { RoomId, WorldInteractTarget } from "../../domain/world.ts";

export interface ObstacleCircle {
  x: number;
  z: number;
  r: number;
  name?: string;
}

export interface AgentWorkSlot {
  x: number;
  z: number;
  facingYaw: number;
  hasDesk: boolean;
  deskIndex?: number;
}

export interface LandmarkAnchor {
  target: WorldInteractTarget;
  x: number;
  z: number;
  yOffset: number;
  hitRadius: number;
  hitHeight: number;
  interactRadius: number;
  label: string;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Exact analytical island height function shared with `scripts/blender/build_world_island.py`.
 * Returns ground elevation in Three.js Y-up units.
 */
export function sampleTerrainY(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const angle = Math.atan2(z, x);
  const shoreWarp = 0.35 * Math.sin(angle * 3.0 + 0.6) + 0.22 * Math.cos(angle * 5.0 - 0.8);
  const effR = r + shoreWarp;

  const cabinD = Math.hypot(x - -4.6, z - -4.0);
  const studioD = Math.hypot(x - 4.8, z - -3.6);
  const cabinT = 1.0 - smoothstep(3.15, 4.15, cabinD);
  const studioT = 1.0 - smoothstep(3.45, 4.55, studioD);
  const terrace = Math.max(cabinT, studioT) * 0.28;

  let gardenT = 0.0;
  if (z > 2.4) {
    const plazaClear = smoothstep(4.2, 6.2, r);
    gardenT = 0.04 * plazaClear * (0.5 + 0.5 * Math.sin(x * 0.45) * Math.cos(z * 0.35));
  }

  const rimDrop = smoothstep(10.8, 12.6, effR) * 0.34;
  const cliffDrop = smoothstep(12.2, 15.0, effR) * 1.15;

  if (Math.abs(x) < 1.55 && z > 7.4 && z < 12.2) {
    const pierBlend = 1.0 - smoothstep(1.15, 1.55, Math.abs(x));
    const base = terrace + gardenT - rimDrop - cliffDrop;
    return base * (1.0 - pierBlend * smoothstep(7.4, 8.2, z)) + -0.12 * (pierBlend * smoothstep(7.4, 8.2, z));
  }

  return terrace + gardenT - rimDrop - cliffDrop;
}

/** Surface height a character stands on (includes pier planks and plaza disc). */
export function sampleWalkY(x: number, z: number): number {
  if (Math.abs(x) <= 1.22 && z >= 7.65 && z <= 11.9) {
    return 0.14;
  }
  const base = sampleTerrainY(x, z);
  const r = Math.hypot(x, z);
  if (r <= 5.05) {
    return Math.max(base, r <= 2.29 ? 0.057 : 0.042);
  }
  if (Math.hypot(x - -4.6, z - -4.0) <= 3.35) {
    return Math.max(base, 0.29);
  }
  if (Math.hypot(x - 4.8, z - -3.6) <= 3.72) {
    return Math.max(base, 0.29);
  }
  return base;
}

export const ISLAND_WALK_RADIUS = 10.6;
export const PIER_HALF_WIDTH = 0.92;
export const PIER_Z_START = 7.4;
export const PIER_Z_END = 11.35;

export function isOnPier(x: number, z: number): boolean {
  return Math.abs(x) <= PIER_HALF_WIDTH && z >= PIER_Z_START && z <= PIER_Z_END;
}

export function isWalkable(x: number, z: number): boolean {
  if (isOnPier(x, z)) return true;
  return Math.hypot(x, z) <= ISLAND_WALK_RADIUS;
}

export function clampToWalkable(x: number, z: number): { x: number; z: number } {
  if (isOnPier(x, z)) return { x, z };
  const r = Math.hypot(x, z);
  if (r <= ISLAND_WALK_RADIUS) return { x, z };
  // Allow smooth entry onto southern pier corridor
  if (z > 0 && Math.abs(x) <= PIER_HALF_WIDTH && z <= PIER_Z_END) {
    return { x, z: Math.min(z, PIER_Z_END) };
  }
  if (z > PIER_Z_START && Math.abs(x) < 1.8) {
    return {
      x: Math.max(-PIER_HALF_WIDTH, Math.min(PIER_HALF_WIDTH, x)),
      z: Math.min(z, PIER_Z_END),
    };
  }
  const s = ISLAND_WALK_RADIUS / Math.max(r, 1e-6);
  return { x: x * s, z: z * s };
}

export const ZONE_CENTERS: Record<RoomId, { x: number; z: number }> = {
  cabin: { x: -3.2, z: -2.2 },
  studio: { x: 4.8, z: -1.1 },
  garden: { x: -0.6, z: 3.8 },
};

export const LANDMARK_ANCHORS: readonly LandmarkAnchor[] = [
  { target: "corkboard", x: -6.3, z: -2.5, yOffset: 0.9, hitRadius: 0.95, hitHeight: 1.7, interactRadius: 2.3, label: "待办墙" },
  { target: "calendar", x: -5.8, z: -5.2, yOffset: 0.95, hitRadius: 0.72, hitHeight: 1.8, interactRadius: 2.2, label: "日历" },
  { target: "bookshelf", x: -3.2, z: -5.8, yOffset: 0.9, hitRadius: 0.92, hitHeight: 1.9, interactRadius: 2.3, label: "书架" },
  { target: "mirror", x: -2.0, z: -3.9, yOffset: 0.9, hitRadius: 0.72, hitHeight: 1.8, interactRadius: 2.1, label: "换装镜" },
  { target: "radio", x: -6.8, z: 1.8, yOffset: 0.95, hitRadius: 0.85, hitHeight: 2.2, interactRadius: 2.4, label: "设备电台" },
  { target: "workbench", x: 1.6, z: -1.6, yOffset: 0.95, hitRadius: 1.25, hitHeight: 2.0, interactRadius: 2.6, label: "指挥台" },
  { target: "cartridge", x: 6.2, z: 2.2, yOffset: 0.85, hitRadius: 0.82, hitHeight: 1.9, interactRadius: 2.3, label: "小应用机" },
  { target: "plant", x: 0.4, z: 5.2, yOffset: 0.9, hitRadius: 1.35, hitHeight: 2.2, interactRadius: 2.8, label: "目标花园" },
  { target: "meeting", x: -4.4, z: 4.5, yOffset: 0.9, hitRadius: 1.85, hitHeight: 2.3, interactRadius: 3.1, label: "圆桌会议室" },
  { target: "window", x: 0.0, z: 11.0, yOffset: 0.75, hitRadius: 0.75, hitHeight: 1.6, interactRadius: 2.1, label: "天色日晷" },
];

export const OBSTACLES: readonly ObstacleCircle[] = [
  // Central command pedestal
  { x: 1.6, z: -1.6, r: 1.05, name: "workbench" },
  // Garden planter & meeting pavilion
  { x: 0.4, z: 5.2, r: 1.48, name: "planter" },
  { x: -4.4, z: 4.5, r: 0.90, name: "meeting-table" },
  { x: -3.08, z: 3.18, r: 0.18, name: "meeting-post-0" },
  { x: -5.72, z: 3.18, r: 0.18, name: "meeting-post-1" },
  { x: -5.72, z: 5.82, r: 0.18, name: "meeting-post-2" },
  { x: -3.08, z: 5.82, r: 0.18, name: "meeting-post-3" },
  // Cabin props
  { x: -5.5, z: -5.1, r: 0.9, name: "cabin-back" },
  { x: -6.3, z: -2.5, r: 0.72, name: "corkboard" },
  { x: -5.8, z: -5.2, r: 0.56, name: "calendar" },
  { x: -3.2, z: -5.8, r: 0.78, name: "bookshelf" },
  { x: -2.0, z: -3.9, r: 0.56, name: "mirror" },
  { x: -4.25, z: -3.65, r: 0.52, name: "tea-table" },
  // Radio & Arcade kiosks
  { x: -6.8, z: 1.8, r: 0.78, name: "radio" },
  { x: 6.2, z: 2.2, r: 0.76, name: "arcade" },
  // Studio colonnade corner posts
  { x: 2.45, z: -5.75, r: 0.28 },
  { x: 7.15, z: -5.75, r: 0.28 },
  { x: 2.45, z: -1.45, r: 0.28 },
  { x: 7.15, z: -1.45, r: 0.28 },
  // Studio desks
  { x: 3.6, z: -4.8, r: 0.72, name: "desk-0" },
  { x: 6.0, z: -4.8, r: 0.72, name: "desk-1" },
  { x: 3.7, z: -2.4, r: 0.72, name: "desk-2" },
  { x: 6.1, z: -2.4, r: 0.72, name: "desk-3" },
  // Pier sundial
  { x: 0.0, z: 11.0, r: 0.56, name: "sundial" },
  // Perimeter trees
  { x: -8.9, z: -2.4, r: 0.55 },
  { x: -8.2, z: -5.8, r: 0.55 },
  { x: -5.2, z: -8.8, r: 0.6 },
  { x: -1.2, z: -9.2, r: 0.55 },
  { x: 2.4, z: -8.9, r: 0.55 },
  { x: 8.4, z: -6.2, r: 0.6 },
  { x: 9.2, z: -1.6, r: 0.55 },
  { x: 8.6, z: 3.8, r: 0.52 },
  { x: 5.2, z: 7.6, r: 0.55 },
  { x: -6.8, z: 6.2, r: 0.58 },
  { x: -8.8, z: 3.8, r: 0.52 },
  { x: -3.0, z: 8.2, r: 0.52 },
  // Island boulders (Rock_0..Rock_7)
  { x: -10.2, z: 0.5, r: 0.98, name: "rock-0" },
  { x: 10.4, z: 1.0, r: 1.08, name: "rock-1" },
  { x: -5.8, z: 8.5, r: 1.18, name: "rock-2" },
  { x: 7.1, z: 7.1, r: 0.95, name: "rock-3" },
  { x: -9.6, z: -4.4, r: 0.88, name: "rock-4" },
  { x: 9.8, z: -4.2, r: 1.05, name: "rock-5" },
  { x: 2.8, z: 9.2, r: 0.92, name: "rock-6" },
  { x: -3.3, z: -9.6, r: 1.12, name: "rock-7" },
  // Island lampposts
  { x: -1.32, z: -1.86, r: 0.26, name: "lamp-0" },
  { x: 2.6, z: -0.8, r: 0.26, name: "lamp-1" },
  { x: -2.8, z: 2.2, r: 0.26, name: "lamp-2" },
  { x: 2.8, z: 2.6, r: 0.26, name: "lamp-3" },
  { x: -1.4, z: 6.2, r: 0.26, name: "lamp-4" },
  { x: 2.2, z: 5.4, r: 0.26, name: "lamp-5" },
  // Crossroads signpost
  { x: -3.37, z: -0.28, r: 0.26, name: "signpost" },
  // Low sculpted bushes
  { x: -7.4, z: -3.5, r: 0.52 },
  { x: -7.0, z: -4.6, r: 0.45 },
  { x: -1.4, z: -6.2, r: 0.48 },
  { x: 1.6, z: -6.4, r: 0.52 },
  { x: 7.6, z: -2.6, r: 0.48 },
  { x: 7.2, z: 0.8, r: 0.46 },
  { x: -6.1, z: 7.2, r: 0.48 },
  { x: 2.8, z: 6.8, r: 0.52 },
  { x: -1.6, z: 7.6, r: 0.45 },
  // Wooden fence runs (posts + rail midpoints)
  { x: -8.0, z: 0.6, r: 0.34 },
  { x: -8.25, z: 1.2, r: 0.34 },
  { x: -8.5, z: 1.8, r: 0.34 },
  { x: -8.4, z: 2.4, r: 0.34 },
  { x: -8.3, z: 3.0, r: 0.34 },
  { x: -7.6, z: -6.2, r: 0.34 },
  { x: -7.15, z: -6.7, r: 0.34 },
  { x: -6.7, z: -7.2, r: 0.34 },
  { x: -6.15, z: -7.5, r: 0.34 },
  { x: -5.6, z: -7.8, r: 0.34 },
];

export const AGENT_SLOTS: {
  work: readonly AgentWorkSlot[];
  awaiting: readonly { x: number; z: number; facingYaw: number }[];
  celebrating: readonly { x: number; z: number; facingYaw: number }[];
  failed: readonly { x: number; z: number; facingYaw: number }[];
  rest: readonly { x: number; z: number; facingYaw: number }[];
} = {
  // Standing directly behind each workstation facing the desk monitor
  work: [
    { x: 3.88, z: -3.86, facingYaw: Math.PI + 0.35, hasDesk: true, deskIndex: 0 },
    { x: 5.72, z: -3.86, facingYaw: Math.PI - 0.35, hasDesk: true, deskIndex: 1 },
    { x: 4.02, z: -1.48, facingYaw: Math.PI + 0.44, hasDesk: true, deskIndex: 2 },
    { x: 5.78, z: -1.48, facingYaw: Math.PI - 0.44, hasDesk: true, deskIndex: 3 },
    { x: 4.85, z: -3.55, facingYaw: Math.PI * 0.9, hasDesk: false },
    { x: 4.9, z: -0.95, facingYaw: Math.PI, hasDesk: false },
  ],
  // Central Plaza facing outward toward the player
  awaiting: [
    { x: 0.45, z: 0.55, facingYaw: 0.2 },
    { x: -0.95, z: 0.72, facingYaw: 0.4 },
    { x: 2.35, z: 0.05, facingYaw: -0.4 },
    { x: -0.25, z: 1.95, facingYaw: 0.0 },
  ],
  // Around the Meeting Pavilion round table (facing inward toward -4.4, 4.5)
  celebrating: [
    { x: -3.48, z: 3.58, facingYaw: -Math.PI / 4 },
    { x: -5.32, z: 3.58, facingYaw: Math.PI / 4 },
    { x: -5.32, z: 5.42, facingYaw: (3 * Math.PI) / 4 },
    { x: -3.48, z: 5.42, facingYaw: (-3 * Math.PI) / 4 },
  ],
  failed: [
    { x: -1.9, z: 1.4, facingYaw: 0.5 },
    { x: 1.5, z: 2.2, facingYaw: -0.3 },
    { x: -0.4, z: 2.6, facingYaw: 0.0 },
  ],
  rest: [
    { x: -3.45, z: -3.05, facingYaw: 0.65 },
    { x: -4.85, z: -2.25, facingYaw: 0.8 },
    { x: -1.85, z: 4.15, facingYaw: -1.0 },
    { x: 2.65, z: 3.65, facingYaw: -0.5 },
  ],
};

export const STUDIO_DESK_POSITIONS: readonly { x: number; z: number; rotYDeg: number }[] = [
  { x: 3.6, z: -4.8, rotYDeg: 20 },
  { x: 6.0, z: -4.8, rotYDeg: -20 },
  { x: 3.7, z: -2.4, rotYDeg: 25 },
  { x: 6.1, z: -2.4, rotYDeg: -25 },
];

/**
 * Sliding circle collision against island boundary & obstacle circles.
 */
export function resolveMovement(
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius = 0.42,
): { x: number; z: number } {
  let nx = x + dx;
  let nz = z + dz;

  for (let pass = 0; pass < 4; pass++) {
    for (const obs of OBSTACLES) {
      const ox = nx - obs.x;
      const oz = nz - obs.z;
      const dist = Math.hypot(ox, oz);
      const minD = obs.r + radius;
      if (dist < minD) {
        if (dist > 1e-5) {
          const push = minD - dist;
          nx += (ox / dist) * push;
          nz += (oz / dist) * push;
        } else {
          nx += minD;
        }
      }
    }
    const clamped = clampToWalkable(nx, nz);
    nx = clamped.x;
    nz = clamped.z;
  }
  return { x: nx, z: nz };
}

/**
 * Smooth obstacle-avoiding steering direction from (fromX, fromZ) toward (toX, toZ).
 */
export function steerToward(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  radius = 0.42,
): { dx: number; dz: number; dist: number } {
  const vx = toX - fromX;
  const vz = toZ - fromZ;
  const dist = Math.hypot(vx, vz);
  if (dist < 1e-4) return { dx: 0, dz: 0, dist: 0 };

  let dirX = vx / dist;
  let dirZ = vz / dist;

  // Add soft tangential avoidance when approaching an obstacle directly ahead
  for (const obs of OBSTACLES) {
    const ox = obs.x - fromX;
    const oz = obs.z - fromZ;
    const proj = ox * dirX + oz * dirZ;
    const avoidRange = obs.r + radius + 1.05;
    if (proj <= 0 || proj > avoidRange) continue;
    const perpX = ox - dirX * proj;
    const perpZ = oz - dirZ * proj;
    const perpD = Math.hypot(perpX, perpZ);
    const clearD = obs.r + radius + 0.18;
    if (perpD < clearD) {
      const sign = dirX * oz - dirZ * ox >= 0 ? -1 : 1;
      const weight = (1 - perpD / clearD) * (1 - proj / avoidRange) * 1.35;
      dirX += -dirZ * sign * weight;
      dirZ += dirX * sign * weight;
    }
  }

  const len = Math.hypot(dirX, dirZ) || 1;
  return { dx: dirX / len, dz: dirZ / len, dist };
}
