import * as THREE from 'three';
import { getSurfaceNormal } from '../hull-collision.js';
import { createPool } from '../pool.js';
import { BOLT } from '../render/bolts.js';
import { LOOK } from '../render/particles.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { getVoxel } from '../world/voxel-world.js';
import { createId, NEWS, PATIENCE_STEPS } from './news.js';

export const BOUNCER = {
  id: 'bouncer',
  label: 'BOUNCER',
  hint: 'Bounces off walls, stronger each time',
  meters: { power: 0.5, rate: 0.7, range: 0.8, dig: 0.5 },
  fireIntervalMs: 270,
  kick: 0.35,
  recoil: 0.45,
  shake: 0.08,
  create: createBouncer,
};

const MAX_BALLS = 14;
const SPEED = 2.2;
const LIFETIME = 230;
const MAX_BOUNCES = 7;
const RADIUS = 0.95;
const TAIL_STEPS = 4.5;
const DAMAGE = 10;
const DAMAGE_PER_BOUNCE = 4;
const BLAST_RADIUS = 9;
const BLAST_DAMAGE = 7;
const BLAST_FORCE = 0.7;
const BOUNCE_CRATER = 3.4;
const BURST_CRATER = 8;
const BOUNCE_RUBBLE = { count: 12, jet: 0.3, burst: 0, spray: 0.35, big: 0 };
const BURST_RUBBLE = { count: 30, jet: 0, burst: 0.7, spray: 0.15, big: 0.1 };
const COLOR = [0.9, 4.2, 0.55];
const LIGHT = 0x7dff5a;

const SPARK = {
  look: LOOK.SPARK,
  color: [1.2, 4, 0.7],
  alpha: 1,
  size: 0.16,
  growth: 0,
  gravity: 0,
  drag: 2,
  life: 0.5,
};

// Balls of plasma that bounce through the caves.
function createBouncer(kit, tell) {
  const { gunnery, world, terrain, bolts, particles, lights, effects, sounds } =
    kit;
  const next = new THREE.Vector3();
  const tail = new THREE.Vector3();
  const spot = new THREE.Vector3();
  const surface = new THREE.Vector3();
  const pool = createPool(MAX_BALLS, function () {
    return {
      id: 0,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      struck: null,
      age: 0,
      sinceBounce: 0,
      bounces: 0,
      seed: Math.random(),
    };
  });
  let tick = 0;

  function launch(id, position, velocity) {
    const ball = pool.acquire();
    if (!ball) return null;
    ball.id = id;
    ball.position.copy(position);
    ball.velocity.copy(velocity);
    ball.struck = null;
    ball.age = 0;
    ball.sinceBounce = 0;
    ball.bounces = 0;
    effects.muzzle(gunnery.muzzle, gunnery.forward, COLOR, 1.4);
    sounds.bouncer(gunnery.muzzle);
    return ball;
  }

  function burst(ball) {
    tell(NEWS.ENDS, ball);
    effects.pop(ball.position, COLOR, LIGHT, 1);
    sounds.pop(ball.position);
    terrain.blast(
      Math.floor(ball.position.x),
      Math.floor(ball.position.y),
      Math.floor(ball.position.z),
      BURST_CRATER,
      { rubble: BURST_RUBBLE }
    );
    gunnery.blast(ball.position, BLAST_RADIUS, BLAST_DAMAGE, BLAST_FORCE);
  }

  function bounce(ball, hit) {
    const { position, velocity } = ball;
    position.addScaledVector(velocity, Math.max(0, hit.distance - 0.6) / SPEED);
    spot.set(hit.voxelX + 0.5, hit.voxelY + 0.5, hit.voxelZ + 0.5);
    getSurfaceNormal(world, spot, surface.copy(hit.normal));
    // On rough rock the smoothed surface can face away from the ball.
    if (velocity.dot(surface) >= 0) surface.copy(hit.normal);
    velocity.addScaledVector(surface, -2 * velocity.dot(surface));
    velocity.setLength(SPEED);
    effects.hit(
      spot,
      hit.normal,
      getVoxel(world, hit.voxelX, hit.voxelY, hit.voxelZ),
      COLOR,
      1.5
    );
    terrain.blast(hit.voxelX, hit.voxelY, hit.voxelZ, BOUNCE_CRATER, {
      normal: hit.normal,
      rubble: BOUNCE_RUBBLE,
    });
    showBounce(ball);
    tell(NEWS.CHANGES, ball);
  }

  function showBounce(ball) {
    lights.flash(ball.position, LIGHT, 5, 34, 0.25);
    ball.bounces++;
    ball.sinceBounce = 0;
    sounds.bounce(ball.position, ball.bounces);
  }

  function draw(ball) {
    const { position, velocity } = ball;
    tail
      .copy(position)
      .addScaledVector(velocity, -Math.min(TAIL_STEPS, ball.sinceBounce));
    bolts.add(
      BOLT.COMET,
      position,
      tail,
      velocity,
      RADIUS * (1 + ball.bounces * 0.06),
      COLOR,
      ball.seed
    );
    if ((tick + ball.age) % 3 !== 0) return;
    particles.emit(
      position.x,
      position.y,
      position.z,
      velocity.x * 20 + (Math.random() - 0.5) * 9,
      velocity.y * 20 + (Math.random() - 0.5) * 9,
      velocity.z * 20 + (Math.random() - 0.5) * 9,
      SPARK,
      1
    );
  }

  // Returns true when the ball is spent.
  function fly(ball) {
    const { position, velocity } = ball;
    ball.age++;
    ball.sinceBounce++;
    next.copy(position).add(velocity);
    world.onProjectileStep(position, next);
    const damage = DAMAGE + DAMAGE_PER_BOUNCE * ball.bounces;
    ball.struck = gunnery.strike(position, next, damage, 0.4, 0.5);
    if (kit.isShow) {
      position.copy(next);
      draw(ball);
      return ball.age > LIFETIME + PATIENCE_STEPS;
    }
    if (ball.struck) {
      burst(ball);
      return true;
    }
    const hit = raycastVoxelSegment(world, position, next, 0.3);
    if (!hit) {
      position.copy(next);
    } else if (ball.bounces >= MAX_BOUNCES || hit.distance === 0) {
      burst(ball);
      return true;
    } else {
      bounce(ball, hit);
    }
    if (ball.age >= LIFETIME) {
      burst(ball);
      return true;
    }
    draw(ball);
    return false;
  }

  return {
    fire: function () {
      next.copy(gunnery.forward).multiplyScalar(SPEED);
      const ball = launch(createId(), gunnery.muzzle, next);
      if (ball) tell(NEWS.BEGINS, ball);
    },
    follow: function (news, { id, position, velocity }) {
      const known = pool.find(id);
      const ball = known || launch(id, position, velocity);
      if (!ball) return;
      ball.position.copy(position);
      ball.velocity.copy(velocity);
      if (news === NEWS.CHANGES) showBounce(ball);
      else if (news === NEWS.ENDS) {
        burst(ball);
        pool.release(pool.active.indexOf(ball));
      }
    },
    clear: pool.clear,
    update: function () {
      tick++;
      // The last ball lights the cave on its way.
      const newest = pool.active[pool.active.length - 1];
      if (newest && tick % 5 === 0) {
        lights.flash(newest.position, LIGHT, 2.6, 30, 0.16);
      }
      for (let i = pool.active.length - 1; i >= 0; i--) {
        if (fly(pool.active[i])) pool.release(i);
      }
    },
  };
}
