// Seeded gradient noise and blending for the level generators.
// Everything here is a pure function of (seed, position), which is what lets
// every worker generate its own tile without talking to the others. The seeds are
// texts in the level files: another one bends the rock and scatters the plants of
// a level in another way.

import { lerp } from '../math.js';

function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

function createRandom(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Polynomial smooth minimum: blends two distance fields over `k` units.
function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function smax(a, b, k) {
  return -smin(-a, -b, k);
}

// Uniform hash of an integer in [0, 1).
function hash1(x) {
  return (Math.imul(x, 2654435761) >>> 0) / 4294967296;
}

// Uniform hash of an integer lattice point in [0, 1).
function hash3(x, y, z) {
  let h =
    Math.imul(x, 374761393) ^
    Math.imul(y, 668265263) ^
    Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function createNoise(seedText) {
  const random = createRandom(hashSeed(seedText));
  const perm = new Uint8Array(512);
  for (let i = 0; i < 256; i++) perm[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const swap = perm[i];
    perm[i] = perm[j];
    perm[j] = swap;
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];

  function grad3(hash, x, y, z) {
    const h = hash & 15;
    const u = h < 8 ? x : y;
    const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
    return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
  }

  function noise3(x, y, z) {
    const fx = Math.floor(x);
    const fy = Math.floor(y);
    const fz = Math.floor(z);
    const X = fx & 255;
    const Y = fy & 255;
    const Z = fz & 255;
    x -= fx;
    y -= fy;
    z -= fz;
    const u = x * x * x * (x * (x * 6 - 15) + 10);
    const v = y * y * y * (y * (y * 6 - 15) + 10);
    const w = z * z * z * (z * (z * 6 - 15) + 10);
    const A = perm[X] + Y;
    const AA = perm[A] + Z;
    const AB = perm[A + 1] + Z;
    const B = perm[X + 1] + Y;
    const BA = perm[B] + Z;
    const BB = perm[B + 1] + Z;
    const x1 = lerp(grad3(perm[AA], x, y, z), grad3(perm[BA], x - 1, y, z), u);
    const x2 = lerp(
      grad3(perm[AB], x, y - 1, z),
      grad3(perm[BB], x - 1, y - 1, z),
      u
    );
    const x3 = lerp(
      grad3(perm[AA + 1], x, y, z - 1),
      grad3(perm[BA + 1], x - 1, y, z - 1),
      u
    );
    const x4 = lerp(
      grad3(perm[AB + 1], x, y - 1, z - 1),
      grad3(perm[BB + 1], x - 1, y - 1, z - 1),
      u
    );
    return lerp(lerp(x1, x2, v), lerp(x3, x4, v), w);
  }

  function noise2(x, y) {
    return noise3(x, y, 17.37);
  }

  function fbm2(x, y, octaves) {
    let sum = 0;
    let amplitude = 0.5;
    for (let i = 0; i < octaves; i++) {
      sum += noise3(x, y, 3.7 + i * 11.3) * amplitude;
      x *= 2.03;
      y *= 2.03;
      amplitude *= 0.5;
    }
    return sum;
  }

  function fbm3(x, y, z, octaves) {
    let sum = 0;
    let amplitude = 0.5;
    for (let i = 0; i < octaves; i++) {
      sum += noise3(x, y, z) * amplitude;
      x = x * 2.03 + 19.1;
      y = y * 2.03 + 7.7;
      z = z * 2.03 + 31.4;
      amplitude *= 0.5;
    }
    return sum;
  }

  // Ridged noise in [0, 1]: 1 on the crest lines. Reads as erosion ridges.
  function ridge2(x, y, octaves) {
    let sum = 0;
    let amplitude = 0.5;
    let total = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(noise3(x, y, 41.2 + i * 5.1)) * 1.6;
      sum += n * n * amplitude;
      total += amplitude;
      x *= 2.07;
      y *= 2.07;
      amplitude *= 0.5;
    }
    return sum / total;
  }

  return { noise2, noise3, fbm2, fbm3, ridge2 };
}

export { hashSeed, createRandom, createNoise, smin, smax, hash1, hash3 };
