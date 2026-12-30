import * as THREE from 'three';
import { clamp01, lerp } from '../math.js';
import {
  getRocketForwardVector,
  transformRocketLocalPoint,
} from '../rocket-orientation.js';
import { ROCKET_TARGET_ANCHOR } from '../rocket-voxels.js';
import { STEP_SECONDS } from '../time-step.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { isUnderLiquid } from '../world/liquids.js';
import { isInMist } from '../world/mist.js';
import { isBurning } from './burning.js';
import { createDuty } from './rival-duty.js';
import { createHelm } from './rival-helm.js';
import { createRepairs } from './rival-repairs.js';

const MODE = {
  ROAM: 0,
  ATTACK: 1,
  HUNT: 2,
  BREAK: 3,
  REPAIR: 4,
  TAKE: 5,
  RAID: 6,
};

const LOOK_MS = 140;
const COURSE_MS = 120;
const SIGHT_RANGE = 170;
// A pilot sees what is in front of the ship, and hears what is close.
const SIGHT_ANGLE = 0.15;
const HEARING_RANGE = 40;
const REACTION_MS = 550;
// How long a pilot can guess where a hidden ship went on to.
const GUESS_MS = 1400;
// In a level where ships leave tracks of light, pilots read them around corners.
const TRACK_GUESS_MS = 2800;
// From how far they make out a ship that is on the other side of a surface of
// water, or that glides without its engine where ships leave tracks.
const HIDDEN_RANGE = 85;
const LOST_MS = 900;
// A pilot who rests, or is after another ship, turns on an enemy who comes this
// close, but not always: how likely it is, once per second.
const TEMPTING_RANGE = 45;
const TEMPTATION = 0.5;
const TEMPTATION_MS = 1000;
// An attack on somebody that close goes on down to this distance, also by a pilot
// who otherwise keeps away.
const POINT_BLANK = 13;
const HUNT_SECONDS = 6;
// Under a grudge the hunt goes on longer and the rests are short.
const GRUDGE_HUNT_SECONDS = 12;
const GRUDGE_RESTS = [1, 2.5];
// How likely a pilot takes it badly to be destroyed, to be driven off, and to
// see somebody else in the lead.
const REVENGE = 0.6;
const SPITE = 0.2;
const ENVY = 0.12;
// An attack goes on this long when the hunt finds the ship again.
const SECOND_RUN_MS = 3000;
const TRAIL_POINTS = 24;
const TRAIL_SPACING = 10;

const ROAM_PACE = 2.1;
const HUNT_PACE = 2.8;
const BREAK_PACE = 3.6;
// How strongly places draw a pilot who roams: the nearest player's, and the one
// it has business at.
const COMPANY_PULL = 0.2;
const ERRAND_PULL = 0.8;
const GOAL_REACH = 170;
const GOAL_TRIES = 22;
const GOAL_SECONDS = 9;
const PLACES = 5;

const FLAME_RANGE = 24;
const SHOTGUN_RANGE = 42;
const MISSILE_RANGE = [55, 145];
const HOLE_RANGE = [55, 85];
// Units per step as in the files of the weapons, to aim ahead of a moving ship.
// A missile finds its own way, so it needs less of a lead than its real speed
// asks for.
const GUN_SPEED = 5.2;
const SHOT_SPEED = {
  shotgun: 4.8,
  fireblaster: 2.9,
  bouncer: 2.2,
  missile: 4,
  'black-hole': 1.6,
};
// Which special goes first when several suit, and those for what stands on the
// ground.
const CHOICE = ['fireblaster', 'shotgun', 'black-hole', 'missile'];
const GROUND_CHOICE = ['fireblaster', 'shotgun'];
const LOCK_SECONDS = 1.3;
const DROP_RANGE = 120;
const DROP_HEIGHT = 90;
// How likely a pilot sees a missile coming, and how long it takes to drop flares.
// Some are too late, and a second missile finds them loading.
const MISSILE_NOTICE = 0.75;
const FLARES_MS = [100, 450];
// The same when the shot comes as a surprise, and for how long a pilot has to see
// a ship before it does not.
const SURPRISED_MS = [700, 1500];
const AWARE_MS = 1000;
// How long a pilot tries to take a base, and at most shoots at one, and what makes
// it leave.
const TAKE_SECONDS = 12;
const RAID_SECONDS = 8;
const RAID_CLOSEST = 25;
const RAID_GUARDS = 3;
const WEAK_HULL = 40;
const JINK_SECONDS = 0.8;
const JINK_PAUSE_MS = 3500;

function isBetween(value, [low, high]) {
  return value > low && value < high;
}

function pick([low, high]) {
  return lerp(low, high, Math.random());
}

// The brain of a rival. It roams until it notices an enemy, flies one attack,
// breaks off, and rests before the next one. Enemies that get out of sight are
// hunted for a while and then lost. When nobody is around it may repair its ship
// at a pad. With bases some ships look after those, see rival-duty.js. `ship` is
// { rocket, physics, opponents }.
//
// options: world, temper (see tempers.js), others (all rivals, also those of
// other teams), everybody (all ships), bases (see bases.js, or null), troopers,
// getCompany() (the ship it does not stray far from), grudges, pursuit (see
// weapons/pursuit.js)
export function createRivalPilot(ship, options) {
  const { world, temper, others, getCompany, grudges, pursuit } = options;
  const { rocket, physics, opponents } = ship;
  // The ids of the specials on board, and which of them to shoot with at middle
  // range, null for the gun.
  let specials = [];
  let sidearm = null;
  const inputs = {
    rollLeft: 0,
    rollRight: 0,
    pitchDown: 0,
    pitchUp: 0,
    thrust: 0,
    brake: 0,
    turboPower: 0,
    fire: 0,
    fireSpecial: 0,
    flares: 0,
    // The one to have ready, or null while the gun will do.
    special: null,
  };
  const helm = createHelm(ship, world, inputs);
  const repairs = createRepairs(ship, options);
  const duty = createDuty(ship, options);
  // `target` is the ship under attack, or null. `lock` 0..1 is how far the
  // missile has locked on to it.
  const pilot = {
    inputs: inputs,
    target: null,
    lock: 0,
    repairs: repairs,
    duty: duty,
  };

  const forward = new THREE.Vector3();
  const wanted = new THREE.Vector3(0, 0, 1);
  const course = new THREE.Vector3(0, 0, 1);
  const aimPoint = new THREE.Vector3();
  const stray = new THREE.Vector3();
  const jink = new THREE.Vector3();
  const goal = new THREE.Vector3();
  const candidate = new THREE.Vector3();
  const places = [];
  for (let i = 0; i < PLACES; i++) places.push(new THREE.Vector3());

  let mode = MODE.ROAM;
  let modeEnd = 0;
  let hasHunted = false;
  // The distance to the target at which the attack breaks off.
  let closest = temper.closest;
  let restEnd = 0;
  let goalEnd = 0;
  let placeCount = 0;
  let nextLook = 0;
  let nextCourse = 0;
  let nextMissile = 0;
  let nextDrop = 0;
  let nextHole = 0;
  let nextMine = 0;
  let nextTemptation = 0;
  let nextJink = 0;
  let jinkEnd = 0;
  let burstEnd = 0;
  let nextBurst = 0;
  let nextStray = 0;
  // While missiles follow the ship, and when its flares are due.
  let isHunted = false;
  let flaresTime = 0;
  // The last ship that shot at this one, while it is out of the match.
  let killer = null;
  let health = 100;
  let damageTaken = 0;
  // How many guards a base had when the raid on it began.
  let raidGuards = 0;
  const hasTracks = Boolean(world.level.veins?.tracks);
  // What the pilot knows about each enemy.
  const sightings = new Map();

  function getSighting(enemy) {
    let sighting = sightings.get(enemy);
    if (!sighting) {
      const trail = [];
      for (let i = 0; i < TRAIL_POINTS; i++) trail.push(new THREE.Vector3());
      sighting = {
        isSeen: false,
        since: 0,
        last: Number.NEGATIVE_INFINITY,
        trail: trail,
        trailLength: 0,
      };
      sightings.set(enemy, sighting);
    }
    return sighting;
  }

  function isUnderWater({ position: { x, y, z } }) {
    return isUnderLiquid(world.level, x, y, z);
  }

  function isHidden(enemy) {
    if (hasTracks && !isBurning(enemy)) return true;
    return isUnderWater(enemy.rocket) !== isUnderWater(rocket);
  }

  function canSee(enemy) {
    const distance = candidate
      .subVectors(enemy.rocket.position, rocket.position)
      .length();
    if (distance > SIGHT_RANGE) return false;
    if (distance > HIDDEN_RANGE && isHidden(enemy)) return false;
    const isAhead = candidate.dot(forward) > SIGHT_ANGLE * distance;
    if (!isAhead && distance > HEARING_RANGE && enemy !== pilot.target) {
      return false;
    }
    const there = enemy.rocket.position;
    return (
      !isInMist(world, rocket.position, there) &&
      !raycastVoxelSegment(world, rocket.position, there, 0.2)
    );
  }

  function follow(sighting, position) {
    const { trail, trailLength } = sighting;
    const newest = trail[(trailLength + TRAIL_POINTS - 1) % TRAIL_POINTS];
    if (trailLength > 0 && newest.distanceTo(position) < TRAIL_SPACING) return;
    trail[trailLength % TRAIL_POINTS].copy(position);
    sighting.trailLength++;
  }

  function look(now) {
    if (now < nextLook) return;
    nextLook = now + LOOK_MS;
    duty.look(now);
    for (const enemy of opponents) {
      const sighting = getSighting(enemy);
      const isSeen = enemy.physics.state.active && canSee(enemy);
      if (isSeen && !sighting.isSeen) sighting.since = now;
      sighting.isSeen = isSeen;
      if (isSeen) sighting.last = now;
      const isTracked = hasTracks && isBurning(enemy);
      if (now - sighting.last < (isTracked ? TRACK_GUESS_MS : GUESS_MS)) {
        follow(sighting, enemy.rocket.position);
      } else if (mode !== MODE.HUNT || enemy !== pilot.target) {
        sighting.trailLength = 0;
      }
    }
  }

  // Two rivals never attack the same ship, and none that a third one is after.
  function isTaken(enemy) {
    if (grudges.isVictim(enemy)) return true;
    for (const { pilot: other } of others) {
      if (other && other.target === enemy) return true;
    }
    return false;
  }

  function isAfterMate(enemy) {
    const target = enemy.pilot ? enemy.pilot.target : enemy.lock;
    return target !== null && target.team === ship.team;
  }

  function findTarget(now, range = SIGHT_RANGE) {
    const victim = grudges.getVictim(ship);
    if (victim) return getSighting(victim).isSeen ? victim : null;
    let best = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const enemy of opponents) {
      const sighting = getSighting(enemy);
      if (!sighting.isSeen || now - sighting.since < REACTION_MS) continue;
      let distance = rocket.position.distanceTo(enemy.rocket.position);
      if (distance > range) continue;
      if (isTaken(enemy) || !duty.concerns(enemy)) continue;
      // Who shoots gets shot at.
      if (enemy === getAttacker()) distance *= 0.4;
      if (enemy.isLeader) distance *= 0.6;
      if (isAfterMate(enemy)) distance *= 0.6;
      if (distance >= bestDistance) continue;
      best = enemy;
      bestDistance = distance;
    }
    return best;
  }

  function seesEnemy() {
    for (const enemy of opponents) if (getSighting(enemy).isSeen) return true;
    return false;
  }

  // The ship that has hit this one last, or null. What a base fires is nobody's
  // fault: the ship it counts for may be far away.
  function getAttacker() {
    const { attacker, post } = physics.state;
    return post ? null : attacker;
  }

  function leavePad(now) {
    repairs.end(now);
    rest(now);
  }

  function rest(now) {
    const isHolding = grudges.getVictim(ship) !== null;
    const seconds = pick(isHolding ? GRUDGE_RESTS : temper.rests);
    mode = MODE.ROAM;
    pilot.target = null;
    restEnd = now + seconds * 1000;
    goalEnd = 0;
  }

  function turnOn(now, enemy) {
    if (enemy.isLeader) grudges.offer(ship, enemy, now, ENVY);
    const distance = rocket.position.distanceTo(enemy.rocket.position);
    pilot.target = enemy;
    closest = distance < TEMPTING_RANGE ? POINT_BLANK : temper.closest;
  }

  function attack(now, enemy) {
    turnOn(now, enemy);
    mode = MODE.ATTACK;
    modeEnd = now + pick(temper.runs) * 1000;
    hasHunted = false;
    damageTaken = 0;
    nextStray = 0;
  }

  function breakOff(now, place) {
    const away = candidate.subVectors(rocket.position, place).normalize();
    mode = MODE.BREAK;
    modeEnd = now + lerp(1800, 3200, Math.random());
    pilot.target = null;
    // Not straight away, and not back into the line of fire either.
    wanted.randomDirection().multiplyScalar(0.8);
    wanted.y *= 0.5;
    wanted.add(away).addScaledVector(forward, 0.7).normalize();
  }

  // The place it has business at, or null: that of the victim of a grudge, its
  // base, or one where it can repair a weak hull.
  function getErrand() {
    const victim = grudges.getVictim(ship);
    if (victim) return victim.rocket.position;
    if (!duty.base) return null;
    return isWeak() ? duty.findRefuge() : duty.place;
  }

  // Picks a place in sight: far away, and not where the ship has just been.
  // Pilots look for company, so they drift towards a player, or straight to the
  // one they bear a grudge against, or to their base.
  function findGoal(now) {
    const errand = getErrand();
    const position = errand || getCompany().rocket.position;
    const pull = errand ? ERRAND_PULL : COMPANY_PULL;
    let best = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < GOAL_TRIES; i++) {
      candidate.randomDirection();
      candidate.y *= 0.45;
      candidate.normalize();
      const reach = helm.measure(candidate, GOAL_REACH);
      let score = reach + 25 * candidate.dot(forward);
      candidate.multiplyScalar(reach * 0.75).add(rocket.position);
      for (const place of places) {
        score -= 0.6 * Math.max(0, 110 - place.distanceTo(candidate));
      }
      const apart = candidate.distanceTo(position);
      score -= pull * apart + 0.5 * Math.max(0, apart - SIGHT_RANGE);
      if (score <= best) continue;
      best = score;
      goal.copy(candidate);
    }
    goalEnd = now + GOAL_SECONDS * 1000;
    places[placeCount++ % PLACES].copy(rocket.position);
  }

  function noticeDamage(now) {
    const loss = health - physics.state.health;
    health = physics.state.health;
    if (loss <= 0) return;
    damageTaken += loss;
    if (!physics.state.attacker) return;
    if (mode === MODE.REPAIR) leavePad(now);
    const attacker = getAttacker();
    // A hit tells where it came from: look there.
    if (attacker && mode === MODE.ROAM) {
      restEnd = Math.min(restEnd, now + REACTION_MS);
      goal.copy(attacker.rocket.position);
      goalEnd = now + 3000;
    }
    dodge(now);
  }

  // A sudden sidestep.
  function dodge(now) {
    if (now < nextJink) return;
    nextJink = now + JINK_PAUSE_MS;
    jinkEnd = now + JINK_SECONDS * 1000;
    jink.randomDirection().cross(forward).normalize();
  }

  // Hurries to where it has business.
  function getRoamPace() {
    const errand = getErrand();
    if (!errand) return ROAM_PACE;
    const distance = rocket.position.distanceTo(errand);
    return distance > SIGHT_RANGE ? BREAK_PACE : HUNT_PACE;
  }

  function getHuntSeconds() {
    return grudges.getVictim(ship) ? GRUDGE_HUNT_SECONDS : HUNT_SECONDS;
  }

  // An enemy who has come too close, or null.
  function findTempter(now) {
    if (now < nextTemptation || grudges.getVictim(ship)) return null;
    const enemy = findTarget(now, TEMPTING_RANGE);
    if (!enemy) return null;
    nextTemptation = now + TEMPTATION_MS;
    return Math.random() < TEMPTATION ? enemy : null;
  }

  function findWork(now) {
    const enemy = now > restEnd ? findTarget(now) : findTempter(now);
    if (enemy) attack(now, enemy);
    else if (!isHunted && !seesEnemy() && repairs.begin(now)) {
      mode = MODE.REPAIR;
    } else if (isWeak()) return;
    else if (duty.isOpen) {
      mode = MODE.TAKE;
      modeEnd = now + TAKE_SECONDS * 1000;
    } else if (duty.hasMark) {
      mode = MODE.RAID;
      modeEnd = now + RAID_SECONDS * 1000;
      raidGuards = duty.base.guards;
      damageTaken = 0;
      nextStray = 0;
    }
  }

  function isWeak() {
    return physics.state.health < WEAK_HULL;
  }

  function takeBase(now) {
    if (isHunted || isWeak() || now > modeEnd || !duty.isOpen) rest(now);
  }

  // Few guards for each run, so that a large garrison holds out longer.
  function raidBase(now) {
    if (!duty.hasMark) rest(now);
    else if (
      duty.base.guards <= raidGuards - RAID_GUARDS ||
      now > modeEnd ||
      damageTaken > temper.nerve ||
      rocket.position.distanceTo(duty.mark) < RAID_CLOSEST
    ) {
      breakOff(now, duty.mark);
    }
  }

  function think(now) {
    const { target } = pilot;
    if (target && !target.physics.state.active) {
      rest(now);
      return;
    }
    const sighting = target && getSighting(target);
    const isDrivenOff = damageTaken > temper.nerve;
    switch (mode) {
      case MODE.ROAM:
        findWork(now);
        break;
      case MODE.REPAIR:
        if (isHunted || repairs.isDone(now)) leavePad(now);
        break;
      case MODE.TAKE:
        takeBase(now);
        break;
      case MODE.RAID:
        raidBase(now);
        break;
      case MODE.ATTACK:
        if (now - sighting.last > LOST_MS) {
          if (hasHunted && !grudges.getVictim(ship)) {
            rest(now);
            break;
          }
          hasHunted = true;
          mode = MODE.HUNT;
          modeEnd = now + getHuntSeconds() * 1000;
        } else if (
          now > modeEnd ||
          isDrivenOff ||
          rocket.position.distanceTo(target.rocket.position) < closest
        ) {
          if (isDrivenOff) {
            grudges.offer(ship, getAttacker() || target, now, SPITE);
          }
          breakOff(now, target.rocket.position);
        } else {
          const tempter = findTempter(now);
          if (tempter && tempter !== target) turnOn(now, tempter);
        }
        break;
      case MODE.HUNT:
        if (sighting.isSeen) {
          mode = MODE.ATTACK;
          modeEnd = now + SECOND_RUN_MS;
        } else if (now > modeEnd) rest(now);
        break;
      default:
        if (now > modeEnd) rest(now);
    }
  }

  function isHovering() {
    return mode === MODE.REPAIR || mode === MODE.TAKE;
  }

  function getHoverPlace() {
    return mode === MODE.REPAIR ? repairs.place : duty.place;
  }

  // The latest point of the target's trail that is in sight, or null.
  function findLead() {
    const { trail, trailLength } = getSighting(pilot.target);
    const oldest = Math.max(0, trailLength - TRAIL_POINTS);
    for (let i = trailLength - 1; i >= oldest; i--) {
      const point = trail[i % TRAIL_POINTS];
      if (!raycastVoxelSegment(world, rocket.position, point)) return point;
    }
    return null;
  }

  function plotCourse(now) {
    if (now < nextCourse) return;
    nextCourse = now + COURSE_MS;
    if (mode === MODE.ROAM) {
      if (now > goalEnd || rocket.position.distanceTo(goal) < 25) findGoal(now);
      wanted.subVectors(goal, rocket.position).normalize();
    } else if (mode === MODE.HUNT) {
      const lead = findLead();
      if (!lead || rocket.position.distanceTo(lead) < 14) modeEnd = now;
      else wanted.subVectors(lead, rocket.position).normalize();
    } else if (mode === MODE.ATTACK) {
      wanted
        .subVectors(pilot.target.rocket.position, rocket.position)
        .normalize();
    } else if (mode === MODE.RAID) {
      wanted.subVectors(duty.mark, rocket.position).normalize();
    } else if (isHovering()) {
      wanted.subVectors(getHoverPlace(), rocket.position);
      const distance = wanted.length();
      wanted.normalize();
      // `findWay` would keep away from what is behind the place.
      if (helm.measure(wanted, distance) >= distance) {
        course.copy(wanted);
        return;
      }
    }
    course.copy(wanted);
    if (now < jinkEnd) course.addScaledVector(jink, 1.6).normalize();
    course.copy(helm.findWay(course));
  }

  function suits(id, now, distance) {
    if (id === 'fireblaster') return distance < FLAME_RANGE;
    if (id === 'shotgun') return distance < SHOTGUN_RANGE;
    if (id === 'black-hole') {
      return now > nextHole && isBetween(distance, HOLE_RANGE);
    }
    if (id === 'missile') {
      return now > nextMissile && isBetween(distance, MISSILE_RANGE);
    }
    return false;
  }

  function chooseSpecial(choice, now, distance) {
    for (const id of choice) {
      if (specials.includes(id) && suits(id, now, distance)) return id;
    }
    return sidearm;
  }

  // Leaves troopers behind near an enemy, if there is ground for them.
  function dropTroopers(now) {
    if (!specials.includes('troopers')) return;
    if (now < nextDrop || inputs.fireSpecial) return;
    nextDrop = now + 1000;
    const { position } = rocket;
    if (position.distanceTo(pilot.target.rocket.position) > DROP_RANGE) return;
    candidate.copy(position);
    candidate.y -= DROP_HEIGHT;
    const ground = raycastVoxelSegment(world, position, candidate);
    if (!ground) return;
    if (isUnderLiquid(world.level, position.x, ground.voxelY, position.z)) {
      return;
    }
    nextDrop = now + temper.troopers * 1000;
    inputs.fire = 0;
    inputs.special = 'troopers';
    inputs.fireSpecial = 1;
  }

  // Leaves a mine to whoever follows, or to who comes to its base.
  function layMine(now) {
    if (!specials.includes('mines') || now < nextMine) return;
    nextMine = now + temper.mines * 1000;
    inputs.special = 'mines';
    inputs.fireSpecial = 1;
  }

  // Turns to `aimPoint`, a little off, and better the longer it lasts. Returns the
  // angle that is left.
  function turnToAim(now, distance) {
    if (now > nextStray) {
      nextStray = now + lerp(400, 900, Math.random());
      const calm = clamp01((modeEnd - now) / (temper.runs[1] * 1000));
      stray.randomDirection().multiplyScalar(temper.error * lerp(0.5, 1, calm));
    }
    aimPoint.addScaledVector(stray, distance).sub(rocket.position).normalize();
    helm.turnTo(aimPoint);
    return forward.angleTo(aimPoint);
  }

  // Aims ahead of the target.
  function aim(now, distance) {
    const { target } = pilot;
    const speed = inputs.special ? SHOT_SPEED[inputs.special] : GUN_SPEED;
    transformRocketLocalPoint(target.rocket, ROCKET_TARGET_ANCHOR, aimPoint);
    aimPoint.addScaledVector(
      target.physics.state.velocity,
      (target.physics.movementScale * distance) / speed
    );
    return turnToAim(now, distance);
  }

  function isOnTarget(off, distance) {
    return off < 0.05 + 2 / distance;
  }

  // Flies at the mark on the ground and shoots.
  function raid(now) {
    const distance = rocket.position.distanceTo(duty.mark);
    inputs.special = chooseSpecial(GROUND_CHOICE, now, distance);
    if (now < jinkEnd || helm.isInDanger()) {
      helm.cruise(course, HUNT_PACE);
      return;
    }
    aimPoint.copy(duty.mark);
    const off = turnToAim(now, distance);
    if (off < 0.7) inputs.thrust = 0.85;
    if (isOnTarget(off, distance)) pullTrigger(now);
  }

  // Short bursts leave the other one room to act.
  function pullTrigger(now) {
    if (now > nextBurst) {
      burstEnd = now + lerp(350, 900, Math.random());
      nextBurst = burstEnd + lerp(450, 1100, Math.random());
    }
    if (now >= burstEnd) return;
    if (inputs.special) inputs.fireSpecial = 1;
    else inputs.fire = 1;
  }

  function fight(now, lock) {
    const { target } = pilot;
    const distance = rocket.position.distanceTo(target.rocket.position);
    inputs.special = chooseSpecial(CHOICE, now, distance);
    if (now < jinkEnd || helm.isInDanger()) {
      helm.cruise(course, HUNT_PACE);
      return;
    }
    const off = aim(now, distance);
    if (off < 0.7 && distance > temper.closest * 1.5) inputs.thrust = 0.85;
    if (!getSighting(target).isSeen) return;
    if (inputs.special === 'missile') {
      const change = STEP_SECONDS / LOCK_SECONDS;
      const holds = off < 0.25 && !pursuit.isCovered(target);
      pilot.lock = clamp01(lock + (holds ? change : -change));
      if (pilot.lock < 1) return;
      inputs.fireSpecial = 1;
      nextMissile = now + temper.missiles * 1000;
    } else if (inputs.special === 'black-hole') {
      if (off > 0.12) return;
      inputs.fireSpecial = 1;
      nextHole = now + temper.holes * 1000;
      // Out of its reach.
      breakOff(now, target.rocket.position);
    } else if (isOnTarget(off, distance)) {
      pullTrigger(now);
    }
  }

  // Whether an enemy's shots come as no surprise. Who is busy with another one
  // does not look around.
  function isAwareOf(enemy, now) {
    if (mode === MODE.ATTACK && enemy !== pilot.target) return false;
    if (enemy === getAttacker()) return true;
    const { isSeen, since, last } = getSighting(enemy);
    return isSeen ? now - since > AWARE_MS : now - last < GUESS_MS;
  }

  function fendOff(now) {
    const wasHunted = isHunted;
    const missile = pursuit.findMissile(ship);
    isHunted = missile !== null;
    if (!isHunted) return;
    if (!wasHunted) {
      const isAware = isAwareOf(missile.shooter, now);
      const hasNoticed = Math.random() < MISSILE_NOTICE;
      flaresTime = hasNoticed
        ? now + pick(isAware ? FLARES_MS : SURPRISED_MS)
        : Number.POSITIVE_INFINITY;
    }
    if (now >= flaresTime) inputs.flares = 1;
  }

  // Once per physics step.
  pilot.update = function (now) {
    for (const action in inputs) inputs[action] = 0;
    inputs.special = sidearm;
    // A lock is lost when the pilot does not keep it up, and used up by a shot.
    const lock = pilot.lock < 1 ? pilot.lock : 0;
    pilot.lock = 0;
    if (!physics.state.active) {
      pilot.target = null;
      duty.clear();
      killer = getAttacker() || killer;
      return;
    }
    getRocketForwardVector(rocket, forward);
    look(now);
    noticeDamage(now);
    fendOff(now);
    think(now);
    plotCourse(now);
    if (mode === MODE.ATTACK) {
      fight(now, lock);
      if (pilot.target) dropTroopers(now);
      return;
    }
    if (isHovering()) {
      helm.hover(course, rocket.position.distanceTo(getHoverPlace()));
    } else if (mode === MODE.RAID) raid(now);
    else if (mode === MODE.ROAM) {
      helm.cruise(course, getRoamPace());
      if (duty.isHome) layMine(now);
    } else if (mode === MODE.HUNT) helm.cruise(course, HUNT_PACE);
    else {
      helm.cruise(course, BREAK_PACE);
      layMine(now);
      const isClear = forward.dot(course) > 0.9;
      inputs.turboPower = isClear && modeEnd - now > 1200 ? 0.7 : 0;
    }
  };

  // The ship enters the level.
  pilot.reset = function (now) {
    health = 100;
    nextMissile = now + temper.missiles * 500;
    nextDrop = now + temper.troopers * 300;
    nextHole = Math.max(nextHole, now + temper.holes * 400);
    sightings.clear();
    if (killer) grudges.offer(ship, killer, now, REVENGE);
    killer = null;
    leavePad(now);
  };

  // Takes other specials along.
  pilot.arm = function (ids) {
    specials = ids;
    sidearm = ids.includes('bouncer') ? 'bouncer' : null;
  };

  return pilot;
}
