import { CLEAR, MAT, OPAQUE, SOLID, VISIBLE, TUFT } from './materials.js';
import { hash3 } from './noise.js';

// Greedy voxel mesher. Every quad is packed into two uint32 words that the
// terrain vertex shader unpacks, so a quad costs 8 bytes on the GPU:
//
//   word0  x:6 | y:9 | z:6 | face:3
//   word1  (w-1):6 | (h-1):7 | material:8 | ao:4x2
//
// Tufts and plants take one word:
//
//   x:5 | y:6 | z:5 | kind:4 | section:3
//
// where joinSections fills in the last.
//
// Input volumes are y-major: index = y + strideX * x + strideZ * z.

const ALL_SIDES = 0b110011;

const PLANT = {
  FERN: 1,
  LANTERN: 2,
  STRAND: 3,
  CREEPER: 4,
  KELP: 5,
  SUNFLOWER: 6,
  MEADOW: 7,
  BAMBOO: 8,
};
// The plants that stand where a voxel of this material is, on solid ground.
const ROOTED = new Uint8Array(256);
for (const name of ['KELP', 'SUNFLOWER', 'MEADOW', 'BAMBOO']) {
  ROOTED[MAT[name]] = PLANT[name];
}

function createWordList() {
  const list = { words: new Uint32Array(1 << 14), length: 0 };
  list.push = function (word) {
    if (list.length === list.words.length) {
      const bigger = new Uint32Array(list.words.length * 2);
      bigger.set(list.words);
      list.words = bigger;
    }
    list.words[list.length++] = word;
  };
  list.take = function () {
    const taken = list.words.slice(0, list.length);
    list.length = 0;
    return taken;
  };
  return list;
}
const opaqueQuads = createWordList();
const clearQuads = createWordList();
const tufts = createWordList();
const plants = createWordList();

// Occlusion of one face corner, 0 (dark) to 3 (open).
function cornerAo(side1, side2, corner) {
  return side1 && side2 ? 0 : 3 - side1 - side2 - corner;
}

// Bit columns for the region plus one cell of padding on every side: bit y + 1
// is set when the voxel is opaque / visible. Whole columns of faces then fall
// out of a few word operations, and only real faces touch the voxel data.
let opaqueBits = new Uint32Array(1 << 14);
let visibleBits = new Uint32Array(1 << 14);
// Face masks of one direction, indexed [slice][v][u]. The greedy pass zeroes
// every cell it consumes, so the array is always clean between uses.
let mask = new Int32Array(1 << 16);
const sliceUsed = new Uint8Array(512);

function buildBits(vox, base, strideX, strideZ, nx, ny, nz, words) {
  const needed = (nx + 2) * (nz + 2) * words;
  if (opaqueBits.length < needed) {
    opaqueBits = new Uint32Array(needed);
    visibleBits = new Uint32Array(needed);
  }
  let out = 0;
  for (let z = -1; z <= nz; z++) {
    for (let x = -1; x <= nx; x++) {
      let index = base + x * strideX + z * strideZ - 1;
      let left = ny + 2;
      for (let w = 0; w < words; w++, out++) {
        const count = left < 32 ? left : 32;
        let opaque = 0;
        let visible = 0;
        for (let b = 0; b < count; b++, index++) {
          const material = vox[index];
          if (material !== 0) {
            opaque |= OPAQUE[material] << b;
            visible |= VISIBLE[material] << b;
          }
        }
        opaqueBits[out] = opaque;
        visibleBits[out] = visible;
        left -= 32;
      }
    }
  }
}

// base     index of cell (0,0,0) of the meshed region inside `vox`
// nx,ny,nz region size in cells (nx, nz <= 64)
// options.skirts   bitmask of faces (1 << face) whose border slice also emits
//          hidden faces, so a neighbor drawn at another LOD never leaves a crack
// options.grows    also plants tufts, and the level's `flora`. Needs the world
//          position x, y, z of the region
function meshRegion(vox, base, strideX, strideZ, nx, ny, nz, options) {
  const bounds = { minY: ny, maxY: 0 };
  const words = Math.ceil((ny + 2) / 32);
  const skirts = options.skirts || 0;
  buildBits(vox, base, strideX, strideZ, nx, ny, nz, words);
  if (mask.length < nx * ny * nz) mask = new Int32Array(nx * ny * nz);

  const columnStep = [words, 0, (nx + 2) * words];
  const stride = [strideX, 1, strideZ];

  for (let face = 0; face < 6; face++) {
    const axis = face >> 1;
    const sign = (face & 1) === 0 ? 1 : -1;
    const toward = stride[axis] * sign;
    const uStride = axis === 0 ? strideZ : strideX;
    const vStride = axis === 1 ? strideZ : 1;
    const uSize = axis === 0 ? nz : nx;
    const vSize = axis === 1 ? nz : ny;
    const nSize = axis === 0 ? nx : axis === 1 ? ny : nz;
    const border = sign > 0 ? nSize - 1 : 0;
    const frontStep = columnStep[axis] * sign;
    const hasSkirt = (skirts & (1 << face)) !== 0;
    sliceUsed.fill(0, 0, nSize);

    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        const column = ((z + 1) * (nx + 2) + x + 1) * words;
        const slice = axis === 0 ? x : z;
        const skirtHere = hasSkirt && slice === border;
        for (let w = 0; w < words; w++) {
          const at = column + w;
          const visible = visibleBits[at];
          if (visible === 0) continue;
          const opaque = opaqueBits[at];
          const above =
            (opaque >>> 1) | (w + 1 < words ? opaqueBits[at + 1] << 31 : 0);
          const below = (opaque << 1) | (w > 0 ? opaqueBits[at - 1] >>> 31 : 0);
          let front;
          if (axis === 1) front = sign > 0 ? above : below;
          else front = opaqueBits[at + frontStep];
          let bits = visible & ~front;
          let skirtBits = 0;
          if (skirtHere) {
            skirtBits = visible & front;
            bits |= skirtBits;
          }
          while (bits !== 0) {
            const lowest = bits & -bits;
            bits ^= lowest;
            const y = w * 32 + (31 - Math.clz32(lowest)) - 1;
            if (y < 0 || y >= ny) continue;
            const index = base + x * strideX + y + z * strideZ;
            const material = vox[index];
            const q = index + toward;
            let key;
            if ((skirtBits & lowest) !== 0) {
              // Only cells that a coarser neighbor could leave exposed: next
              // to air, or with air one or two cells across the border.
              const isBuried =
                OPAQUE[vox[index - 1]] === 1 &&
                OPAQUE[vox[index + 1]] === 1 &&
                OPAQUE[vox[q - uStride]] === 1 &&
                OPAQUE[vox[q + uStride]] === 1 &&
                OPAQUE[vox[q + toward]] === 1 &&
                OPAQUE[vox[q + toward * 2]] === 1;
              if (isBuried) continue;
              key = material | (255 << 8);
            } else {
              if (vox[q] === material) continue;
              const u0 = OPAQUE[vox[q - uStride]];
              const u1 = OPAQUE[vox[q + uStride]];
              const v0 = OPAQUE[vox[q - vStride]];
              const v1 = OPAQUE[vox[q + vStride]];
              key =
                material |
                (cornerAo(u0, v0, OPAQUE[vox[q - uStride - vStride]]) << 8) |
                (cornerAo(u1, v0, OPAQUE[vox[q + uStride - vStride]]) << 10) |
                (cornerAo(u0, v1, OPAQUE[vox[q - uStride + vStride]]) << 12) |
                (cornerAo(u1, v1, OPAQUE[vox[q + uStride + vStride]]) << 14);
            }
            const n = axis === 1 ? y : slice;
            const u = axis === 0 ? z : x;
            const v = axis === 1 ? z : y;
            mask[(n * vSize + v) * uSize + u] = key;
            sliceUsed[n] = 1;
          }
        }
      }
    }

    for (let n = 0; n < nSize; n++) {
      if (sliceUsed[n] === 1) mergeSlice(face, axis, n, uSize, vSize, bounds);
    }
  }

  if (options.grows === true) {
    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        const column = base + x * strideX + z * strideZ;
        for (let y = 0; y < ny; y++) grow(vox, column + y, x, y, z, options);
      }
    }
  }

  return {
    quads: opaqueQuads.take(),
    clear: clearQuads.take(),
    tufts: tufts.take(),
    plants: plants.take(),
    minY: bounds.minY,
    maxY: bounds.maxY,
  };
}

// What grows on one voxel. `flora` holds the share of the ground (or of a mossy
// roof) that ferns, lanterns and strands take where they gather.
function grow(vox, index, x, y, z, options) {
  if (vox[index] === MAT.CREEPER && SOLID[vox[index + 1]] === 1) {
    plants.push(x | (y << 5) | (z << 11) | (PLANT.CREEPER << 16));
    return;
  }
  const rooted = ROOTED[vox[index]];
  if (rooted !== 0 && SOLID[vox[index - 1]] === 1) {
    plants.push(x | (y << 5) | (z << 11) | (rooted << 16));
    return;
  }
  const kind = TUFT[vox[index]];
  if (kind === 0) return;
  const { flora } = options;
  const wx = options.x + x;
  const wy = options.y + y;
  const wz = options.z + z;
  const cell = x | (y << 5) | (z << 11);
  if (flora && vox[index - 1] === 0) {
    const patch = hash3(wx >> 4, 5, wz >> 4);
    if (patch < 0.6 && hash3(wx, wy + 71, wz) < flora.strands) {
      plants.push(cell | (PLANT.STRAND << 16));
    }
  }
  if (vox[index + 1] !== 0) return;
  if (hash3(wx, wy, wz) <= (kind === 2 ? 0.3 : 0.62)) {
    tufts.push(cell | (kind << 16));
  }
  if (!flora) return;
  const patch = hash3(wx >> 4, 9, wz >> 4);
  const roll = hash3(wx, wy + 37, wz);
  if (patch < 0.55 && roll < flora.ferns) {
    plants.push(cell | (PLANT.FERN << 16));
  } else if (patch > 0.4 && roll > 1 - flora.lanterns) {
    plants.push(cell | (PLANT.LANTERN << 16));
  }
}

// Greedily covers one slice of the face mask with rectangles.
function mergeSlice(face, axis, n, uSize, vSize, bounds) {
  const origin = n * vSize * uSize;
  for (let v = 0; v < vSize; v++) {
    for (let u = 0; u < uSize;) {
      const m = origin + v * uSize + u;
      const key = mask[m];
      if (key === 0) {
        u++;
        continue;
      }
      // Occlusion may only be stretched along an axis it does not vary on.
      const ao = key >> 8;
      const flatU = (ao & 3) === ((ao >> 2) & 3) && ((ao >> 4) & 3) === ao >> 6;
      const flatV = (ao & 15) === ao >> 4;
      let w = 1;
      if (flatU) {
        while (u + w < uSize && mask[m + w] === key) w++;
      }
      let h = 1;
      if (flatV) {
        outer: while (v + h < vSize && h < 128) {
          const row = m + h * uSize;
          for (let k = 0; k < w; k++) {
            if (mask[row + k] !== key) break outer;
          }
          h++;
        }
      }
      for (let b = 0; b < h; b++) {
        const row = m + b * uSize;
        for (let k = 0; k < w; k++) mask[row + k] = 0;
      }
      const x = axis === 0 ? n : u;
      const y = axis === 1 ? n : v;
      const z = axis === 0 ? u : axis === 1 ? v : n;
      if (y < bounds.minY) bounds.minY = y;
      const top = axis === 1 ? y + 1 : y + h;
      if (top > bounds.maxY) bounds.maxY = top;
      const list = CLEAR[key & 255] ? clearQuads : opaqueQuads;
      list.push(x | (y << 6) | (z << 15) | (face << 21));
      list.push((w - 1) | ((h - 1) << 6) | ((key & 255) << 13) | (ao << 21));
      u += w;
    }
  }
}

// Halves a volume in every axis. A coarse cell is solid when at least three of
// its eight children are, and takes the material of its highest solid child so
// grass stays green from afar.
function downsample(vox, w, h) {
  const w2 = w >> 1;
  const h2 = h >> 1;
  const out = new Uint8Array(w2 * w2 * h2);
  const sx = h;
  const sz = h * w;
  let o = 0;
  for (let z = 0; z < w2; z++) {
    for (let x = 0; x < w2; x++) {
      let i = z * 2 * sz + x * 2 * sx;
      for (let y = 0; y < h2; y++, i += 2, o++) {
        const a = vox[i + 1];
        const b = vox[i + 1 + sx];
        const c = vox[i + 1 + sz];
        const d = vox[i + 1 + sx + sz];
        const e = vox[i];
        const f = vox[i + sx];
        const g = vox[i + sz];
        const k = vox[i + sx + sz];
        const count =
          (a !== 0) +
          (b !== 0) +
          (c !== 0) +
          (d !== 0) +
          (e !== 0) +
          (f !== 0) +
          (g !== 0) +
          (k !== 0);
        if (count >= 3) out[o] = a || b || c || d || e || f || g || k;
      }
    }
  }
  return out;
}

// LOD changes only ever happen on 64-voxel lines, so a 32-wide section needs
// skirts on the two sides that touch one.
function sectionSkirts(sectionX, sectionZ) {
  return (sectionX & 1 ? 1 : 2) | (sectionZ & 1 ? 16 : 32);
}

export { ALL_SIDES, meshRegion, downsample, sectionSkirts };
