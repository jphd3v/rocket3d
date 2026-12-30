import * as THREE from 'three';
import { createBoxGeometry } from '../game/box-geometry.js';
import { distanceSqToSegment } from '../math.js';
import { createPool } from '../pool.js';
import { BOLT } from '../render/bolts.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { createId, NEWS, PATIENCE_STEPS } from './news.js';

export const MINES = {
  id: 'mines',
  label: 'MINES',
  hint: 'Float behind you or stick to rock, and wait',
  meters: { power: 0.85, rate: 0.4, range: 0.15, dig: 0.7 },
  fireIntervalMs: 1800,
  kick: 0,
  recoil: 0,
  shake: 0.05,
  create: createMines,
};

const MAX_MINES = 6;
const TAIL_ROOM = 7;
const LAY_SPEED = 0.45;
const SLOWDOWN = 0.95;
const WALL_ROOM = 1.6;
// Steps until a mine is live, and until it gives up waiting.
const ARM_STEPS = 45;
const LIFE_STEPS = 5400;
const TRIGGER_REACH = 14;
const FUSE_STEPS = 18;
// How often a mine is told again, for those who have come later.
const STEPS_PER_NEWS = 300;
// A mine that is shot, or caught in a blast.
const SHOT_REACH = 3;
const CHAIN_STEPS = 7;

const CRATER = 14;
const RUBBLE = { count: 80, jet: 0, burst: 0.8, spray: 0.3, big: 0.3 };
const BLAST_RADIUS = 23;
const BLAST_DAMAGE = 48;
const BLAST_FORCE = 3;

const DARK = 0x2a2030;
const WAITING = [3.4, 1.6, 0.3];
const TRIGGERED = [6, 0.6, 0.4];
const STILL = new THREE.Vector3();
const BODY = [
  [0, 0, 0, 2.2, 2.2, 2.2],
  [0, 0, 0, 2.7, 1.3, 1.3],
  [0, 0, 0, 1.3, 1.3, 2.7],
  [0, 0, 0, 1.3, 2.7, 1.3],
  [0, 0, 0, 4, 0.5, 0.5, DARK],
  [0, 0, 0, 0.5, 4, 0.5, DARK],
  [0, 0, 0, 0.5, 0.5, 4, DARK],
];

// Bombs that wait for somebody to come close. They go off one after the other
// when they are laid side by side, and spare their owner only until then. An
// enemy who shoots one turns it against the owner's team.
function createMines(kit, tell) {
  const { gunnery, world, terrain, bolts, lights, sounds, elements, targets } =
    kit;
  const geometry = createBoxGeometry(BODY);
  const material = new THREE.MeshLambertMaterial({
    color: kit.ship.livery.hull,
    emissive: 0x2c2024,
    vertexColors: true,
  });
  const pool = createPool(MAX_MINES, function () {
    const model = new THREE.Mesh(geometry, material);
    model.visible = false;
    kit.scene.add(model);
    return {
      id: 0,
      model: model,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      struck: null,
      age: 0,
      // Steps until it goes off, or -1.
      fuse: -1,
      // The enemy whose shot sets it off, or null.
      target: null,
    };
  });
  const ahead = new THREE.Vector3();
  const place = new THREE.Vector3();
  const push = new THREE.Vector3();

  function lay(id, position, velocity) {
    if (pool.active.length === MAX_MINES) explode(0);
    const mine = pool.acquire();
    mine.id = id;
    mine.position.copy(position);
    mine.velocity.copy(velocity);
    mine.age = 0;
    mine.fuse = -1;
    mine.target = null;
    mine.model.visible = true;
    sounds.mine(position);
    return mine;
  }

  function light(mine, steps) {
    if (mine.fuse < 0 || mine.fuse > steps) mine.fuse = steps;
  }

  function drift(mine) {
    const { position, velocity } = mine;
    // One in the grip of a black hole goes off.
    if (!elements.attract(position, velocity)) light(mine, 0);
    if (velocity.lengthSq() < 0.0001) return;
    ahead
      .copy(velocity)
      .setLength(velocity.length() + WALL_ROOM)
      .add(position);
    if (raycastVoxelSegment(world, position, ahead)) velocity.set(0, 0, 0);
    position.add(velocity);
    velocity.multiplyScalar(SLOWDOWN);
  }

  function isAnybodyNear({ position }) {
    for (const { rocket, physics } of targets) {
      if (!physics.state.active) continue;
      if (
        rocket.position.distanceToSquared(position) <
        TRIGGER_REACH * TRIGGER_REACH
      ) {
        return true;
      }
    }
    return false;
  }

  function explode(index) {
    const mine = pool.active[index];
    const { model, position, target } = mine;
    tell(NEWS.ENDS, mine);
    model.visible = false;
    pool.release(index);
    terrain.blast(
      Math.floor(position.x),
      Math.floor(position.y),
      Math.floor(position.z),
      CRATER,
      { heat: 0.4, rubble: RUBBLE }
    );
    world.onExplosion(position, 1);
    sounds.explosion(position, 1);
    gunnery.blast(position, BLAST_RADIUS, BLAST_DAMAGE, BLAST_FORCE, target);
  }

  function blink(mine) {
    const { position, age, fuse } = mine;
    const isLit = fuse >= 0 ? fuse % 6 < 3 : age % 60 < 10;
    if (!isLit || age < ARM_STEPS) return;
    const color = fuse >= 0 ? TRIGGERED : WAITING;
    const radius = fuse >= 0 ? 2.6 : 1.7;
    bolts.add(BOLT.COMET, position, position, STILL, radius, color, 0.3);
    if (age % 60 === 0) lights.flash(position, 0xffa040, 3, 26, 0.25);
  }

  function warn(mine) {
    light(mine, FUSE_STEPS);
    sounds.mineAlarm(mine.position);
  }

  // Returns true when it goes off.
  function wait(mine) {
    mine.age++;
    drift(mine);
    blink(mine);
    if (kit.isShow) {
      if (mine.fuse > 0) mine.fuse--;
      return mine.age > LIFE_STEPS + PATIENCE_STEPS;
    }
    if (mine.age % STEPS_PER_NEWS === 0) tell(NEWS.BEGINS, mine);
    if (mine.age > LIFE_STEPS) light(mine, 0);
    if (mine.fuse >= 0) return mine.fuse-- === 0;
    if (mine.age > ARM_STEPS && isAnybodyNear(mine)) {
      warn(mine);
      tell(NEWS.CHANGES, mine);
    }
    return false;
  }

  function ignite(mine, steps, shooter) {
    light(mine, steps);
    if (shooter.team !== kit.ship.team) mine.target = shooter;
  }

  // Whose mine it is decides about it, also when others shoot at it.
  const crowd = {
    strike: function (start, end, shooter) {
      for (const mine of pool.active) {
        if (mine.age < ARM_STEPS) continue;
        const distanceSq = distanceSqToSegment(mine.position, start, end);
        if (distanceSq < SHOT_REACH * SHOT_REACH) ignite(mine, 1, shooter);
      }
    },
    blast: function (position, radius, shooter) {
      for (const mine of pool.active) {
        if (mine.position.distanceTo(position) < radius) {
          ignite(mine, CHAIN_STEPS, shooter);
        }
      }
    },
  };
  if (!kit.isShow) kit.bystanders.push(crowd);

  return {
    fire: function () {
      place
        .copy(kit.ship.rocket.position)
        .addScaledVector(gunnery.forward, -TAIL_ROOM);
      push
        .copy(kit.getDrift())
        .multiplyScalar(0.25)
        .addScaledVector(gunnery.forward, -LAY_SPEED);
      tell(NEWS.BEGINS, lay(createId(), place, push));
    },
    follow: function (news, { id, position, velocity, target }) {
      const mine = pool.find(id) || lay(id, position, velocity);
      mine.position.copy(position);
      mine.velocity.copy(velocity);
      mine.target = target;
      if (news === NEWS.CHANGES) warn(mine);
      else if (news === NEWS.ENDS) explode(pool.active.indexOf(mine));
    },
    clear: function () {
      for (const { model } of pool.active) model.visible = false;
      pool.clear();
    },
    update: function () {
      for (let i = pool.active.length - 1; i >= 0; i--) {
        if (wait(pool.active[i])) explode(i);
      }
    },
    // Once per frame. `progress` 0..1 leads from the previous step to the last.
    draw: function (progress) {
      for (const { model, position, velocity, age } of pool.active) {
        model.position.copy(position).addScaledVector(velocity, progress - 1);
        model.rotation.set(age * 0.006, age * 0.011, 0);
      }
    },
  };
}
