import * as THREE from 'three';
import {
  createVoxelWorld,
  loadVoxelWorld,
  updateLods,
  updateVoxelWorld,
  cullTerrain,
  showAllTerrain,
  terrainLayer,
  isSolidAt,
  flushLight,
} from '../world/voxel-world.js';
import { createElements } from '../elements/index.js';
import { resolvePalette } from '../world/materials.js';
import { moveWaves, surfaceAt } from '../world/liquids.js';
import { moveMist } from '../world/mist.js';
import { createSharedUniforms } from './shared-uniforms.js';
import { createTerrainMaterials } from './terrain-material.js';
import { createBackdrop } from './backdrop.js';
import { createSky } from './sky.js';
import { createLiquids } from './liquid.js';
import { createWaterfalls } from './waterfalls.js';
import { createBolts } from './bolts.js';
import { createParticles } from './particles.js';
import { createShadows } from './shadows.js';
import { createFrame } from './frame.js';
import { createPipeline } from './pipeline.js';
import { createView } from './view.js';
import { createWeather } from './weather.js';
import { createDynamicLights } from './dynamic-lights.js';

// Everything needed to put a level on screen: the voxel world, its lighting
// and the frame pipeline. The game and the review mode both build on this.
export async function createStage(renderer, level, start, onProgress) {
  const uniforms = createSharedUniforms(level);
  const frame = createFrame();
  const palette = resolvePalette(level.palette);
  const materials = createTerrainMaterials(uniforms, palette, frame);
  const world = createVoxelWorld(level, materials);
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = true;
  scene.add(world.group);

  const lights = createDynamicLights(uniforms);
  const sunlight = new THREE.DirectionalLight(0xffffff, 1);
  sunlight.position.copy(uniforms.uSunDirection.value);
  const skylight = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  scene.add(sunlight, sunlight.target, skylight);

  await loadVoxelWorld(world, start, onProgress);
  uniforms.uLightVolume.value = world.lightTexture;

  scene.add(createBackdrop(renderer, level));
  scene.add(createSky(renderer, level, uniforms));
  scene.add(createLiquids(level, uniforms, frame));
  const generator = level.createGenerator();
  const waterfalls = createWaterfalls(
    world,
    level,
    generator.stamps,
    palette,
    uniforms
  );
  scene.add(waterfalls.group);
  const particles = createParticles(uniforms, frame);
  scene.add(particles.mesh);
  const bolts = createBolts(uniforms);
  scene.add(bolts.mesh);
  for (const mesh of createWeather(level, uniforms)) scene.add(mesh);
  const shadows = createShadows(renderer, world, uniforms);
  shadows.renderAll();
  const pipeline = createPipeline(renderer, level, uniforms, frame);

  const rockets = [];
  const views = [];
  // The positions of the cameras, and of what they look at.
  const eyes = [];
  const focuses = [];
  const toScreen = new THREE.Matrix4();

  // `deltaSeconds` is time of the game, `now` in milliseconds real time.
  function update(elapsed, deltaSeconds, now) {
    uniforms.uTime.value = elapsed;
    moveWaves(elapsed);
    moveMist(elapsed);
    updateVoxelWorld(world, eyes, now);
    flushLight(world, renderer);
    waterfalls.update(now);
    stage.elements.update(focuses);
    particles.upload();
    lights.update(deltaSeconds);
    for (const view of views) view.update(deltaSeconds);
    shadows.refreshChanged(now);
  }

  // Draws the pictures of all views next to each other.
  function render() {
    shadows.drawShips();
    for (const view of views) {
      const { camera, index } = view;
      camera.updateMatrixWorld();
      toScreen.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse
      );
      view.frustum.setFromProjectionMatrix(toScreen);
      cullTerrain(world, terrainLayer(index), view.frustum);
      view.show();
      pipeline.render(scene, view, views.length);
    }
  }

  const stage = {
    renderer: renderer,
    scene: scene,
    world: world,
    uniforms: uniforms,
    frame: frame,
    lights: lights,
    particles: particles,
    bolts: bolts,
    falls: waterfalls.falls,
    daylight: { sun: sunlight, sky: skylight },
    isLiquidOpen: function (x, z, liquid) {
      return !isSolidAt(
        world,
        Math.floor(x),
        Math.floor(surfaceAt(liquid, x, z) - 0.5),
        Math.floor(z)
      );
    },
    rockets: rockets,
    addShip: function (rocket) {
      shadows.addShip(rocket);
      rockets.push(rocket);
    },
    pipeline: pipeline,
    // Adds a picture to the screen, see view.js.
    addView: function (options) {
      const view = createView(stage, level, options);
      views.push(view);
      eyes.push(view.camera.position);
      focuses.push(view.focus);
      return view;
    },
    // Something touches a liquid, see ripples.js.
    ripple: function (x, z, radius, strength) {
      for (const { ripples } of views) ripples.splat(x, z, radius, strength);
    },
    update: update,
    render: render,
    capture: function (position, pixels) {
      updateLods(world, [position]);
      showAllTerrain(world);
      return pipeline.capture(scene, position, pixels);
    },
  };
  stage.elements = createElements(stage, level, generator.locate);
  stage.elements.open();
  return stage;
}
