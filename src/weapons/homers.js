import * as THREE from 'three';
import { BUBBLE } from '../game/splashes.js';
import { clamp, lerp } from '../math.js';
import { createPool } from '../pool.js';
import { BOLT } from '../render/bolts.js';
import { LOOK } from '../render/particles.js';
import { transformRocketLocalPoint } from '../rocket-orientation.js';
import { ROCKET_TARGET_ANCHOR } from '../rocket-voxels.js';
import { STEP_SECONDS } from '../time-step.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { isUnderWater } from '../world/liquids.js';
import { createId, NEWS, PATIENCE_STEPS } from './news.js';

// How often its course is told.
const STEPS_PER_NEWS = 6;
// The share of the way that it moves to the place that is told, so that it
// doesn't jump.
const CORRECTION = 0.35;
const CRATER_HEAT = 0.55;
// Water takes away a part of the speed, but never so much that a ship escapes
// without its turbo. How much of the difference is made up in each step.
const WATER_PACE = 0.7;
const PACE_RISE = 0.06;
// How close a missile comes to a flare before it goes off.
const LURE_FUSE = 3;

const FIRE = {
  look: LOOK.FLAME,
  color: [3.6, 1.3, 0.2],
  alpha: 1,
  size: 0.42,
  growth: 0.3,
  gravity: 0,
  drag: 1,
  life: 0.2,
};
function createModels(scene) {
  const body = new THREE.CylinderGeometry(0.12, 0.18, 0.82, 8);
  const nose = new THREE.ConeGeometry(0.17, 0.34, 8);
  const flare = new THREE.OctahedronGeometry(0.28, 0);
  // The models fly along +z.
  body.rotateX(Math.PI / 2);
  nose.rotateX(Math.PI / 2).translate(0, 0, 0.56);
  flare.scale(1.2, 1.2, 2).translate(0, 0, -0.6);
  const bodyMaterial = new THREE.MeshBasicMaterial({ color: 0xd9ddd8 });
  const noseMaterial = new THREE.MeshBasicMaterial({ color: 0xff9259 });
  const flareMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color(3.5, 2.1, 0.7),
  });

  return function (scale) {
    const model = new THREE.Group();
    model.add(
      new THREE.Mesh(body, bodyMaterial),
      new THREE.Mesh(nose, noseMaterial),
      new THREE.Mesh(flare, flareMaterial)
    );
    model.scale.setScalar(scale);
    model.visible = false;
    scene.add(model);
    return model;
  };
}

// Missiles that home in on ships and blow craters. All of one `kind` of weapon,
// which has
//
// limit              how many are in the air at once
// speed, lifetime    per physics step, and in steps
// turnRate           in radians per second, at full speed
// scale              size of the model
// crater, rubble     see blast in game/terrain.js
// directDamage       to the ship that one strikes
// blastRadius, blastDamage, blastForce
//                    see blast in gunnery.js
// smoke              of its trail, a style of render/particles.js
// glow               { radius, color } of a light at its head, optional
// bang               0..1, how large a blast looks, sounds and feels
// sound              of the launch
export function createHomers(kit, tell, kind) {
  const { gunnery, world, terrain, pursuit } = kit;
  const { bolts, particles, effects, sounds } = kit;
  const createModel = createModels(kit.scene);
  const next = new THREE.Vector3();
  const anchor = new THREE.Vector3();
  const course = new THREE.Vector3();
  const wanted = new THREE.Vector3();
  const ahead = new THREE.Vector3(0, 0, 1);
  const pool = createPool(kind.limit, function () {
    return {
      id: 0,
      shooter: kit.ship,
      model: createModel(kind.scale),
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      // The ship that it follows, until a flare leads it astray.
      target: null,
      lure: null,
      struck: null,
      age: 0,
    };
  });

  function release(index) {
    const missile = pool.active[index];
    missile.model.visible = false;
    pursuit.missiles.splice(pursuit.missiles.indexOf(missile), 1);
    pool.release(index);
  }

  // Fills `anchor` with the place that a missile flies to. Returns false when
  // there is none any more.
  function findGoal(missile) {
    if (missile.target) {
      missile.lure = pursuit.findLure(missile);
      if (missile.lure || !missile.target.physics.state.active) {
        missile.target = null;
      }
    }
    if (missile.target) {
      const { rocket } = missile.target;
      transformRocketLocalPoint(rocket, ROCKET_TARGET_ANCHOR, anchor);
    } else if (missile.lure) anchor.copy(missile.lure.position);
    return missile.target !== null || missile.lure !== null;
  }

  function changePace({ velocity }, isWet) {
    const wantedSpeed = kind.speed * (isWet ? WATER_PACE : 1);
    const speed = velocity.length();
    velocity.setLength(lerp(speed, wantedSpeed, PACE_RISE));
  }

  function steer(missile) {
    if (!findGoal(missile)) return;
    const speed = missile.velocity.length();
    wanted.subVectors(anchor, missile.position).normalize();
    course.copy(missile.velocity).normalize();
    const angle = Math.acos(clamp(course.dot(wanted), -1, 1));
    if (angle < 0.0001) return;
    // A slow one turns less, or it would fly tighter curves than a fast one.
    const turn = kind.turnRate * STEP_SECONDS * (speed / kind.speed);
    const share = Math.min(1, turn / angle);
    missile.velocity.lerpVectors(course, wanted, share).setLength(speed);
  }

  function leaveTrail({ position, velocity }, style, pace) {
    particles.emit(
      position.x - velocity.x * 0.45,
      position.y - velocity.y * 0.45,
      position.z - velocity.z * 0.45,
      velocity.x * pace + (Math.random() - 0.5) * 1.5,
      velocity.y * pace + (Math.random() - 0.5) * 1.5,
      velocity.z * pace + (Math.random() - 0.5) * 1.5,
      style,
      0.6 + Math.random() * 0.9
    );
  }

  function begin(id, position, velocity) {
    const missile = pool.acquire();
    if (!missile) return null;
    missile.id = id;
    missile.position.copy(position);
    missile.velocity.copy(velocity);
    missile.target = null;
    missile.lure = null;
    missile.struck = null;
    missile.age = 0;
    missile.model.visible = true;
    pursuit.missiles.push(missile);
    effects.muzzle(gunnery.muzzle, gunnery.forward, FIRE.color, 1 + kind.bang);
    effects.gunSmoke(gunnery.muzzle, gunnery.forward);
    sounds[kind.sound](gunnery.muzzle);
    return missile;
  }

  function explode(index, hit) {
    const missile = pool.active[index];
    const { position } = missile;
    if (hit) {
      const { voxelX, voxelY, voxelZ } = hit;
      position.set(voxelX + 0.5, voxelY + 0.5, voxelZ + 0.5);
      terrain.blast(voxelX, voxelY, voxelZ, kind.crater, {
        normal: hit.normal,
        heat: CRATER_HEAT,
        rubble: kind.rubble,
      });
    }
    tell(NEWS.ENDS, missile);
    release(index);
    world.onExplosion(position, kind.bang);
    sounds.explosion(position, kind.bang);
    gunnery.blast(
      position,
      kind.blastRadius,
      kind.blastDamage,
      kind.blastForce
    );
  }

  // A flare sets it off.
  function hasBurntOut({ lure, position }) {
    return lure !== null && lure.position.distanceTo(position) < LURE_FUSE;
  }

  function fly(index) {
    const missile = pool.active[index];
    const { position, velocity } = missile;
    const isWet = isUnderWater(world.level, position);
    missile.age++;
    changePace(missile, isWet);
    if (!kit.isShow) steer(missile);
    next.copy(position).add(velocity);
    world.onProjectileStep(position, next);
    const hit = raycastVoxelSegment(world, position, next, 0.08);
    missile.struck = gunnery.strike(
      position,
      next,
      kind.directDamage,
      kind.bang,
      kind.bang
    );
    if (kit.isShow) {
      if (missile.age > kind.lifetime + PATIENCE_STEPS) explode(index, null);
    } else if (missile.struck || hasBurntOut(missile)) {
      explode(index, null);
      return;
    } else if (hit || missile.age > kind.lifetime) {
      explode(index, hit);
      return;
    }
    position.copy(next);
    if (kind.glow) {
      const { radius, color } = kind.glow;
      bolts.add(BOLT.COMET, position, position, velocity, radius, color, 0);
    }
    leaveTrail(missile, FIRE, -8);
    const trail = isWet ? BUBBLE : kind.smoke;
    leaveTrail(missile, trail, -2);
    leaveTrail(missile, trail, 22);
    if (missile.age % STEPS_PER_NEWS === 0) tell(NEWS.CHANGES, missile);
  }

  return {
    // Sends one off along `direction` after a ship, or straight on without one.
    launch: function (direction, target) {
      next.copy(gunnery.muzzle).addScaledVector(direction, 0.72);
      course.copy(direction).multiplyScalar(kind.speed);
      const missile = begin(createId(), next, course);
      if (!missile) return;
      missile.target = target;
      tell(NEWS.BEGINS, missile);
    },
    follow: function (news, { id, position, velocity, target }) {
      const missile = pool.find(id) || begin(id, position, velocity);
      if (!missile) return;
      missile.position.lerp(position, news === NEWS.ENDS ? 1 : CORRECTION);
      missile.velocity.copy(velocity);
      missile.target = target;
      if (news === NEWS.ENDS) explode(pool.active.indexOf(missile), null);
    },
    clear: function () {
      while (pool.active.length > 0) release(0);
    },
    update: function () {
      for (let i = pool.active.length - 1; i >= 0; i--) fly(i);
    },
    // Once per frame. `progress` 0..1 leads from the previous step to the last.
    draw: function (progress) {
      for (const { model, position, velocity } of pool.active) {
        model.position.copy(position).addScaledVector(velocity, progress - 1);
        course.copy(velocity).normalize();
        model.quaternion.setFromUnitVectors(ahead, course);
      }
    },
  };
}
