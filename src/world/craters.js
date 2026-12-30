import { BRITTLE, MAT, OPAQUE } from './materials.js';
import { createRandom, hash3 } from './noise.js';
import {
  destroyVoxel,
  getVoxel,
  isSolidAt,
  setVoxelLater,
} from './voxel-world.js';

const MAX_LUMPS = 7;
// How thick the lining of a hole is that a hot blast scorches.
const LINING = 1.5;
// How far the lumps of a hole stick out at most, as a share of its reach.
const BULGE = 1.22;
// Cracks in ice reach this much further than the hole, in planes that cut
// through its middle. Where a blast finds cracks, its hole gets bigger.
const CRACK_REACH = 2.7;
const MAX_CRACK_REACH = 18;
const CRACKS = 7;
const CRACK_WIDTH = 0.42;
const SHATTER = 1.8;
const MAX_SHATTER_REACH = 15;

// What `world.onRubble` gets to know about the hole that a voxel came from.
const blast = { x: 0, y: 0, z: 0, normal: null, rubble: null };

// The hole is a ball with smaller ones around it. [x, y, z, radius] of each.
const lumps = new Float32Array(MAX_LUMPS * 4);

function shapeHole(reach, random) {
  const count = reach < 4 ? 3 : MAX_LUMPS;
  lumps.fill(0, 0, 3);
  lumps[3] = reach * 0.85;
  for (let i = 1; i < count; i++) {
    const up = random() * 2 - 1;
    const flat = Math.sqrt(1 - up * up);
    const angle = random() * Math.PI * 2;
    lumps[i * 4] = Math.cos(angle) * flat * reach * 0.62;
    lumps[i * 4 + 1] = up * reach * 0.62;
    lumps[i * 4 + 2] = Math.sin(angle) * flat * reach * 0.62;
    lumps[i * 4 + 3] = reach * (0.4 + random() * 0.2);
  }
  return count;
}

// Distance to the edge of the hole, negative inside.
function distanceToHole(count, x, y, z) {
  let nearest = Number.POSITIVE_INFINITY;
  for (let i = 0; i < count * 4; i += 4) {
    const dx = x - lumps[i];
    const dy = y - lumps[i + 1];
    const dz = z - lumps[i + 2];
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz) - lumps[i + 3];
    if (distance < nearest) nearest = distance;
  }
  return nearest;
}

// How much further than in rock a hole goes in the ice around a voxel: 0 where
// there is no ice.
function feelIce(world, x, y, z, reach) {
  const span = Math.ceil(reach);
  let cracked = 0;
  let ice = 0;
  for (let dz = -span; dz <= span; dz++) {
    for (let dx = -span; dx <= span; dx++) {
      for (let dy = -span; dy <= span; dy++) {
        const material = getVoxel(world, x + dx, y + dy, z + dz);
        ice += BRITTLE[material];
        if (material === MAT.CRACKED_ICE) cracked++;
      }
    }
  }
  if (ice === 0) return 0;
  if (cracked < 4) return 1;
  return Math.max(1, Math.min(SHATTER, MAX_SHATTER_REACH / reach));
}

function isExposed(world, x, y, z) {
  return (
    !isSolidAt(world, x, y + 1, z) ||
    !isSolidAt(world, x + 1, y, z) ||
    !isSolidAt(world, x - 1, y, z) ||
    !isSolidAt(world, x, y, z + 1) ||
    !isSolidAt(world, x, y, z - 1) ||
    !isSolidAt(world, x, y - 1, z)
  );
}

const cracks = new Float32Array(CRACKS * 5);

// Draws a star of white cracks on the ice around a hole.
function crackIce(world, x, y, z, reach) {
  const random = createRandom(hash3(z, x, y) * 0xffffffff);
  const outer = Math.min(MAX_CRACK_REACH, Math.ceil(reach * CRACK_REACH));
  let longest = 0;
  for (let i = 0; i < cracks.length; i += 5) {
    const up = random() * 2 - 1;
    const flat = Math.sqrt(1 - up * up);
    const angle = random() * Math.PI * 2;
    cracks[i] = Math.cos(angle) * flat;
    cracks[i + 1] = up;
    cracks[i + 2] = Math.sin(angle) * flat;
    cracks[i + 3] = outer * (0.55 + 0.45 * random());
    cracks[i + 4] = random() * 6;
    longest = Math.max(longest, cracks[i + 3]);
  }
  for (let dz = -outer; dz <= outer; dz++) {
    for (let dx = -outer; dx <= outer; dx++) {
      for (let dy = -outer; dy <= outer; dy++) {
        const material = getVoxel(world, x + dx, y + dy, z + dz);
        if (BRITTLE[material] === 0 || material === MAT.CRACKED_ICE) continue;
        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (distance > longest) continue;
        for (let i = 0; i < cracks.length; i += 5) {
          if (distance > cracks[i + 3]) continue;
          const off = dx * cracks[i] + dy * cracks[i + 1] + dz * cracks[i + 2];
          // The bend is never more than 1.
          if (Math.abs(off) > 1 + CRACK_WIDTH) continue;
          const bend = Math.sin(distance * 0.7 + cracks[i + 4]);
          if (Math.abs(off - bend) > CRACK_WIDTH) continue;
          if (!isExposed(world, x + dx, y + dy, z + dz)) break;
          setVoxelLater(
            world,
            x + dx,
            y + dy,
            z + dz,
            material,
            MAT.CRACKED_ICE
          );
          break;
        }
      }
    }
  }
}

// Blows a hole of about `reach` voxels around a voxel. Its shape and its rubble
// follow from the place alone, so the same blast digs the same hole on every
// computer.
//
// normal   the side of the surface that was hit, or null
// heat     0..1, the share of the lining that is left glowing or on fire
// rubble   how the hole throws rocks: `count` is about how many. Their speed
//          is made of `jet` along the normal, `burst` away from the middle of
//          the hole and `spray` in any direction. `big` 0..1 is the share of
//          big ones.
export function blastTerrain(world, x, y, z, reach, options) {
  const { normal = null, heat = 0, rubble } = options;
  Object.assign(blast, { x: x, y: y, z: z, normal: normal, rubble: rubble });
  const random = createRandom(hash3(x, y, z) * 0xffffffff);
  const count = shapeHole(reach, random);
  const ice = feelIce(world, x, y, z, reach);
  const outer = Math.ceil(
    reach * BULGE * Math.max(1, ice) + (heat > 0 ? LINING : 0)
  );
  // Beyond this there is neither hole nor lining, in units of `grow`.
  const farthest = (reach * BULGE + LINING) ** 2;
  // A ball that is half in the open.
  const volume = 2 * reach * reach * reach;
  const rubbleShare = Math.min(1, rubble.count / volume);
  let destroyed = 0;
  for (let dz = -outer; dz <= outer; dz++) {
    for (let dx = -outer; dx <= outer; dx++) {
      for (let dy = -outer; dy <= outer; dy++) {
        const material = getVoxel(world, x + dx, y + dy, z + dz);
        if (material === 0) continue;
        const grow = BRITTLE[material] === 1 ? ice || 1 : 1;
        if (dx * dx + dy * dy + dz * dz > farthest * grow * grow) continue;
        const distance = distanceToHole(count, dx / grow, dy / grow, dz / grow);
        if (distance <= 0) {
          if (destroyVoxel(world, x + dx, y + dy, z + dz) === 0) continue;
          destroyed++;
          if (random() < rubbleShare) {
            const piece = BRITTLE[material] === 1 ? MAT.CRACKED_ICE : material;
            world.onRubble(x + dx, y + dy, z + dz, piece, blast);
          }
        } else if (
          distance < LINING &&
          OPAQUE[material] === 1 &&
          hash3((x + dx) >> 1, (y + dy) >> 1, (z + dz) >> 1) < heat
        ) {
          world.onScorch(x + dx, y + dy, z + dz);
        }
      }
    }
  }
  if (ice > 0) {
    crackIce(world, x, y, z, reach);
    world.onIceCrack(x, y, z, destroyed);
  }
  if (destroyed > 0) world.onCrater(x, y, z, reach, destroyed);
}
