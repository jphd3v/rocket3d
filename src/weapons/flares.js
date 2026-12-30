import * as THREE from 'three';
import { clamp01 } from '../math.js';
import { createPool } from '../pool.js';
import { BOLT } from '../render/bolts.js';
import { LOOK } from '../render/particles.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { createId, NEWS } from './news.js';

export const FLARES = {
  id: 'flares',
  fireIntervalMs: 10000,
  kick: 0,
  recoil: 0,
  shake: 0.08,
  create: createFlares,
};

const COUNT = 6;
const MAX_VOLLEYS = 2;
// All per physics step.
const LIFE_STEPS = 135;
const FADE_STEPS = 35;
const SPREAD = 0.62;
const RISE = 0.28;
const SLOWDOWN = 0.965;
const FALL = 0.006;
const TAIL_ROOM = 5;
// How much of the ship's own speed they take along.
const DRIFT = 0.55;

const COLOR = [7, 3.4, 1.1];
const SMOKE = {
  look: LOOK.MIST,
  color: [0.9, 0.82, 0.78],
  alpha: 0.4,
  size: 0.4,
  growth: 1.6,
  gravity: -1,
  drag: 2,
  life: 0.9,
};
const SPARK = {
  look: LOOK.SPARK,
  color: [5, 2.6, 0.7],
  alpha: 1,
  size: 0.16,
  growth: 0,
  gravity: 14,
  drag: 1,
  life: 0.5,
};

// Burning lights that spread out behind the ship. Missiles that follow it turn to
// them instead, see pursuit.js. Their ways follow from where the volley begins, so
// that they are the same at every computer.
function createFlares(kit, tell) {
  const { gunnery, world, bolts, particles, lights, sounds, pursuit } = kit;
  const next = new THREE.Vector3();
  const drift = new THREE.Vector3();
  const pool = createPool(MAX_VOLLEYS, function () {
    return {
      id: 0,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      age: 0,
      flares: Array.from({ length: COUNT }, function () {
        return {
          ship: kit.ship,
          position: new THREE.Vector3(),
          velocity: new THREE.Vector3(),
        };
      }),
    };
  });

  function release(index) {
    for (const flare of pool.active[index].flares) {
      pursuit.flares.splice(pursuit.flares.indexOf(flare), 1);
    }
    pool.release(index);
  }

  function drop(id, position, velocity) {
    if (pool.active.length === MAX_VOLLEYS) release(0);
    const volley = pool.acquire();
    volley.id = id;
    volley.position.copy(position);
    volley.velocity.copy(velocity);
    volley.age = 0;
    volley.flares.forEach(function (flare, i) {
      const angle = (i / COUNT) * Math.PI * 2;
      flare.position.copy(position);
      flare.velocity
        .set(Math.cos(angle) * SPREAD, RISE, Math.sin(angle) * SPREAD)
        .add(velocity);
      pursuit.flares.push(flare);
    });
    lights.flash(position, 0xffb060, 4, 50, 0.5);
    sounds.flares(position);
    return volley;
  }

  function burn({ position, velocity }, age, seed) {
    next.copy(position).add(velocity);
    if (raycastVoxelSegment(world, position, next)) velocity.set(0, 0, 0);
    else position.copy(next);
    velocity.multiplyScalar(SLOWDOWN);
    velocity.y -= FALL;
    const heat = clamp01((LIFE_STEPS - age) / FADE_STEPS);
    const radius = (1 + 0.35 * Math.random()) * heat;
    bolts.add(BOLT.COMET, position, position, velocity, radius, COLOR, seed);
    const { x, y, z } = position;
    if (age % 3 === 0) particles.emit(x, y, z, 0, 1, 0, SMOKE, 1);
    if (age % 5 === 0) {
      const vx = (Math.random() - 0.5) * 9;
      const vz = (Math.random() - 0.5) * 9;
      particles.emit(x, y, z, vx, 4, vz, SPARK, 1);
    }
  }

  return {
    fire: function () {
      next
        .copy(kit.ship.rocket.position)
        .addScaledVector(gunnery.forward, -TAIL_ROOM);
      drift.copy(kit.getDrift()).multiplyScalar(DRIFT);
      tell(NEWS.BEGINS, drop(createId(), next, drift));
    },
    follow: function (_, { id, position, velocity }) {
      drop(id, position, velocity);
    },
    clear: function () {
      while (pool.active.length > 0) release(0);
    },
    update: function () {
      for (let i = pool.active.length - 1; i >= 0; i--) {
        const volley = pool.active[i];
        volley.age++;
        if (volley.age > LIFE_STEPS) release(i);
        else {
          volley.flares.forEach(function (flare, k) {
            burn(flare, volley.age, k / COUNT);
          });
        }
      }
    },
  };
}
