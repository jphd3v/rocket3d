import { Vector3 } from 'three';
import { isSolidAt } from './world/voxel-world.js';

// The hull as balls along both arms of the V. Balls roll over the steps of a
// voxel wall where the corners of a box would catch.
const BALL_RADIUS = 0.9;
const BALLS = [
  new Vector3(0, 0, 0.5),
  new Vector3(-1, 0, -1.5),
  new Vector3(1, 0, -1.5),
  new Vector3(-2, 0, -3.5),
  new Vector3(2, 0, -3.5),
  new Vector3(-3, 0, -5.5),
  new Vector3(3, 0, -5.5),
];
// The hull must not move further than this between two calls of pushOut.
export const MAX_HULL_STEP = 0.6;
const MAX_PUSHES = 10;
const SKIN = 0.002;
const SURFACE_REACH = 3;

// Finds the direction out of the rock around a point, averaged over a few
// voxels so that a staircase of them reads as one slope. `out` stays as it is
// where the rock has no clear side.
export function getSurfaceNormal(world, point, out) {
  const cx = Math.floor(point.x);
  const cy = Math.floor(point.y);
  const cz = Math.floor(point.z);
  let x = 0;
  let y = 0;
  let z = 0;
  for (let dy = -SURFACE_REACH; dy <= SURFACE_REACH; dy++) {
    for (let dz = -SURFACE_REACH; dz <= SURFACE_REACH; dz++) {
      for (let dx = -SURFACE_REACH; dx <= SURFACE_REACH; dx++) {
        if (!isSolidAt(world, cx + dx, cy + dy, cz + dz)) continue;
        x -= dx;
        y -= dy;
        z -= dz;
      }
    }
  }
  const length = Math.sqrt(x * x + y * y + z * z);
  if (length > 8) out.set(x / length, y / length, z / length);
  return out;
}

export function createHullCollision(world) {
  const center = new Vector3();
  const away = new Vector3();
  // The deepest contact of the last search.
  const contact = { depth: 0, normal: new Vector3(), point: new Vector3() };

  // Compares one voxel with the ball at `center`.
  function touch(x, y, z) {
    away.set(
      center.x - Math.max(x, Math.min(center.x, x + 1)),
      center.y - Math.max(y, Math.min(center.y, y + 1)),
      center.z - Math.max(z, Math.min(center.z, z + 1))
    );
    const distance = away.length();
    if (BALL_RADIUS - distance <= contact.depth) return;
    contact.point.set(x + 0.5, y + 0.5, z + 0.5);
    if (distance > 1e-4) {
      contact.depth = BALL_RADIUS - distance;
      contact.normal.copy(away).divideScalar(distance);
    } else {
      contact.depth = BALL_RADIUS;
      getSurfaceNormal(world, center, contact.normal.set(0, 1, 0));
    }
  }

  function findDeepestContact(position, quaternion) {
    contact.depth = 0;
    for (const ball of BALLS) {
      center.copy(ball).applyQuaternion(quaternion).add(position);
      const x1 = Math.floor(center.x + BALL_RADIUS);
      const y1 = Math.floor(center.y + BALL_RADIUS);
      const z1 = Math.floor(center.z + BALL_RADIUS);
      for (let y = Math.floor(center.y - BALL_RADIUS); y <= y1; y++) {
        for (let z = Math.floor(center.z - BALL_RADIUS); z <= z1; z++) {
          for (let x = Math.floor(center.x - BALL_RADIUS); x <= x1; x++) {
            if (isSolidAt(world, x, y, z)) touch(x, y, z);
          }
        }
      }
    }
    return contact.depth > SKIN;
  }

  // Moves `position` until a hull with this rotation is free. Returns whether
  // it touched anything; `point` and `normal` then describe the first contact.
  // `isStuck` tells that there was no way out.
  const result = {
    isStuck: false,
    point: new Vector3(),
    normal: new Vector3(),
    pushOut: function (position, quaternion) {
      result.isStuck = false;
      if (!findDeepestContact(position, quaternion)) return false;
      result.point.copy(contact.point);
      result.normal.copy(contact.normal);
      for (let i = 0; i < MAX_PUSHES; i++) {
        position.addScaledVector(contact.normal, contact.depth);
        if (!findDeepestContact(position, quaternion)) {
          getSurfaceNormal(world, result.point, result.normal);
          return true;
        }
      }
      result.isStuck = true;
      return true;
    },
  };
  return result;
}
