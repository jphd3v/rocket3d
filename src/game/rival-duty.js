import * as THREE from 'three';
import { lerp } from '../math.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { MAT } from '../world/materials.js';
import { getVoxel } from '../world/voxel-world.js';
import { placeOver } from './repair-pads.js';

const THINK_MS = 500;
// How long a pilot stays with a base before it looks for another one.
const TERM_SECONDS = [25, 45];
// How many voxels of a way it is worth to go to another base instead of one that
// the enemy holds, for each of its guards, of a free or own one that a mate looks
// after, and of an own one in peace. Attacks are flown together.
const ENEMY_COST = 120;
const GUARD_COST = 8;
const MATE_COST = 220;
const PEACE_COST = 700;
const COMPANY_WORTH = 90;
const WHIM = 120;
// Guards call for help when an enemy is this close to their pad.
const CALL_REACH = 80;
// How far around its pad a defender stays.
const HOME_REACH = 70;
// From how far a pilot looks for what to do at its base.
const REACH = 120;
// The chest of a trooper above its feet.
const CHEST = 1;
// Enemies this close to the ship or its base concern it, the others do not.
const OWN_REACH = 60;
const BASE_REACH = 90;

// Gives about half of the computer-flown ships of a team a base to take, attack
// or defend, while the others fight.
//
// options: world, bases (see bases.js, or null), others (all computer-flown
// ships), troopers
export function createDuty(ship, options) {
  const { world, bases, others, troopers } = options;
  const { position } = ship.rocket;
  const candidate = new THREE.Vector3();
  const refuge = new THREE.Vector3();
  let end = 0;
  let nextThink = 0;
  let wasOurs = false;
  // `base` is the one to look after, or null, and `place` where to hover there.
  const duty = {
    base: null,
    place: new THREE.Vector3(),
    // Whether the ship can take the base now.
    isOpen: false,
    // What to shoot at there: a guard, the cannon, or foam that closes the way.
    mark: new THREE.Vector3(),
    hasMark: false,
    // Whether it is at an own base.
    isHome: false,
  };

  function isOurs({ owner }) {
    return owner === ship.team;
  }

  function isNeeded() {
    const mates = others.filter(function ({ team }) {
      return team === ship.team;
    });
    const busy = mates.filter(function ({ pilot }) {
      return pilot.duty.base;
    });
    return busy.length < mates.length / 2;
  }

  function hasMate(base) {
    return others.some(function ({ team, pilot }) {
      return team === ship.team && pilot.duty.base === base;
    });
  }

  function isInTrouble({ alarm, pad }) {
    if (alarm > 0) return true;
    return ship.opponents.some(function ({ rocket, physics }) {
      if (!physics.state.active) return false;
      return rocket.position.distanceTo(placeOver(pad, candidate)) < CALL_REACH;
    });
  }

  // An own base that needs help and has nobody.
  function findCall() {
    return bases.list.find(function (base) {
      return isOurs(base) && isInTrouble(base) && !hasMate(base);
    });
  }

  function rate(base) {
    let cost = position.distanceTo(placeOver(base.pad, candidate));
    cost += Math.random() * WHIM;
    if (base.owner && !isOurs(base)) {
      const company = hasMate(base) ? COMPANY_WORTH : 0;
      return cost + ENEMY_COST + GUARD_COST * base.guards - company;
    }
    if (hasMate(base)) cost += MATE_COST;
    if (isOurs(base)) return isInTrouble(base) ? cost : cost + PEACE_COST;
    return cost;
  }

  function think(now) {
    nextThink = now + THINK_MS;
    const { base } = duty;
    const isDone = base && !wasOurs && isOurs(base);
    if (!base || isDone || now > end) choose(now);
    else if (!isOurs(base) || !isInTrouble(base)) {
      const call = findCall();
      if (call) lookAfter(call, now);
    }
  }

  function lookAfter(base, now) {
    duty.base = base;
    placeOver(base.pad, duty.place);
    wasOurs = isOurs(base);
    end = now + lerp(TERM_SECONDS[0], TERM_SECONDS[1], Math.random()) * 1000;
  }

  function choose(now) {
    duty.base = null;
    if (!isNeeded()) return;
    let best = null;
    let least = Number.POSITIVE_INFINITY;
    for (const base of bases.list) {
      const cost = rate(base);
      if (cost >= least) continue;
      least = cost;
      best = base;
    }
    lookAfter(best, now);
  }

  // The place over the nearest own base, or null.
  duty.findRefuge = function () {
    let least = Number.POSITIVE_INFINITY;
    for (const base of bases.list) {
      const distance = position.distanceTo(placeOver(base.pad, candidate));
      if (!isOurs(base) || distance >= least) continue;
      least = distance;
      refuge.copy(candidate);
    }
    return Number.isFinite(least) ? refuge : null;
  };

  duty.clear = function () {
    duty.base = null;
  };

  // Whether an enemy is worth leaving the base alone for.
  duty.concerns = function (enemy) {
    const { attacker, post } = ship.physics.state;
    if (!duty.base || (enemy === attacker && !post)) return true;
    const there = enemy.rocket.position;
    return (
      there.distanceTo(position) < OWN_REACH ||
      there.distanceTo(duty.place) < BASE_REACH
    );
  };

  function isContested() {
    return ship.opponents.some(function ({ pad }) {
      return pad === duty.base.pad;
    });
  }

  // Sets the mark to what is in the way, if that is foam.
  function markFoam({ voxelX, voxelY, voxelZ }) {
    if (getVoxel(world, voxelX, voxelY, voxelZ) !== MAT.FOAM) return false;
    duty.mark.set(voxelX + 0.5, voxelY + 0.5, voxelZ + 0.5);
    return true;
  }

  // Sets the mark to the cannon, or else to the nearest guard, if one is in sight.
  function markDefense() {
    const { pad, cannon } = duty.base;
    let nearest = Number.POSITIVE_INFINITY;
    function consider(place, height) {
      candidate.copy(place);
      candidate.y += height;
      const distance = position.distanceTo(candidate);
      if (distance >= nearest) return;
      if (raycastVoxelSegment(world, position, candidate)) return;
      nearest = distance;
      duty.mark.copy(candidate);
    }
    if (cannon.isWorking) consider(cannon.position, 0);
    if (Number.isFinite(nearest)) return true;
    troopers.visitGuards(pad, function (guard) {
      consider(guard.position, CHEST);
    });
    return Number.isFinite(nearest);
  }

  // Every now and then: decides where to go, and looks around there.
  duty.look = function (now) {
    if (!bases) return;
    if (now > nextThink) think(now);
    const { base, place } = duty;
    duty.isOpen = false;
    duty.hasMark = false;
    duty.isHome =
      base !== null && isOurs(base) && position.distanceTo(place) < HOME_REACH;
    if (!base || isOurs(base) || position.distanceTo(place) > REACH) return;
    const obstacle = raycastVoxelSegment(world, position, place);
    duty.isOpen = !base.owner && !isContested() && !obstacle;
    duty.hasMark = markDefense() || (obstacle !== null && markFoam(obstacle));
  };

  return duty;
}
