import { TILE, TILE_PAD, TILE_W, CHUNK, LIGHT_CELL } from './dimensions.js';
import { VISIBLE, SOLID } from './materials.js';

const STEP = 4;

// Fills one padded tile from a level generator:
//   1. sample the density field on a coarse lattice and interpolate it,
//      adding fine noise only near the surface
//   2. carve
//   3. paint materials column by column, knowing depth and steepness
//   4. stamp features (trees, crystals, ruins...)
// The result is y-major: vox[y + H * (x + TILE_W * z)].
function generateTile(gen, tileX, tileZ) {
  const H = gen.height;
  const W = TILE_W;
  const ox = tileX * TILE - TILE_PAD;
  const oz = tileZ * TILE - TILE_PAD;
  const vox = new Uint8Array(W * W * H);
  const tile = { vox: vox, ox: ox, oz: oz, W: W, H: H };

  fillDensity(gen, tile);
  stampAll(gen.carves, tile);
  paint(gen, tile);
  stampAll(gen.stamps, tile);

  return tile;
}

function stampAll(features, tile) {
  if (!features) return;
  const x1 = tile.ox + tile.W;
  const z1 = tile.oz + tile.W;
  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    if (f.minX < x1 && f.maxX >= tile.ox && f.minZ < z1 && f.maxZ >= tile.oz) {
      f.stamp(tile);
    }
  }
}

function fillDensity(gen, tile) {
  const { vox, ox, oz, W, H } = tile;
  const nx = W / STEP + 1;
  const ny = H / STEP + 1;
  const lattice = new Float32Array(nx * nx * ny);
  for (let k = 0; k < nx; k++) {
    for (let i = 0; i < nx; i++) {
      gen.column(ox + i * STEP, oz + k * STEP);
      let o = (k * nx + i) * ny;
      for (let j = 0; j < ny; j++) lattice[o++] = gen.density(j * STEP);
    }
  }

  const amp = gen.detailAmp;
  const inv = 1 / STEP;
  for (let k = 0; k < nx - 1; k++) {
    for (let i = 0; i < nx - 1; i++) {
      const c00 = (k * nx + i) * ny;
      const c10 = c00 + ny;
      const c01 = c00 + nx * ny;
      const c11 = c01 + ny;
      for (let j = 0; j < ny - 1; j++) {
        const a0 = lattice[c00 + j];
        const b0 = lattice[c10 + j];
        const c0 = lattice[c01 + j];
        const d0 = lattice[c11 + j];
        const a1 = lattice[c00 + j + 1];
        const b1 = lattice[c10 + j + 1];
        const c1 = lattice[c01 + j + 1];
        const d1 = lattice[c11 + j + 1];
        const lo = Math.min(a0, b0, c0, d0, a1, b1, c1, d1);
        const hi = Math.max(a0, b0, c0, d0, a1, b1, c1, d1);
        if (hi < -amp) continue;
        const solid = lo > amp;
        const y0 = j * STEP;
        for (let z = 0; z < STEP; z++) {
          const fz = z * inv;
          for (let x = 0; x < STEP; x++) {
            const vx = i * STEP + x;
            const vz = k * STEP + z;
            const start = y0 + H * (vx + W * vz);
            if (solid) {
              vox[start] = 1;
              vox[start + 1] = 1;
              vox[start + 2] = 1;
              vox[start + 3] = 1;
              continue;
            }
            const fx = x * inv;
            const p0 = a0 + (b0 - a0) * fx;
            const q0 = c0 + (d0 - c0) * fx;
            const p1 = a1 + (b1 - a1) * fx;
            const q1 = c1 + (d1 - c1) * fx;
            let d = p0 + (q0 - p0) * fz;
            const dy = (p1 + (q1 - p1) * fz - d) * inv;
            for (let y = 0; y < STEP; y++, d += dy) {
              if (d > amp) vox[start + y] = 1;
              else if (
                d > -amp &&
                d + gen.detail(ox + vx, y0 + y, oz + vz) > 0
              ) {
                vox[start + y] = 1;
              }
            }
          }
        }
      }
    }
  }
}

function paint(gen, tile) {
  const { vox, ox, oz, W, H } = tile;
  const sx = H;
  const sz = H * W;
  const source = vox.slice();
  for (let z = 0; z < W; z++) {
    for (let x = 0; x < W; x++) {
      const base = H * (x + W * z);
      const inner = x >= 2 && z >= 2 && x < W - 2 && z < W - 2;
      gen.paintColumn(ox + x, oz + z);
      let depth = 99;
      let steep = 0;
      for (let y = H - 1; y >= 0; y--) {
        const i = base + y;
        if (source[i] === 0) {
          depth = -1;
          continue;
        }
        depth++;
        if (depth === 0) {
          steep = 0;
          if (inner && y > 2 && y < H - 2) {
            // Count neighbors two voxels out that climb or drop away.
            steep =
              source[i + 2 * sx + 2] +
              source[i - 2 * sx + 2] +
              source[i + 2 * sz + 2] +
              source[i - 2 * sz + 2] +
              (4 -
                source[i + 2 * sx - 2] -
                source[i - 2 * sx - 2] -
                source[i + 2 * sz - 2] -
                source[i - 2 * sz - 2]);
          }
        }
        const roof = y > 0 && source[i - 1] === 0;
        vox[i] = gen.paint(y, depth, steep, roof);
      }
    }
  }
}

// Splits the unpadded tile into 32^3 storage chunks, collapsing uniform ones.
function extractChunks(tile) {
  const { vox, W, H } = tile;
  const n = TILE / CHUNK;
  const layers = H / CHUNK;
  const chunks = [];
  for (let cy = 0; cy < layers; cy++) {
    for (let cz = 0; cz < n; cz++) {
      for (let cx = 0; cx < n; cx++) {
        const data = new Uint8Array(CHUNK * CHUNK * CHUNK);
        let o = 0;
        for (let z = 0; z < CHUNK; z++) {
          for (let x = 0; x < CHUNK; x++, o += CHUNK) {
            const start =
              cy * CHUNK +
              H * (cx * CHUNK + x + TILE_PAD + W * (cz * CHUNK + z + TILE_PAD));
            data.set(vox.subarray(start, start + CHUNK), o);
          }
        }
        chunks.push(isUniform(data) ? data[0] : data);
      }
    }
  }
  return chunks;
}

function isUniform(data) {
  const wide = new Uint32Array(data.buffer);
  const pattern = data[0] * 0x01010101;
  for (let i = 0; i < wide.length; i++) {
    if (wide[i] !== pattern) return false;
  }
  return true;
}

// Coarse occupancy (0-255), dominant visible material and share of glowing
// voxels per light cell.
function extractCoarse(tile, glow) {
  const { vox, W, H } = tile;
  const n = TILE / LIGHT_CELL;
  const layers = H / LIGHT_CELL;
  const cells = n * n * layers;
  const solid = new Uint8Array(cells);
  const material = new Uint8Array(cells);
  const lit = new Uint8Array(cells);
  const glowMaterial = new Uint8Array(cells);
  for (let z = 0; z < TILE; z++) {
    for (let x = 0; x < TILE; x++) {
      let index = H * (x + TILE_PAD + W * (z + TILE_PAD));
      const cell = (x >> 2) + n * layers * (z >> 2);
      for (let y = 0; y < H; y++, index++) {
        const value = vox[index];
        if (value === 0) continue;
        const at = cell + n * (y >> 2);
        solid[at] += SOLID[value];
        if (VISIBLE[value]) material[at] = value;
        if (glow[value] > 0) {
          lit[at]++;
          glowMaterial[at] = value;
        }
      }
    }
  }
  for (let i = 0; i < cells; i++) {
    if (lit[i] > 1) material[i] = glowMaterial[i];
    solid[i] = Math.min(255, solid[i] * 4);
    lit[i] = Math.min(255, lit[i] * 4);
  }
  return { occupancy: solid, material: material, glowing: lit };
}

export { generateTile, extractChunks, extractCoarse };
