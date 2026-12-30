import { Vector3 } from 'three';
import { lerp, smoothstep } from '../math.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { CLEAR } from '../world/materials.js';
import { getVoxel } from '../world/voxel-world.js';

const STEPS_BETWEEN_LOOKS = 6;
const REACH = 260;
// Rock and crystals farther away are not worth a small sound.
const SPOT_REACH = 130;
// Walls beyond this don't make a hall sound any larger.
const HALL = 200;
// The mean distance of the walls in a narrow tunnel and in a great hall.
const NARROW = 40;
const WIDE = 125;
// The share that one look has in what the place sounds like.
const LOOK_SHARE = 0.07;

// Feels its way around the ship, one ray at a time, and finds out what the
// place sounds like.
//
// spots   `rock` and `crystal`: places that small sounds can come from, null
//         while there is none close by
// space   `size` 0 in a tunnel .. 1 in a hall, `closed` 0 under the open sky
//         .. 1 in a cave
export function createHearing(world) {
  const spots = { rock: null, crystal: null };
  const places = { rock: new Vector3(), crystal: new Vector3() };
  const space = { size: 0.5, closed: 0.5 };
  const end = new Vector3();
  let steps = 0;
  let wallDistance = (NARROW + WIDE) / 2;

  // Once per physics step.
  function update(position) {
    steps++;
    if (steps < STEPS_BETWEEN_LOOKS) return;
    steps = 0;
    for (const kind in spots) {
      if (places[kind].distanceTo(position) > SPOT_REACH) spots[kind] = null;
    }
    end.randomDirection().multiplyScalar(REACH).add(position);
    const hit = raycastVoxelSegment(world, position, end);
    const distance = hit ? Math.min(hit.distance, HALL) : HALL;
    wallDistance = lerp(wallDistance, distance, LOOK_SHARE);
    space.size = smoothstep(NARROW, WIDE, wallDistance);
    space.closed = lerp(space.closed, hit ? 1 : 0, LOOK_SHARE);
    if (!hit || hit.distance > SPOT_REACH) return;
    const { voxelX, voxelY, voxelZ } = hit;
    const isCrystal = CLEAR[getVoxel(world, voxelX, voxelY, voxelZ)] === 1;
    const kind = isCrystal ? 'crystal' : 'rock';
    spots[kind] = places[kind].set(voxelX, voxelY, voxelZ);
  }

  // Whether there is rock between two places.
  function isBlocked(from, to) {
    const hit = raycastVoxelSegment(world, from, to);
    // The sound of a hit starts inside the wall that was hit.
    return hit !== null && hit.distance < from.distanceTo(to) - 6;
  }

  return { spots: spots, space: space, update: update, isBlocked: isBlocked };
}
