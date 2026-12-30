import * as THREE from 'three';
import { lerp } from '../math.js';
import { createPool } from '../pool.js';
import { LOOK } from '../render/particles.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';

export const FOAM_GUN = {
  id: 'foam-gun',
  fireIntervalMs: 100,
  kick: 0.02,
  recoil: 0.12,
  shake: 0.02,
  create: createFoamGun,
};

const MAX_BLOBS = 48;
const SPEED = 3.1;
const SPREAD = 0.05;
const GRAVITY = 0.016;
const LIFETIME = 90;
// A blob lands small and swells after some steps.
const SPLAT = 2.8;
const LUMP = 6;
const SWELL_STEPS = 16;
// No foam sets this close to a ship.
const SHIP_ROOM = 11;

const PUFF = {
  look: LOOK.MIST,
  color: [1.3, 0.62, 0.98],
  alpha: 1,
  size: 0.8,
  growth: 0.5,
  gravity: 0,
  drag: 3,
  life: 0.16,
};
const DRIP = {
  look: LOOK.DROP,
  color: [1.35, 0.5, 0.92],
  alpha: 1,
  size: 0.3,
  growth: 0,
  gravity: 26,
  drag: 0.8,
  life: 0.7,
};

// Blobs of foam that stick to the rock and turn into it. They harm nobody and fly
// past ships, troopers and mines.
function createFoamGun(kit) {
  const { gunnery, world, terrain, particles, sounds, ship, targets } = kit;
  const next = new THREE.Vector3();
  const pool = createPool(MAX_BLOBS, function () {
    return {
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      age: 0,
      // Steps until it swells, or -1 while it flies.
      swell: -1,
    };
  });

  function isNearShip({ rocket, physics }, position) {
    return (
      physics.state.active &&
      rocket.position.distanceToSquared(position) < SHIP_ROOM * SHIP_ROOM
    );
  }

  function set({ position }, reach) {
    if (isNearShip(ship, position)) return;
    for (const target of targets) if (isNearShip(target, position)) return;
    terrain.foam(
      Math.floor(position.x),
      Math.floor(position.y),
      Math.floor(position.z),
      reach
    );
  }

  function drip({ x, y, z }, count) {
    for (let i = 0; i < count; i++) {
      particles.emit(
        x,
        y,
        z,
        (Math.random() - 0.5) * 16,
        Math.random() * 12,
        (Math.random() - 0.5) * 16,
        DRIP,
        lerp(0.7, 1.5, Math.random())
      );
    }
  }

  function land(blob, hit) {
    blob.position.addScaledVector(
      blob.velocity,
      Math.max(0, hit.distance - 0.5) / blob.velocity.length()
    );
    blob.swell = SWELL_STEPS;
    set(blob, SPLAT);
    drip(blob.position, 4);
    sounds.squelch(blob.position);
  }

  // Returns true when the blob is gone.
  function fly(blob) {
    const { position, velocity } = blob;
    if (blob.swell >= 0) {
      if (blob.swell-- > 0) return false;
      set(blob, LUMP);
      return true;
    }
    velocity.y -= GRAVITY;
    next.copy(position).add(velocity);
    world.onProjectileStep(position, next);
    const hit = raycastVoxelSegment(world, position, next, 0.3);
    if (hit) {
      land(blob, hit);
      return false;
    }
    position.copy(next);
    particles.emit(
      position.x,
      position.y,
      position.z,
      velocity.x * 40,
      velocity.y * 40,
      velocity.z * 40,
      PUFF,
      lerp(0.9, 1.5, Math.random())
    );
    return ++blob.age > LIFETIME;
  }

  return {
    fire: function () {
      const blob = pool.acquire();
      if (!blob) return;
      gunnery.spread(
        Math.random() * Math.PI * 2,
        Math.sqrt(Math.random()) * SPREAD,
        blob.velocity
      );
      blob.velocity.multiplyScalar(SPEED + gunnery.getOwnSpeed());
      blob.position.copy(gunnery.muzzle);
      blob.age = 0;
      blob.swell = -1;
      sounds.foam(gunnery.muzzle);
    },
    update: function () {
      for (let i = pool.active.length - 1; i >= 0; i--) {
        if (fly(pool.active[i])) pool.release(i);
      }
    },
  };
}
