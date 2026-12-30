import * as THREE from 'three';

const FIELD_OF_VIEW = 82;
const FAR = 2600;
// As many as on a screen of 2560 x 1440. The browser stretches the picture over
// larger ones, whose pixels would cost more than anybody sees.
const MAX_PIXELS = 2560 * 1440;
// The pipeline draws into textures with a range beyond the screen's, which takes
// one of these.
const RANGE_EXTENSIONS = [
  'EXT_color_buffer_float',
  'EXT_color_buffer_half_float',
];

// Brush strokes hide the difference to a sharper picture, so high-density
// screens get one pixel per CSS pixel and a better frame rate.
function getPixelRatio({ clientWidth, clientHeight }) {
  const limit = Math.sqrt(MAX_PIXELS / (clientWidth * clientHeight));
  return Math.min(window.devicePixelRatio, 1, limit);
}

function resize(renderer, cameras) {
  const canvas = renderer.domElement;
  const ratio = getPixelRatio(canvas);
  const width = Math.floor(canvas.clientWidth * ratio);
  const height = Math.floor(canvas.clientHeight * ratio);
  renderer.setSize(width, height, false);
  for (const camera of cameras) {
    camera.aspect = width / cameras.length / height;
    camera.updateProjectionMatrix();
  }
}

function createWebGLRenderer() {
  try {
    return new THREE.WebGLRenderer({
      canvas: document.getElementById('c'),
      powerPreference: 'high-performance',
    });
  } catch (error) {
    throw new Error('this browser or graphics card does not offer WebGL 2.', {
      cause: error,
    });
  }
}

// onLost() is called when the graphics card gives the picture up, as after a
// crash of its driver. The terrain is only in its memory, so the level has to be
// loaded anew.
export function createRenderer(onLost) {
  const renderer = createWebGLRenderer();
  if (!RANGE_EXTENSIONS.some(renderer.extensions.has)) {
    throw new Error(
      "this graphics card can't draw pictures with bright light."
    );
  }
  renderer.domElement.addEventListener('webglcontextlost', onLost);
  // The frame pipeline tone-maps, and the stage renders its own shadows.
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.info.autoReset = false;
  return renderer;
}

export function createCamera() {
  return new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, FAR);
}

// Fits the renderer to the window, now and whenever its size changes, and the
// cameras to their pictures, which stand side by side.
export function followWindow(renderer, cameras) {
  resize(renderer, cameras);
  window.addEventListener('resize', function () {
    resize(renderer, cameras);
  });
}
