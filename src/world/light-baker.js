import { lerp, smoothstep } from '../math.js';
import { LIGHT_CELL } from './dimensions.js';
import { deepWaterOf, liquidAt, lossIn, surfaceAt } from './liquids.js';

// Bakes the light volume: one RGBA texel per LIGHT_CELL^3 voxels.
//
//   rgb  ambient light = sky seen through every opening + sun bounced off
//        lit ground + glow of emissive voxels, diffused around corners
//   a    how much of the sky the cell sees
//
// Stored as sqrt(value / LIGHT_RANGE) so dark caves keep precision.
export const LIGHT_RANGE = 4;

const SKY_DIRECTIONS = [
  [0, 0, 1.4],
  [0.9, 0, 1],
  [-0.9, 0, 1],
  [0, 0.9, 1],
  [0, -0.9, 1],
  [1.3, 1.3, 0.6],
  [-1.3, 1.3, 0.6],
  [1.3, -1.3, 0.6],
  [-1.3, -1.3, 0.6],
];
const DIFFUSE_STEPS = 52;
const DIFFUSE_KEEP = 0.985;

// How much light the clouds of a storm let through over each column, from
// `least` under the thick of them to 1 in the eye.
function lightThroughClouds({ eye, radius }, nx, nz, least) {
  const clear = new Float32Array(nx * nz);
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      const away = Math.hypot(
        (x + 0.5) * LIGHT_CELL - eye[0],
        (z + 0.5) * LIGHT_CELL - eye[1]
      );
      clear[x + z * nx] = lerp(least, 1, smoothstep(radius + 12, radius, away));
    }
  }
  return clear;
}

// What the sea leaves of the daylight at each height of the volume, by color.
function createDaylight(level, ny) {
  const sea = deepWaterOf(level);
  const losses = sea ? lossIn(sea) : [0, 0, 0];
  return Array.from({ length: ny }, function (_, y) {
    const depth = sea ? Math.max(0, sea.y - (y + 0.5) * LIGHT_CELL) : 0;
    return losses.map(function (loss) {
      return Math.exp(-loss * depth);
    });
  });
}

// How many cells of water are missing over each column in a whirlpool.
function createFunnel(level, nx, nz) {
  const sea = deepWaterOf(level);
  const missing = new Uint8Array(nx * nz);
  if (!sea || !sea.whirlpool) return missing;
  for (let i = 0; i < missing.length; i++) {
    const x = ((i % nx) + 0.5) * LIGHT_CELL;
    const z = (Math.floor(i / nx) + 0.5) * LIGHT_CELL;
    const drop = (sea.y - surfaceAt(sea, x, z)) / LIGHT_CELL;
    missing[i] = Math.min(255, Math.round(drop));
  }
  return missing;
}

// Sweeps light down through the volume along one direction. `out` receives the
// light arriving at each cell, scaled and accumulated. `above` is what comes in
// from the top, all of it if left out.
function sweep(open, nx, ny, nz, shiftX, shiftZ, weight, out, above) {
  let previous = above ? above.slice() : new Float32Array(nx * nz).fill(1);
  let current = new Float32Array(nx * nz);
  const fx = Math.floor(shiftX);
  const fz = Math.floor(shiftZ);
  const tx = shiftX - fx;
  const tz = shiftZ - fz;
  const w00 = (1 - tx) * (1 - tz);
  const w10 = tx * (1 - tz);
  const w01 = (1 - tx) * tz;
  const w11 = tx * tz;
  const layer = nx * ny;

  for (let y = ny - 1; y >= 0; y--) {
    for (let z = 0; z < nz; z++) {
      const za = Math.min(nz - 1, Math.max(0, z + fz)) * nx;
      const zb = Math.min(nz - 1, Math.max(0, z + fz + 1)) * nx;
      let cell = y * nx + z * layer;
      for (let x = 0; x < nx; x++, cell++) {
        const xa = Math.min(nx - 1, Math.max(0, x + fx));
        const xb = Math.min(nx - 1, xa + 1);
        const arriving =
          previous[za + xa] * w00 +
          previous[za + xb] * w10 +
          previous[zb + xa] * w01 +
          previous[zb + xb] * w11;
        out[cell] += arriving * weight;
        current[z * nx + x] = arriving * open[cell];
      }
    }
    const swap = previous;
    previous = current;
    current = swap;
  }
}

function bakeLight(input) {
  const { nx, ny, nz, occupancy, material, glowing, palette, light } = input;
  const { storm } = input;
  const count = nx * ny * nz;
  const sy = nx;
  const sz = nx * ny;
  const open = new Float32Array(count);
  for (let i = 0; i < count; i++) open[i] = 1 - occupancy[i] / 255;

  const sky = new Float32Array(count);
  let total = 0;
  for (let i = 0; i < SKY_DIRECTIONS.length; i++) total += SKY_DIRECTIONS[i][2];
  for (let i = 0; i < SKY_DIRECTIONS.length; i++) {
    const d = SKY_DIRECTIONS[i];
    sweep(open, nx, ny, nz, d[0], d[1], d[2] / total, sky);
  }

  const sun = new Float32Array(count);
  const toSun = light.sunDirection;
  sweep(
    open,
    nx,
    ny,
    nz,
    toSun[0] / toSun[1],
    toSun[2] / toSun[1],
    1,
    sun,
    storm && lightThroughClouds(storm, nx, nz, 0)
  );
  const clear = storm && lightThroughClouds(storm, nx, nz, storm.gloom);
  const daylight = createDaylight(input, ny);
  const funnel = createFunnel(input, nx, nz);
  function daylightAt(x, y, z) {
    return daylight[Math.min(ny - 1, y + funnel[x + z * nx])];
  }

  // Gather everything that emits or reflects into a half-resolution grid.
  const hx = nx >> 1;
  const hy = ny >> 1;
  const hz = nz >> 1;
  const half = hx * hy * hz;
  const emit = new Float32Array(half * 3);
  const pass = new Float32Array(half);
  const sunColor = light.sunColor;
  const skyColor = light.skyColor;
  const bounce = light.bounce;
  const glowGain = light.glow;
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const i = x + y * sy + z * sz;
        const target = (x >> 1) + (y >> 1) * hx + (z >> 1) * hx * hy;
        pass[target] += open[i] * 0.125;
        const id = material[i];
        if (id === 0) continue;
        const entry = palette[id];
        if (glowing[i] > 0 && open[i] > 0) {
          const g = (glowing[i] / 255) * entry.glow * glowGain;
          emit[target * 3] += entry.light[0] * g;
          emit[target * 3 + 1] += entry.light[1] * g;
          emit[target * 3 + 2] += entry.light[2] * g;
        }
        const above = y < ny - 1 ? i + sy : i;
        if (open[i] < 0.95 && open[above] > 0.5) {
          const s = sun[above] * bounce;
          const veil = clear ? clear[x + z * nx] : 1;
          const v = sky[above] * veil * bounce * 0.4;
          const left = daylightAt(x, y, z);
          for (let c = 0; c < 3; c++) {
            const day = (sunColor[c] * s + skyColor[c] * v) * left[c];
            emit[target * 3 + c] += entry.a[c] * day * 0.25;
          }
        }
      }
    }
  }

  addLavaGlow(input, open, emit, hx, hy);

  let current = emit.slice();
  let next = new Float32Array(half * 3);
  const dy = hx * 3;
  const dz = hx * hy * 3;
  for (let step = 0; step < DIFFUSE_STEPS; step++) {
    for (let z = 1; z < hz - 1; z++) {
      for (let y = 1; y < hy - 1; y++) {
        let i = (1 + y * hx + z * hx * hy) * 3;
        for (let x = 1; x < hx - 1; x++) {
          const k = (pass[i / 3] * DIFFUSE_KEEP) / 6;
          if (k < 0.004) {
            next[i] = emit[i];
            next[i + 1] = emit[i + 1];
            next[i + 2] = emit[i + 2];
            i += 3;
            continue;
          }
          for (let c = 0; c < 3; c++, i++) {
            next[i] =
              emit[i] +
              k *
                (current[i - 3] +
                  current[i + 3] +
                  current[i - dy] +
                  current[i + dy] +
                  current[i - dz] +
                  current[i + dz]);
          }
        }
      }
    }
    const swap = current;
    current = next;
    next = swap;
  }

  const rgb = new Float32Array(count * 3);
  const floor = light.floor;
  for (let z = 0; z < nz; z++) {
    const pz = Math.max(0, Math.min(hz - 1.001, z * 0.5 - 0.25));
    const z0 = Math.floor(pz);
    const tz = pz - z0;
    for (let y = 0; y < ny; y++) {
      const py = Math.max(0, Math.min(hy - 1.001, y * 0.5 - 0.25));
      const y0 = Math.floor(py);
      const ty = py - y0;
      for (let x = 0; x < nx; x++) {
        const i = x + y * sy + z * sz;
        if (open[i] <= 0.02) continue;
        const veil = clear ? clear[x + z * nx] : 1;
        const left = daylightAt(x, y, z);
        const px = Math.max(0, Math.min(hx - 1.001, x * 0.5 - 0.25));
        const x0 = Math.floor(px);
        const tx = px - x0;
        const o = (x0 + y0 * hx + z0 * hx * hy) * 3;
        for (let c = 0; c < 3; c++) {
          const p = o + c;
          const a = current[p] + (current[p + 3] - current[p]) * tx;
          const b =
            current[p + dy] + (current[p + dy + 3] - current[p + dy]) * tx;
          const d =
            current[p + dz] + (current[p + dz + 3] - current[p + dz]) * tx;
          const e =
            current[p + dy + dz] +
            (current[p + dy + dz + 3] - current[p + dy + dz]) * tx;
          const near = a + (b - a) * ty;
          const far = d + (e - d) * ty;
          rgb[i * 3 + c] =
            near +
            (far - near) * tz +
            skyColor[c] * sky[i] * veil * left[c] +
            floor[c];
        }
      }
    }
  }

  dilate(rgb, sky, open, nx, ny, nz);

  const out = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    // Too much light keeps its hue: channels must not clip one by one.
    const p = i * 3;
    const peak = Math.max(rgb[p], rgb[p + 1], rgb[p + 2], LIGHT_RANGE);
    for (let c = 0; c < 3; c++) {
      out[i * 4 + c] = Math.sqrt(rgb[p + c] / peak) * 255;
    }
    out[i * 4 + 3] = Math.min(255, sky[i] * 255);
  }
  return out;
}

// Lava is a plane, not voxels, so it joins the emitters separately.
function addLavaGlow(input, open, emit, hx, hy) {
  const { nx, ny, nz } = input;
  const gain = input.light.glow;
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      const liquid = liquidAt(input, x * 4, z * 4);
      if (!liquid || liquid.type !== 'lava') continue;
      const y = Math.floor(liquid.y / 4);
      if (open[x + y * nx + z * nx * ny] < 0.5) continue;
      const target = ((x >> 1) + (y >> 1) * hx + (z >> 1) * hx * hy) * 3;
      emit[target] += 0.12 * gain;
      emit[target + 1] += 0.022 * gain;
      emit[target + 2] += 0.003 * gain;
    }
  }
}

// Spreads light into fully solid cells so interpolation at a surface never
// drags in the black inside of the rock.
function dilate(rgb, sky, open, nx, ny, nz) {
  const sy = nx;
  const sz = nx * ny;
  const filled = new Uint8Array(open.length);
  for (let i = 0; i < open.length; i++) filled[i] = open[i] > 0.02 ? 1 : 0;
  const neighbors = [1, -1, sy, -sy, sz, -sz];
  for (let round = 0; round < 2; round++) {
    const mark = round + 2;
    for (let z = 1; z < nz - 1; z++) {
      for (let y = 1; y < ny - 1; y++) {
        let i = 1 + y * sy + z * sz;
        for (let x = 1; x < nx - 1; x++, i++) {
          if (filled[i] !== 0) continue;
          let r = 0;
          let g = 0;
          let b = 0;
          let s = 0;
          let n = 0;
          for (let k = 0; k < 6; k++) {
            const j = i + neighbors[k];
            if (filled[j] === 0 || filled[j] === mark) continue;
            r += rgb[j * 3];
            g += rgb[j * 3 + 1];
            b += rgb[j * 3 + 2];
            s += sky[j];
            n++;
          }
          if (n === 0) continue;
          rgb[i * 3] = r / n;
          rgb[i * 3 + 1] = g / n;
          rgb[i * 3 + 2] = b / n;
          sky[i] = s / n;
          filled[i] = mark;
        }
      }
    }
  }
}

export { bakeLight };
