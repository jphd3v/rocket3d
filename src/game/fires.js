import * as THREE from 'three';
import { nearestDistance } from '../math.js';
import { createPool } from '../pool.js';
import { LOOK } from '../render/particles.js';
import { isUnderLiquid } from '../world/liquids.js';
import { hash3 } from '../world/noise.js';
import {
  ASHES,
  DESTRUCTIBLE,
  FLAMMABLE,
  MAT,
  OPAQUE,
} from '../world/materials.js';
import {
  getVoxel,
  isSolidAt,
  setVoxel,
  setVoxelLater,
} from '../world/voxel-world.js';

const MAX_FIRES = 320;
const MAX_EMBERS = 4096;
const EMBER_SHARE = 0.4;
const EMBER_STEPS = 260;
const SPREAD_STEPS = 22;
const FLAME_STEPS = 9;
// How far away fires are still drawn and heard.
const SIGHT = 260;
// Heat is how many times a fire can still jump. A hotter one spreads further.
const SCORCH_HEAT = 6;
// A ship catches fire this close to the middle of the flames, which stand
// above the voxel that burns, and burns on for a moment after it has left.
const FLAME_HEIGHT = 2.5;
const SHIP_REACH = 5;
const SHIP_BURN_SECONDS = 1.2;

const FLAME = {
  look: LOOK.FLAME,
  color: [3.6, 1.15, 0.14],
  alpha: 1,
  size: 1.5,
  growth: 0.4,
  gravity: -7,
  drag: 1.6,
  life: 0.6,
};
const SMOKE = {
  look: LOOK.MIST,
  color: [0.13, 0.11, 0.14],
  alpha: 0.8,
  size: 1.4,
  growth: 2,
  gravity: -5,
  drag: 1.2,
  life: 1.7,
};
const SPARK = {
  look: LOOK.SPARK,
  color: [4, 1.6, 0.25],
  alpha: 1,
  size: 0.14,
  growth: 0,
  gravity: -4,
  drag: 0.8,
  life: 1.2,
};

function jitter(size) {
  return (Math.random() - 0.5) * size;
}

// Small fires that eat plants, leaves and wood, and rock that glows for a
// while after a blast. A fire cools down with every jump, so it dies out after
// a few voxels and never takes a whole level.
//
// options: stage, terrain, ships, viewers (positions of the players), sounds,
// onBurnt(x, y, z)
export function createFires(options) {
  const { stage, terrain, ships, viewers, sounds, onBurnt } = options;
  const { world, particles, lights } = stage;
  const { size } = world;
  const burning = new Set();
  const spot = new THREE.Vector3();
  const pool = createPool(MAX_FIRES, function () {
    return { x: 0, y: 0, z: 0, key: 0, heat: 0, age: 0, life: 0 };
  });
  // Embers in the order in which they cool: x, y, z, step of each.
  const embers = new Int32Array(MAX_EMBERS * 4);
  let firstEmber = 0;
  let emberCount = 0;
  let tick = 0;

  function isExposed(x, y, z) {
    return (
      !isSolidAt(world, x, y + 1, z) ||
      !isSolidAt(world, x + 1, y, z) ||
      !isSolidAt(world, x - 1, y, z) ||
      !isSolidAt(world, x, y, z + 1) ||
      !isSolidAt(world, x, y, z - 1) ||
      !isSolidAt(world, x, y - 1, z)
    );
  }

  // Sets a voxel on fire if it can burn.
  function ignite(x, y, z, heat) {
    // What burnt down before is among the changes.
    if (terrain.isJoining) return;
    if (FLAMMABLE[getVoxel(world, x, y, z)] === 0) return;
    const key = x + size.x * (z + size.z * y);
    if (
      burning.has(key) ||
      isUnderLiquid(world.level, x, y, z) ||
      !isExposed(x, y, z)
    )
      return;
    const fire = pool.acquire();
    if (!fire) return;
    burning.add(key);
    fire.x = x;
    fire.y = y;
    fire.z = z;
    fire.key = key;
    fire.heat = heat;
    fire.age = 0;
    fire.life = 110 + hash3(x, y, z) * 190;
  }

  function coolEmber() {
    const at = firstEmber * 4;
    setVoxelLater(
      world,
      embers[at],
      embers[at + 1],
      embers[at + 2],
      MAT.EMBER,
      MAT.CHAR
    );
    firstEmber = (firstEmber + 1) % MAX_EMBERS;
    emberCount--;
  }

  // What a hot blast does to the rock around it.
  function scorch(x, y, z) {
    const material = getVoxel(world, x, y, z);
    if (FLAMMABLE[material] === 1) {
      ignite(x, y, z, SCORCH_HEAT);
      return;
    }
    if (material === MAT.EMBER || OPAQUE[material] === 0) return;
    if (DESTRUCTIBLE[material] === 0) return;
    const patch = hash3(x >> 1, (y >> 1) + 53, z >> 1);
    if (patch > EMBER_SHARE || isUnderLiquid(world.level, x, y, z)) {
      setVoxel(world, x, y, z, MAT.CHAR);
      return;
    }
    if (emberCount === MAX_EMBERS) coolEmber();
    const at = ((firstEmber + emberCount) % MAX_EMBERS) * 4;
    embers[at] = x;
    embers[at + 1] = y;
    embers[at + 2] = z;
    embers[at + 3] = tick + EMBER_STEPS;
    emberCount++;
    setVoxel(world, x, y, z, MAT.EMBER);
  }

  // Follows from the place and the age of the fire, so that it burns much the
  // same way on every computer.
  function spread({ x, y, z, heat, age }) {
    for (let i = 0; i < 3; i++) {
      const roll = age * 3 + i;
      ignite(
        x + Math.round((hash3(x + roll, y, z) - 0.5) * 5),
        y + Math.round((hash3(x, y + roll, z) - 0.5) * 4 + 0.5),
        z + Math.round((hash3(x, y, z + roll) - 0.5) * 5),
        heat - 1
      );
    }
  }

  function burnOut({ x, y, z, key }) {
    burning.delete(key);
    const material = getVoxel(world, x, y, z);
    if (FLAMMABLE[material] === 0) return;
    terrain.replace(x, y, z, material, ASHES[material]);
    const hanging = getVoxel(world, x, y - 1, z);
    if (hanging === MAT.CREEPER) {
      terrain.replace(x, y - 1, z, hanging, 0);
    }
    if (ASHES[material] === 0) onBurnt(x, y, z);
  }

  function drawFire({ x, y, z }) {
    spot.set(x + 0.5, y + 0.9, z + 0.5);
    if (nearestDistance(viewers, spot) > SIGHT) return;
    particles.emit(
      spot.x + jitter(1),
      spot.y,
      spot.z + jitter(1),
      jitter(3),
      5 + Math.random() * 5,
      jitter(3),
      FLAME,
      0.7 + Math.random() * 0.7
    );
    const roll = Math.random();
    if (roll < 0.12) {
      particles.emit(spot.x, spot.y + 1.5, spot.z, 0, 5, 0, SMOKE, 1);
    } else if (roll < 0.3) {
      particles.emit(spot.x, spot.y, spot.z, jitter(9), 8, jitter(9), SPARK, 1);
    }
  }

  function burnShips({ x, y, z }) {
    spot.set(x + 0.5, y + FLAME_HEIGHT, z + 0.5);
    for (const { rocket, physics } of ships) {
      const distanceSq = spot.distanceToSquared(rocket.position);
      if (distanceSq < SHIP_REACH * SHIP_REACH) {
        physics.ignite(SHIP_BURN_SECONDS);
      }
    }
  }

  // Lets a few of the fires flicker on the walls and crackle.
  function flicker() {
    const { active } = pool;
    if (active.length === 0) return;
    const { x, y, z } = active[Math.floor(Math.random() * active.length)];
    spot.set(x + 0.5, y + 3, z + 0.5);
    if (nearestDistance(viewers, spot) > SIGHT) return;
    const strength = 1.6 + 2.4 * Math.min(1, active.length / 60);
    lights.flash(spot, 0xff8a30, strength, 34, 0.35);
    sounds.crackle(spot);
  }

  // Whether something burns this close.
  function isBurningNear({ x, y, z }, reach) {
    for (const fire of pool.active) {
      const dx = fire.x + 0.5 - x;
      const dy = fire.y + 0.5 - y;
      const dz = fire.z + 0.5 - z;
      if (dx * dx + dy * dy + dz * dz < reach * reach) return true;
    }
    return false;
  }

  // Once per physics step.
  function update() {
    tick++;
    for (let i = pool.active.length - 1; i >= 0; i--) {
      const fire = pool.active[i];
      fire.age++;
      if (fire.age >= fire.life) {
        burnOut(fire);
        pool.release(i);
        continue;
      }
      burnShips(fire);
      if ((fire.key + tick) % FLAME_STEPS === 0) drawFire(fire);
      if (fire.heat > 0 && fire.age % SPREAD_STEPS === 0) spread(fire);
    }
    if (tick % 8 === 0) flicker();
    while (emberCount > 0 && embers[firstEmber * 4 + 3] <= tick) coolEmber();
  }

  return {
    ignite: ignite,
    scorch: scorch,
    isBurningNear: isBurningNear,
    update: update,
  };
}
