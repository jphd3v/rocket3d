import { clamp, clamp01, lerp, smoothstep } from './math.js';
import { STEP_SECONDS } from './time-step.js';

const STEP_MS = STEP_SECONDS * 1000;
const SHAKE_MS_MIN = 130;
const SHAKE_MS_MAX = 320;
const SHAKE_OFFSET = 1.02;
const SHAKE_ANGLE = 0.17;
// How far a blow from the side rolls the hull, and at most.
const TIP = 0.07;
const MOST_TIP = 0.2;

// A damped spring advanced by one physics step. A little overshoot is what
// makes the ship look heavy.
function stepSpring(spring, target, stiffness, damping) {
  spring.speed = (spring.speed + (target - spring.value) * stiffness) * damping;
  spring.value += spring.speed;
}

// How the hull shows what happens to it: it leans into turns, squats when the
// engine catches, rattles while it hangs still, and shakes and flashes when it
// is hit. Only the picture moves, not the ship.
export function createHullPose(rocket) {
  const { material } = rocket;
  const visual = rocket.userData.visualMesh;
  const restPosition = visual.position.clone();
  const restRotation = visual.rotation.clone();
  const stretch = { value: 0, speed: 0 };
  const leanPitch = { value: 0, speed: 0 };
  const leanRoll = { value: 0, speed: 0 };
  const shake = { left: 0, duration: 0, strength: 0 };
  const flash = { left: 0, duration: 0 };
  let previousThrust = 0;
  let previousTurbo = 0;
  let rattle = 0;
  let time = 0;

  function applyFlash() {
    const glow = flash.duration > 0 ? clamp01(flash.left / flash.duration) : 0;
    material.color.setRGB(1, 1 - 0.1 * (1 - glow), 1 - 0.18 * (1 - glow));
    material.emissive.setRGB(
      0.22 + glow * 1.2,
      0.08 + glow * 1.05,
      0.08 + glow
    );
    material.emissiveIntensity = 0.35 + glow * 1.8;
    flash.left = Math.max(0, flash.left - STEP_MS);
    if (flash.left === 0) flash.duration = 0;
  }

  // Layered sine waves make the vibration feel like noise.
  function applyRattle() {
    if (rattle < 0.001) return;
    const t = time;
    const offset = rattle * 0.0035;
    const angle = rattle * 0.000875;
    visual.position.x +=
      (Math.sin(t * 67) + Math.sin(t * 113 + 0.5) * 0.6) * offset;
    visual.position.y +=
      (Math.sin(t * 79 + 1.3) + Math.sin(t * 47 + 2.8) * 0.6) * offset * 0.6;
    visual.rotation.x +=
      (Math.sin(t * 55) + Math.sin(t * 91 + 1.1) * 0.5) * angle;
    visual.rotation.z +=
      (Math.sin(t * 71 + 2.1) + Math.sin(t * 103 + 0.8) * 0.5) * angle;
  }

  function applyShake() {
    if (shake.left <= 0) return;
    const progress = shake.left / shake.duration;
    const swing = Math.sin((1 - progress) * Math.PI * 10);
    const amplitude = shake.strength * progress * swing;
    visual.position.x += SHAKE_OFFSET * amplitude;
    visual.rotation.z += SHAKE_ANGLE * amplitude;
    shake.left = Math.max(0, shake.left - STEP_MS);
  }

  // Once per physics step.
  function apply() {
    visual.position.copy(restPosition);
    visual.rotation.copy(restRotation);
    visual.rotation.x += leanPitch.value;
    visual.rotation.z += leanRoll.value;
    visual.scale.set(
      1 - stretch.value * 0.3,
      1 - stretch.value * 0.3,
      1 + stretch.value
    );
    applyRattle();
    applyShake();
    applyFlash();
  }

  return {
    apply: apply,
    // `pitch` and `roll` are the turn rates.
    follow: function (thrust, turbo, pitch, roll, speed) {
      time += STEP_SECONDS;
      if (thrust > 0.4 && previousThrust <= 0.4) stretch.speed += 0.035;
      if (turbo > 0.1 && previousTurbo <= 0.1) stretch.speed += 0.11;
      previousThrust = thrust;
      previousTurbo = turbo;
      stepSpring(stretch, turbo * 0.06, 0.07, 0.86);
      stepSpring(leanPitch, pitch * 0.15, 0.09, 0.8);
      stepSpring(leanRoll, roll * 0.3, 0.09, 0.8);
      const stillness = 1 - smoothstep(0.2, 4, speed);
      const calm = 1 - smoothstep(0, 1, Math.abs(pitch) + Math.abs(roll));
      const target = stillness * calm * (thrust > 0.01 ? 0.25 : 1);
      rattle = lerp(rattle, target, 0.035);
    },
    // `side` is the part of a blow that goes towards the hull's +x.
    tip: function (side) {
      leanRoll.speed = clamp(leanRoll.speed - side * TIP, -MOST_TIP, MOST_TIP);
    },
    shake: function (strength) {
      shake.strength = Math.max(shake.left > 0 ? shake.strength : 0, strength);
      shake.duration = lerp(SHAKE_MS_MIN, SHAKE_MS_MAX, shake.strength);
      shake.left = shake.duration;
    },
    flash: function (strength) {
      flash.duration = Math.max(flash.duration, 90 + 120 * strength);
      flash.left = flash.duration;
    },
    clear: function () {
      shake.left = 0;
      flash.left = 0;
      flash.duration = 0;
      rattle = 0;
      leanPitch.value = leanPitch.speed = 0;
      leanRoll.value = leanRoll.speed = 0;
      stretch.value = stretch.speed = 0;
      apply();
    },
  };
}
