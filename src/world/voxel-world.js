import * as THREE from 'three';
import {
  CHUNK,
  SECTION_H,
  SECTION_PAD,
  TILE,
  TILE_PAD,
  TILE_W,
  LIGHT_CELL,
} from './dimensions.js';
import { SOLID, DESTRUCTIBLE, resolvePalette } from './materials.js';
import { LIGHT_RANGE } from './light-baker.js';
import { createWorkerPool } from './worker-pool.js';
import {
  createPlantGeometry,
  createQuadGeometry,
  createTuftGeometry,
  joinSections,
} from './terrain-geometry.js';

const LOD1_DISTANCE = 240;
const LOD2_DISTANCE = 520;
const GROWTH_DISTANCE = 150;
const LOD_INTERVAL_MS = 120;
const FAR_REMESH_DELAY_MS = 900;
const RELIGHT_ROUNDS = 4;
const TILE_ROWS_PER_FRAME = 4;
const MAX_SECTION_JOBS = 8;
// How far leaves and plants may sway out of the box of their mesh.
const SWAY = 4;
// Slow changes are made in batches: every change re-meshes a section, and the
// shadows wait until all of them are done.
const LATER_INTERVAL_MS = 300;

// How far below the roof of a closed level the wind starts that turns ships
// back. A climb with full turbo needs this much to come to an end.
const ROOF_GAP = 46;
// How far below the clouds of a storm it starts, together with their mist.
const CLOUD_GAP = 20;

// The meshes in it set their own `matrixWorld`. Three.js would go through the
// thousands of them for every picture.
function createStatic(object) {
  object.updateMatrixWorld = function () {};
  return object;
}

// The whole level lives in memory: voxels as sparse 32^3 chunks, meshes at
// three levels of detail, and the baked light volume. Nothing streams, so the
// only work after loading is LOD selection and re-meshing what gets shot.
function createVoxelWorld(level, materials) {
  const size = level.size;
  const cx = size.x / CHUNK;
  const cy = size.y / CHUNK;
  const cz = size.z / CHUNK;
  const palette = resolvePalette(level.palette);
  const lightSize = {
    x: size.x / LIGHT_CELL,
    y: size.y / LIGHT_CELL,
    z: size.z / LIGHT_CELL,
  };

  let lid = size.y;
  if (level.roof) lid = level.roof - ROOF_GAP;
  if (level.storm) lid = level.storm.clouds - CLOUD_GAP;

  return {
    level: level,
    size: size,
    // The height from which ships are pushed back down.
    lid: lid,
    cx: cx,
    cy: cy,
    cz: cz,
    chunks: new Array(cx * cy * cz).fill(0),
    palette: palette,
    materials: materials,
    group: createStatic(new THREE.Group()),
    shadowScene: createStatic(new THREE.Scene()),
    tiles: [],
    // Four of each tile, see createQuadrant.
    quadrants: [],
    sections: new Map(),
    // Those with sections that have changed, see rebuildColumns.
    staleColumns: new Set(),
    dirtySections: new Set(),
    busySections: new Set(),
    dirtyTiles: new Map(),
    busyTiles: new Set(),
    // The far mesh that is being prepared, see `beginTileCopy`.
    tileCopy: null,
    openedCells: new Set(),
    changedBounds: new THREE.Box3(),
    pool: null,
    lightSize: lightSize,
    lightData: null,
    lightTexture: null,
    lightDirty: null,
    lastLodTime: Number.NEGATIVE_INFINITY,
    stats: { quads: 0, edits: 0 },
    now: 0,
    // [x, y, z, from, to] of changes that `setVoxelLater` collects.
    later: [],
    lastLaterTime: 0,
    // Called by craters.js: for some of the voxels that a blast knocks out, for
    // rock that is left hot, and once per hole.
    onRubble: null,
    onScorch: null,
    onCrater: null,
    // Once per hole in ice, and when a ship runs into thin ice.
    onIceCrack: null,
    onRam: null,
    // The ship whose weapons are at work, for `onCrater`.
    shooter: null,
    // Called by projectiles as they travel and when something blows up.
    onProjectileStep: null,
    onExplosion: null,
  };
}

function getVoxel(world, x, y, z) {
  const size = world.size;
  if (x < 0 || z < 0 || x >= size.x || z >= size.z || y >= size.y) return 0;
  if (y < 0) return 1;
  const chunk =
    world.chunks[(x >> 5) + world.cx * ((z >> 5) + world.cz * (y >> 5))];
  if (typeof chunk === 'number') return chunk;
  return chunk[(y & 31) + ((x & 31) << 5) + ((z & 31) << 10)];
}

function isSolidAt(world, x, y, z) {
  return SOLID[getVoxel(world, x, y, z)] === 1;
}

function sectionKey(world, sx, sy, sz) {
  return sx + world.cx * (sz + world.cz * sy);
}

function markSectionDirty(world, sx, sy, sz) {
  if (sx < 0 || sz < 0 || sy < 0 || sx >= world.cx || sz >= world.cz) return;
  if (sy >= world.size.y / SECTION_H) return;
  world.dirtySections.add(sectionKey(world, sx, sy, sz));
}

function setVoxel(world, x, y, z, value) {
  const size = world.size;
  if (x < 0 || z < 0 || y < 0) return false;
  if (x >= size.x || z >= size.z || y >= size.y) return false;
  const index = (x >> 5) + world.cx * ((z >> 5) + world.cz * (y >> 5));
  let chunk = world.chunks[index];
  const offset = (y & 31) + ((x & 31) << 5) + ((z & 31) << 10);
  if (typeof chunk === 'number') {
    if (chunk === value) return false;
    chunk = new Uint8Array(CHUNK * CHUNK * CHUNK).fill(chunk);
    world.chunks[index] = chunk;
  }
  if (chunk[offset] === value) return false;
  chunk[offset] = value;
  world.stats.edits++;

  const sx = x >> 5;
  const sy = Math.floor(y / SECTION_H);
  const sz = z >> 5;
  const lx = x & 31;
  const ly = y % SECTION_H;
  const lz = z & 31;
  const isInside =
    lx > 0 && lx < 31 && lz > 0 && lz < 31 && ly > 0 && ly < SECTION_H - 1;
  if (isInside) markSectionDirty(world, sx, sy, sz);
  else markNeighborsDirty(world, sx, sy, sz, lx, ly, lz);
  markTilesDirty(world, x, z);
  if (value === 0) {
    world.openedCells.add(
      (x >> 2) + world.lightSize.x * ((y >> 2) + world.lightSize.y * (z >> 2))
    );
  }
  world.changedBounds.expandByPoint(changedPoint.set(x, y, z));
  return true;
}

const changedPoint = new THREE.Vector3();

// The far mesh of a tile also looks at the voxels around it.
function markTilesDirty(world, x, z) {
  const tilesX = world.size.x / TILE;
  const x1 = Math.min(world.size.x - 1, x + TILE_PAD) >> 7;
  const z1 = Math.min(world.size.z - 1, z + TILE_PAD) >> 7;
  for (let k = Math.max(0, z - TILE_PAD) >> 7; k <= z1; k++) {
    for (let i = Math.max(0, x - TILE_PAD) >> 7; i <= x1; i++) {
      const key = i + k * tilesX;
      // Those that are shot at all the time get their turn as well.
      if (!world.dirtyTiles.has(key)) world.dirtyTiles.set(key, world.now);
    }
  }
}

// A border voxel also changes the faces or occlusion of its neighbors.
function markNeighborsDirty(world, sx, sy, sz, lx, ly, lz) {
  const x0 = lx === 0 ? sx - 1 : sx;
  const x1 = lx === 31 ? sx + 1 : sx;
  const y0 = ly === 0 ? sy - 1 : sy;
  const y1 = ly === SECTION_H - 1 ? sy + 1 : sy;
  const z0 = lz === 0 ? sz - 1 : sz;
  const z1 = lz === 31 ? sz + 1 : sz;
  for (let j = y0; j <= y1; j++) {
    for (let k = z0; k <= z1; k++) {
      for (let i = x0; i <= x1; i++) markSectionDirty(world, i, j, k);
    }
  }
}

// Turns `from` into `to` within a moment, if the voxel is still `from` then.
function setVoxelLater(world, x, y, z, from, to) {
  world.later.push(x, y, z, from, to);
}

function applyLater(world) {
  const { later } = world;
  for (let i = 0; i < later.length; i += 5) {
    const x = later[i];
    const y = later[i + 1];
    const z = later[i + 2];
    if (getVoxel(world, x, y, z) === later[i + 3]) {
      setVoxel(world, x, y, z, later[i + 4]);
    }
  }
  later.length = 0;
}

// Removes a voxel if weapons may break it. Returns the destroyed material id,
// or 0 when nothing happened.
function destroyVoxel(world, x, y, z) {
  const material = getVoxel(world, x, y, z);
  if (DESTRUCTIBLE[material] === 0) return 0;
  return setVoxel(world, x, y, z, 0) ? material : 0;
}

// Holds the columns of a quarter of a tile, so that three.js only goes through
// their meshes for a camera that may see them.
function createQuadrant(world, x, z) {
  const quadrant = {
    group: createStatic(new THREE.Group()),
    columns: [],
    // With room for plants that lean out.
    box: new THREE.Box3(
      new THREE.Vector3(x, 0, z),
      new THREE.Vector3(x + TILE / 2, world.size.y, z + TILE / 2)
    ).expandByScalar(CHUNK),
    // The pictures that show the columns, see showIn.
    mask: 0,
  };
  world.group.add(quadrant.group);
  world.quadrants.push(quadrant);
  for (let i = 0; i < 4; i++) {
    quadrant.columns.push(
      createColumn(
        world,
        quadrant.group,
        x + (i & 1) * CHUNK,
        z + (i >> 1) * CHUNK
      )
    );
  }
  return quadrant;
}

// The sections above each other are drawn as one mesh: draw calls cost more than
// the few triangles that this adds.
function createColumn(world, group, x, z) {
  return {
    group: group,
    position: new THREE.Vector3(x, 0, z),
    // What the mesher made of each section, from the lowest up.
    sections: new Array(world.size.y / SECTION_H).fill(null),
    minY: 0,
    maxY: 0,
    mesh: null,
    // Tufts and plants, only drawn up close.
    growth: [],
    // The pictures that show the mesh and the growth, see showIn.
    mask: 0,
    growthMask: 0,
  };
}

function createSectionEntry(world, column, sx, sy, sz) {
  const entry = {
    column: column,
    sy: sy,
    position: new THREE.Vector3(sx * CHUNK, sy * SECTION_H, sz * CHUNK),
    shadow: null,
  };
  world.sections.set(sectionKey(world, sx, sy, sz), entry);
  return entry;
}

function putInPlace(mesh, position, scale) {
  mesh.position.copy(position);
  mesh.scale.setScalar(scale);
  mesh.updateMatrixWorld(true);
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;
}

// The transparent part of a terrain mesh, drawn after everything opaque.
function createClearMesh(world, data, parent, horizontal) {
  const geometry = createQuadGeometry(data.clear, data, horizontal);
  const mesh = new THREE.Mesh(geometry, world.materials.clear);
  mesh.renderOrder = -20;
  mesh.onBeforeRender = world.materials.beforeClear;
  mesh.matrixWorld.copy(parent.matrixWorld);
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;
  return mesh;
}

function createTerrainMesh(world, data, position, scale, horizontal) {
  const mesh = new THREE.Mesh(
    createQuadGeometry(data.quads, data, horizontal),
    world.materials.terrain
  );
  putInPlace(mesh, position, scale);
  if (data.clear.length > 0)
    mesh.add(createClearMesh(world, data, mesh, horizontal));
  world.stats.quads += (data.quads.length + data.clear.length) / 2;
  return mesh;
}

// A mesh for voxels that have come loose. `mesh.userData.shift` is how far it
// is from the place it was made for, so that its pattern moves along.
function createLooseMesh(world, data, position) {
  const mesh = createTerrainMesh(world, data, position, 1, CHUNK);
  const shift = new THREE.Vector3();
  mesh.material = world.materials.loose;
  mesh.userData.shift = shift;
  mesh.onBeforeRender = function (renderer, scene, camera, geometry, material) {
    material.uniforms.uShift.value.copy(shift);
    material.uniformsNeedUpdate = true;
  };
  world.group.add(mesh);
  return mesh;
}

// Each picture on the screen has its own level of detail. The mask has the bits
// of the pictures that show the mesh, which are the layers of their cameras.
function showIn(mesh, mask) {
  mesh.visible = mask !== 0;
  mesh.layers.mask = mask;
  for (const child of mesh.children) child.layers.mask = mask;
}

function removeMesh(mesh) {
  if (!mesh) return;
  mesh.removeFromParent();
  mesh.geometry.dispose();
  for (const child of mesh.children) child.geometry.dispose();
}

// The shadow map is only redrawn around holes, where whole columns would be too
// much. So the shadows keep a mesh for each section.
function setSectionData(world, entry, data) {
  const { column, sy, position } = entry;
  column.sections[sy] = data;
  world.staleColumns.add(column);
  removeMesh(entry.shadow);
  entry.shadow = null;
  if (!data || data.quads.length === 0) return;
  entry.shadow = new THREE.Mesh(
    createQuadGeometry(data.quads, data, CHUNK),
    world.materials.depth
  );
  putInPlace(entry.shadow, position, 1);
  world.shadowScene.add(entry.shadow);
}

function addToColumn(column, mesh, mask) {
  // See cullTerrain.
  mesh.frustumCulled = false;
  for (const child of mesh.children) child.frustumCulled = false;
  showIn(mesh, mask);
  column.group.add(mesh);
}

function addGrowth(column, geometry, material) {
  const mesh = new THREE.Mesh(geometry, material);
  putInPlace(mesh, column.position, 1);
  addToColumn(column, mesh, column.growthMask);
  column.growth.push(mesh);
}

// Makes new meshes for the columns whose sections have changed.
function rebuildColumns(world) {
  const { tuft, plant } = world.materials;
  for (const column of world.staleColumns) {
    removeMesh(column.mesh);
    column.growth.forEach(removeMesh);
    column.mesh = null;
    column.growth.length = 0;
    const data = joinSections(column.sections);
    column.minY = data.minY;
    column.maxY = data.maxY;
    if (data.quads.length + data.clear.length > 0) {
      column.mesh = createTerrainMesh(world, data, column.position, 1, CHUNK);
      addToColumn(column, column.mesh, column.mask);
    }
    if (data.tufts.length > 0) {
      addGrowth(column, createTuftGeometry(data), tuft);
    }
    if (data.plants.length > 0) {
      addGrowth(column, createPlantGeometry(data), plant);
    }
  }
  world.staleColumns.clear();
}

function setTileLods(world, tile, lods) {
  for (let i = 0; i < 4; i++) {
    removeMesh(tile.lod1[i]);
    tile.lod1[i] = null;
    const data = lods.lod1[i];
    if (!data) continue;
    lodPosition.set(
      tile.x * TILE + (i & 1) * (TILE / 2),
      0,
      tile.z * TILE + (i >> 1) * (TILE / 2)
    );
    tile.lod1[i] = createTerrainMesh(world, data, lodPosition, 2, CHUNK);
    showIn(tile.lod1[i], tile.lod1Masks[i]);
    world.group.add(tile.lod1[i]);
  }
  removeMesh(tile.lod2);
  tile.lod2 = null;
  if (lods.lod2) {
    lodPosition.set(tile.x * TILE, 0, tile.z * TILE);
    tile.lod2 = createTerrainMesh(world, lods.lod2, lodPosition, 4, CHUNK);
    showIn(tile.lod2, tile.lod2Mask);
    world.group.add(tile.lod2);
  }
}

const lodPosition = new THREE.Vector3();

function storeCoarse(coarse, target, world, tileX, tileZ) {
  const n = TILE / LIGHT_CELL;
  const { x: nx, y: ny } = world.lightSize;
  let source = 0;
  for (let z = 0; z < n; z++) {
    for (let y = 0; y < ny; y++) {
      const to = tileX * n + nx * (y + ny * (tileZ * n + z));
      target.occupancy.set(coarse.occupancy.subarray(source, source + n), to);
      target.material.set(coarse.material.subarray(source, source + n), to);
      target.glowing.set(coarse.glowing.subarray(source, source + n), to);
      source += n;
    }
  }
}

function receiveTile(world, tileX, tileZ, result, coarse) {
  const n = TILE / CHUNK;
  let index = 0;
  for (let j = 0; j < world.cy; j++) {
    for (let k = 0; k < n; k++) {
      for (let i = 0; i < n; i++) {
        world.chunks[
          tileX * n + i + world.cx * (tileZ * n + k + world.cz * j)
        ] = result.chunks[index++];
      }
    }
  }
  const quadrants = [0, 1, 2, 3].map(function (q) {
    const x = (tileX + (q & 1) / 2) * TILE;
    const z = (tileZ + (q >> 1) / 2) * TILE;
    return createQuadrant(world, x, z);
  });
  index = 0;
  for (let j = 0; j < world.size.y / SECTION_H; j++) {
    for (let k = 0; k < n; k++) {
      for (let i = 0; i < n; i++) {
        const entry = createSectionEntry(
          world,
          quadrants[(i >> 1) + (k >> 1) * 2].columns[(i & 1) + (k & 1) * 2],
          tileX * n + i,
          j,
          tileZ * n + k
        );
        setSectionData(world, entry, result.sections[index++]);
      }
    }
  }
  rebuildColumns(world);
  const tile = {
    x: tileX,
    z: tileZ,
    quadrants: quadrants,
    lod1: [null, null, null, null],
    lod2: null,
    // The pictures that show each of them, see showIn.
    lod1Masks: [0, 0, 0, 0],
    lod2Mask: 0,
  };
  world.tiles.push(tile);
  setTileLods(world, tile, result);
  storeCoarse(result.coarse, coarse, world, tileX, tileZ);
}

// Generates, meshes and lights the whole level. `onProgress` gets 0..1.
async function loadVoxelWorld(world, start, onProgress) {
  const cores = navigator.hardwareConcurrency || 4;
  world.pool = createWorkerPool(Math.max(2, Math.min(10, cores - 1)));
  await world.pool.broadcast({
    type: 'init',
    levelId: world.level.id,
  });

  const { x: nx, y: ny, z: nz } = world.lightSize;
  const coarse = {
    occupancy: new Uint8Array(nx * ny * nz),
    material: new Uint8Array(nx * ny * nz),
    glowing: new Uint8Array(nx * ny * nz),
  };
  const jobs = [];
  const tilesX = world.size.x / TILE;
  const tilesZ = world.size.z / TILE;
  const order = [];
  for (let z = 0; z < tilesZ; z++) {
    for (let x = 0; x < tilesX; x++) order.push([x, z]);
  }
  // Landmarks sit near the middle; starting with the expensive tiles keeps
  // every worker busy until the end.
  order.sort(function (a, b) {
    return (
      Math.hypot(a[0] - tilesX / 2 + 0.5, a[1] - tilesZ / 2 + 0.5) -
      Math.hypot(b[0] - tilesX / 2 + 0.5, b[1] - tilesZ / 2 + 0.5)
    );
  });
  let done = 0;
  for (const [x, z] of order) {
    jobs.push(
      world.pool
        .run({ type: 'generate', tileX: x, tileZ: z })
        .then(function (result) {
          receiveTile(world, x, z, result, coarse);
          done++;
          onProgress((done / order.length) * 0.85);
        })
    );
  }
  await Promise.all(jobs);

  world.lightData = await world.pool.run(
    Object.assign(
      {
        type: 'bake',
        nx: nx,
        ny: ny,
        nz: nz,
        light: world.level.light,
        liquids: world.level.liquids,
        storm: world.level.storm,
      },
      coarse
    ),
    [coarse.occupancy.buffer, coarse.material.buffer, coarse.glowing.buffer]
  );
  const texture = new THREE.Data3DTexture(world.lightData, nx, ny, nz);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  world.lightTexture = texture;
  world.changedBounds.makeEmpty();
  updateLods(world, [start]);
  onProgress(1);
}

// The layer of what the camera of a picture sees of the terrain. Everything else
// is on layer 0.
function terrainLayer(index) {
  return index + 1;
}

function squareDistance({ x, z }, x0, z0, span) {
  const dx = Math.max(x0 - x, 0, x - x0 - span);
  const dz = Math.max(z0 - z, 0, z - z0 - span);
  return Math.sqrt(dx * dx + dz * dz);
}

function isGrowthClose(viewer, { position, minY, maxY }) {
  return (
    squareDistance(viewer, position.x, position.z, CHUNK) < GROWTH_DISTANCE &&
    viewer.y > minY - GROWTH_DISTANCE &&
    viewer.y < maxY + GROWTH_DISTANCE
  );
}

function showColumns({ columns, mask }, viewers) {
  for (const column of columns) {
    column.mask = mask;
    column.growthMask = 0;
    for (let v = 0; v < viewers.length; v++) {
      const bit = 1 << terrainLayer(v);
      if (mask & bit && isGrowthClose(viewers[v], column)) {
        column.growthMask |= bit;
      }
    }
    if (column.mesh) showIn(column.mesh, mask);
    for (const mesh of column.growth) showIn(mesh, column.growthMask);
  }
}

function updateLods(world, viewers) {
  for (const tile of world.tiles) {
    const x0 = tile.x * TILE;
    const z0 = tile.z * TILE;
    tile.lod2Mask = 0;
    for (let v = 0; v < viewers.length; v++) {
      if (squareDistance(viewers[v], x0, z0, TILE) > LOD2_DISTANCE) {
        tile.lod2Mask |= 1 << terrainLayer(v);
      }
    }
    for (let q = 0; q < 4; q++) {
      const x1 = x0 + (q & 1) * (TILE / 2);
      const z1 = z0 + (q >> 1) * (TILE / 2);
      let near = 0;
      tile.lod1Masks[q] = 0;
      for (let v = 0; v < viewers.length; v++) {
        const bit = 1 << terrainLayer(v);
        if (tile.lod2Mask & bit) continue;
        if (squareDistance(viewers[v], x1, z1, TILE / 2) > LOD1_DISTANCE) {
          tile.lod1Masks[q] |= bit;
        } else near |= bit;
      }
      tile.quadrants[q].mask = near;
      showColumns(tile.quadrants[q], viewers);
      if (tile.lod1[q]) showIn(tile.lod1[q], tile.lod1Masks[q]);
    }
    if (tile.lod2) showIn(tile.lod2, tile.lod2Mask);
  }
}

const meshBox = new THREE.Box3();

function isInPicture(mesh, layer, frustum) {
  if (!mesh.layers.isEnabled(layer)) return false;
  meshBox.copy(mesh.geometry.boundingBox).translate(mesh.position);
  return frustum.intersectsBox(meshBox.expandByScalar(SWAY));
}

// Before a picture is drawn: leaves out all quarters of tiles and columns that
// lie outside `frustum`. Three.js would go by spheres around the columns, which
// are many times as wide. `layer` see terrainLayer.
function cullTerrain(world, layer, frustum) {
  for (const { group, box, mask, columns } of world.quadrants) {
    group.visible = (mask & (1 << layer)) !== 0 && frustum.intersectsBox(box);
    if (!group.visible) continue;
    for (const { mesh, growth } of columns) {
      if (mesh) mesh.visible = isInPicture(mesh, layer, frustum);
      for (const plants of growth) {
        plants.visible = isInPicture(plants, layer, frustum);
      }
    }
  }
}

// For pictures from anywhere.
function showAllTerrain(world) {
  for (const { group } of world.quadrants) {
    group.visible = true;
    for (const mesh of group.children) mesh.visible = true;
  }
}

function copyColumn(world, x, y0, z, height, out, offset) {
  let y = y0;
  const end = y0 + height;
  while (y < end) {
    if (y < 0 || y >= world.size.y) {
      out[offset++] = y < 0 ? 1 : 0;
      y++;
      continue;
    }
    const run = Math.min(end - y, CHUNK - (y & 31));
    const inside = x >= 0 && z >= 0 && x < world.size.x && z < world.size.z;
    const chunk = inside
      ? world.chunks[(x >> 5) + world.cx * ((z >> 5) + world.cz * (y >> 5))]
      : 0;
    if (typeof chunk === 'number') {
      out.fill(chunk, offset, offset + run);
    } else {
      const start = (y & 31) + ((x & 31) << 5) + ((z & 31) << 10);
      // Faster than `set` for so few values.
      for (let i = 0; i < run; i++) out[offset + i] = chunk[start + i];
    }
    offset += run;
    y += run;
  }
}

function extractVolume(world, x0, y0, z0, w, h) {
  const out = new Uint8Array(w * w * h);
  for (let z = 0; z < w; z++) {
    for (let x = 0; x < w; x++) {
      copyColumn(world, x0 + x, y0, z0 + z, h, out, h * (x + w * z));
    }
  }
  return out;
}

// The old mesh stays until the next change around it.
function reportFailure(error) {
  console.error('Failed to rebuild terrain:', error);
}

function remeshSection(world, key) {
  const entry = world.sections.get(key);
  world.dirtySections.delete(key);
  if (!entry) return;
  world.busySections.add(key);
  const { x, y, z } = entry.position;
  const vox = extractVolume(
    world,
    x - SECTION_PAD,
    y - SECTION_PAD,
    z - SECTION_PAD,
    CHUNK + 2 * SECTION_PAD,
    SECTION_H + 2 * SECTION_PAD
  );
  world.pool
    .run({ type: 'section', vox: vox, x: x, y: y, z: z }, [vox.buffer])
    .then(function (data) {
      setSectionData(world, entry, data);
    })
    .catch(reportFailure)
    .finally(function () {
      world.busySections.delete(key);
    });
}

// Copying a whole tile takes longer than a frame has, so it goes slice by slice.
// A tile that changes meanwhile becomes dirty again and gets another turn.
function beginTileCopy(world, key) {
  world.dirtyTiles.delete(key);
  world.busyTiles.add(key);
  world.tileCopy = {
    key: key,
    vox: new Uint8Array(TILE_W * TILE_W * world.size.y),
    row: 0,
  };
}

function continueTileCopy(world) {
  const { key, vox, row } = world.tileCopy;
  const tilesX = world.size.x / TILE;
  const x0 = (key % tilesX) * TILE - TILE_PAD;
  const z0 = Math.floor(key / tilesX) * TILE - TILE_PAD;
  const height = world.size.y;
  const end = Math.min(TILE_W, row + TILE_ROWS_PER_FRAME);
  for (let z = row; z < end; z++) {
    for (let x = 0; x < TILE_W; x++) {
      const offset = height * (x + TILE_W * z);
      copyColumn(world, x0 + x, 0, z0 + z, height, vox, offset);
    }
  }
  world.tileCopy.row = end;
  if (end < TILE_W) return;
  world.tileCopy = null;
  remeshTileLods(world, key, vox);
}

function remeshTileLods(world, key, vox) {
  const tilesX = world.size.x / TILE;
  const tile = world.tiles.find(function (candidate) {
    return candidate.x + candidate.z * tilesX === key;
  });
  world.pool
    .run({ type: 'lods', vox: vox, height: world.size.y }, [vox.buffer])
    .then(function (lods) {
      setTileLods(world, tile, lods);
    })
    .catch(reportFailure)
    .finally(function () {
      world.busyTiles.delete(key);
    });
}

// Freshly opened cells borrow light from their brightest neighbor, so tunnels
// you dig start out lit at the mouth and get darker as they go in.
function relightOpenedCells(world) {
  if (world.openedCells.size === 0 || !world.lightData) return;
  const data = world.lightData;
  const { x: nx, y: ny } = world.lightSize;
  const steps = [1, -1, nx, -nx, nx * ny, -nx * ny];
  // Light comes in from the edges of a big hole, a cell further every time.
  for (let round = 0; round < RELIGHT_ROUNDS; round++) {
    for (const cell of world.openedCells) {
      for (let c = 0; c < 4; c++) {
        let best = data[cell * 4 + c];
        for (let k = 0; k < 6; k++) {
          const value = data[(cell + steps[k]) * 4 + c];
          if (value * 0.93 > best) best = value * 0.93;
        }
        data[cell * 4 + c] = best;
      }
    }
  }
  world.lightDirty = Array.from(world.openedCells);
  world.openedCells.clear();
}

// Uploads just the texels that relightOpenedCells touched.
function flushLight(world, renderer) {
  if (!world.lightDirty) return;
  const { x: nx, y: ny } = world.lightSize;
  const gl = renderer.getContext();
  const { state } = renderer;
  state.activeTexture(gl.TEXTURE0);
  state.bindTexture(
    gl.TEXTURE_3D,
    renderer.properties.get(world.lightTexture).__webglTexture
  );
  state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  state.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  for (const cell of world.lightDirty) {
    gl.texSubImage3D(
      gl.TEXTURE_3D,
      0,
      cell % nx,
      Math.floor(cell / nx) % ny,
      Math.floor(cell / (nx * ny)),
      1,
      1,
      1,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      world.lightData,
      cell * 4
    );
  }
  world.lightDirty = null;
}

// `viewers` are the positions of the cameras.
function updateVoxelWorld(world, viewers, now) {
  world.now = now;
  if (world.later.length > 0 && now - world.lastLaterTime > LATER_INTERVAL_MS) {
    world.lastLaterTime = now;
    applyLater(world);
  }
  rebuildColumns(world);
  if (now - world.lastLodTime > LOD_INTERVAL_MS) {
    world.lastLodTime = now;
    updateLods(world, viewers);
    relightOpenedCells(world);
  }
  if (world.dirtySections.size > 0) {
    for (const key of world.dirtySections) {
      if (world.busySections.size >= MAX_SECTION_JOBS) break;
      if (world.busySections.has(key)) continue;
      remeshSection(world, key);
    }
  }
  if (world.tileCopy) continueTileCopy(world);
  if (world.dirtyTiles.size > 0 && world.busyTiles.size === 0) {
    for (const [key, time] of world.dirtyTiles) {
      if (now - time < FAR_REMESH_DELAY_MS) continue;
      beginTileCopy(world, key);
      break;
    }
  }
}

// Reads the baked light at a point into `out` (THREE.Color, linear). Returns
// the sky visibility there.
function sampleLight(world, position, out) {
  const { x: nx, y: ny, z: nz } = world.lightSize;
  const x = Math.min(nx - 1, Math.max(0, Math.floor(position.x / LIGHT_CELL)));
  const y = Math.min(ny - 1, Math.max(0, Math.floor(position.y / LIGHT_CELL)));
  const z = Math.min(nz - 1, Math.max(0, Math.floor(position.z / LIGHT_CELL)));
  const i = (x + nx * (y + ny * z)) * 4;
  const data = world.lightData;
  const scale = LIGHT_RANGE / (255 * 255);
  out.setRGB(
    data[i] * data[i] * scale,
    data[i + 1] * data[i + 1] * scale,
    data[i + 2] * data[i + 2] * scale
  );
  return data[i + 3] / 255;
}

export {
  createVoxelWorld,
  loadVoxelWorld,
  updateVoxelWorld,
  updateLods,
  cullTerrain,
  showAllTerrain,
  terrainLayer,
  getVoxel,
  setVoxel,
  setVoxelLater,
  applyLater,
  destroyVoxel,
  createLooseMesh,
  removeMesh,
  isSolidAt,
  sampleLight,
  flushLight,
};
