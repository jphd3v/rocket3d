import * as THREE from 'three';
import { clamp, clamp01 } from '../math.js';
import { getRocketForwardVector } from '../rocket-orientation.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { liquidAt } from '../world/liquids.js';

const LIQUID_GAP = 9;
const BORDER_GAP = 34;
const TOP_GAP = 14;
// How far ahead the way must be free: a turn takes room, more at speed.
const LOOK_AHEAD = 18;
const LOOK_AHEAD_PER_SPEED = 13;
// Ways around an obstacle: angles off the wanted course, and turns around it.
const DETOURS = [0.45, 0.9, 1.5, 2.3];
const DETOUR_TURNS = 7;
// How fast a ship comes to a place where it wants to stay, at most and for each
// voxel that is left, and how close is there.
const HOVER_PACE = 2.6;
const HOVER_PACE_PER_VOXEL = 0.07;
const HOVER_ROOM = 5;
// A small error is steered out without rolling the ship over.
const FLAT_TURN = 0.35;

// Flies a ship in place of a player: turns courses into the inputs of a
// gamepad and finds the way around rock. Ships are { rocket, physics }.
export function createHelm(ship, world, inputs) {
  const { rocket, physics } = ship;
  const { velocity } = physics.state;
  const { size, lid, level } = world;
  const forward = new THREE.Vector3();
  const end = new THREE.Vector3();
  const local = new THREE.Vector3();
  const inverse = new THREE.Quaternion();
  const heading = new THREE.Vector3();
  const candidate = new THREE.Vector3();
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();
  const way = new THREE.Vector3(0, 0, 1);

  function roomTo(edge, from, direction) {
    if (Math.abs(direction) < 0.001) return Number.POSITIVE_INFINITY;
    const room = (edge - from) / direction;
    return room > 0 ? room : Number.POSITIVE_INFINITY;
  }

  // How far the ship could fly along `direction`, up to `limit`.
  function measure(direction, limit) {
    const { position } = rocket;
    end.copy(position).addScaledVector(direction, limit);
    const hit = raycastVoxelSegment(world, position, end);
    let free = hit ? hit.distance : limit;
    const { x, y, z } = direction;
    const wallX = x > 0 ? size.x - BORDER_GAP : BORDER_GAP;
    const wallZ = z > 0 ? size.z - BORDER_GAP : BORDER_GAP;
    free = Math.min(free, roomTo(wallX, position.x, x));
    free = Math.min(free, roomTo(wallZ, position.z, z));
    if (y > 0) return Math.min(free, roomTo(lid - TOP_GAP, position.y, y));
    const liquid = liquidAt(level, end.x, end.z, position.y);
    if (!liquid || liquid.isDeep) return free;
    const height = position.y - liquid.y - LIQUID_GAP;
    return Math.min(free, Math.max(0, height) / Math.max(0.001, -y));
  }

  // The free course closest to the wanted one. Valid until the next call.
  function findWay(wanted) {
    const reach = LOOK_AHEAD + LOOK_AHEAD_PER_SPEED * velocity.length();
    if (measure(wanted, reach) >= reach) return way.copy(wanted);
    side.set(wanted.z, 0, -wanted.x);
    if (side.lengthSq() < 0.01) side.set(1, 0, 0);
    side.normalize();
    up.crossVectors(wanted, side);
    heading.copy(way);
    let best = Number.NEGATIVE_INFINITY;
    for (const detour of DETOURS) {
      for (let k = 0; k < DETOUR_TURNS; k++) {
        const turn = (k / DETOUR_TURNS) * Math.PI * 2;
        candidate
          .copy(wanted)
          .multiplyScalar(Math.cos(detour))
          .addScaledVector(side, Math.sin(detour) * Math.cos(turn))
          .addScaledVector(up, Math.sin(detour) * Math.sin(turn));
        const score =
          (1.6 * measure(candidate, reach)) / reach +
          0.5 * candidate.dot(wanted) +
          0.3 * candidate.dot(heading);
        if (score <= best) continue;
        best = score;
        way.copy(candidate);
      }
    }
    return way;
  }

  // Turns the nose. The ship can only roll and pitch, so it rolls until the
  // course lies above or below it and pulls the nose there.
  function turnTo(direction) {
    local
      .copy(direction)
      .applyQuaternion(inverse.copy(rocket.quaternion).invert());
    const off = Math.acos(clamp(local.z, -1, 1));
    const isFlat = off < FLAT_TURN && local.y < 0;
    const flip = isFlat ? -1 : 1;
    const lean = Math.atan2(local.x * flip, local.y * flip);
    const roll = clamp(lean * 1.6, -1, 1) * clamp01(off * 8);
    const pull = clamp01(off * 3.2) * Math.max(0, Math.cos(lean)) * flip;
    // Seen along the nose, the hull's +x is on the left.
    inputs.rollLeft = Math.max(0, roll);
    inputs.rollRight = Math.max(0, -roll);
    inputs.pitchUp = Math.max(0, pull);
    inputs.pitchDown = Math.max(0, -pull);
  }

  return {
    measure: measure,
    findWay: findWay,
    turnTo: turnTo,
    // Flies along `course` at `pace`, and steers against its own drift.
    cruise: function (course, pace) {
      heading.copy(course).multiplyScalar(pace);
      heading.addScaledVector(velocity, -0.55);
      if (heading.lengthSq() < 0.01) heading.copy(course);
      heading.normalize();
      turnTo(heading);
      const isLinedUp = getRocketForwardVector(rocket, forward).dot(heading);
      const along = velocity.dot(course);
      if (isLinedUp > 0.6) {
        inputs.thrust = clamp01(0.3 + (pace - along) * 1.2);
      }
      const isAstray = along < velocity.length() * 0.4;
      inputs.brake = isAstray && velocity.length() > 1 ? 0.7 : 0;
    },
    // Comes to a stop at a place that lies `distance` ahead along `course`, and
    // stays there.
    hover: function (course, distance) {
      const pace = Math.min(HOVER_PACE, distance * HOVER_PACE_PER_VOXEL);
      const speed = velocity.length();
      const along = velocity.dot(course);
      const isAstray = along < speed * 0.6;
      inputs.brake = isAstray ? 1 : clamp01((speed - pace) * 2);
      if (distance < HOVER_ROOM) return;
      turnTo(course);
      if (getRocketForwardVector(rocket, forward).dot(course) > 0.8) {
        inputs.thrust = clamp01((pace - along) * 1.2);
      }
    },
    // Whether the ship is about to drift into rock.
    isInDanger: function () {
      const speed = velocity.length();
      if (speed < 0.8) return false;
      heading.copy(velocity).multiplyScalar(1 / speed);
      return measure(heading, 13 * speed) < 13 * speed;
    },
  };
}
