import * as THREE from 'three';
import { lerp, smoothstep } from '../math.js';
import { BOLT } from '../render/bolts.js';
import { LOOK } from '../render/particles.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { NEWS, PATIENCE_STEPS } from './news.js';

export const BLACK_HOLE = {
  id: 'black-hole',
  label: 'BLACK HOLE',
  hint: 'Swallows rock, soldiers and pilots. Stay away',
  meters: { power: 1, rate: 0.05, range: 0.5, dig: 1 },
  fireIntervalMs: 22000,
  kick: 1.6,
  recoil: 1.5,
  shake: 0.3,
  create: createBlackHoleThrower,
};

// The seed flies out, slows down and opens at the latest after so many steps.
const SPEED = 2.2;
const SLOWDOWN = 0.975;
const SEED_STEPS = 52;
const WALL_ROOM = 5;
const SEED_COLOR = [2.2, 0.7, 3.6];
const LIGHT = 0xb070ff;

const RADIUS = 6;
const REACH = 150;
const PULL = 0.24;
const OPEN_STEPS = 240;
const GROW_STEPS = 34;
const SHRINK_STEPS = 16;
const CRUSH_STEPS = 6;
const CRUSH_DAMAGE = 13;

const BITE_STEPS = 3;
const BITE_REACH = 80;
const BITE = 4.6;
const BITE_RUBBLE = { count: 42, jet: 0.45, burst: 0, spray: 0.3, big: 0.25 };

const BURST_CRATER = 20;
const BURST_RUBBLE = { count: 120, jet: 0, burst: 1.1, spray: 0.4, big: 0.3 };
const BURST_RADIUS = 48;
const BURST_DAMAGE = 40;
const BURST_FORCE = 4;
const BURST_STRENGTH = 2.6;

const SPARK = {
  look: LOOK.SPARK,
  color: [2.4, 0.9, 3.8],
  alpha: 1,
  size: 0.2,
  growth: 0,
  gravity: 0,
  drag: 1.5,
  life: 0.5,
};

// Throws a seed that opens into a black hole. It tears rock out of the walls,
// drags everything in, and bursts after a few seconds. A ship has one at most,
// because the next one takes much longer to load.
function createBlackHoleThrower(kit, tell) {
  const { gunnery, world, terrain, bolts, particles, lights, sounds, ship } =
    kit;
  const { effects } = kit;
  const position = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  const next = new THREE.Vector3();
  const tail = new THREE.Vector3();
  const hole = kit.elements.addBlackHole({
    position: [0, 0, 0],
    radius: 0,
    reach: REACH,
    pull: PULL,
    hot: [0.8, 0.45, 1],
    cool: [0.4, 0.12, 0.8],
    crush: crush,
  });
  // There is only one, so it needs no number.
  const shot = { id: 0, position: position, velocity: velocity, struck: null };
  // How much longer to wait for news from the computer that threw it.
  const patience = kit.isShow ? PATIENCE_STEPS : 0;
  let isFlying = false;
  let isOpen = false;
  let age = 0;

  function crush(target) {
    if (age % CRUSH_STEPS !== 0) return;
    const attacker = target.team === ship.team ? null : ship;
    target.physics.hurt(
      CRUSH_DAMAGE * kit.power,
      0.2,
      BLACK_HOLE.label,
      attacker
    );
  }

  function open() {
    isFlying = false;
    isOpen = true;
    age = 0;
    hole.center.copy(position);
    lights.flash(position, LIGHT, 14, 70, 0.5);
    sounds.blackHole(position);
    tell(NEWS.CHANGES, shot);
  }

  function fly() {
    age++;
    next.copy(position).add(velocity);
    // Stops short of a wall, so that the hole has room on all sides.
    tail.copy(velocity).setLength(WALL_ROOM).add(next);
    const isHit = gunnery.strike(position, next, 0, 0, 0) !== null;
    const isBlocked = isHit || raycastVoxelSegment(world, position, tail);
    if (isBlocked && !kit.isShow) {
      open();
      return;
    }
    position.copy(next);
    velocity.multiplyScalar(SLOWDOWN);
    if (age >= SEED_STEPS + patience) {
      open();
      return;
    }
    tail.copy(position).addScaledVector(velocity, -4);
    const radius = 0.9 + 0.25 * Math.sin(age * 0.9);
    bolts.add(BOLT.COMET, position, tail, velocity, radius, SEED_COLOR, 0.4);
    particles.burst(position, SPARK, 1, 1, 12, 1);
    if (age % 5 === 0) lights.flash(position, LIGHT, 3, 34, 0.16);
  }

  // Tears a piece out of a wall in sight.
  function bite() {
    next
      .randomDirection()
      .multiplyScalar(BITE_REACH * lerp(0.5, 1, age / OPEN_STEPS))
      .add(position);
    const hit = raycastVoxelSegment(world, position, next);
    if (!hit) return;
    terrain.blast(hit.voxelX, hit.voxelY, hit.voxelZ, BITE, {
      normal: hit.normal,
      rubble: BITE_RUBBLE,
    });
  }

  function burst() {
    tell(NEWS.ENDS, shot);
    isOpen = false;
    hole.setRadius(0);
    terrain.blast(
      Math.floor(position.x),
      Math.floor(position.y),
      Math.floor(position.z),
      BURST_CRATER,
      { heat: 0.3, rubble: BURST_RUBBLE }
    );
    world.onExplosion(position, BURST_STRENGTH);
    effects.pop(position, SEED_COLOR, LIGHT, 5);
    sounds.shipExplosion(position);
    gunnery.blast(position, BURST_RADIUS, BURST_DAMAGE, BURST_FORCE);
  }

  function rage() {
    age++;
    if (age >= OPEN_STEPS + patience) {
      burst();
      return;
    }
    const left = Math.max(0, OPEN_STEPS - age);
    const size =
      smoothstep(0, GROW_STEPS, age) * smoothstep(0, SHRINK_STEPS, left);
    hole.setRadius(RADIUS * Math.max(0.02, size));
    if (age > GROW_STEPS && age % BITE_STEPS === 0) bite();
    if (age % 6 === 0) lights.flash(position, LIGHT, 5 * size, 60, 0.2);
  }

  function launch() {
    isFlying = true;
    age = 0;
    sounds.missile(position);
  }

  return {
    fire: function () {
      position.copy(gunnery.muzzle);
      velocity
        .copy(gunnery.forward)
        .multiplyScalar(SPEED + gunnery.getOwnSpeed());
      launch();
      tell(NEWS.BEGINS, shot);
    },
    follow: function (news, told) {
      position.copy(told.position);
      velocity.copy(told.velocity);
      if (news === NEWS.BEGINS) launch();
      else if (news === NEWS.CHANGES) open();
      else burst();
    },
    clear: function () {
      isFlying = false;
      isOpen = false;
      hole.setRadius(0);
    },
    update: function () {
      if (isFlying) fly();
      else if (isOpen) rage();
    },
  };
}
