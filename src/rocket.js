import * as THREE from 'three';
import { createBoxGeometry } from './game/box-geometry.js';
import { clamp01, lerp } from './math.js';
import { addRimLight } from './render/rim-light.js';
import { ROCKET_VOXELS } from './rocket-voxels.js';

const INK_COLOR = 0x1a0a14;
const INK_WIDTH = 0.11;

// Light falls on the hull in three flat steps.
const toneSteps = new THREE.DataTexture(
  new Uint8Array([120, 190, 255]),
  3,
  1,
  THREE.RedFormat
);
toneSteps.needsUpdate = true;

function createHullGeometry(voxelSize) {
  return createBoxGeometry(
    ROCKET_VOXELS.map(function (voxel) {
      return [voxel.x, voxel.y, voxel.z, voxelSize, voxelSize, voxelSize];
    })
  );
}

// Paints the hull brighter and cooler towards the top, warmer towards the
// belly, with a slightly different shade on every voxel.
function paintHull(geometry, color) {
  const { position, normal, color: colors } = geometry.attributes;
  const base = new THREE.Color(color);
  for (let i = 0; i < position.count; i++) {
    const height = clamp01((position.getY(i) / 1.2 + 1) * 0.5);
    const facing = clamp01((normal.getY(i) + 1) * 0.5);
    const voxelX = Math.round(position.getX(i));
    const voxelZ = Math.round(position.getZ(i));
    const speckle =
      Math.abs(Math.sin(voxelX * 12.9898 + voxelZ * 37.719)) * 0.12;
    const brightness =
      lerp(0.62, 1.08, height * 0.55 + facing * 0.45) + speckle;
    const cool = lerp(0, 0.12, height * 0.65 + facing * 0.35);
    const warm = lerp(0.16, 0, height);
    colors.setXYZ(
      i,
      clamp01(base.r * brightness + cool * 0.35),
      clamp01(base.g * brightness + cool * 0.48 - warm * 0.18),
      clamp01(base.b * brightness + cool * 0.85 - warm * 0.28)
    );
  }
}

// The ship again, slightly larger and inside out: only its rim shows.
function createInkOutline() {
  return new THREE.Mesh(
    createHullGeometry(1 + INK_WIDTH * 2),
    new THREE.MeshBasicMaterial({
      color: INK_COLOR,
      side: THREE.BackSide,
      blending: THREE.NoBlending,
    })
  );
}

// How much of the ink around a ship is drawn, from 0 to 1. Without blending the
// opacity goes into the alpha channel of the scene, where the pipeline looks for it.
export function setRocketInk({ material, userData }, share) {
  if (!material.transparent) material.opacity = share;
  userData.outline.material.opacity = share;
}

// livery: see game/liveries.js
export function createRocket(livery) {
  const rocket = new THREE.Group();
  const material = new THREE.MeshToonMaterial({
    gradientMap: toneSteps,
    emissive: 0x441500,
    emissiveIntensity: 0.6,
    vertexColors: true,
    blending: THREE.NoBlending,
  });
  const geometry = createHullGeometry(1);
  paintHull(geometry, livery.hull);
  addRimLight(geometry, material, ROCKET_VOXELS);
  const hull = new THREE.Mesh(geometry, material);
  hull.castShadow = true;
  hull.receiveShadow = true;

  const outline = createInkOutline();
  hull.add(outline);
  rocket.add(hull);
  rocket.userData.visualMesh = hull;
  rocket.userData.outline = outline;
  rocket.userData.livery = livery;
  rocket.material = material;
  return rocket;
}
