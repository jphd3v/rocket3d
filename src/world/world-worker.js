import { getLevelById } from '../levels/index.js';
import {
  CHUNK,
  SECTION_H,
  SECTION_PAD,
  TILE,
  TILE_PAD,
  TILE_W,
} from './dimensions.js';
import { resolvePalette } from './materials.js';
import {
  generateTile,
  extractChunks,
  extractCoarse,
} from './tile-generator.js';
import { ALL_SIDES, meshRegion, downsample, sectionSkirts } from './mesher.js';
import { bakeLight } from './light-baker.js';

let generator = null;
let palette = null;
let glow = null;
let flora = null;

function collect(mesh, transfer) {
  const lists = [mesh.quads, mesh.clear, mesh.tufts, mesh.plants];
  const isEmpty = lists.every(function (list) {
    return list.length === 0;
  });
  if (isEmpty) return null;
  for (const list of lists) transfer.push(list.buffer);
  return mesh;
}

// Coarse meshes for the whole tile: four LOD1 quadrants and one LOD2 mesh.
function meshLods(vox, H, transfer) {
  const w1 = TILE_W >> 1;
  const h1 = H >> 1;
  const half = downsample(vox, TILE_W, H);
  const lod1 = [];
  const span = TILE / 4;
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < 2; i++) {
      const base =
        h1 * (i * span + TILE_PAD / 2 + w1 * (k * span + TILE_PAD / 2));
      lod1.push(
        collect(
          meshRegion(half, base, h1, h1 * w1, span, h1 - 1, span, {
            skirts: ALL_SIDES,
          }),
          transfer
        )
      );
    }
  }
  const quarter = downsample(half, w1, h1);
  const w2 = w1 >> 1;
  const h2 = h1 >> 1;
  const lod2 = collect(
    meshRegion(
      quarter,
      h2 * (TILE_PAD / 4 + (w2 * TILE_PAD) / 4),
      h2,
      h2 * w2,
      TILE / 4,
      h2 - 1,
      TILE / 4,
      { skirts: ALL_SIDES }
    ),
    transfer
  );
  return { lod1: lod1, lod2: lod2 };
}

function generate(message) {
  const { tileX, tileZ } = message;
  const tile = generateTile(generator, tileX, tileZ);
  const { vox, H } = tile;
  const transfer = [];
  const n = TILE / CHUNK;
  const sections = [];
  for (let sy = 0; sy < H / SECTION_H; sy++) {
    for (let k = 0; k < n; k++) {
      for (let i = 0; i < n; i++) {
        const y0 = sy * SECTION_H;
        const base =
          y0 + H * (i * CHUNK + TILE_PAD + TILE_W * (k * CHUNK + TILE_PAD));
        const ny = Math.min(SECTION_H, H - y0 - 1);
        sections.push(
          collect(
            meshRegion(vox, base, H, H * TILE_W, CHUNK, ny, CHUNK, {
              skirts: sectionSkirts(i, k),
              grows: true,
              flora: flora,
              x: tileX * TILE + i * CHUNK,
              y: y0,
              z: tileZ * TILE + k * CHUNK,
            }),
            transfer
          )
        );
      }
    }
  }
  const lods = meshLods(vox, H, transfer);
  const coarse = extractCoarse(tile, glow);
  transfer.push(
    coarse.occupancy.buffer,
    coarse.material.buffer,
    coarse.glowing.buffer
  );
  const chunks = extractChunks(tile);
  for (let i = 0; i < chunks.length; i++) {
    if (typeof chunks[i] !== 'number') transfer.push(chunks[i].buffer);
  }
  return {
    result: {
      chunks: chunks,
      sections: sections,
      lod1: lods.lod1,
      lod2: lods.lod2,
      coarse: coarse,
    },
    transfer: transfer,
  };
}

// Meshes one section from a volume padded by SECTION_PAD on every side. `isLoose`
// voxels have come off the terrain and don't grow anything.
function remeshSection(message) {
  const transfer = [];
  const h = SECTION_H + 2 * SECTION_PAD;
  const w = CHUNK + 2 * SECTION_PAD;
  const mesh = meshRegion(
    message.vox,
    SECTION_PAD * (1 + h * (1 + w)),
    h,
    h * w,
    CHUNK,
    SECTION_H,
    CHUNK,
    {
      skirts: message.isLoose
        ? 0
        : sectionSkirts(message.x / CHUNK, message.z / CHUNK),
      grows: !message.isLoose,
      flora: flora,
      x: message.x,
      y: message.y,
      z: message.z,
    }
  );
  return { result: collect(mesh, transfer), transfer: transfer };
}

function remeshLods(message) {
  const transfer = [];
  const lods = meshLods(message.vox, message.height, transfer);
  return { result: lods, transfer: transfer };
}

function bake(message) {
  message.palette = palette;
  const texels = bakeLight(message);
  return { result: texels, transfer: [texels.buffer] };
}

const handlers = {
  init: function (message) {
    const level = getLevelById(message.levelId);
    palette = resolvePalette(level.palette);
    flora = level.flora;
    glow = palette.map(function (entry) {
      return entry.glow;
    });
    generator = level.createGenerator();
    return { result: true, transfer: [] };
  },
  generate: generate,
  section: remeshSection,
  lods: remeshLods,
  bake: bake,
};

self.onmessage = function (event) {
  const message = event.data;
  try {
    const reply = handlers[message.type](message);
    self.postMessage({ id: message.id, result: reply.result }, reply.transfer);
  } catch (error) {
    self.postMessage({ id: message.id, error: String(error.stack || error) });
  }
};
