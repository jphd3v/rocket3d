import * as THREE from 'three';
import { isInEye } from '../elements/storm.js';
import { smoothstep } from '../math.js';
import { setRocketInk } from '../rocket.js';
import { getRocketForwardVector } from '../rocket-orientation.js';
import { liquidAt, surfaceAt } from '../world/liquids.js';
import { seenThroughMist } from '../world/mist.js';
import { isSolidAt, sampleLight, terrainLayer } from '../world/voxel-world.js';
import { createRipples } from './ripples.js';
import { WAKE_POINTS } from './shared-uniforms.js';
import { createWake } from './wake.js';

const SUN_CHECK_REACH = 420;
const LAVA_HAZE = [2.2, 0.5, 0.06, 0.5];

// What one camera sees of the level: how bright the picture is, how the ships
// in it are lit, the waves on the water and the haze under it. Players who
// share the screen have one each.
//
// options: camera, index (its place on the screen, from the left), ship (the one
// the picture is about, from game/player-ship.js, or null)
export function createView(stage, level, options) {
  const { world, uniforms, daylight } = stage;
  const { camera, ship } = options;
  const focus = ship ? ship.rocket.position : camera.position;
  const ripples = createRipples(stage.renderer, uniforms);
  const wake = createWake(WAKE_POINTS);
  const toSun = uniforms.uSunDirection.value;
  const sunColor = uniforms.uSunColor.value;
  const probe = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const eyeLight = new THREE.Color();
  // Of the ships: what the voxels around them have.
  const ambient = new THREE.Color();
  let sunSeen = 1;
  // How hard the ship blows at the plants around it.
  let wash = 0;
  camera.layers.enable(terrainLayer(options.index));
  let adaptation = 1;
  // What the pipeline makes of the scene. The last three are for
  // game/screen-feel.js.
  const picture = {
    exposure: level.atmosphere.exposure,
    under: new THREE.Vector4(0, 0, 0, 0),
    mist: new THREE.Vector4(0, 0, 0, 0),
    rush: 0,
    hurt: 0,
    impactFrame: 0,
  };
  const view = {
    camera: camera,
    index: options.index,
    focus: focus,
    // What the camera sees, for each picture.
    frustum: new THREE.Frustum(),
    ripples: ripples,
    picture: picture,
    // Whether the camera is below the surface of a liquid.
    isUnderWater: false,
    // How far rock in front of the ship is see-through, 0 to 1.
    peek: 0,
  };

  function isSunBlocked(position) {
    if (level.storm && !isInEye(level.storm, toSun, position)) return true;
    for (let t = 10; t < SUN_CHECK_REACH; t += t < 60 ? 2 : 5) {
      probe.copy(position).addScaledVector(toSun, t);
      if (probe.y > world.size.y) return false;
      if (
        isSolidAt(
          world,
          Math.floor(probe.x),
          Math.floor(probe.y),
          Math.floor(probe.z)
        )
      ) {
        return true;
      }
    }
    return false;
  }

  // How much a passing storm darkens a place that sees so much of the sky.
  function squallUnder(sky) {
    return uniforms.uSquall.value * smoothstep(0, 0.4, sky);
  }

  function updateAmbient() {
    const sky = sampleLight(world, focus, ambient);
    ambient.multiplyScalar(1 - 0.5 * squallUnder(sky));
    sunSeen += ((isSunBlocked(focus) ? 0 : 1) - sunSeen) * 0.12;
  }

  function followShip(deltaSeconds) {
    const { visible } = ship.rocket;
    wake.update(focus, visible, deltaSeconds);
    const target = visible ? 0.35 + 0.65 * ship.actions.thrust : 0;
    wash += (target - wash) * Math.min(1, deltaSeconds * 4);
  }

  // The eye slowly opens up in the dark.
  function adapt(sky, deltaSeconds) {
    const brightness = Math.min(
      1,
      (eyeLight.r + eyeLight.g * 1.4 + eyeLight.b) * 0.55 + sunSeen * 0.25
    );
    const target = 1.42 - 0.5 * brightness;
    adaptation += (target - adaptation) * Math.min(1, deltaSeconds * 1.6);
    picture.exposure =
      level.atmosphere.exposure * adaptation * (1 - 0.3 * squallUnder(sky));
  }

  function lookUnderWater() {
    const { under } = picture;
    const { x, y, z } = camera.position;
    const liquid = liquidAt(level, x, z, y);
    view.isUnderWater = liquid !== null && y < surfaceAt(liquid, x, z);
    if (!view.isUnderWater) {
      under.w = 0;
    } else if (liquid.type === 'lava') {
      under.fromArray(LAVA_HAZE);
    } else {
      const { deep, murk = 0.032 } = liquid;
      under.set(
        deep[0] + eyeLight.r * 0.03,
        deep[1] + eyeLight.g * 0.17,
        deep[2] + eyeLight.b * 0.22,
        murk
      );
    }
  }

  // Once per frame while the game runs.
  view.update = function (deltaSeconds) {
    ripples.update(focus, deltaSeconds);
    if (ship) followShip(deltaSeconds);
    updateAmbient();
    const sky = sampleLight(world, camera.position, eyeLight);
    adapt(sky, deltaSeconds);
    lookUnderWater();
    stage.elements.mistAt(camera.position, picture.mist);
  };

  // Lights ordinary three.js materials (ships, creatures).
  function lightObjects() {
    const { sun, sky } = daylight;
    sun.color.setRGB(sunColor.x, sunColor.y, sunColor.z);
    sun.intensity = 0.9 * sunSeen;
    sky.color.copy(ambient).multiplyScalar(1.9).addScalar(0.24);
    sky.groundColor.copy(ambient).multiplyScalar(0.9).addScalar(0.12);
    sky.intensity = 1.6;
  }

  // Tells the shaders where the ship is.
  function showShip() {
    const { rocket } = ship;
    getRocketForwardVector(rocket, forward);
    uniforms.uShipPosition.value.copy(rocket.position);
    uniforms.uShipWash.value = wash;
    uniforms.uPeek.value = view.peek;
    // It takes time in every pixel, so only while it is needed.
    world.materials.terrain.alphaToCoverage = view.peek > 0;
    uniforms.uHeadDirection.value.copy(forward);
    uniforms.uHeadPosition.value
      .copy(rocket.position)
      .addScaledVector(forward, 4);
    uniforms.uWake.value = wake.points;
  }

  // The ink around ships would give them away in mist that hides the rest of them.
  function fadeShips() {
    for (const rocket of stage.rockets) {
      const seen = seenThroughMist(world, camera.position, rocket.position);
      setRocketInk(rocket, smoothstep(0.4, 0.8, seen));
    }
  }

  // Sets everything up that differs from picture to picture.
  view.show = function () {
    lightObjects();
    ripples.show();
    if (ship) showShip();
    fadeShips();
    stage.lights.show(camera.position, view.frustum);
    stage.elements.show(camera);
  };

  return view;
}
