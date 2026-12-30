import * as THREE from 'three';
import { filmCave } from './cave.js';
import { drawCut } from './cut.js';
import { EYE } from './script.js';

// Close to where the camera stands in the cave, so that the picture shows what
// is there when the screen breaks.
const CUT = { level: filmCave, x: EYE[0], y: 105, z: 388, step: 1.26 };
const WIDTH = 160;
const HEIGHT = 140;
// How high a pixel is, seen from one voxel away.
const PIXEL = 0.0039;
const BRIGHTNESS = 1.6;
const HOLE = 4.2;

// A cave as a flat picture of large pixels, as in an old 2D game. The ships fly
// in front of it, and shots dig holes in it. It fills the view of an `eye` that
// looks along -z and is so far `away`.
export function createFlatCave(eye, away) {
  const { colors, behind, solid } = drawCut(CUT, WIDTH, HEIGHT);
  const texels = new Float32Array(WIDTH * HEIGHT * 4).fill(1);
  const texture = new THREE.DataTexture(
    texels,
    WIDTH,
    HEIGHT,
    THREE.RGBAFormat,
    THREE.FloatType
  );
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(WIDTH * PIXEL * away, HEIGHT * PIXEL * away),
    new THREE.MeshBasicMaterial({
      map: texture,
      color: new THREE.Color().setScalar(BRIGHTNESS),
    })
  );
  mesh.position.copy(eye);
  mesh.position.z -= away;

  function show(pixel, from) {
    for (let c = 0; c < 3; c++) texels[pixel * 4 + c] = from[pixel * 3 + c];
  }
  for (let pixel = 0; pixel < solid.length; pixel++) show(pixel, colors);
  texture.needsUpdate = true;

  // Digs a hole where the eye sees a shot at `place` meet rock, and tells
  // whether it does.
  function hit(place) {
    const size = PIXEL * (eye.z - place.z);
    const column = Math.floor((place.x - eye.x) / size + WIDTH / 2);
    const row = Math.floor((place.y - eye.y) / size + HEIGHT / 2);
    if (!solid[row * WIDTH + column]) return false;
    const reach = Math.ceil(HOLE);
    for (let y = -reach; y <= reach; y++) {
      for (let x = -reach; x <= reach; x++) {
        const pixel = (row + y) * WIDTH + column + x;
        if (Math.hypot(x, y) > HOLE || !solid[pixel]) continue;
        solid[pixel] = 0;
        show(pixel, behind);
      }
    }
    texture.needsUpdate = true;
    return true;
  }

  return { mesh: mesh, hit: hit };
}
