import { Vector3 } from 'three';
import { lerp, smoothstep } from '../math.js';
import { createLightning } from './lightning.js';

// Seconds of a round: when the storm starts to come, when it is over the level,
// when it starts to leave and when it is gone.
const COMES = 60;
const IS_HERE = 100;
const LEAVES = 185;
const IS_GONE = 225;
// What it leaves of the sunlight.
const SUN_LEFT = 0.05;
const GRAY = {
  uZenith: [0.045, 0.065, 0.1],
  uHorizon: [0.17, 0.22, 0.28],
  uNadir: [0.05, 0.07, 0.09],
  uSunGlow: [0, 0, 0],
};
const COLORS = Object.keys(GRAY);

// A storm that passes over the level once in every round and leaves a rainbow.
// It follows the time alone, so that all players are in the same weather. How
// much of it there is goes to `uSquall`, which the shaders of light, sky, air,
// rain and wind read.
//
// squall: { period (seconds of a round), snowLine (height above which it
// snows), rods, clouds, strikes (see `period` of lightning.js) }
export function createSquall(stage, squall) {
  const { uniforms } = stage;
  const lightning = createLightning(stage, {
    rods: squall.rods,
    clouds: squall.clouds,
    period: squall.strikes,
  });
  const sun = uniforms.uSunColor.value.clone();
  const fair = {};
  const gray = {};
  for (const name of COLORS) {
    fair[name] = uniforms[name].value.clone();
    gray[name] = new Vector3().fromArray(GRAY[name]);
  }

  return {
    // Once per frame.
    update: function (onStrike, ticks) {
      const time = uniforms.uTime.value % squall.period;
      const amount =
        smoothstep(COMES, IS_HERE, time) * smoothstep(IS_GONE, LEAVES, time);
      uniforms.uSquall.value = amount;
      uniforms.uRainbow.value =
        smoothstep(LEAVES + 12, IS_GONE, time) *
        smoothstep(IS_GONE + 60, IS_GONE + 25, time);
      uniforms.uSunColor.value
        .copy(sun)
        .multiplyScalar(lerp(1, SUN_LEFT, smoothstep(0, 0.6, amount)));
      for (const name of COLORS) {
        uniforms[name].value.lerpVectors(fair[name], gray[name], amount);
      }
      lightning.update(onStrike, ticks, amount);
    },
    rainAt: function (position) {
      const isRain = smoothstep(
        squall.snowLine + 20,
        squall.snowLine,
        position.y
      );
      return (
        smoothstep(0.35, 0.9, uniforms.uSquall.value) * (0.15 + 0.85 * isRain)
      );
    },
  };
}
