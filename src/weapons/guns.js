import * as THREE from 'three';
import { lerp } from '../math.js';
import { createPool } from '../pool.js';
import { BOLT } from '../render/bolts.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { getVoxel } from '../world/voxel-world.js';

export const BULLETS = {
  id: 'bullets',
  label: 'BULLETS',
  hint: 'Fast and precise',
  meters: { power: 0.3, rate: 1, range: 0.8, dig: 0.4 },
  fireIntervalMs: 70,
  kick: 0.035,
  recoil: 0.16,
  shake: 0.01,
  create: createBullets,
};

export const SHOTGUN = {
  id: 'shotgun',
  label: 'SHOTGUN',
  hint: 'Brutal up close',
  meters: { power: 0.85, rate: 0.5, range: 0.35, dig: 0.6 },
  fireIntervalMs: 860,
  kick: 2.2,
  recoil: 1.5,
  shake: 0.45,
  create: createShotgun,
};

const TRACER = {
  color: [5, 3.6, 1.3],
  radius: 0.16,
  length: 3.6,
  speed: 5.2,
  range: 150,
  damage: 3.9,
  // Share of the damage that is left at the end of the range.
  farDamage: 0.7,
  impact: 0.12,
  force: 0.05,
  crater: 3.5,
  // Chips that spurt back out of the hole.
  rubble: { count: 12, jet: 0.6, burst: 0, spray: 0.2, big: 0 },
  hitScale: 0.7,
};
const PELLET = {
  color: [5, 1.9, 0.35],
  radius: 0.4,
  length: 7,
  speed: 4.8,
  range: 85,
  damage: 7.5,
  farDamage: 0.2,
  impact: 0.5,
  force: 0.16,
  crater: 4.6,
  // Gravel in all directions.
  rubble: { count: 14, jet: 0.35, burst: 0, spray: 0.7, big: 0.04 },
  hitScale: 1,
};
const INNER_PELLETS = 4;
const OUTER_PELLETS = 8;
const INNER_SPREAD = 0.07;
const OUTER_SPREAD = 0.16;

// Straight shots that fly until they hit something. `shot` is one of the
// tables above.
function createShots(kit, shot, limit) {
  const { gunnery, world, terrain, bolts, effects, sounds } = kit;
  const next = new THREE.Vector3();
  const tail = new THREE.Vector3();
  const spot = new THREE.Vector3();
  const pool = createPool(limit, function () {
    return {
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      distance: 0,
      seed: Math.random(),
    };
  });

  function draw(bullet) {
    const length = Math.min(shot.length, bullet.distance);
    tail
      .copy(bullet.position)
      .addScaledVector(bullet.velocity, -length / shot.speed);
    bolts.add(
      BOLT.TRACER,
      bullet.position,
      tail,
      bullet.velocity,
      shot.radius,
      shot.color,
      bullet.seed
    );
  }

  function hitTerrain(hit) {
    const { voxelX, voxelY, voxelZ } = hit;
    spot.set(voxelX + 0.5, voxelY + 0.5, voxelZ + 0.5);
    effects.hit(
      spot,
      hit.normal,
      getVoxel(world, voxelX, voxelY, voxelZ),
      shot.color,
      shot.hitScale
    );
    terrain.blast(voxelX, voxelY, voxelZ, shot.crater, {
      normal: hit.normal,
      rubble: shot.rubble,
    });
    effects.wisp(spot, hit.normal);
    sounds.ricochet(spot);
  }

  // Returns true when the bullet is spent.
  function fly(bullet) {
    const { position, velocity } = bullet;
    next.copy(position).add(velocity);
    world.onProjectileStep(position, next);
    const hit = raycastVoxelSegment(world, position, next);
    if (hit)
      next.copy(position).addScaledVector(velocity, hit.distance / shot.speed);
    const wear = lerp(1, shot.farDamage, bullet.distance / shot.range);
    const target = gunnery.strike(
      position,
      next,
      shot.damage * wear,
      shot.impact,
      shot.force
    );
    if (target) {
      effects.spark(next, shot.color, shot.hitScale);
      return true;
    }
    if (hit) {
      hitTerrain(hit);
      return true;
    }
    position.copy(next);
    bullet.distance += shot.speed;
    return bullet.distance >= shot.range;
  }

  return {
    launch: function (origin, direction) {
      const bullet = pool.acquire();
      if (!bullet) return;
      bullet.position.copy(origin);
      bullet.velocity.copy(direction).multiplyScalar(shot.speed);
      bullet.distance = 0;
    },
    update: function () {
      for (let i = pool.active.length - 1; i >= 0; i--) {
        const bullet = pool.active[i];
        if (fly(bullet)) pool.release(i);
        else draw(bullet);
      }
    },
  };
}

function createBullets(kit) {
  const { gunnery, effects, sounds } = kit;
  const shots = createShots(kit, TRACER, 40);

  return {
    fire: function () {
      shots.launch(gunnery.muzzle, gunnery.forward);
      effects.muzzleGlow(gunnery.muzzle, gunnery.forward);
      sounds.bullet(gunnery.muzzle);
    },
    update: shots.update,
  };
}

function createShotgun(kit) {
  const { gunnery, effects, sounds } = kit;
  const shots = createShots(
    kit,
    PELLET,
    2 * (1 + INNER_PELLETS + OUTER_PELLETS)
  );
  const direction = new THREE.Vector3();

  // One ring of pellets around the middle one.
  function fireRing(count, spread) {
    const turn = Math.random() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      gunnery.spread(
        turn + (i / count) * Math.PI * 2,
        spread * lerp(0.8, 1.2, Math.random()),
        direction
      );
      shots.launch(gunnery.muzzle, direction);
    }
  }

  return {
    fire: function () {
      shots.launch(gunnery.muzzle, gunnery.forward);
      fireRing(INNER_PELLETS, INNER_SPREAD);
      fireRing(OUTER_PELLETS, OUTER_SPREAD);
      effects.muzzle(gunnery.muzzle, gunnery.forward, PELLET.color, 3);
      effects.gunSmoke(gunnery.muzzle, gunnery.forward);
      sounds.shotgun(gunnery.muzzle);
    },
    update: shots.update,
  };
}
