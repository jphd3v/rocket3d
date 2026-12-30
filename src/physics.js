import { Quaternion, Vector3 } from 'three';
import {
  createHullCollision,
  getSurfaceNormal,
  MAX_HULL_STEP,
} from './hull-collision.js';
import { FLIGHTS } from './flights.js';
import { createHullPose } from './hull-pose.js';
import { clamp, clamp01, lerp } from './math.js';
import {
  getRocketForwardVector,
  getRocketRightVector,
} from './rocket-orientation.js';
import { createSteering } from './steering.js';
import { STEP_SECONDS } from './time-step.js';
import { raycastVoxelSegment } from './voxel-ray-traversal.js';
import { BRITTLE } from './world/materials.js';
import { getVoxel, isSolidAt } from './world/voxel-world.js';

const STEP_MS = STEP_SECONDS * 1000;

// Flight is free inertia: the engine pushes along the nose, a light drag takes
// the same share of any speed, and nothing else touches the course of a ship that
// glides. Speeds are in units per step, before MOVEMENT_SCALE.
export const MOVEMENT_SCALE = 0.2;
const THRUST_ACCELERATION = 0.031;
const TURBO_ACCELERATION = 0.06;
// Turbo bleeds off sideways drift, so that the ship goes where its nose points. The
// share per step.
const TURBO_GRIP = 0.02;
const DRAG = 0.0085;
const BRAKE_DAMPING = 1.2;
const MAX_SPEED = 11.52;
// Wind that turns ships back at the borders and the ceiling of a level.
const BORDER_REACH = 26;
const BORDER_WIND = 0.22;
// The wind of the ceiling lets go of a ship that sinks this fast, or it would
// throw back whoever comes in at full speed.
const SINK_SPEED = 1.6;

// Walls. The ship glides along rock and bounces off it; only the speed into
// the wall hurts.
const BOUNCE = 0.3;
const GRIND = 0.004;
const CRASH_SPEED_MIN = 1.5;
const CRASH_SPEED_FULL = 6;
const CRASH_DAMAGE_MIN = 4;
const CRASH_DAMAGE_MAX = 30;
const CRASH_PAUSE_MS = 220;
const SCRAPE_SPEED = 1.4;
const SCRAPE_PAUSE_MS = 90;
// Ice up to this thick breaks when a ship runs into it this fast.
const RAM_SPEED = 1.5;
const RAM_DEPTH = 8;
const RAM_DAMAGE = 4;
const RAM_SPEED_LOSS = 0.08;
// Where a hole has to come back from a room first, the same ice is not rammed
// again meanwhile.
const RAM_PAUSE_MS = 250;
const RAM_SPACING = 4;
// Steps after which the rock around a hull that can neither move nor turn
// breaks, and how hard.
const WEDGED_STEPS = 24;
const WEDGED_BITE = 0.2;
// The pilot's assist: bends a course that leads into rock along its surface.
const ASSIST_REACH = 5;
const ASSIST_REACH_PER_SPEED = 5;
const ASSIST_STRENGTH = 0.022;

// Feedback of a shot that hits the ship: a short freeze.
const HIT_STOP_MS_MIN = 40;
const HIT_STOP_MS_MAX = 120;
const HIT_FEEDBACK_PAUSE_MS = 220;
// Lighter hits, such as bullets, flash and shake the hull but don't stop it.
const HIT_STOP_STRENGTH = 0.3;
// A ship that was set on fire.
const BURN_DAMAGE_PER_SECOND = 7;

const COMPUTER = { flight: FLIGHTS.classic };

// The flight model of one ship. `step` advances it by STEP_SECONDS. A ship
// without `audioSystem` crashes silently. `pilot` has the flight of whoever flies it,
// see pilot-settings.js, and may change it at any time.
export function createPhysics(rocket, world, audioSystem, pilot = COMPUTER) {
  const hull = createHullCollision(world);
  const pose = createHullPose(rocket);
  const steering = createSteering(rocket);
  const velocity = new Vector3();
  const state = {
    velocity: velocity,
    health: 100,
    // How often the ship has crashed into a wall.
    crashes: 0,
    // The ship whose shot hit this one last, the pad whose guards or cannon fired
    // it for that ship, if any, and how many shots have hit.
    attacker: null,
    post: null,
    hitsTaken: 0,
    // What that shot came from, and what has done the last damage of any kind,
    // see net/causes.js.
    weapon: '',
    cause: '',
    // How long the hull goes on burning.
    burnSeconds: 0,
    // What is left in the velocity of the blows of others.
    shove: new Vector3(),
    active: true,
    hitStopActive: false,
  };
  const nose = new Vector3(0, 0, 1);
  const movement = new Vector3();
  const drift = new Vector3();
  const ahead = new Vector3();
  const contactPoint = new Vector3();
  const ramPoint = new Vector3();
  const surface = new Vector3();
  const side = new Vector3();
  const turn = new Quaternion();
  const reached = new Vector3();
  const freePosition = new Vector3();
  const freeQuaternion = new Quaternion();

  let invulnerable = false;
  let pendingImpact = 0;
  let hitStopLeftMs = 0;
  let crashTime = Number.NEGATIVE_INFINITY;
  let scrapeTime = Number.NEGATIVE_INFINITY;
  let ramTime = Number.NEGATIVE_INFINITY;
  let hitTime = Number.NEGATIVE_INFINITY;
  // Milliseconds of flight.
  let clock = 0;
  let isWedged = false;
  let wedgedSteps = 0;

  function damage(amount, cause = '') {
    state.health = Math.max(0, state.health - amount);
    state.cause = cause;
  }

  function crash(normal, speed, strength) {
    state.crashes++;
    velocity.multiplyScalar(lerp(0.95, 0.55, strength));
    damage(lerp(CRASH_DAMAGE_MIN, CRASH_DAMAGE_MAX, strength));
    pendingImpact = Math.max(pendingImpact, Math.max(0.3, strength));
    pose.shake(Math.max(0.3, strength));
    pose.flash(strength);
    world.onCrash(contactPoint, normal, strength);
    if (audioSystem) audioSystem.collision(speed * lerp(0.6, 1, strength));
  }

  // Takes the speed into the wall away, and gives a part of it back.
  function hitWall(normal) {
    const speed = velocity.length();
    const inward = -velocity.dot(normal);
    if (inward > 0) velocity.addScaledVector(normal, inward * (1 + BOUNCE));
    velocity.multiplyScalar(1 - GRIND);
    if (invulnerable) return;

    if (inward > CRASH_SPEED_MIN) {
      if (clock - crashTime < CRASH_PAUSE_MS) return;
      crashTime = clock;
      const range = CRASH_SPEED_FULL - CRASH_SPEED_MIN;
      crash(normal, speed, clamp01((inward - CRASH_SPEED_MIN) / range));
    } else if (speed > SCRAPE_SPEED && clock - scrapeTime > SCRAPE_PAUSE_MS) {
      scrapeTime = clock;
      world.onScrape(contactPoint, normal, velocity);
      if (audioSystem) audioSystem.collision(inward);
    }
  }

  // Tells whether the wall that the hull touched is ice that breaks under it.
  function isBreakable({ point, normal }) {
    if (-velocity.dot(normal) < RAM_SPEED) return false;
    for (let depth = 0; depth <= RAM_DEPTH; depth++) {
      const x = Math.floor(point.x - normal.x * depth);
      const y = Math.floor(point.y - normal.y * depth);
      const z = Math.floor(point.z - normal.z * depth);
      if (!isSolidAt(world, x, y, z)) return depth > 0;
      if (BRITTLE[getVoxel(world, x, y, z)] === 0) return false;
    }
    return false;
  }

  function breakThrough(normal) {
    const isSameIce =
      clock - ramTime < RAM_PAUSE_MS &&
      contactPoint.distanceTo(ramPoint) < RAM_SPACING;
    if (isSameIce) return;
    ramTime = clock;
    ramPoint.copy(contactPoint);
    velocity.multiplyScalar(1 - RAM_SPEED_LOSS);
    ahead.copy(velocity).normalize();
    world.onRam(contactPoint, ahead);
    if (invulnerable || clock - crashTime < CRASH_PAUSE_MS) return;
    crashTime = clock;
    damage(RAM_DAMAGE);
    pendingImpact = Math.max(pendingImpact, 0.35);
    pose.shake(0.35);
    if (audioSystem) audioSystem.collision(-velocity.dot(normal) * 0.4);
  }

  // Frees the hull from the rock it reached into, or takes back the last move
  // when there is no room for it.
  function settle() {
    reached.copy(rocket.position);
    if (!hull.pushOut(rocket.position, rocket.quaternion)) return;
    if (isBreakable(hull)) {
      rocket.position.copy(reached);
      contactPoint.copy(hull.point);
      breakThrough(hull.normal);
      return;
    }
    if (hull.isStuck) {
      isWedged = true;
      rocket.position.copy(freePosition);
      rocket.quaternion.copy(freeQuaternion);
    }
    contactPoint.copy(hull.point);
    hitWall(hull.normal);
  }

  function rememberFreePose() {
    freePosition.copy(rocket.position);
    freeQuaternion.copy(rocket.quaternion);
  }

  function move() {
    const distance = velocity.length() * MOVEMENT_SCALE;
    const count = Math.ceil(distance / MAX_HULL_STEP);
    for (let i = 0; i < count; i++) {
      rememberFreePose();
      movement.copy(velocity).multiplyScalar(MOVEMENT_SCALE / count);
      rocket.position.add(movement);
      settle();
    }
  }

  function rotate() {
    rememberFreePose();
    rocket.quaternion.multiply(steering.getTurn(turn));
    settle();
  }

  function breakFree() {
    wedgedSteps = isWedged ? wedgedSteps + 1 : 0;
    isWedged = false;
    if (wedgedSteps < WEDGED_STEPS) return;
    wedgedSteps = 0;
    world.onCrash(contactPoint, hull.normal, WEDGED_BITE);
  }

  function avoidWall(turbo) {
    const speed = velocity.length();
    if (speed < 0.5) return;
    const reach = ASSIST_REACH + ASSIST_REACH_PER_SPEED * speed;
    ahead
      .copy(velocity)
      .multiplyScalar(reach / speed)
      .add(rocket.position);
    const hit = raycastVoxelSegment(world, rocket.position, ahead);
    if (!hit) return;
    contactPoint.set(hit.voxelX + 0.5, hit.voxelY + 0.5, hit.voxelZ + 0.5);
    getSurfaceNormal(world, contactPoint, surface.copy(hit.normal));
    const inward = -velocity.dot(surface);
    if (inward <= 0) return;
    const closeness = 1 - hit.distance / reach;
    velocity.addScaledVector(
      surface,
      inward * closeness * ASSIST_STRENGTH * (1 - 0.6 * turbo)
    );
  }

  // `room` is what is left up to the border, below 0 when the ship is past it.
  function borderPush(room) {
    const depth = clamp(1 - room / BORDER_REACH, 0, 2);
    return depth * depth * BORDER_WIND;
  }

  function applyForces(inputs, thrust, turbo) {
    velocity.addScaledVector(
      nose,
      THRUST_ACCELERATION * thrust + TURBO_ACCELERATION * turbo
    );
    const grip = TURBO_GRIP * turbo + pilot.flight.grip * thrust;
    if (grip > 0) {
      drift.copy(velocity).addScaledVector(nose, -velocity.dot(nose));
      velocity.addScaledVector(drift, -grip);
    }
    const slowdown =
      1 - DRAG - BRAKE_DAMPING * clamp01(inputs.brake) * STEP_SECONDS;
    velocity.multiplyScalar(slowdown);
    state.shove.multiplyScalar(slowdown).clampLength(0, velocity.length());

    const { x, y, z } = rocket.position;
    const { size, lid } = world;
    velocity.x += borderPush(x) - borderPush(size.x - x);
    velocity.y -=
      borderPush(lid + BORDER_REACH - y) *
      clamp(1 + velocity.y / SINK_SPEED, 0, 1);
    velocity.z += borderPush(z) - borderPush(size.z - z);
    velocity.clampLength(0, MAX_SPEED);
  }

  function step(inputs) {
    clock += STEP_MS;
    pose.apply();
    if (!state.active) return;
    if (state.burnSeconds > 0) {
      state.burnSeconds = Math.max(0, state.burnSeconds - STEP_SECONDS);
      if (!invulnerable) damage(BURN_DAMAGE_PER_SECOND * STEP_SECONDS, 'FIRE');
    }
    if (hitStopLeftMs > 0) {
      hitStopLeftMs = Math.max(0, hitStopLeftMs - STEP_MS);
      state.hitStopActive = hitStopLeftMs > 0;
      return;
    }

    const thrust = clamp01(inputs.thrust);
    const turbo = inputs.turboPower || 0;
    const pitch = clamp(inputs.pitchDown - inputs.pitchUp, -1, 1);
    const sideways = clamp(inputs.rollRight - inputs.rollLeft, -1, 1);
    getRocketForwardVector(rocket, nose);
    steering.update(pilot.flight, pitch, sideways);
    applyForces(inputs, thrust, turbo);
    avoidWall(turbo);
    move();
    rotate();
    breakFree();
    const { rates } = steering;
    pose.follow(thrust, turbo, rates.pitch, rates.roll, velocity.length());
  }

  function stop() {
    pose.clear();
    velocity.set(0, 0, 0);
    state.shove.set(0, 0, 0);
    steering.stop();
    hitStopLeftMs = 0;
    state.hitStopActive = false;
    state.burnSeconds = 0;
  }

  // Takes a destroyed or switched off ship out of play until `respawn`.
  function deactivate() {
    state.active = false;
    invulnerable = false;
    stop();
  }

  function respawn(position, yaw) {
    stop();
    state.health = 100;
    state.active = true;
    state.attacker = null;
    state.post = null;
    rocket.position.copy(position);
    rocket.rotation.set(0, yaw, 0);
  }

  function setInvulnerable(value) {
    invulnerable = value;
  }

  // `attacker` is the ship whose shot or blast it was, if it was not the own one.
  function applyImpulse(impulse, attacker = null) {
    if (!state.active) return;
    velocity.add(impulse);
    if (!attacker) return;
    state.shove.add(impulse);
    pose.tip(impulse.dot(getRocketRightVector(rocket, side)));
  }

  // All damage except that of crashes and flames comes through here. `strength`
  // 0..1 sets how hard it feels, `cause` is one of net/causes.js, `attacker` the
  // ship that fired, if any, and `post` the pad whose defenders did it for that
  // ship. Returns false when it can't hurt the ship.
  function hurt(amount, strength, cause, attacker = null, post = null) {
    if (state.health <= 0 || invulnerable) return false;
    damage(amount, cause);
    if (attacker) {
      state.weapon = cause;
      state.attacker = attacker;
      state.post = post;
      state.hitsTaken++;
    }
    feelHit(strength);
    return true;
  }

  function feelHit(strength) {
    if (clock - hitTime < HIT_FEEDBACK_PAUSE_MS) return;
    hitTime = clock;
    pendingImpact = Math.max(pendingImpact, strength * 0.6);
    pose.shake(0.14 + strength * 0.22);
    pose.flash(0.12 + strength * 0.28);
    if (strength < HIT_STOP_STRENGTH) return;
    hitStopLeftMs = lerp(HIT_STOP_MS_MIN, HIT_STOP_MS_MAX, strength);
    state.hitStopActive = true;
  }

  // Sets the hull on fire, or keeps it burning for this long.
  function ignite(seconds) {
    if (invulnerable || !state.active) return;
    state.burnSeconds = Math.max(state.burnSeconds, seconds);
  }

  function heal(amount) {
    state.health = Math.min(100, state.health + amount);
  }

  // How hard the ship was hit since the last call, 0..1.
  function takeImpact() {
    const impact = pendingImpact;
    pendingImpact = 0;
    return impact;
  }

  return {
    state: state,
    movementScale: MOVEMENT_SCALE,
    step: step,
    takeImpact: takeImpact,
    applyImpulse: applyImpulse,
    hurt: hurt,
    ignite: ignite,
    heal: heal,
    respawn: respawn,
    deactivate: deactivate,
    setInvulnerable: setInvulnerable,
  };
}
