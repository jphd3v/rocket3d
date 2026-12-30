import * as THREE from 'three';
import { createRandom, hashSeed } from '../world/noise.js';

const PIXELS = 256;
// After so many voxels the clouds repeat.
export const CLOUD_SPAN = 1100;
const CLOUDS = 9;
const PUFFS = 9;
// Voxels from the edge of a cloud to full shade.
const SOFTNESS = 14;

// Raises the map to how far a pixel lies inside of a round puff.
function addPuff(map, x, z, radius) {
  const step = CLOUD_SPAN / PIXELS;
  const reach = Math.ceil((radius + SOFTNESS) / step);
  const column = Math.round(x / step);
  const row = Math.round(z / step);
  for (let i = -reach; i <= reach; i++) {
    for (let k = -reach; k <= reach; k++) {
      const away = Math.hypot((column + i) * step - x, (row + k) * step - z);
      const inside = (radius - away) / SOFTNESS;
      // The map goes on at its other side.
      const at =
        ((row + k + PIXELS) % PIXELS) * PIXELS +
        ((column + i + PIXELS) % PIXELS);
      map[at] = Math.max(map[at], 127.5 + 127.5 * Math.min(1, inside));
    }
  }
}

// The clouds over a level from above: heaps of round puffs like those that are
// painted in the sky. 0.5 is the edge of a cloud.
export function createCloudMap(level) {
  const random = createRandom(hashSeed(level.id + ' clouds'));
  const map = new Uint8ClampedArray(PIXELS * PIXELS);
  for (let i = 0; i < CLOUDS; i++) {
    // Each in a field of its own, so that they never cover everything at once.
    const x = ((i % 3) + 0.2 + 0.6 * random()) * (CLOUD_SPAN / 3);
    const z = (Math.floor(i / 3) + 0.2 + 0.6 * random()) * (CLOUD_SPAN / 3);
    const size = 45 + 45 * random();
    for (let k = 0; k < PUFFS; k++) {
      const along = random() * 2 - 1;
      const puffX = x + along * size * 1.5;
      const puffZ = z + (random() - 0.5) * size;
      addPuff(map, puffX, puffZ, size * (0.7 - 0.35 * Math.abs(along)));
    }
  }
  const texture = new THREE.DataTexture(map, PIXELS, PIXELS, THREE.RedFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
