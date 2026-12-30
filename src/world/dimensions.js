// World layout constants shared by the workers and the main thread.
//
// CHUNK    voxel storage unit (32^3 bytes, or one number when uniform)
// SECTION  smallest re-meshable unit: 32 x 64 x 32
// TILE     generation unit and the root of the LOD quadtree: 128 x H x 128
// SECTION_PAD  how far around a section its mesh has to know the voxels
export const CHUNK = 32;
export const SECTION_H = 64;
export const SECTION_PAD = 3;
export const TILE = 128;
export const TILE_PAD = 4;
export const TILE_W = TILE + TILE_PAD * 2;
// Light volume and coarse occupancy resolution, in voxels per cell.
export const LIGHT_CELL = 4;
