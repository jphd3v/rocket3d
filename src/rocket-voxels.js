// The stepped V of the ship, one voxel per block.
export const ROCKET_VOXELS = [
  { x: 0, y: 0, z: 1 },
  { x: 0, y: 0, z: 0 },
  { x: -1, y: 0, z: -1 },
  { x: -1, y: 0, z: -2 },
  { x: 1, y: 0, z: -1 },
  { x: 1, y: 0, z: -2 },
  { x: -2, y: 0, z: -3 },
  { x: -2, y: 0, z: -4 },
  { x: 2, y: 0, z: -3 },
  { x: 2, y: 0, z: -4 },
  { x: -3, y: 0, z: -5 },
  { x: -3, y: 0, z: -6 },
  { x: 3, y: 0, z: -5 },
  { x: 3, y: 0, z: -6 },
];

export const ROCKET_EXHAUST_POINTS = [
  { x: -3, y: 0, z: -6.8 },
  { x: 3, y: 0, z: -6.8 },
];

export const ROCKET_TARGET_ANCHOR = { x: 0, y: 0, z: -3.0 };
export const ROCKET_WEAPON_MUZZLE_POINT = { x: 0, y: 0, z: 2.1 };
