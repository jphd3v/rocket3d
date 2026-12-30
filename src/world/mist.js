import * as THREE from 'three';
import { smoothstep } from '../math.js';
import { sampleLight } from './voxel-world.js';

const STEP = 18;
const MAX_STEPS = 28;
// Nobody can make out a ship when less than this share of it comes through.
const HIDDEN_BELOW = 0.45;

const place = new THREE.Vector3();
const light = new THREE.Color();
let mistTime = 0;

// Tells the mist what time it is, in seconds.
export function moveMist(seconds) {
  mistTime = seconds;
}

function fract(value) {
  return value - Math.floor(value);
}

function hash(x, y, z) {
  const a = fract(x * 0.1031);
  const b = fract(y * 0.1031);
  const c = fract(z * 0.1031);
  const shift = a * (c + 31.32) + b * (b + 31.32) + c * (a + 31.32);
  return fract((a + b + 2 * shift) * (c + shift));
}

function mix(a, b, share) {
  return a + (b - a) * share;
}

function noiseAt(x, y, z) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const u = smoothstep(0, 1, x - i);
  const v = smoothstep(0, 1, y - j);
  const w = smoothstep(0, 1, z - k);
  return mix(
    mix(
      mix(hash(i, j, k), hash(i + 1, j, k), u),
      mix(hash(i, j + 1, k), hash(i + 1, j + 1, k), u),
      v
    ),
    mix(
      mix(hash(i, j, k + 1), hash(i + 1, j, k + 1), u),
      mix(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u),
      v
    ),
    w
  );
}

// How thick the mist of a level is at a place that is `away` from the eye.
// mistAt in render/pipeline.js is the same for shaders.
function mistAt(world, { amount, top = 1000, clearing }, position, away) {
  const { x, y, z } = position;
  if (y > top + 60) return 0;
  let open = smoothstep(12, 80, away);
  if (clearing) {
    const { from, to } = clearing;
    open *= smoothstep(from, to, Math.hypot(x - clearing.x, z - clearing.z));
  }
  if (open > 0)
    open *= smoothstep(0.1, 0.5, sampleLight(world, position, light));
  if (open === 0) return 0;
  const billow =
    noiseAt(x * 0.013 + mistTime * 0.07, y * 0.026, z * 0.013) * 0.65 +
    noiseAt(x * 0.046, y * 0.06, z * 0.046 - mistTime * 0.13) * 0.35;
  const body = 1 - smoothstep(top - 12, top + 12, y + (0.5 - billow) * 90);
  return amount * open * body * smoothstep(0.2, 0.65, billow);
}

// How much of a ship comes through the mist to an eye, from 0 to 1.
export function seenThroughMist(world, eye, ship) {
  const { mist } = world.level.atmosphere.fog;
  if (!mist) return 1;
  const distance = eye.distanceTo(ship);
  const steps = Math.min(MAX_STEPS, Math.ceil(distance / STEP));
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    const share = (i + 0.5) / steps;
    place.lerpVectors(eye, ship, share);
    sum += mistAt(world, mist, place, distance * share);
  }
  return Math.exp((-sum * distance) / Math.max(1, steps));
}

export function isInMist(world, eye, ship) {
  return seenThroughMist(world, eye, ship) < HIDDEN_BELOW;
}
