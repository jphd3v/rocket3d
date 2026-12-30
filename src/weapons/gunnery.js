import * as THREE from 'three';
import { distanceSqToSegment, lerp } from '../math.js';
import {
  getRocketForwardVector,
  getRocketRightVector,
  getRocketUpVector,
  transformRocketLocalPoint,
} from '../rocket-orientation.js';
import {
  ROCKET_TARGET_ANCHOR,
  ROCKET_WEAPON_MUZZLE_POINT,
} from '../rocket-voxels.js';

// Shots are generous: this is wider than the hull.
const HIT_RADIUS = 4;

// What all weapons of one ship share: where they point, and what a shot or a
// blast does to other ships. See `createWeapons` for the options. With `isShow`
// shots end where they hit a ship, but do nothing to it.
export function createGunnery(options) {
  const { ship, targets, bystanders, power, onHit, onBlast, isShow } = options;
  const { rocket, physics } = ship;
  const gunnery = {
    // What the next shots and blasts come from, see net/causes.js.
    cause: '',
    muzzle: new THREE.Vector3(),
    forward: new THREE.Vector3(),
    right: new THREE.Vector3(),
    up: new THREE.Vector3(),
  };
  const { muzzle, forward, right, up } = gunnery;
  const center = new THREE.Vector3();
  const segment = new THREE.Vector3();
  const push = new THREE.Vector3();

  gunnery.aim = function () {
    getRocketForwardVector(rocket, forward);
    getRocketRightVector(rocket, right);
    getRocketUpVector(rocket, up);
    transformRocketLocalPoint(rocket, ROCKET_WEAPON_MUZZLE_POINT, muzzle);
  };

  // A direction `amount` off the nose, towards `angle` around it.
  gunnery.spread = function (angle, amount, target) {
    return target
      .copy(forward)
      .addScaledVector(right, Math.cos(angle) * amount)
      .addScaledVector(up, Math.sin(angle) * amount)
      .normalize();
  };

  // How far the ship itself flies along its nose per step. Slow projectiles
  // start with it, otherwise the ship would overtake them.
  gunnery.getOwnSpeed = function () {
    const speed = physics.state.velocity.dot(forward);
    return Math.max(0, speed) * physics.movementScale;
  };

  // Throws the own ship back.
  gunnery.kick = function (force) {
    physics.applyImpulse(push.copy(forward).multiplyScalar(-force * power));
  };

  // `attacker` gets the credit.
  function hurt(target, damage, impact, attacker) {
    const { cause } = gunnery;
    const isHurt = target.physics.hurt(damage * power, impact, cause, attacker);
    if (isHurt && attacker === ship) onHit(target);
  }

  function distanceSqToPath({ rocket: hull }, start, end) {
    transformRocketLocalPoint(hull, ROCKET_TARGET_ANCHOR, center);
    return distanceSqToSegment(center, start, end);
  }

  // Hits every ship and bystander on the way from `start` to `end`. `impact`
  // 0..1 is how hard the hit feels, `force` pushes along the way. Returns the
  // last ship that was hit, or null.
  gunnery.strike = function (start, end, damage, impact, force) {
    let struck = null;
    for (const crowd of bystanders) crowd.strike(start, end, ship);
    segment.subVectors(end, start);
    for (const target of targets) {
      if (!target.physics.state.active) continue;
      if (distanceSqToPath(target, start, end) > HIT_RADIUS * HIT_RADIUS)
        continue;
      struck = target;
      if (isShow) continue;
      hurt(target, damage, impact, ship);
      push.copy(segment).normalize().multiplyScalar(force);
      target.physics.applyImpulse(push, ship);
    }
    return struck;
  };

  // Sets a ship on fire.
  gunnery.ignite = function (target, seconds) {
    if (!isShow) target.physics.ignite(seconds, ship);
  };

  // Without an `attacker` it is the ship's own fault.
  function caught(target, position, radius, damage, force, attacker) {
    if (!target.physics.state.active) return 0;
    transformRocketLocalPoint(target.rocket, ROCKET_TARGET_ANCHOR, center);
    push.subVectors(center, position);
    const distance = push.length();
    if (distance > radius) return 0;
    const strength = Math.pow(1 - distance / radius, 1.4);
    push.normalize().multiplyScalar(force * lerp(0.3, 1, strength));
    target.physics.applyImpulse(push, attacker);
    if (attacker) {
      hurt(target, damage * strength, lerp(0.4, 1, strength), attacker);
    } else
      target.physics.hurt(damage * strength * 0.5, strength, gunnery.cause);
    return strength;
  }

  // Pushes and hurts all opponents within `radius` and the own ship, and hits the
  // bystanders. When an opponent has set it off, the `igniter`, it hits the own
  // team as well, as a blast of that opponent.
  gunnery.blast = function (position, radius, damage, force, igniter = null) {
    for (const crowd of bystanders) {
      crowd.blast(position, radius, ship);
      if (igniter) crowd.blast(position, radius, igniter);
    }
    if (isShow) return;
    const own = caught(ship, position, radius, damage, force, igniter);
    if (own > 0) onBlast(position, own);
    for (const target of targets) {
      caught(target, position, radius, damage, force, ship);
    }
    if (!igniter) return;
    for (const mate of igniter.opponents) {
      if (mate === ship || mate.team !== ship.team) continue;
      caught(mate, position, radius, damage, force, igniter);
    }
  };

  return gunnery;
}
