import { TILE } from '../world/dimensions.js';
import { MAT, resolvePalette, SOLID } from '../world/materials.js';
import { hash3 } from '../world/noise.js';
import { generateTile } from '../world/tile-generator.js';

// How far behind the cut the cave can still be seen, in voxels, and how bright
// it is there at most.
const DEPTH = 420;
const BEHIND = 1.1;
// Rock stays dark there, so that all else stands out.
const ROCK_BEHIND = 0.26;
const FALL_BEHIND = 2.4;
const ROCKS = [MAT.STONE, MAT.STONE_DARK, MAT.STONE_LIGHT];
const DARK = [0.012, 0.03, 0.045];
const WATER = [0.02, 0.62, 0.6];

function mix(from, to, share, out) {
  for (let c = 0; c < 3; c++) out[c] = from[c] + (to[c] - from[c]) * share;
}

// Cuts a level open along x and draws it from the side, as old games showed
// their caves. Rock at the cut has its own colors, and what lies behind is dim.
//
// cut: { level, x, z, y, step }: where the cut is, its middle, and how many
// voxels a pixel stands for. Returns lists of width * height pixels from the
// lower left: their `colors`, those of the cave `behind` them, and which are
// `solid`.
export function drawCut(cut, width, height) {
  const { level, step } = cut;
  const generator = level.createGenerator();
  const palette = resolvePalette(level.palette);
  const [water] = level.liquids;
  const tiles = new Map();
  const colors = new Float32Array(width * height * 3);
  const behind = new Float32Array(width * height * 3);
  const solid = new Uint8Array(width * height);
  const color = [0, 0, 0];

  function materialAt(x, y, z) {
    const tileX = Math.floor(x / TILE);
    const tileZ = Math.floor(z / TILE);
    const key = tileX + ',' + tileZ;
    if (!tiles.has(key)) tiles.set(key, generateTile(generator, tileX, tileZ));
    const { vox, ox, oz, W, H } = tiles.get(key);
    return vox[y + H * (x - ox + W * (z - oz))];
  }

  function paint(material, grain, light) {
    const { a, b, glow } = palette[material];
    mix(DARK, grain < 0.3 ? b : a, light * (1 + glow * 0.6), color);
  }

  function isSeen(material) {
    return SOLID[material] === 1 || material === MAT.WATERFALL;
  }

  // The first thing behind the cut. Waterfalls are streaked from top to bottom.
  function lookBehind(x, y, grain) {
    Object.assign(color, DARK);
    for (let deep = 1; deep < DEPTH; deep++) {
      const material = materialAt(x, y, cut.z - deep);
      if (!isSeen(material)) continue;
      const far = 1 - deep / DEPTH;
      if (material === MAT.WATERFALL) {
        paint(material, hash3(x, 0, 0), FALL_BEHIND * far);
      } else {
        const light = ROCKS.includes(material) ? ROCK_BEHIND : BEHIND;
        paint(material, grain, light * far);
      }
      return;
    }
  }

  for (let row = 0; row < height; row++) {
    for (let i = 0; i < width; i++) {
      const y = Math.floor(cut.y + (row - height / 2) * step);
      const x = Math.floor(cut.x + (i - width / 2) * step);
      const grain = hash3(i, row, 0);
      const pixel = row * width + i;
      const material = materialAt(x, y, cut.z);
      lookBehind(x, y, grain);
      behind.set(color, pixel * 3);
      if (SOLID[material]) {
        solid[pixel] = 1;
        paint(material, grain, 1);
      } else if (y < water.y) {
        mix(color, WATER, 0.6, color);
      }
      colors.set(color, pixel * 3);
    }
  }
  return { colors: colors, behind: behind, solid: solid };
}
