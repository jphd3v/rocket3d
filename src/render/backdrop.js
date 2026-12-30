import * as THREE from 'three';

const PICTURE_WIDTH = 4096;
const PICTURE_HEIGHT = 640;
// How far the rings stand from the middle of the level, against its corners.
const RINGS = [1.15, 1.9, 3];
// The nearer rings are lower, so that those behind show above them.
const HEIGHTS = [0.45, 0.75, 1];
const MAX_RADIUS = 2300;
// The part of a ring that has a picture, in ring radii around `y`. Its lowest
// and highest rows go on below and above.
const PICTURE_LOW = -0.3;
const PICTURE_HIGH = 0.6;
const RING_LOW = -1.2;
const RING_HIGH = 1.2;

const paintVertex = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Paints one ring. r = light on it, g = glow, a = solid or open. Lengths are in
// ring radii, so that shapes keep their proportions.
const paintFragment = /* glsl */ `
uniform float uSeed;
uniform float uPeaks;
uniform float uGaps;
uniform float uRoof;
uniform float uPillars;
uniform float uGlows;
uniform bool uIsLast;
in vec2 vUv;
out vec4 outColor;
const float TURN = 6.2831853;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x),
        mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
        mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
// Noise around the ring closes without a seam.
float around(float angle, float y, float detail, float seed) {
  return noise(vec3(cos(angle), sin(angle), y) * detail + 40.0 + seed * 7.0);
}
float ridge(float angle, float detail, float seed) {
  float sharp = 1.0 - abs(around(angle, 0.0, detail, seed) * 2.0 - 1.0);
  return sharp * sharp;
}

float ground(float angle) {
  float land = smoothstep(uGaps - 0.06, uGaps + 0.1, around(angle, 0.0, 2.3, uSeed + 9.0));
  float peaks = ridge(angle, 3.0, uSeed) * 0.6 + ridge(angle, 8.0, uSeed + 1.0) * 0.28
    + ridge(angle, 26.0, uSeed + 2.0) * 0.12;
  return land < 0.02 ? -1.0 : uPeaks * peaks * land - 0.04 * (1.0 - land);
}

float ceiling(float angle) {
  float teeth = ridge(angle, 5.0, uSeed + 4.0) * 0.35
    + pow(ridge(angle, 17.0, uSeed + 5.0), 2.0) * 0.4
    + pow(ridge(angle, 41.0, uSeed + 6.0), 3.0) * 0.25;
  return uRoof * (1.0 - 0.75 * teeth);
}

// Splits the ring into cells with one thing in each. Returns three random
// numbers for this cell and the way to its middle.
vec3 rollCell(float cells, out float inside) {
  float cell = floor(vUv.x * cells);
  inside = (fract(vUv.x * cells) - 0.5) * TURN / cells;
  return vec3(hash(vec3(cell, uSeed, 3.0)), hash(vec3(cell, uSeed, 5.0)),
    hash(vec3(cell, uSeed, 7.0)));
}

void main() {
  float angle = vUv.x * TURN;
  float y = mix(${PICTURE_LOW.toFixed(2)}, ${PICTURE_HIGH.toFixed(2)}, vUv.y);
  float ragged = around(angle, y, 34.0, uSeed + 20.0) - 0.5;
  float solid = 0.0;
  // From -1 on the side turned away from the light to 1.
  float facing = 0.0;
  float edge = 1.0;

  float low = ground(angle);
  if (y < low) {
    solid = 1.0;
    facing = (ground(angle + 0.006) - ground(angle - 0.006)) * 2.2 / max(uPeaks, 0.01);
    edge = low - y;
  }
  if (uRoof > 0.0) {
    float high = ceiling(angle);
    if (y > high) {
      solid = 1.0;
      facing = -0.3;
      edge = y - high;
    }
  }

  float inside;
  vec3 roll = rollCell(11.0, inside);
  if (roll.x < uPillars) {
    // Rock worn thin in the middle.
    float x = inside - (roll.y - 0.5) * 0.2;
    float tall = (y - 0.5 * uRoof) / (0.5 * uRoof + 0.05);
    float wide = (0.022 + 0.03 * roll.z) * (0.55 + 1.6 * tall * tall) + ragged * 0.02;
    if (abs(x) < wide) {
      solid = 1.0;
      facing = x / wide;
      edge = wide - abs(x);
    }
  }

  // Light in three flat tones, in folds that run down the slopes, and brightest
  // along the upper rims.
  float light = facing + ragged * 0.5
    + (around(angle + ragged * 0.03, y * 0.3, 30.0, uSeed + 30.0) - 0.5) * 1.1;
  float tone = smoothstep(-0.12, -0.08, light) * 0.4 + smoothstep(0.24, 0.28, light) * 0.35
    + step(edge, 0.006 + 0.006 * ragged) * 0.25;

  if (uIsLast && uRoof > 0.0 && solid == 0.0) {
    // A cavern has a far wall, in the light of what lies around the corner.
    solid = 1.0;
    tone = 1.0;
  }

  // Streams that run down the slopes, and sparks of light in the rock.
  float stream = 0.0;
  float slot = vUv.x * 17.0;
  if (hash(vec3(floor(slot), uSeed, 11.0)) < uGlows && y < low) {
    float bend = (around(angle, y, 14.0, uSeed + 12.0) - 0.5) * 0.7;
    float off = abs(fract(slot) - 0.5 + bend) * TURN / 17.0;
    float fall = clamp((low - y) / max(low, 0.02), 0.0, 1.0);
    stream = step(off, 0.002 + 0.009 * fall) * step(0.12, fall);
  }
  vec2 grid = vec2(vUv.x * 520.0, y * 520.0 / TURN);
  vec2 corner = floor(grid);
  vec2 off = abs(fract(grid) - 0.5);
  float nest = smoothstep(0.62, 0.8, around(angle, y, 13.0, uSeed + 15.0));
  float spark = step(hash(vec3(corner, uSeed + 13.0)), uGlows * nest * 0.7)
    * step(off.x * 1.7 + off.y * 0.8, 0.36);
  outColor = vec4(tone, max(stream, spark) * solid, 0.0, solid);
}
`;

const ringVertex = /* glsl */ `
out vec2 vUv;
out float vHeight;
void main() {
  vUv = uv;
  vHeight = (mix(${RING_LOW.toFixed(2)}, ${RING_HIGH.toFixed(2)}, uv.y) - ${PICTURE_LOW.toFixed(2)})
    / ${(PICTURE_HIGH - PICTURE_LOW).toFixed(2)};
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const ringFragment = /* glsl */ `
uniform sampler2D uPicture;
uniform vec3 uShade;
uniform vec3 uLight;
uniform vec3 uGlow;
in vec2 vUv;
in float vHeight;
out vec4 outColor;
void main() {
  vec4 paint = texture(uPicture, vec2(vUv.x, vHeight));
  if (paint.a < 0.5) discard;
  outColor = vec4(mix(uShade, uLight, paint.r) + uGlow * paint.g, 1.0);
}
`;

function paintRing(renderer, backdrop, index) {
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uSeed: { value: (backdrop.seed || 0) + index * 3.7 },
      uPeaks: { value: (backdrop.peaks || 0) * HEIGHTS[index] },
      uGaps: { value: backdrop.gaps || 0 },
      uRoof: { value: (backdrop.roof || 0) / HEIGHTS[index] },
      uPillars: { value: backdrop.pillars || 0 },
      uGlows: { value: backdrop.glows || 0 },
      uIsLast: { value: index === RINGS.length - 1 },
    },
    vertexShader: paintVertex,
    fragmentShader: paintFragment,
    depthTest: false,
    depthWrite: false,
  });
  const target = new THREE.WebGLRenderTarget(PICTURE_WIDTH, PICTURE_HEIGHT, {
    wrapS: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter,
    generateMipmaps: true,
    depthBuffer: false,
  });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  sheet.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(sheet);
  renderer.setRenderTarget(target);
  renderer.render(scene, new THREE.Camera());
  renderer.setRenderTarget(null);
  sheet.geometry.dispose();
  material.dispose();
  return target.texture;
}

// Rings of painted scenery that stand around the level, one behind the other.
// They have real places in the world, so they slide past each other as the
// ship moves, and fog and ink lines treat them like everything else.
//
// level.atmosphere.backdrop:
//   y              height of the horizon
//   near, far      color of the shaded sides on the first and the last ring
//   light          how much brighter the lit sides are
//   glow           color of streams and sparks
//   seed
// and what is painted, all 0 if left out:
//   peaks          height of the mountains, in ring radii
//   gaps           share of the ring without mountains, for islands in a sea
//   roof           height of a hanging ceiling, in ring radii
//   pillars, glows how many rock pillars and glowing spots there are, 0..1
export function createBackdrop(renderer, level) {
  const { backdrop } = level.atmosphere;
  const { size } = level;
  const group = new THREE.Group();
  if (!backdrop) return group;
  const corner = Math.hypot(size.x, size.z) / 2;
  const near = new THREE.Vector3().fromArray(backdrop.near);
  const far = new THREE.Vector3().fromArray(backdrop.far);
  RINGS.forEach(function (reach, i) {
    const radius = Math.min(corner * reach, MAX_RADIUS);
    const shade = near.clone().lerp(far, i / (RINGS.length - 1));
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(
        radius,
        radius,
        radius * (RING_HIGH - RING_LOW),
        96,
        1,
        true
      ),
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        side: THREE.BackSide,
        uniforms: {
          uPicture: { value: paintRing(renderer, backdrop, i) },
          uShade: { value: shade },
          uLight: { value: shade.clone().multiplyScalar(backdrop.light) },
          uGlow: {
            value: new THREE.Vector3().fromArray(backdrop.glow || [0, 0, 0]),
          },
        },
        vertexShader: ringVertex,
        fragmentShader: ringFragment,
      })
    );
    ring.position.set(size.x / 2, backdrop.y, size.z / 2);
    // Behind all voxels and before the sky, the nearest ring first.
    ring.renderOrder = 900 + i;
    ring.matrixAutoUpdate = false;
    ring.updateMatrix();
    group.add(ring);
  });
  return group;
}
