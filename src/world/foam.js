import { MAT } from './materials.js';
import { hash3 } from './noise.js';
import { getVoxel, setVoxel } from './voxel-world.js';

const LUMPS = 0.32;
// Ships need this much room around a pad and a portal.
const PAD_MARGIN = 5;
const PAD_HEIGHT = 34;
const PORTAL_MARGIN = 14;

function isKeptFree({ pads, portals = [] }, x, y, z) {
  for (const pad of pads) {
    if (y < pad.y || y > pad.y + PAD_HEIGHT) continue;
    if (Math.hypot(x - pad.x, z - pad.z) < pad.radius + PAD_MARGIN) return true;
  }
  for (const { ends, radius } of portals) {
    for (const { position } of ends) {
      const [px, py, pz] = position;
      const distance = Math.hypot(x - px, y - py, z - pz);
      if (distance < radius + PORTAL_MARGIN) return true;
    }
  }
  return false;
}

// Fills the air within about `reach` of a voxel with foam. The shape of the lump
// follows from the place alone, so that it is the same on every computer.
export function fillWithFoam(world, x, y, z, reach) {
  const span = Math.ceil(reach * (1 + LUMPS));
  for (let dz = -span; dz <= span; dz++) {
    for (let dx = -span; dx <= span; dx++) {
      for (let dy = -span; dy <= span; dy++) {
        const px = x + dx;
        const py = y + dy;
        const pz = z + dz;
        const lump = 1 + LUMPS * (hash3(px >> 1, py >> 1, pz >> 1) * 2 - 1);
        if (Math.hypot(dx, dy, dz) > reach * lump) continue;
        if (getVoxel(world, px, py, pz) !== 0) continue;
        if (isKeptFree(world.level, px, py, pz)) continue;
        setVoxel(world, px, py, pz, MAT.FOAM);
      }
    }
  }
}
