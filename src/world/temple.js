import { clamp } from '../math.js';
import { MAT } from './materials.js';
import { hash3 } from './noise.js';
import { forBox } from './stamps.js';

// Everything is measured from the middle of the threshold: u to the side, v up
// and w into the mountain. The front row of pillars stands at w = 0.
const HALF = 82;
const PILLARS = [20, 46, 72];
const PILLAR_R = 7;
const PILLAR_H = 64;
const BEAM_H = 12;
const GABLE_H = 32;
const EAVES = -10;
const STAIRS = -16;
// They are as deep as they are high.
const STAIRS_H = 44;
const WALL = 24;
const WALL_THICK = 7;
const DOOR = 23;
const DOOR_H = 52;
const HALL = 56;
const HALL_H = 54;
const VAULT_H = 24;
const AISLE = 35;
const BAY = 24;
const BACK_DOOR = 20;
const BACK_DOOR_H = 40;
const AIR = 0;
const KEEP = -1;

// A pillar gets slimmer to the top and has flutes, a foot and a capital.
function isPillar(du, dw, v, r, height) {
  const isEnd = v < 3 || v > height - 5;
  if (isEnd) return Math.max(Math.abs(du), Math.abs(dw)) < r + 1.5;
  const flutes = Math.cos(Math.atan2(dw, du) * 10) * 0.45;
  return Math.hypot(du, dw) < r * (1 - (v / height) * 0.16) + flutes;
}

// A temple that is cut into a cliff: stairs, a front with pillars and a gable,
// and a vaulted hall behind it with a second door at its end. It faces -z.
//
// at      [x, y, z] of the threshold, y is the first voxel over the floor
// depth   length of the hall
export function temple(at, depth, noise) {
  const [cx, floor, cz] = at;
  const end = WALL + WALL_THICK + depth;
  const top = PILLAR_H + BEAM_H + GABLE_H;

  function stone(x, y, z) {
    if (noise.noise3(x * 0.06, y * 0.06, z * 0.06) > 0.42) return MAT.MOSS;
    return MAT.MARBLE;
  }

  // Some pillars of the hall have broken off at this height.
  function brokenAt(u, w) {
    const roll = hash3(cx + Math.round(u), floor, cz + Math.round(w));
    return roll < 0.3 ? 16 + roll * 125 : HALL_H + VAULT_H;
  }

  function front(u, v, w) {
    const side = Math.abs(u);
    if (v < 0) return MAT.MARBLE;
    if (v < PILLAR_H) {
      if (w >= WALL) return side < DOOR && v < DOOR_H ? AIR : MAT.MARBLE;
      for (const place of PILLARS) {
        const pillar = u < 0 ? -place : place;
        if (!isPillar(u - pillar, w, v, PILLAR_R, PILLAR_H)) continue;
        // One of them has fallen.
        return pillar === -72 && v > 27 ? AIR : MAT.MARBLE;
      }
      return AIR;
    }
    const over = v - PILLAR_H - BEAM_H;
    if (over < 0) {
      const lip = over > -4 ? 3 : 0;
      return side < HALF + lip && w > EAVES - lip ? MAT.MARBLE : AIR;
    }
    // The gable, with a frame around a sunken field and a golden sun in it.
    const slope = (HALF + 3) * (1 - over / GABLE_H) - side;
    if (slope < 0 || w < EAVES - 3) return AIR;
    const isField = slope > 13 && over > 2;
    if (!isField) return MAT.MARBLE;
    if (Math.hypot(u, over - 11) < 6.5 && w >= EAVES + 1) {
      return MAT.CRYSTAL_GOLD;
    }
    return w < EAVES + 3 ? AIR : MAT.MARBLE;
  }

  function hall(u, v, w) {
    const side = Math.abs(u);
    const arch = HALL_H + VAULT_H * Math.sqrt(clamp(1 - (u / HALL) ** 2, 0, 1));
    if (w >= end) {
      return side < BACK_DOOR && v >= 0 && v < BACK_DOOR_H ? AIR : KEEP;
    }
    if (v < 0) {
      if (v < -4 || side > HALL + 3) return KEEP;
      const isDark = ((u + 400) >> 3) + ((w + 400) >> 3);
      return isDark & 1 ? MAT.MARBLE : MAT.STONE_LIGHT;
    }
    if (side >= HALL || v >= arch) {
      return side < HALL + 4 && v < arch + 4 ? MAT.MARBLE : KEEP;
    }
    const along = w - WALL - WALL_THICK;
    const bay = Math.floor(along / BAY);
    const place = bay * BAY + BAY / 2;
    const pillar = u < 0 ? -AISLE : AISLE;
    if (isPillar(u - pillar, along - place, v, 5, HALL_H + 14)) {
      if (v < brokenAt(pillar, place)) return MAT.MARBLE;
    }
    return AIR;
  }

  return {
    minX: cx - HALF - 12,
    maxX: cx + HALF + 12,
    minZ: cz + STAIRS - STAIRS_H,
    maxZ: cz + end + 14,
    stamp: function (tile) {
      forBox(
        tile,
        cx - HALF - 12,
        floor - STAIRS_H,
        cz + STAIRS - STAIRS_H,
        cx + HALF + 12,
        floor + top + 10,
        cz + end + 14,
        function (x, y, z, index) {
          const u = x - cx;
          const v = y - floor;
          const w = z - cz;
          let material = KEEP;
          if (w >= WALL + WALL_THICK) {
            material = hall(u, v, w);
          } else if (w >= STAIRS) {
            const ragged = noise.noise3(x * 0.07, y * 0.07, z * 0.07) * 7;
            if (Math.abs(u) > HALF + 5 + ragged) return;
            material = front(u, v, w);
          } else if (Math.abs(u) < HALF) {
            // The stairs lead down into the water.
            const step = Math.floor((STAIRS - w) / 3) * 3;
            material = v < -step ? MAT.MARBLE : AIR;
          }
          if (material === KEEP) return;
          tile.vox[index] = material === MAT.MARBLE ? stone(x, y, z) : material;
        }
      );
    },
  };
}
