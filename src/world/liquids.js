import { smoothstep } from '../math.js';

// The liquid whose surface covers a place, or null. Liquids are planes,
// optionally limited to an area, so a level can mix water and lava. A liquid
// with caves below it has a `bed`: what lies deeper than that is dry.
export function liquidAt(level, x, z, y = Number.POSITIVE_INFINITY) {
  const liquids = level.liquids;
  for (let i = 0; i < liquids.length; i++) {
    const { area, bed = 0 } = liquids[i];
    if (y < bed) continue;
    if (!area || (x >= area.x0 && x < area.x1 && z >= area.z0 && z < area.z1)) {
      return liquids[i];
    }
  }
  return null;
}

// How sharply the funnel of a whirlpool narrows on its way down.
export const FUNNEL_BEND = 1.6;

// The waves of an open sea: how fast their phase grows along x, along z and with
// time, and their share of the height.
export const WAVES = [
  [0.038, 0.017, 1.05, 0.5],
  [0.069, -0.012, 1.4, 0.3],
  [0.048, 0.085, 1.75, 0.2],
];

let waveTime = null;

// Tells the waves what time it is, in seconds. Without a time, as in the workers
// that make the level, the sea is calm.
export function moveWaves(seconds) {
  waveTime = seconds;
}

// How far waves lift the surface of a water with a `swell`, which is how high
// they rise above the calm sea. They die down towards a whirlpool.
// waveAt in render/shared-uniforms.js is the same for shaders.
function waveAt({ swell, whirlpool }, x, z) {
  if (!swell || waveTime === null) return 0;
  let height = 0;
  for (let i = 0; i < WAVES.length; i++) {
    const [alongX, alongZ, speed, share] = WAVES[i];
    const rise =
      0.5 + 0.5 * Math.sin(x * alongX + z * alongZ - waveTime * speed);
    height += share * (rise * rise * 2 - 0.75);
  }
  if (whirlpool) {
    const { radius } = whirlpool;
    const away = Math.hypot(x - whirlpool.x, z - whirlpool.z);
    height *= smoothstep(radius * 0.75, radius * 1.3, away);
  }
  return height * swell;
}

// How high the surface of a liquid is at a place, with its waves. A water with a
// `whirlpool` { x, z, radius, throat, depth } opens into a funnel around its
// middle: `radius` is where the surface starts to sink, `throat` how wide the
// funnel still is at its `depth`. Below that it goes on down into the ground.
// waterDrop in render/shared-uniforms.js is the same for shaders.
export function surfaceAt(liquid, x, z) {
  return funnelAt(liquid, x, z) + waveAt(liquid, x, z);
}

function funnelAt({ y, whirlpool }, x, z) {
  if (!whirlpool) return y;
  const { radius, throat, depth } = whirlpool;
  const away = Math.max(6, Math.hypot(x - whirlpool.x, z - whirlpool.z));
  if (away >= radius) return y;
  return (
    y -
    depth *
      Math.pow(throat / away, FUNNEL_BEND) *
      smoothstep(radius, radius * 0.5, away)
  );
}

export function isUnderLiquid(level, x, y, z) {
  const liquid = liquidAt(level, x, z, y);
  return liquid !== null && y < surfaceAt(liquid, x, z);
}

export function isUnderWater(level, { x, y, z }) {
  const liquid = liquidAt(level, x, z, y);
  return liquid?.type === 'water' && y < surfaceAt(liquid, x, z);
}

// The rectangle a liquid covers; without an area it fills the whole level.
export function liquidArea(level, liquid) {
  return liquid.area || { x0: 0, z0: 0, x1: level.size.x, z1: level.size.z };
}

// Water swallows red light first and blue light last.
const WATER_LOSS = [2.2, 1, 0.75];

// How fast sunlight dies away in a liquid that takes `gloom` of it per voxel,
// by color.
export function lossIn({ gloom = 0 }) {
  return WATER_LOSS.map(function (loss) {
    return loss * gloom;
  });
}

// The sea of a level that ships dive into, if there is one: a water with
// `isDeep`, which fills the whole level up to its surface.
export function deepWaterOf(level) {
  return level.liquids.find(function ({ isDeep }) {
    return isDeep;
  });
}
