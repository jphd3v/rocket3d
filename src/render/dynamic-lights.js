import * as THREE from 'three';
import { clamp01 } from '../math.js';
import { MAX_POINT_LIGHTS } from './shared-uniforms.js';

// Short-lived point lights for muzzle flashes, explosions and engines. The
// terrain shader and the volumetric air read them from the shared uniforms.
export function createDynamicLights(uniforms) {
  const flashes = [];
  for (let i = 0; i < MAX_POINT_LIGHTS; i++) {
    flashes.push({
      position: new THREE.Vector3(),
      color: new THREE.Color(),
      radius: 0,
      strength: 0,
      life: 0,
      maxLife: 1,
      isShy: false,
    });
  }
  const steady = [];

  // One that `isShy` dims when an eye comes close: from inside a light, its haze
  // tints the whole picture.
  function flash(position, color, strength, radius, seconds, isShy = false) {
    let slot = flashes[0];
    for (let i = 0; i < flashes.length; i++) {
      if (flashes[i].life <= 0) {
        slot = flashes[i];
        break;
      }
      if (flashes[i].life < slot.life) slot = flashes[i];
    }
    slot.position.copy(position);
    slot.color.set(color);
    slot.strength = strength;
    slot.radius = radius;
    slot.life = seconds;
    slot.maxLife = seconds;
    slot.isShy = isShy;
  }

  // A light that stays until its strength is set to zero by the caller.
  function addSteady(color, radius, isShy = false) {
    const light = {
      position: new THREE.Vector3(),
      color: new THREE.Color(color),
      radius: radius,
      strength: 0,
      isShy: isShy,
    };
    steady.push(light);
    return light;
  }

  const sphere = new THREE.Sphere();
  // What the picture gets to see, the lights that count most in it first.
  const picks = Array.from({ length: MAX_POINT_LIGHTS }, function () {
    return { light: null, strength: 0, weight: 0 };
  });
  let count = 0;

  // Nothing outside the radius of a light is lit by it. The shaders go through
  // all lights at every pixel, so one that lights nothing in sight stays out.
  function offer(light, fullStrength, eye, frustum) {
    const distance = eye.distanceTo(light.position);
    const share = light.isShy ? clamp01(distance / light.radius) : 1;
    const strength = fullStrength * share * share;
    if (strength <= 0.001) return;
    if (!frustum.intersectsSphere(sphere.set(light.position, light.radius))) {
      return;
    }
    const weight = strength * Math.min(1, light.radius / distance);
    if (count === MAX_POINT_LIGHTS) {
      if (weight <= picks[count - 1].weight) return;
      count--;
    }
    const pick = picks[count];
    let at = count++;
    for (; at > 0 && picks[at - 1].weight < weight; at--) {
      picks[at] = picks[at - 1];
    }
    picks[at] = pick;
    pick.light = light;
    pick.strength = strength;
    pick.weight = weight;
  }

  function write({ light, strength }, index) {
    const { position, color, radius } = light;
    uniforms.uPointPositions.value[index].set(
      position.x,
      position.y,
      position.z,
      radius
    );
    uniforms.uPointColors.value[index].set(
      color.r * strength,
      color.g * strength,
      color.b * strength
    );
  }

  function update(deltaSeconds) {
    for (const light of flashes) if (light.life > 0) light.life -= deltaSeconds;
  }

  // Hands the lights to the shaders, for a picture of what is in `frustum`, seen
  // from `eye`.
  function show(eye, frustum) {
    count = 0;
    for (const light of steady) offer(light, light.strength, eye, frustum);
    for (const light of flashes) {
      const fade = Math.max(0, light.life / light.maxLife);
      offer(light, light.strength * fade * fade, eye, frustum);
    }
    for (let i = 0; i < count; i++) write(picks[i], i);
    uniforms.uPointCount.value = count;
  }

  return { flash: flash, addSteady: addSteady, update: update, show: show };
}
