import { DESTRUCTIBLE, SOLID } from '../world/materials.js';
import { getVoxel } from '../world/voxel-world.js';

// Rock is searched inside a box. What reaches the edge of the box, or is bigger
// than MAX_VOXELS, holds.
export const BOX = 96;
const BOX_H = 128;
const MAX_VOXELS = 48000;

const UNSEEN = 0;
const HELD = 1;
const LOOSE = 2;

// Follows rock from voxel to voxel, to find out whether anything holds it.
export function createFlood(world) {
  const seen = new Uint8Array(BOX * BOX * BOX_H);
  const found = new Int32Array(MAX_VOXELS);
  const stack = new Int32Array(MAX_VOXELS);
  let stackCount = 0;
  // The corner of the box.
  let boxX = 0;
  let boxY = 0;
  let boxZ = 0;
  // `count` is how many voxels of the part are known.
  const flood = { count: 0 };

  function visit(at) {
    seen[at] = LOOSE;
    found[flood.count++] = at;
    stack[stackCount++] = at;
  }

  function touch(at, x, y, z) {
    if (seen[at] === LOOSE) return true;
    if (seen[at] === HELD) return false;
    const material = getVoxel(world, boxX + x, boxY + y, boxZ + z);
    if (SOLID[material] === 0) return true;
    if (DESTRUCTIBLE[material] === 0 || flood.count === MAX_VOXELS) {
      return false;
    }
    visit(at);
    return true;
  }

  // Puts the box around a place.
  flood.open = function ({ x, y, z }) {
    boxX = x - BOX / 2;
    boxY = y - BOX_H / 2;
    boxZ = z - BOX / 2;
    seen.fill(UNSEEN);
    flood.close();
  };

  // Forgets the part, but not that its voxels were seen.
  flood.close = function () {
    for (let i = 0; i < flood.count; i++) seen[found[i]] = HELD;
    flood.count = 0;
    stackCount = 0;
  };

  // Begins with a voxel, if weapons can break it and it is not known yet.
  flood.start = function ({ x, y, z }) {
    const at = y - boxY + BOX_H * (x - boxX + BOX * (z - boxZ));
    if (seen[at] !== UNSEEN) return;
    const material = getVoxel(world, x, y, z);
    if (DESTRUCTIBLE[material] === 1) visit(at);
  };

  // Whether the part may have voxels that are not known yet.
  flood.isGrowing = function () {
    return stackCount > 0;
  };

  // Goes on by one voxel. Returns false when the part turns out to hold.
  flood.grow = function () {
    const at = stack[--stackCount];
    const y = at % BOX_H;
    const x = Math.floor(at / BOX_H) % BOX;
    const z = Math.floor(at / (BOX_H * BOX));
    if (x === 0 || y === 0 || z === 0) return false;
    if (x === BOX - 1 || y === BOX_H - 1 || z === BOX - 1) return false;
    // Down comes last and is followed first: most things stand on something.
    return (
      touch(at + 1, x, y + 1, z) &&
      touch(at + BOX_H, x + 1, y, z) &&
      touch(at - BOX_H, x - 1, y, z) &&
      touch(at + BOX_H * BOX, x, y, z + 1) &&
      touch(at - BOX_H * BOX, x, y, z - 1) &&
      touch(at - 1, x, y - 1, z)
    );
  };

  // Calls visitVoxel(x, y, z) for each voxel of the part.
  flood.forEach = function (visitVoxel) {
    for (let i = 0; i < flood.count; i++) {
      const y = found[i] % BOX_H;
      const x = Math.floor(found[i] / BOX_H) % BOX;
      const z = Math.floor(found[i] / (BOX_H * BOX));
      visitVoxel(boxX + x, boxY + y, boxZ + z);
    }
  };

  return flood;
}
