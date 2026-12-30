import * as THREE from 'three';
import { clamp, clamp01, lerp, shareIn } from './math.js';
import { transformRocketLocalPoint } from './rocket-orientation.js';
import { ROCKET_TARGET_ANCHOR } from './rocket-voxels.js';
import { STEP_SECONDS } from './time-step.js';
import { raycastVoxelSegment } from './voxel-ray-traversal.js';
import { isInMist } from './world/mist.js';

const ACQUIRE_MS = 500;
const DECAY_MS = 500;
// A lock survives this long after its target has slipped behind a wall.
const GRACE_MS = 400;
const BREAK_ANGLE = (35 * Math.PI) / 180;
// The locked target is preferred, so that two close ones don't flicker.
const LOCKED_BIAS = 0.75;
const SWITCH_SCORE_RATIO = 0.7;
const SWITCH_MS = 300;

const NEAR_DISTANCE = 80;
const FAR_DISTANCE = 350;
const TARGET_RADIUS = 2;
const MISSILE_FAR = 160;
const MIN_BRACKET_SIZE = 32;
const MAX_BRACKET_SIZE = 117;

// A lock begins no farther away than a missile flies. Once it is there, it holds
// at any distance: pilots want to keep what they have caught.
const LOCK_RANGE = 190;

// The size of the ring around the crosshair in which a swarm marks ships, as a
// share of the shorter side of the picture.
const RING_SHARE = 0.2;

// An opponent behind rock or mist is marked for this long where it was seen last.
// One beside the picture loses its mark sooner, and in any case after a while.
const GHOST_MS = 1000;
const ARROW_MS = 8000;
const ARROW_FADE_MS = 1000;

const BASE_SIGN_HEIGHT = 30;

function compareOffsets(a, b) {
  return a.offset - b.offset;
}

// Follows the other ships on the screen, as long as the pilot can know where they
// are, and locks the player's missiles on the opponent held in the crosshair.
// Ships are { rocket, physics, team }.
// `bases` see bases.js, or null, whose places are marked as well, `pursuit` see
// weapons/pursuit.js, findAim(out) see game/camera-rig.js.
export function createTargeting(options) {
  const { player, others, world, camera, sounds, pursuit } = options;
  const { bases, findAim } = options;
  const tracks = others.map(function (ship) {
    return {
      ship: ship,
      isMate: ship.team === player.team,
      isActive: false,
      // Where it was seen last.
      place: new THREE.Vector3(),
      // How long it has been hidden and beside the picture.
      hiddenMs: 0,
      outsideMs: 0,
      isKnown: false,
      // Fades from 1 to 0 before the ship is not known any more.
      presence: 0,
      // Place on the screen, in pixels. For one behind the camera it is on the side
      // where the pilot has to turn.
      x: 0,
      y: 0,
      bracketSize: 0,
      isOutside: false,
      // Not hidden by terrain or mist.
      isVisible: false,
      isInSights: false,
      distance: 0,
      // Between where the camera looks and the way from the player to this ship.
      angle: 0,
      // 1 when near, 0 when far.
      closeness: 0,
      // Lower is a better target.
      score: 0,
      // From the crosshair, in pixels.
      offset: 0,
    };
  });
  const signs = (bases ? bases.list : []).map(function (base) {
    const { x, y, z } = base.pad;
    return {
      base: base,
      place: new THREE.Vector3(x, y + BASE_SIGN_HEIGHT, z),
      foot: new THREE.Vector3(x, y, z),
      x: 0,
      y: 0,
      isOutside: false,
      distance: 0,
      // From the sign to its base on the screen.
      angle: 0,
    };
  });
  const targeting = {
    tracks: tracks,
    // One for each base.
    signs: signs,
    // Whether the others hold all bases and are about to win.
    isLosing: false,
    // The track that is being acquired or is locked, or null.
    focus: null,
    isLocked: false,
    strength: 0,
    lockTime: 0,
    // The place of the crosshair, in pixels. Not ahead when the camera looks
    // elsewhere, or without a ship.
    aim: { x: 0, y: 0, isAhead: true },
    // The missile that follows the player's ship, `closeness` 0 to 1.
    missile: { isComing: false, x: 0, y: 0, isOutside: false, closeness: 0 },
    // In pixels, and the opponents in it that can be marked, closest to the
    // crosshair first.
    ring: { radius: 0, ships: [] },
  };
  const { aim, missile, ring } = targeting;
  const nearCrosshair = tracks.slice();
  let graceMs = 0;
  let switchTrack = null;
  let switchMs = 0;

  const eye = new THREE.Vector3();
  const anchor = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const edge = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const cameraForward = new THREE.Vector3();
  const cameraRight = new THREE.Vector3();

  function updateAim(width, height) {
    const isAhead = findAim(aim);
    aim.isAhead = isAhead && player.physics.state.active;
    aim.x = (aim.x * 0.5 + 0.5) * width;
    aim.y = (-aim.y * 0.5 + 0.5) * height;
  }

  // How far a place is outside of the span between two others. Ships in the line of
  // fire are at the crosshair when they are far away, and nearer to the middle of
  // the picture the closer they are, because the camera looks down on that line.
  // The lock catches them all the way.
  function awayFrom(place, a, b) {
    return place - clamp(place, Math.min(a, b), Math.max(a, b));
  }

  // Sets where `mark` has to point for the pilot to find a place.
  function pointAt(mark, place, width, height) {
    const isBehind =
      direction.subVectors(place, camera.position).dot(cameraForward) < 0;
    projected.copy(place).project(camera);
    // What is behind the camera is projected upside down.
    const side = isBehind ? -0.5 : 0.5;
    mark.x = (projected.x * side + 0.5) * width;
    mark.y = (-projected.y * side + 0.5) * height;
    mark.isOutside =
      isBehind || mark.x < 0 || mark.x > width || mark.y < 0 || mark.y > height;
  }

  function locate(track, width, height, steps, isNew) {
    const { place } = track;
    pointAt(track, place, width, height);
    edge
      .copy(place)
      .addScaledVector(cameraRight, TARGET_RADIUS)
      .project(camera);
    const radius = Math.hypot(
      (edge.x - projected.x) * 0.5 * width,
      (edge.y - projected.y) * 0.5 * height
    );
    const size = clamp(radius * 1.6, MIN_BRACKET_SIZE, MAX_BRACKET_SIZE);
    track.bracketSize = isNew
      ? size
      : lerp(track.bracketSize, size, shareIn(0.15, steps));
  }

  // A mate is always known. An opponent has to be seen in the picture first.
  function remember(track, deltaMs) {
    track.hiddenMs = track.isVisible ? 0 : track.hiddenMs + deltaMs;
    track.outsideMs = track.isOutside ? track.outsideMs + deltaMs : 0;
    if (track.isMate || (track.isVisible && !track.isOutside)) {
      track.isKnown = true;
      track.presence = 1;
      return;
    }
    if (
      track.hiddenMs > (track.isOutside ? GRACE_MS : GHOST_MS) ||
      track.outsideMs > ARROW_MS
    ) {
      track.isKnown = false;
    }
    track.presence = Math.min(
      1 - track.hiddenMs / GHOST_MS,
      (ARROW_MS - track.outsideMs) / ARROW_FADE_MS,
      1
    );
  }

  function updateTrack(track, width, height, deltaMs) {
    const isNew = !track.isActive;
    track.isActive = track.ship.physics.state.active;
    if (!track.isActive) {
      track.isKnown = false;
      return;
    }

    const steps = deltaMs / 1000 / STEP_SECONDS;
    const { place } = track;
    transformRocketLocalPoint(track.ship.rocket, ROCKET_TARGET_ANCHOR, anchor);
    track.isVisible =
      !isInMist(world, camera.position, anchor) &&
      !raycastVoxelSegment(world, eye, anchor, 0.15);
    if (track.isVisible || track.isMate) place.copy(anchor);
    locate(track, width, height, steps, isNew);
    remember(track, deltaMs);

    track.distance = anchor.distanceTo(player.rocket.position);
    const closeness = clamp01(
      1 - (track.distance - NEAR_DISTANCE) / (FAR_DISTANCE - NEAR_DISTANCE)
    );
    track.closeness = isNew
      ? closeness
      : lerp(track.closeness, closeness, shareIn(0.2, steps));
    track.angle = direction
      .subVectors(anchor, player.rocket.position)
      .angleTo(cameraForward);

    const dx = awayFrom(track.x, aim.x, width / 2);
    const dy = awayFrom(track.y, aim.y, height / 2);
    const reach = track.bracketSize / 2;
    track.isInSights =
      aim.isAhead &&
      track.isVisible &&
      !track.isOutside &&
      track.angle < BREAK_ANGLE &&
      Math.abs(dx) <= reach &&
      Math.abs(dy) <= reach;
    track.offset = Math.hypot(track.x - aim.x, track.y - aim.y);
    track.score = Math.hypot(dx, dy) * 2 + track.distance * 0.3;
  }

  function updateMissile(width, height) {
    const coming = pursuit.findMissile(player);
    missile.isComing = coming !== null;
    if (!coming) return;
    const { position } = coming;
    pointAt(missile, position, width, height);
    const distance = position.distanceTo(player.rocket.position);
    missile.closeness = clamp01(1 - distance / MISSILE_FAR);
  }

  function isInReach(track) {
    return (
      track.isActive &&
      track.isVisible &&
      !track.isMate &&
      track.distance <= LOCK_RANGE &&
      !pursuit.isCovered(track.ship)
    );
  }

  function canLock(track) {
    return track.isInSights && isInReach(track);
  }

  function updateRing(width, height) {
    ring.radius = Math.min(width, height) * RING_SHARE;
    ring.ships.length = 0;
    if (!aim.isAhead) return;
    nearCrosshair.sort(compareOffsets);
    for (const track of nearCrosshair) {
      const isInside = !track.isOutside && track.offset <= ring.radius;
      if (isInside && isInReach(track)) ring.ships.push(track.ship);
    }
  }

  function findBest() {
    let best = null;
    for (const track of tracks) {
      if (!canLock(track)) continue;
      if (!best || track.score < best.score) best = track;
    }
    return best;
  }

  function reset() {
    targeting.focus = null;
    targeting.isLocked = false;
    targeting.strength = 0;
    switchTrack = null;
  }

  function loseLock() {
    reset();
    sounds.lockLost();
  }

  function acquire(best, deltaMs, currentTime) {
    if (canLock(targeting.focus)) {
      targeting.strength += deltaMs / ACQUIRE_MS;
      if (targeting.strength >= 1) {
        targeting.strength = 1;
        targeting.isLocked = true;
        targeting.lockTime = currentTime;
        graceMs = GRACE_MS;
        sounds.lockAcquired();
        return;
      }
    } else {
      targeting.strength -= deltaMs / DECAY_MS;
      if (targeting.strength <= 0) {
        reset();
        return;
      }
    }
    if (isMuchBetter(best)) {
      targeting.focus = best;
      targeting.strength = Math.max(0, targeting.strength - 0.3);
    }
  }

  function isMuchBetter(track) {
    return (
      track !== null &&
      track !== targeting.focus &&
      track.score < targeting.focus.score * SWITCH_SCORE_RATIO
    );
  }

  function hold(best, deltaMs) {
    if (!targeting.focus.isVisible) {
      graceMs -= deltaMs;
      if (graceMs <= 0) targeting.strength -= deltaMs / DECAY_MS;
      if (targeting.strength <= 0) loseLock();
      return;
    }

    targeting.strength = 1;
    graceMs = GRACE_MS;
    if (!isMuchBetter(best)) {
      switchTrack = null;
    } else if (best !== switchTrack) {
      switchTrack = best;
      switchMs = 0;
    } else {
      switchMs += deltaMs;
      if (switchMs < SWITCH_MS) return;
      reset();
      targeting.focus = best;
      targeting.strength = 0.5;
    }
  }

  function isLost({ ship, angle }) {
    return angle > BREAK_ANGLE || pursuit.isCovered(ship);
  }

  // Once per frame, with the size of the picture in pixels.
  targeting.update = function (size, currentTime, deltaSeconds) {
    const { width, height } = size;
    const deltaMs = deltaSeconds * 1000;
    camera.updateMatrixWorld(true);
    camera.getWorldDirection(cameraForward);
    cameraRight.crossVectors(cameraForward, camera.up).normalize();
    eye.copy(player.rocket.position);
    eye.y += 1.1;
    updateAim(width, height);
    updateMissile(width, height);
    targeting.isLosing =
      signs.length > 0 &&
      bases.sweeper !== null &&
      bases.sweeper !== player.team;
    for (const sign of signs) {
      pointAt(sign, sign.foot, width, height);
      const { x, y } = sign;
      pointAt(sign, sign.place, width, height);
      sign.angle = Math.atan2(y - sign.y, x - sign.x);
      sign.distance = sign.place.distanceTo(player.rocket.position);
    }
    for (const track of tracks) updateTrack(track, width, height, deltaMs);
    updateRing(width, height);

    const { focus } = targeting;
    if (focus && !focus.isActive) reset();
    else if (focus && isLost(focus)) loseLock();
    if (targeting.isLocked) focus.score *= LOCKED_BIAS;

    const best = findBest();
    if (!targeting.focus) targeting.focus = best;
    else if (targeting.isLocked) hold(best, deltaMs);
    else acquire(best, deltaMs, currentTime);
  };

  // While nobody aims.
  targeting.reset = function () {
    reset();
    ring.ships.length = 0;
  };

  return targeting;
}
