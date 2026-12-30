import { isSolidAt } from './world/voxel-world.js';

const EPSILON = 1e-8;
const NO_NORMAL = { x: 0, y: 0, z: 0 };
const X = 0;
const Y = 1;
const Z = 2;
// The side a ray enters through: two for each axis, first for a ray that goes
// back along it, then for one that goes forward.
const NORMALS = [
  { x: 1, y: 0, z: 0 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 1, z: 0 },
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 0, y: 0, z: -1 },
];

function createHit(voxelX, voxelY, voxelZ, distance, normal) {
  return { voxelX, voxelY, voxelZ, distance, normal };
}

// Distance along the ray to the first voxel border on one axis.
function firstBorder(position, voxel, direction) {
  if (direction === 0) return Number.POSITIVE_INFINITY;
  return ((direction > 0 ? voxel + 1 : voxel) - position) / direction;
}

// Finds the first solid voxel between two points, or up to `padding` units
// behind the second one. Returns null when nothing is in the way.
//
// Walks from voxel to voxel as described by Amanatides and Woo.
export function raycastVoxelSegment(world, start, end, padding = 0) {
  let x = Math.floor(start.x);
  let y = Math.floor(start.y);
  let z = Math.floor(start.z);
  if (isSolidAt(world, x, y, z)) return createHit(x, y, z, 0, NO_NORMAL);

  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  const deltaZ = end.z - start.z;
  const length = Math.sqrt(deltaX * deltaX + deltaY * deltaY + deltaZ * deltaZ);
  if (length < EPSILON) return null;

  const maxDistance = length + padding;
  const directionX = deltaX / length;
  const directionY = deltaY / length;
  const directionZ = deltaZ / length;
  const stepX = Math.sign(directionX);
  const stepY = Math.sign(directionY);
  const stepZ = Math.sign(directionZ);
  let nextX = firstBorder(start.x, x, directionX);
  let nextY = firstBorder(start.y, y, directionY);
  let nextZ = firstBorder(start.z, z, directionZ);

  while (true) {
    const distance = Math.min(nextX, nextY, nextZ);
    // Written so that a NaN position ends the walk as well.
    if (!(distance <= maxDistance)) return null;
    let axis;
    if (distance === nextZ) {
      z += stepZ;
      nextZ += Math.abs(1 / directionZ);
      axis = Z;
    } else if (distance === nextY) {
      y += stepY;
      nextY += Math.abs(1 / directionY);
      axis = Y;
    } else {
      x += stepX;
      nextX += Math.abs(1 / directionX);
      axis = X;
    }
    if (!isSolidAt(world, x, y, z)) continue;
    const isForward = (axis === X ? stepX : axis === Y ? stepY : stepZ) > 0;
    const normal = NORMALS[axis * 2 + (isForward ? 1 : 0)];
    return createHit(x, y, z, distance, normal);
  }
}
