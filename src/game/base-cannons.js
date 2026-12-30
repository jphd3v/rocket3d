import * as THREE from 'three';
import { clamp, distanceSqToSegment } from '../math.js';
import { createPool } from '../pool.js';
import { BOLT } from '../render/bolts.js';
import { LOOK } from '../render/particles.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { createBoxGeometry } from './box-geometry.js';
import { TEAM_LIVERIES } from './liveries.js';

const MAX_SHELLS = 48;
// From the edge of the pad, how large the parts below are drawn, and where the
// turret turns.
const EDGE = 3.5;
const SCALE = 1.35;
const JOINT = 4;
const MUZZLE = 9;
const RANGE = 95;
const LOOK_STEPS = 18;
// Slow enough to outrun it by flying past.
const TURN = 0.022;
const AIM_ERROR = 0.07;
const SPREAD = 0.035;
const SALVO = 3;
const SHELL_GAP = 9;
const PAUSE_STEPS = 150;
const SHELL_SPEED = 2.9;
const SHELL_LIFE = 42;
const SHELL_DAMAGE = 4;
const SHELL_IMPACT = 0.3;
const SHELL_COLOR = [5, 3.2, 1.2];
const HULL_RADIUS = 4;

// How many shots break it, how much a blast counts, and how long a shot that
// flies through or a stream takes to count again.
const TOUGHNESS = 6;
const BLAST_WORTH = 3;
const HIT_RADIUS = 3.6;
const HIT_PAUSE = 4;
// Its crew needs so long to set it up for a team, and to mend it.
const SET_UP_STEPS = 1800;
const MEND_STEPS = 1500;

const DARK = 0x2a2030;
const FREE_COLOR = 0x9aa4b0;
const SHINE = 0x2c2024;
const DROOP = -0.35;
const FOOT = [
  [0, 0.6, 0, 5.4, 1.2, 5.4, DARK],
  [0, 2.2, 0, 3, 2.4, 3],
];
const HEAD = [
  [0, 0, 0, 4, 2.6, 3.6],
  [0, 0, -2.2, 2.4, 1.8, 1.2, DARK],
  [-1.1, 0.2, 4, 0.9, 0.9, 5.6, DARK],
  [1.1, 0.2, 4, 0.9, 0.9, 5.6, DARK],
];
const SMOKE = {
  look: LOOK.MIST,
  color: [0.16, 0.14, 0.18],
  alpha: 0.8,
  size: 1.2,
  growth: 2.4,
  gravity: 3,
  drag: 0.8,
  life: 1.6,
};
const STAR = {
  look: LOOK.STAR,
  color: [3.4, 2.4, 1.2],
  alpha: 1,
  size: 4,
  growth: 0.5,
  gravity: 0,
  drag: 0,
  life: 0.1,
};

function turnTowards(angle, goal) {
  const off = Math.atan2(Math.sin(goal - angle), Math.cos(goal - angle));
  return angle + clamp(off, -TURN, TURN);
}

// A cannon on the pad of each base, which shoots at ships that come near as long
// as the base has guards. It can be broken for a while. Gives each base its
// `cannon`: { position, isWorking }.
//
// options: bases (the list of bases.js), stage, ships, sounds
export function createBaseCannons(options) {
  const { bases, stage, ships, sounds } = options;
  const { world, particles, bolts, scene } = stage;
  const spot = new THREE.Vector3();
  const next = new THREE.Vector3();
  const stray = new THREE.Vector3();
  const shells = createPool(MAX_SHELLS, function () {
    return {
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      keeper: null,
      post: null,
      age: 0,
    };
  });
  const foot = createBoxGeometry(FOOT);
  const head = createBoxGeometry(HEAD);
  const cannons = bases.map(createCannon);

  function createCannon(base) {
    const { x, y, z, radius } = base.pad;
    const material = new THREE.MeshLambertMaterial({
      emissive: SHINE,
      vertexColors: true,
    });
    const model = new THREE.Mesh(foot, material);
    const turret = new THREE.Mesh(head, material);
    // On the side that faces the middle of the level, where most ships come from.
    const yaw = Math.atan2(world.size.x / 2 - x, world.size.z / 2 - z);
    const reach = radius - EDGE;
    model.position.set(
      x + Math.sin(yaw) * reach,
      y + 1,
      z + Math.cos(yaw) * reach
    );
    turret.position.y = JOINT;
    turret.rotation.order = 'YXZ';
    model.scale.setScalar(SCALE);
    model.add(turret);
    scene.add(model);
    const cannon = {
      base: base,
      position: model.position.clone().setY(y + 1 + JOINT * SCALE),
      isWorking: false,
      turret: turret,
      material: material,
      yaw: yaw,
      pitch: DROOP,
      team: null,
      // Steps until it works.
      idle: 0,
      damage: 0,
      lastHit: 0,
      target: null,
      shellsLeft: SALVO,
      timer: 0,
    };
    base.cannon = cannon;
    return cannon;
  }

  function setUp(cannon) {
    const { owner } = cannon.base;
    cannon.team = owner;
    cannon.idle = SET_UP_STEPS;
    cannon.damage = 0;
    cannon.target = null;
    cannon.material.color.set(owner ? TEAM_LIVERIES[owner].hull : FREE_COLOR);
  }

  function findTarget({ team, position }) {
    let nearest = null;
    let least = RANGE;
    for (const ship of ships) {
      if (ship.team === team || !ship.physics.state.active) continue;
      const distance = ship.rocket.position.distanceTo(position);
      if (distance >= least) continue;
      if (raycastVoxelSegment(world, position, ship.rocket.position)) continue;
      nearest = ship;
      least = distance;
    }
    return nearest;
  }

  function fire(cannon) {
    const shell = shells.acquire();
    if (!shell) return;
    const { position, yaw, pitch, base } = cannon;
    const flat = Math.cos(pitch);
    shell.velocity
      .set(Math.sin(yaw) * flat, Math.sin(pitch), Math.cos(yaw) * flat)
      .add(stray.randomDirection().multiplyScalar(SPREAD))
      .setLength(SHELL_SPEED);
    shell.position
      .copy(position)
      .addScaledVector(shell.velocity, MUZZLE / SHELL_SPEED);
    shell.keeper = base.keeper;
    shell.post = base.pad;
    shell.age = 0;
    const { x, y, z } = shell.position;
    particles.emit(x, y, z, 0, 0, 0, STAR, 1);
    sounds.cannon(position);
  }

  // Follows its target and fires a salvo when it points there.
  function fight(cannon) {
    const { target, position } = cannon;
    const { state, movementScale } = target.physics;
    const distance = target.rocket.position.distanceTo(position);
    spot
      .copy(target.rocket.position)
      .addScaledVector(state.velocity, (distance / SHELL_SPEED) * movementScale)
      .sub(position);
    const yaw = Math.atan2(spot.x, spot.z);
    const pitch = Math.atan2(spot.y, Math.hypot(spot.x, spot.z));
    cannon.yaw = turnTowards(cannon.yaw, yaw);
    cannon.pitch = turnTowards(cannon.pitch, pitch);
    if (--cannon.timer > 0) return;
    const off = Math.abs(Math.sin(yaw - cannon.yaw)) * Math.cos(pitch);
    if (off > AIM_ERROR || Math.abs(pitch - cannon.pitch) > AIM_ERROR) return;
    fire(cannon);
    cannon.timer = SHELL_GAP;
    if (--cannon.shellsLeft > 0) return;
    cannon.shellsLeft = SALVO;
    cannon.timer = PAUSE_STEPS;
  }

  function rest(cannon) {
    cannon.pitch = turnTowards(cannon.pitch, cannon.isWorking ? 0.3 : DROOP);
    if (cannon.damage < TOUGHNESS || cannon.idle % 8 !== 0) return;
    const { x, y, z } = cannon.position;
    particles.emit(x, y + 1, z, 0, 5, 0, SMOKE, 1);
  }

  function work(cannon, tick) {
    if (cannon.team !== cannon.base.owner) setUp(cannon);
    // Nobody sets it up or mends it while the base is attacked.
    const canWork = cannon.team && cannon.base.alarm === 0;
    if (canWork && cannon.idle > 0 && --cannon.idle === 0) cannon.damage = 0;
    cannon.isWorking = cannon.team !== null && cannon.idle === 0;
    if (!cannon.isWorking) cannon.target = null;
    else if (tick % LOOK_STEPS === 0) cannon.target = findTarget(cannon);
    if (cannon.target) fight(cannon);
    else rest(cannon);
  }

  function hit(cannon, shooter, worth) {
    if (!cannon.isWorking || shooter.team === cannon.team) return;
    cannon.damage += worth;
    if (cannon.damage < TOUGHNESS) return;
    cannon.isWorking = false;
    cannon.idle = MEND_STEPS;
    world.onExplosion(cannon.position, 0.6);
    sounds.explosion(cannon.position, 0.6);
  }

  // Returns true when the shell is spent.
  function fly(shell) {
    const { position, velocity, keeper, post } = shell;
    next.copy(position).add(velocity);
    world.onProjectileStep(position, next);
    if (raycastVoxelSegment(world, position, next)) {
      particles.emit(position.x, position.y, position.z, 0, 0, 0, STAR, 0.7);
      return true;
    }
    for (const ship of ships) {
      const { physics, rocket } = ship;
      if (ship.team === keeper.team || !physics.state.active) continue;
      const distanceSq = distanceSqToSegment(rocket.position, position, next);
      if (distanceSq > HULL_RADIUS * HULL_RADIUS) continue;
      physics.hurt(SHELL_DAMAGE, SHELL_IMPACT, 'CANNON', keeper, post);
      particles.emit(next.x, next.y, next.z, 0, 0, 0, STAR, 1.2);
      return true;
    }
    spot.copy(position);
    position.copy(next);
    bolts.add(BOLT.TRACER, position, spot, velocity, 0.55, SHELL_COLOR, 0);
    return ++shell.age > SHELL_LIFE;
  }

  let tick = 0;

  return {
    // As a bystander of the weapons, see createWeapons.
    strike: function (start, end, shooter) {
      for (const cannon of cannons) {
        if (tick - cannon.lastHit < HIT_PAUSE) continue;
        const distanceSq = distanceSqToSegment(cannon.position, start, end);
        if (distanceSq > HIT_RADIUS * HIT_RADIUS) continue;
        cannon.lastHit = tick;
        hit(cannon, shooter, 1);
      }
    },
    blast: function (position, radius, shooter) {
      for (const cannon of cannons) {
        if (cannon.position.distanceTo(position) > radius) continue;
        hit(cannon, shooter, BLAST_WORTH);
      }
    },
    // Once per physics step.
    step: function () {
      tick++;
      for (const cannon of cannons) work(cannon, tick);
      for (let i = shells.active.length - 1; i >= 0; i--) {
        if (fly(shells.active[i])) shells.release(i);
      }
    },
    // Once per frame.
    draw: function () {
      for (const { turret, yaw, pitch } of cannons) {
        turret.rotation.set(-pitch, yaw, 0);
      }
    },
    reset: function () {
      shells.clear();
      cannons.forEach(setUp);
    },
  };
}
