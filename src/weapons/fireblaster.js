import * as THREE from 'three';
import { lerp } from '../math.js';
import { createPool } from '../pool.js';
import { LOOK } from '../render/particles.js';
import { STEP_SECONDS } from '../time-step.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { BRITTLE, DESTRUCTIBLE, FLAMMABLE, MAT } from '../world/materials.js';
import { getVoxel } from '../world/voxel-world.js';

export const FIREBLASTER = {
  id: 'fireblaster',
  label: 'FIREBLASTER',
  hint: 'Sets ships, plants and wood alight',
  meters: { power: 0.5, rate: 1, range: 0.2, dig: 0.2 },
  fireIntervalMs: 33,
  kick: 0.03,
  recoil: 0.05,
  shake: 0.014,
  isStream: true,
  create: createFireblaster,
};

const MAX_GOUTS = 36;
const LIFETIME = 25;
const SPEED = 2.9;
const DRAG = 0.945;
const SPREAD = 0.075;
const DAMAGE = 1.7;
const BURN_SECONDS = 2.6;
// Plants, wood and snow are gone after a few hits. Everything cools down when
// the fire moves on.
const MELT_REACH = 2.6;
const HEAT_PER_HIT = 0.36;
// The share of the heat that rock takes up. It glows long before it melts.
const ROCK_HEAT = 0.1;
const GLOW_HEAT = 0.45;
const HEAT_DECAY_PER_SECOND = 0.35;

const FIRE = {
  look: LOOK.FLAME,
  color: [3.8, 1.25, 0.16],
  alpha: 1,
  size: 1,
  growth: 0.55,
  gravity: -9,
  drag: 2.5,
  life: 0.26,
};
// What the fire leaves on the ground.
const LICK = {
  look: LOOK.FLAME,
  color: [3.4, 0.95, 0.12],
  alpha: 1,
  size: 1.1,
  growth: 0.3,
  gravity: -10,
  drag: 2.2,
  life: 0.75,
};
const SPARK = {
  look: LOOK.SPARK,
  color: [4, 1.7, 0.3],
  alpha: 1,
  size: 0.13,
  growth: 0,
  gravity: -5,
  drag: 1.2,
  life: 0.7,
};
const SOOT = {
  look: LOOK.MIST,
  color: [0.24, 0.2, 0.23],
  alpha: 0.85,
  size: 0.7,
  growth: 1.8,
  gravity: -6,
  drag: 1.8,
  life: 0.9,
};

// A stream of fire: every gout flies on its own, burns what it touches and
// spreads over the rock it hits.
function createFireblaster(kit) {
  const { gunnery, world, terrain, particles, lights } = kit;
  const heat = new Map();
  const next = new THREE.Vector3();
  const spot = new THREE.Vector3();
  const pool = createPool(MAX_GOUTS, function () {
    return {
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      age: 0,
    };
  });
  let tick = 0;

  // Heats the hit voxel and its neighbors; hot enough, they are gone.
  function melt(hit) {
    const { size } = world;
    const { voxelX, voxelY, voxelZ } = hit;
    const span = Math.floor(MELT_REACH);
    let melted = 0;
    for (let dy = -span; dy <= span; dy++) {
      for (let dz = -span; dz <= span; dz++) {
        for (let dx = -span; dx <= span; dx++) {
          const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (distance > MELT_REACH) continue;
          const x = voxelX + dx;
          const y = voxelY + dy;
          const z = voxelZ + dz;
          const material = getVoxel(world, x, y, z);
          if (DESTRUCTIBLE[material] === 0) continue;
          const isWeak =
            FLAMMABLE[material] === 1 ||
            BRITTLE[material] === 1 ||
            material === MAT.SNOW;
          const key = x + size.x * (z + size.z * y);
          const before = heat.get(key) || 0;
          const share = (isWeak ? 1 : ROCK_HEAT) * (1.3 - 0.3 * distance);
          const warmth = before + HEAT_PER_HIT * share;
          if (warmth >= 1) {
            terrain.destroy(x, y, z);
            heat.delete(key);
            melted++;
            continue;
          }
          heat.set(key, warmth);
          if (before < GLOW_HEAT && warmth >= GLOW_HEAT) {
            terrain.scorch(x, y, z);
          }
        }
      }
    }
    if (melted === 0) return;
    terrain.crater(voxelX, voxelY, voxelZ, MELT_REACH, melted);
  }

  function cool() {
    heat.forEach(function (warmth, key) {
      const left = warmth - HEAT_DECAY_PER_SECOND * STEP_SECONDS;
      if (left <= 0) heat.delete(key);
      else heat.set(key, left);
    });
  }

  function throwOff(style, speed, scale) {
    particles.emit(
      spot.x,
      spot.y,
      spot.z,
      (Math.random() - 0.5) * speed,
      (Math.random() - 0.3) * speed,
      (Math.random() - 0.5) * speed,
      style,
      scale
    );
  }

  function splatter(hit) {
    spot
      .set(hit.voxelX + 0.5, hit.voxelY + 0.5, hit.voxelZ + 0.5)
      .add(hit.normal);
    throwOff(LICK, 16, lerp(0.8, 1.5, Math.random()));
    throwOff(LICK, 9, lerp(0.6, 1.2, Math.random()));
    if (Math.random() < 0.4) throwOff(SPARK, 22, 1);
    if (Math.random() < 0.25) throwOff(SOOT, 5, 1.2);
  }

  function drawGout(gout) {
    const { position, velocity } = gout;
    const share = gout.age / LIFETIME;
    particles.emit(
      position.x,
      position.y,
      position.z,
      velocity.x * 42,
      velocity.y * 42,
      velocity.z * 42,
      FIRE,
      lerp(0.55, 2.5, Math.sqrt(share)) * lerp(0.8, 1.2, Math.random())
    );
    if (share < 0.5 || Math.random() > 0.1) return;
    spot.copy(position);
    throwOff(Math.random() < 0.5 ? SOOT : SPARK, 8, 1);
  }

  // Returns true when the gout is spent.
  function fly(gout) {
    const { position, velocity } = gout;
    next.copy(position).add(velocity);
    const hit = raycastVoxelSegment(world, position, next, 0.05);
    const target = gunnery.strike(position, next, DAMAGE, 0.1, 0.015);
    if (target) {
      gunnery.ignite(target, BURN_SECONDS);
      spot.copy(next);
      throwOff(LICK, 14, 1);
      return true;
    }
    if (hit) {
      melt(hit);
      splatter(hit);
      return true;
    }
    position.copy(next);
    velocity.multiplyScalar(DRAG);
    gout.age++;
    drawGout(gout);
    return gout.age >= LIFETIME;
  }

  return {
    fire: function () {
      const gout = pool.acquire();
      if (!gout) return;
      gunnery.spread(
        Math.random() * Math.PI * 2,
        Math.sqrt(Math.random()) * SPREAD,
        gout.velocity
      );
      gout.velocity.multiplyScalar(
        SPEED * lerp(0.92, 1.1, Math.random()) + gunnery.getOwnSpeed()
      );
      gout.position.copy(gunnery.muzzle);
      gout.age = 0;
      if (tick % 3 === 0) {
        spot.copy(gunnery.muzzle).addScaledVector(gunnery.forward, 7);
        lights.flash(spot, 0xff8a30, 5, 34, 0.12);
      }
    },
    update: function () {
      tick++;
      for (let i = pool.active.length - 1; i >= 0; i--) {
        if (fly(pool.active[i])) pool.release(i);
      }
      if (heat.size > 0) cool();
    },
  };
}
