import * as THREE from 'three';
import { clamp, clamp01, lerp } from './math.js';
import { createEngineFire } from './render/engine-fire.js';
import { LOOK } from './render/particles.js';
import { ROCKET_EXHAUST_POINTS } from './rocket-voxels.js';
import {
  getRocketBackwardVector,
  transformRocketLocalPoint,
} from './rocket-orientation.js';
import { STEP_SECONDS } from './time-step.js';

const DAMAGE_SMOKE = {
  look: LOOK.MIST,
  color: [0.5, 0.5, 0.5],
  alpha: 1,
  size: 0.75,
  growth: 1.5,
  gravity: -5,
  drag: 1.2,
  life: 1.3,
};
const IDLE_SMOKE = {
  look: LOOK.MIST,
  color: [0.6, 0.56, 0.55],
  alpha: 0.4,
  size: 0.2,
  growth: 1.6,
  gravity: -3,
  drag: 1,
  life: 0.7,
};
const EMBER = {
  look: LOOK.SPARK,
  color: [4, 1.7, 0.3],
  alpha: 1,
  size: 0.12,
  growth: 0,
  gravity: 3,
  drag: 1.4,
  life: 0.6,
};
const HULL_FIRE = {
  look: LOOK.FLAME,
  color: [3.6, 1.1, 0.14],
  alpha: 1,
  size: 0.95,
  growth: 0.4,
  gravity: -14,
  drag: 2,
  life: 0.4,
};

const JET_LIGHT = new THREE.Color(0xff6a1a);
const TURBO_LIGHT = new THREE.Color(0x5aa8ff);
// Below this throttle the engine only smokes.
const IGNITION_THROTTLE = 0.05;
const THROTTLE_RISE = 0.35;
const THROTTLE_FALL = 0.2;
const IDLE_SMOKE_INTERVAL = 12;
const DAMAGE_SMOKE_HEALTH = 30;

// How far the ends of the flames trail when the ship slides sideways.
const SWAY = 0.09;
const SWAY_MAX = 0.5;

const LIGHT_PLACE = new THREE.Vector3(0, 0.5, -7);
const BACK = new THREE.Vector3(0, 0, -1);
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
// The two engines, then the jets at the wing tips that turn the ship. Those
// blow away from the hull.
const NOZZLES = ROCKET_EXHAUST_POINTS.map(function ({ x, y, z }) {
  return { origin: new THREE.Vector3(x, y, z + 0.3), axis: BACK };
}).concat([
  { origin: new THREE.Vector3(-2.7, 0.5, -4), axis: UP },
  { origin: new THREE.Vector3(-2.7, -0.5, -4), axis: DOWN },
  { origin: new THREE.Vector3(2.7, 0.5, -4), axis: UP },
  { origin: new THREE.Vector3(2.7, -0.5, -4), axis: DOWN },
]);

// Engine flames, steering jets, idle smoke, and the smoke and fire of a damaged
// hull. Returns a function to call once per physics step.
export function initFlameSystem(rocket, stage, movementScale) {
  const { particles } = stage;
  const flames = createEngineFire(stage.uniforms, NOZZLES);
  rocket.userData.visualMesh.add(flames.mesh);
  // Not a part of the rocket, because every light that hides with a ship makes
  // Three.js build the shaders of all lit things anew.
  const light = new THREE.PointLight(0xff6a1a, 0, 0);
  stage.scene.add(light);

  const backward = new THREE.Vector3();
  const drift = new THREE.Vector3();
  const origin = new THREE.Vector3();
  const slide = new THREE.Vector3();
  const heading = new THREE.Quaternion();
  let steps = 0;
  let throttle = 0;
  // Jumps up when the engine catches and settles.
  let flare = 0;

  function emit(style, pace, spread, scale) {
    const share = 0.45 / STEP_SECONDS;
    particles.emit(
      origin.x,
      origin.y,
      origin.z,
      drift.x * share + backward.x * pace + (Math.random() - 0.5) * spread,
      drift.y * share + backward.y * pace + (Math.random() - 0.5) * spread,
      drift.z * share + backward.z * pace + (Math.random() - 0.5) * spread,
      style,
      scale
    );
  }

  function burn(exhaust, index, turbo) {
    const power = throttle + flare * 0.5;
    const length = 1 + 3.8 * power + 3 * turbo;
    const width = lerp(0.4, 0.66, throttle) + 0.16 * flare - 0.06 * turbo;
    flames.fire[index].set(length, width);
    if (Math.random() > 0.1 * power + 0.25 * turbo) return;
    transformRocketLocalPoint(rocket, exhaust, origin);
    origin.addScaledVector(backward, length * 0.7);
    emit(EMBER, 24 + 25 * turbo, 7, 1);
  }

  function blow(index, strength) {
    const length = strength > 0.01 ? 1.7 * strength + 0.3 : 0;
    flames.fire[index].set(length, 0.12 + 0.12 * strength);
  }

  function steer(inputs) {
    const pitch = clamp(inputs.pitchDown - inputs.pitchUp, -1, 1);
    const roll = clamp(inputs.rollRight - inputs.rollLeft, -1, 1);
    blow(2, Math.max(-roll, pitch));
    blow(3, Math.max(roll, -pitch));
    blow(4, Math.max(roll, pitch));
    blow(5, Math.max(-roll, -pitch));
  }

  // The air drags on the ends of the flames.
  function bend(velocity) {
    heading.copy(rocket.quaternion).invert();
    slide.copy(velocity).applyQuaternion(heading).multiplyScalar(-SWAY);
    slide.z = 0;
    flames.sway.lerp(slide.clampLength(0, SWAY_MAX), 0.25);
  }

  function smokeIdly(exhaust) {
    transformRocketLocalPoint(rocket, exhaust, origin);
    emit(IDLE_SMOKE, 2, 0.4, 1);
  }

  function pickSpotOnHull(width) {
    origin.set(
      (Math.random() - 0.5) * width,
      0.6,
      lerp(0.8, -5.6, Math.random())
    );
    transformRocketLocalPoint(rocket, origin, origin);
  }

  // Thick puffs that boil out of a torn hull, darker the worse it gets.
  function smokeFromDamage(damage) {
    pickSpotOnHull(lerp(2.2, 6.2, damage));
    DAMAGE_SMOKE.color.fill(lerp(0.62, 0.2, damage) + Math.random() * 0.1);
    particles.emit(
      origin.x,
      origin.y,
      origin.z,
      (Math.random() - 0.5) * 3,
      1 + Math.random() * 3,
      (Math.random() - 0.5) * 3,
      DAMAGE_SMOKE,
      lerp(0.7, 1.35, damage) * lerp(0.8, 1.2, Math.random())
    );
  }

  function runEngine(thrust, turbo) {
    if (thrust > 0.3 && throttle < 0.15) flare = 1;
    flare *= 0.88;
    throttle = lerp(
      throttle,
      thrust,
      thrust > throttle ? THROTTLE_RISE : THROTTLE_FALL
    );
    flames.turbo.value = turbo;
    light.color.lerpColors(JET_LIGHT, TURBO_LIGHT, turbo);
    light.intensity = (3 * throttle + 3 * turbo) * (0.85 + Math.random() * 0.3);
    light.distance = 22 * throttle;

    if (throttle > IGNITION_THROTTLE) {
      for (let i = 0; i < ROCKET_EXHAUST_POINTS.length; i++) {
        burn(ROCKET_EXHAUST_POINTS[i], i, turbo);
      }
      return;
    }
    flames.fire[0].x = flames.fire[1].x = 0;
    if (steps % IDLE_SMOKE_INTERVAL === 0) {
      for (const exhaust of ROCKET_EXHAUST_POINTS) smokeIdly(exhaust);
    }
  }

  return function (inputs, physicsState) {
    if (!physicsState.active) {
      throttle = 0;
      light.intensity = 0;
      return;
    }
    steps++;
    transformRocketLocalPoint(rocket, LIGHT_PLACE, light.position);
    getRocketBackwardVector(rocket, backward);
    drift.copy(physicsState.velocity).multiplyScalar(movementScale);
    runEngine(clamp01(inputs.thrust), inputs.turboPower || 0);
    steer(inputs);
    bend(physicsState.velocity);

    const damage = clamp01(1 - physicsState.health / DAMAGE_SMOKE_HEALTH);
    const interval = Math.max(2, Math.round(lerp(8, 2, damage)));
    if (damage > 0 && steps % interval === 0) smokeFromDamage(damage);
    if (physicsState.burnSeconds > 0) {
      pickSpotOnHull(5.5);
      emit(HULL_FIRE, 3, 5, lerp(0.7, 1.4, Math.random()));
      if (steps % 5 === 0) smokeFromDamage(1);
    }
  };
}
