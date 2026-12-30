import * as THREE from 'three';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { placeOver } from './repair-pads.js';

// Ships come below the first and leave above the second.
const WORN_HULL = 40;
const SOUND_HULL = 80;
const REACH = 230;
// Somebody this close to the middle of a pad uses it.
const USED_REACH = 30;
const PATIENCE_MS = 25000;
const PAUSE_MS = 45000;
// How often it looks for a pad.
const LOOK_MS = 500;

// Decides when a computer-flown ship goes to a pad, and to which. It only looks
// for one in sight, because a ship that hovers is an easy target.
//
// options: world, everybody (all ships), bases (see bases.js, or null)
export function createRepairs(ship, { world, everybody, bases }) {
  const { rocket, physics } = ship;
  const candidate = new THREE.Vector3();
  let end = 0;
  let pauseEnd = 0;
  // `pad` is the one it goes to, or null, and `place` where it hovers there.
  const repairs = { pad: null, place: new THREE.Vector3() };

  // Whether another ship is at a pad, whose place is `candidate`, or on its way.
  function isUsed(pad) {
    return everybody.some(function (other) {
      if (other === ship || !other.physics.state.active) return false;
      return (
        other.pilot?.repairs.pad === pad ||
        other.rocket.position.distanceTo(candidate) < USED_REACH
      );
    });
  }

  function isClosed(pad) {
    const base = bases && bases.find(pad);
    return Boolean(base) && base.owner !== ship.team;
  }

  // Returns whether the ship goes to a pad now.
  repairs.begin = function (now) {
    if (physics.state.health >= WORN_HULL || now < pauseEnd) return false;
    pauseEnd = now + LOOK_MS;
    let nearest = REACH;
    for (const pad of world.level.pads) {
      const distance = rocket.position.distanceTo(placeOver(pad, candidate));
      if (distance >= nearest || isClosed(pad) || isUsed(pad)) continue;
      if (raycastVoxelSegment(world, rocket.position, candidate)) continue;
      nearest = distance;
      repairs.pad = pad;
      repairs.place.copy(candidate);
    }
    end = now + PATIENCE_MS;
    return repairs.pad !== null;
  };

  repairs.isDone = function (now) {
    const isSound = physics.state.health >= SOUND_HULL;
    return isSound || now > end || isClosed(repairs.pad);
  };

  repairs.end = function (now) {
    repairs.pad = null;
    pauseEnd = now + PAUSE_MS;
  };

  return repairs;
}
