import * as THREE from 'three';
import { clamp01, lerp, smoothstep } from '../math.js';
import {
  getRocketUpVector,
  transformRocketLocalPoint,
} from '../rocket-orientation.js';
import { createCameraView, VIEW } from './camera-view.js';
import { createCameraWalls } from './camera-walls.js';

const UP = new THREE.Vector3(0, 1, 0);

// Chase view: the camera turns after the ship, quickly when far behind and
// again when almost aligned.
const TURN_SPEED_MIN = 0.055;
const TURN_SPEED_MAX = 0.18;
const TURN_EASE_ANGLE = Math.PI * 0.75;
const TURN_SNAP_ANGLE = 0.22;
const TURN_SNAP_BOOST = 0.22;
const TURN_LOCK_ANGLE = 0.006;
// It falls behind when the ship surges and catches up again, but not when it is
// close.
const SPEED_LAG = 1.1;
const LAG_DISTANCE = 20;
const LAG_FOLLOW = 0.055;
// How little of the speed that comes from a blow it does this for: a camera that
// swings out to the side takes the crosshair off the line of fire.
const STEADINESS = 0.8;
const BLAST_REACH = 6;
const BLAST_DECAY = 0.9;
// A place in the hull that is never in rock, see hull-collision.js.
const HULL_MIDDLE = new THREE.Vector3(0, 0, 0.5);

// How much of its height the camera gives up under a low ceiling.
const DUCK_SHARE = 0.75;

// The point ahead of the ship that the camera looks at.
const CHASE_GAZE = new THREE.Vector3(0, 1.2, 20);
const NOSE_GAZE = new THREE.Vector3(0, 0.75, 20);

// The camera looks down on the line of fire, so that a crosshair fits exactly at
// one distance only. With this one it is off by less than a hit is wide, from
// close by to the end of the gun's range.
const AIM_DISTANCE = 100;

// Observer view: a standing camera that cuts to a new spot when it has to.
const RECUT_COOLDOWN_MS = 300;
const ANGLE_OFFSETS = [0, -0.7, 0.7, -1.35, 1.35];
const DISTANCE_FACTORS = [1, 0.82, 0.68];
const HEIGHT_FACTORS = [1, 0.82];

const DEATH_BLEND_MS = 1500;

function getTurnSpeed(angle) {
  return clamp01(
    lerp(
      TURN_SPEED_MIN,
      TURN_SPEED_MAX,
      smoothstep(0, TURN_EASE_ANGLE, angle)
    ) +
      (1 - smoothstep(0, TURN_SNAP_ANGLE, angle)) * TURN_SNAP_BOOST
  );
}

// Moves the camera with the ship: chase, cockpit and observer views, the
// automatic view of a landing, and the farewell to a destroyed ship.
export function createCameraRig(camera, rocket, world) {
  const view = createCameraView();
  const walls = createCameraWalls(world);
  const offset = new THREE.Vector3();
  const position = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  const focus = new THREE.Vector3();
  const smoothUp = new THREE.Vector3(0, 1, 0);
  // The middle of the ship, where ways to the camera start.
  const anchor = new THREE.Vector3();
  const ray = new THREE.Vector3();
  const candidate = new THREE.Vector3();

  const chaseRotation = rocket.quaternion.clone();
  const lag = new THREE.Vector3();
  const blast = new THREE.Vector3();
  const blastDirection = new THREE.Vector3();
  let mustSnap = true;

  const shot = {
    position: new THREE.Vector3(),
    angle: 0,
    distance: 0,
    height: 0,
  };
  let hasShot = false;
  // Whether the next step is a cut, and whether the last one was.
  let mustCut = false;
  let hasCut = false;
  let lastCutTime = Number.NEGATIVE_INFINITY;

  // Stands where the camera comes to rest behind a ship that looks along +z.
  const rested = new THREE.PerspectiveCamera();
  const aimed = new THREE.Vector3();

  let previousView = view.current;

  const deathPosition = new THREE.Vector3();
  const deathStart = new THREE.Vector3();
  const deathGaze = new THREE.Vector3();
  let isDead = false;
  let deathTime = 0;

  // Finds a spot around the ship that sees it, trying the player's own angle
  // first. When all are blocked, it takes the best one in front of a wall.
  function findObserverPosition(out) {
    let bestScore = Number.NEGATIVE_INFINITY;
    out.copy(anchor);

    for (const angleOffset of ANGLE_OFFSETS) {
      for (const distanceFactor of DISTANCE_FACTORS) {
        for (const heightFactor of HEIGHT_FACTORS) {
          const angle = view.angle + angleOffset;
          const distance = view.distance * distanceFactor;
          candidate.set(
            anchor.x + Math.sin(angle) * distance,
            anchor.y + view.height * heightFactor,
            anchor.z + Math.cos(angle) * distance
          );
          const free = walls.measure(anchor, candidate);
          if (free === 1) {
            out.copy(candidate);
            return;
          }

          const score =
            distanceFactor * 3 - Math.abs(angleOffset) * 0.6 + free * 2;
          if (score <= bestScore) continue;
          bestScore = score;
          out.lerpVectors(anchor, candidate, free);
        }
      }
    }
  }

  function needsNewShot(currentTime) {
    if (!hasShot) return true;
    if (
      Math.abs(view.angle - shot.angle) > 0.12 ||
      Math.abs(view.distance - shot.distance) > 0.4 ||
      Math.abs(view.height - shot.height) > 0.3
    ) {
      return true;
    }
    return (
      currentTime - lastCutTime >= RECUT_COOLDOWN_MS &&
      walls.measure(anchor, shot.position) < 1
    );
  }

  function observe(currentTime) {
    if (needsNewShot(currentTime)) {
      findObserverPosition(shot.position);
      shot.angle = view.angle;
      shot.distance = view.distance;
      shot.height = view.height;
      hasShot = true;
      hasCut = true;
      lastCutTime = currentTime;
      camera.position.copy(shot.position);
    }
  }

  function watchDeath(currentTime) {
    findObserverPosition(position);
    const progress = smoothstep(0, DEATH_BLEND_MS, currentTime - deathTime);
    camera.position.lerpVectors(deathStart, position, progress);
    focus.lerpVectors(deathGaze, deathPosition, progress);
  }

  function chase({ velocity, shove }) {
    const angle = chaseRotation.angleTo(rocket.quaternion);
    if (angle <= TURN_LOCK_ANGLE) chaseRotation.copy(rocket.quaternion);
    else chaseRotation.slerp(rocket.quaternion, getTurnSpeed(angle));

    ray.copy(velocity).addScaledVector(shove, -STEADINESS);
    lag.lerp(ray.multiplyScalar(-SPEED_LAG), LAG_FOLLOW);
    if (mustSnap) walls.reset();
    mustSnap = false;
    camera.position
      .copy(offset)
      .applyQuaternion(chaseRotation)
      .add(rocket.position)
      .addScaledVector(lag, clamp01(view.distance / LAG_DISTANCE));
  }

  function rideOnNose() {
    chaseRotation.copy(rocket.quaternion);
    lag.set(0, 0, 0);
    position.copy(offset).applyQuaternion(rocket.quaternion);
    position.add(rocket.position);
    camera.position.lerpVectors(
      anchor,
      position,
      walls.measure(anchor, position)
    );
  }

  function getGaze(out) {
    out.copy(view.current === VIEW.FIRST_PERSON ? NOSE_GAZE : CHASE_GAZE);
    if (view.isReversed) out.z = -200;
    return out;
  }

  function lookAhead() {
    getGaze(lookTarget).applyQuaternion(chaseRotation);
    camera.lookAt(lookTarget.add(rocket.position));
  }

  // Once per physics step. `state` is that of the ship's physics.
  function step(state, currentTime) {
    const isStanding = isDead || view.current === VIEW.OBSERVER;
    const isThirdPerson = view.current === VIEW.THIRD_PERSON;
    const isChasing = isThirdPerson && !isDead;
    focus.copy(rocket.position);
    focus.y += 1.1;
    transformRocketLocalPoint(rocket, HULL_MIDDLE, anchor);
    view.getOffset(offset);
    hasCut = mustCut;
    mustCut = false;
    blast.multiplyScalar(isThirdPerson ? BLAST_DECAY : 0);

    if (isDead) watchDeath(currentTime);
    else if (isStanding) observe(currentTime);
    else if (isChasing) chase(state);
    else rideOnNose();
    camera.position.add(blast);
    if (isChasing) {
      ray.set(0, -DUCK_SHARE * offset.y, 0).applyQuaternion(chaseRotation);
      walls.duck(anchor, camera.position, ray);
    }
    if (isChasing || isDead) {
      walls.limit(anchor, camera.position);
      hasCut = hasCut || walls.hasCut;
    }

    if (isStanding) smoothUp.lerp(UP, 0.12);
    else {
      // On the nose the horizon turns with the ship.
      const isOnNose = view.current === VIEW.FIRST_PERSON;
      smoothUp.lerp(getRocketUpVector(rocket, ray), isOnNose ? 1 : 0.05);
    }
    camera.up.copy(smoothUp);

    if (isStanding) camera.lookAt(lookTarget.copy(focus));
    else lookAhead();
  }

  // Once per frame, before the physics steps.
  function update(inputs, steps) {
    const wasReversed = view.isReversed;
    view.update(inputs, steps);
    if (view.isReversed !== wasReversed) mustCut = true;
    if (view.current === previousView) return;
    previousView = view.current;
    mustCut = true;
    mustSnap = true;
    hasShot = false;
  }

  // An explosion at `origin` knocks the chase camera back.
  function knock(origin, strength) {
    blastDirection.subVectors(camera.position, origin);
    if (blastDirection.lengthSq() <= 0.0001) blastDirection.set(0, 0.4, 1);
    blast.addScaledVector(blastDirection.normalize(), BLAST_REACH * strength);
  }

  function startDeath(currentTime) {
    isDead = true;
    deathTime = currentTime;
    deathPosition.copy(rocket.position);
    deathStart.copy(camera.position);
    deathGaze.copy(lookTarget);
  }

  // Sets the place of the crosshair, x and y from -1 to 1: where the guns shoot
  // when the ship flies straight on. It stands still while the nose runs ahead of
  // the camera in a turn, because a crosshair that moves is hard to aim with.
  // Returns false when the camera doesn't look that way.
  function findAim(out) {
    view.getOffset(rested.position);
    rested.lookAt(getGaze(aimed));
    rested.updateMatrixWorld();
    rested.projectionMatrix.copy(camera.projectionMatrix);
    aimed.set(0, 0, AIM_DISTANCE).project(rested);
    out.x = aimed.x;
    out.y = aimed.y;
    return aimed.z < 1;
  }

  // The ship went through a portal that turned it by `rotation`.
  function carryOver(rotation) {
    chaseRotation.premultiply(rotation);
    lag.applyQuaternion(rotation);
    smoothUp.applyQuaternion(rotation);
    camera.up.copy(smoothUp);
    hasShot = false;
  }

  function reset() {
    isDead = false;
    mustSnap = true;
    mustCut = true;
    hasShot = false;
    chaseRotation.copy(rocket.quaternion);
    smoothUp.copy(UP);
  }

  return {
    view: view,
    update: update,
    step: step,
    knock: knock,
    startDeath: startDeath,
    carryOver: carryOver,
    reset: reset,
    findAim: findAim,
    // Whether the last step was a cut, which must not be blended.
    hasCut: function () {
      return hasCut;
    },
    // Whether rock hides the ship from a camera that follows it.
    isHidden: function () {
      return view.current === VIEW.THIRD_PERSON && walls.isHidden;
    },
  };
}
