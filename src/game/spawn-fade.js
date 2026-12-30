import * as THREE from 'three';
import { clamp01, lerp, smoothstep } from '../math.js';

const FADE_MS = 1650;
const FADE_COLOR = new THREE.Color(0xffffff);
const FADE_EMISSIVE = new THREE.Color(0xffddaa);

// A ship that enters the level glows into view and can't be hurt meanwhile.
export function createSpawnFade(rocket, physics) {
  const material = rocket.material;
  const color = material.color.clone();
  const emissive = material.emissive.clone();
  const emissiveIntensity = material.emissiveIntensity;
  const fade = { active: false };
  let startTime = 0;

  // Only opaque objects can be seen through water.
  function setTransparent(transparent) {
    material.transparent = transparent;
    material.blending = transparent ? THREE.NormalBlending : THREE.NoBlending;
    // Through a hull of glass it would be seen as a black block.
    rocket.userData.outline.visible = !transparent;
  }

  function show(progress) {
    material.opacity = progress;
    material.emissive.copy(emissive).lerp(FADE_EMISSIVE, 1 - progress);
    material.emissiveIntensity = lerp(2.1, emissiveIntensity, progress);
    material.color.copy(color).lerp(FADE_COLOR, (1 - progress) * 0.55);
  }

  fade.start = function (currentTime) {
    startTime = currentTime;
    fade.active = true;
    physics.setInvulnerable(true);
    rocket.visible = true;
    setTransparent(true);
    show(0);
  };

  fade.update = function (currentTime) {
    if (!rocket.visible || !fade.active) return;
    const progress = clamp01((currentTime - startTime) / FADE_MS);
    show(smoothstep(0, 1, progress));
    if (progress < 1) return;
    setTransparent(false);
    fade.active = false;
    physics.setInvulnerable(false);
  };

  return fade;
}
