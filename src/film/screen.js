import * as THREE from 'three';
import { LIGHTING_GLSL } from '../render/shared-uniforms.js';
import { createRandom } from '../world/noise.js';

const GRAVITY = 15;
// Rings and sectors in which the screen breaks around the hit.
const RINGS = [0, 0.5, 1.2, 2.2, 3.6, 5.4, 7.6, 10.5, 20];
const SECTORS = 15;
// The screen goes on beyond the picture, so that nobody sees it end.
const MARGIN = 1.6;
// How fast the cracks run, in voxels per second.
const CRACK_SPEED = 130;

// The values of each corner, and how many numbers they are.
const SIZES = {
  position: 3,
  aMiddle: 3,
  aFlight: 3,
  aSpin: 4,
  aDelay: 1,
  aRim: 1,
  aSeen: 2,
};

// Every corner of a shard knows the middle of its shard and how that flies:
// aFlight is its speed, aSpin the axis and rate of its turning, aDelay when the
// crack gets there. aRim is 0 along the edges, aSeen the place in the picture.
const vertex = /* glsl */ `
uniform float uAge;
uniform float uSpread;
in vec3 aMiddle;
in vec3 aFlight;
in vec4 aSpin;
in float aDelay;
in float aRim;
in vec2 aSeen;
out vec3 vWorld;
out vec3 vNormal;
out float vRim;
out vec2 vSeen;
flat out float vCracked;
void main() {
  float age = max(0.0, uAge - aDelay);
  vec3 axis = aSpin.xyz;
  float angle = aSpin.w * age;
  float c = cos(angle);
  float s = sin(angle);
  vec3 arm = (position - aMiddle) * uSpread;
  arm = arm * c + cross(axis, arm) * s + axis * dot(axis, arm) * (1.0 - c);
  vec3 n = vec3(0.0, 0.0, 1.0);
  vNormal = n * c + cross(axis, n) * s + axis * dot(axis, n) * (1.0 - c);
  // The air slows the pieces down.
  float way = (1.0 - exp(-0.8 * age)) / 0.8;
  vec3 wide = vec3(uSpread, uSpread, 1.0);
  vec3 place = arm + (aMiddle + aFlight * way) * wide;
  place.y -= uSpread * 0.5 * ${GRAVITY.toFixed(1)} * age * age;
  vWorld = (modelMatrix * vec4(place, 1.0)).xyz;
  vRim = aRim;
  vSeen = aSeen;
  vCracked = step(1e-5, age);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const fragment = /* glsl */ `
${LIGHTING_GLSL}
uniform sampler2D uPicture;
uniform float uBrightness;
in vec3 vWorld;
in vec3 vNormal;
in float vRim;
in vec2 vSeen;
flat in float vCracked;
out vec4 outColor;
void main() {
  vec3 view = normalize(vWorld - cameraPosition);
  vec3 normal = normalize(vNormal);
  bool isFront = dot(normal, view) < 0.0;
  if (!isFront) normal = -normal;
  vec3 color = isFront ? textureLod(uPicture, vSeen, 0.0).rgb * uBrightness : vec3(0.1, 0.22, 0.28);
  vec3 bounce = reflect(view, normal);
  float graze = pow(1.0 - max(0.0, dot(-view, normal)), 3.0);
  vec3 sheen = skyAt(normalize(vec3(bounce.x, abs(bounce.y), bounce.z)));
  color = mix(color, sheen, vCracked * min(1.0, graze + (isFront ? 0.0 : 0.15)));
  float edge = vCracked * smoothstep(0.16, 0.0, vRim);
  color = mix(color, vec3(1.0, 1.4, 1.45), edge * 0.85);
  outColor = vec4(color, 1.0);
}
`;

// Cracks around a bump are the edges of the shards into which the screen breaks
// there later: so far out at most, and that many of the sectors run on further.
const CRACKED_RINGS = 3;
const LONG_RINGS = 5;
const LONG_SECTORS = [1, 4, 8, 11, 13];
const CRACK_WIDTH = 0.07;

const crackVertex = /* glsl */ `
in float aDelay;
out float vDelay;
void main() {
  vDelay = aDelay;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const crackFragment = /* glsl */ `
uniform float uAge;
in float vDelay;
out vec4 outColor;
void main() {
  if (vDelay > uAge) discard;
  float flash = 1.0 + 3.0 * exp(-(uAge - vDelay) * 9.0);
  outColor = vec4(vec3(0.95, 1.25, 1.3) * flash, 1.0);
}
`;

// Cuts a polygon of [u, v] corners at a side of the screen.
function clip(corners, axis, limit, way) {
  const out = [];
  corners.forEach(function (a, i) {
    const b = corners[(i + 1) % corners.length];
    const insideA = (a[axis] - limit) * way <= 0;
    const insideB = (b[axis] - limit) * way <= 0;
    if (insideA) out.push(a);
    if (insideA === insideB) return;
    const t = (limit - a[axis]) / (b[axis] - a[axis]);
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  });
  return out;
}

function clipToScreen(corners, width, height) {
  let out = clip(corners, 0, -width / 2, -1);
  out = clip(out, 0, width / 2, 1);
  out = clip(out, 1, -height / 2, -1);
  return clip(out, 1, height / 2, 1);
}

// The corners of the shards around a hit at (u, v), by ring and sector.
function crackGrid(u, v) {
  const random = createRandom(29);
  return RINGS.map(function (radius, ring) {
    return Array.from({ length: SECTORS }, function (_, sector) {
      const angle =
        ((sector + 0.5 * (ring % 2) + (random() - 0.5) * 0.7) / SECTORS) *
        Math.PI *
        2;
      const r = radius * (0.85 + 0.3 * random());
      return [u + Math.cos(angle) * r, v + Math.sin(angle) * r];
    });
  });
}

// The outlines of the shards.
function crack(grid) {
  const outlines = [];
  for (let ring = 0; ring < RINGS.length - 1; ring++) {
    for (let sector = 0; sector < SECTORS; sector++) {
      const next = (sector + 1) % SECTORS;
      const [a, b] = [grid[ring][sector], grid[ring + 1][sector]];
      const [d, c] = [grid[ring][next], grid[ring + 1][next]];
      if (ring % 2 === 0) outlines.push([a, b, c], [a, c, d]);
      else outlines.push([a, b, c, d]);
    }
  }
  return outlines;
}

// The cracks that a bump at `hit` leaves in the screen, which holds.
// `show(age)` is called with the seconds since then.
export function createCracks(hit) {
  const grid = crackGrid(hit[0], hit[1]);
  const positions = [];
  const delays = [];

  function draw(a, b, widthA, widthB) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (length < 0.01) return;
    const delayA = Math.hypot(a[0] - hit[0], a[1] - hit[1]) / CRACK_SPEED;
    const delayB = Math.hypot(b[0] - hit[0], b[1] - hit[1]) / CRACK_SPEED;
    function put([x, y], width, side, delay) {
      const reach = (width * side) / length;
      positions.push(x - dy * reach, y + dx * reach, 0);
      delays.push(delay);
    }
    put(a, widthA, 1, delayA);
    put(a, widthA, -1, delayA);
    put(b, widthB, 1, delayB);
    put(b, widthB, 1, delayB);
    put(a, widthA, -1, delayA);
    put(b, widthB, -1, delayB);
  }

  for (let sector = 0; sector < SECTORS; sector++) {
    const rings = LONG_SECTORS.includes(sector) ? LONG_RINGS : CRACKED_RINGS;
    for (let ring = 0; ring < rings; ring++) {
      draw(
        grid[ring][sector],
        grid[ring + 1][sector],
        CRACK_WIDTH * (1 - ring / rings),
        CRACK_WIDTH * (1 - (ring + 1) / rings)
      );
    }
    for (let ring = 1; ring < CRACKED_RINGS; ring++) {
      const next = grid[ring][(sector + 1) % SECTORS];
      const width = CRACK_WIDTH * 0.55;
      draw(grid[ring][sector], next, width, width);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute('aDelay', new THREE.Float32BufferAttribute(delays, 1));
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { uAge: { value: 0 } },
    vertexShader: crackVertex,
    fragmentShader: crackFragment,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return {
    mesh: mesh,
    show: function (age) {
      material.uniforms.uAge.value = age;
    },
  };
}

// The game's screen, which breaks at `hit` ([u, v] from its middle) into shards
// that fly to the player along z and carry their piece of `picture` with them.
// `show(age, spread)` is called with the seconds since then and with how much
// wider the camera sees by now: the screen fills its view all the same.
//
// options: picture (a texture that goes on mirrored beyond its border),
// brightness (of it), width, height, hit
export function createScreen(uniforms, options) {
  const { width, height, hit } = options;
  const random = createRandom(71);
  const lists = {};
  for (const name in SIZES) lists[name] = [];

  function add(corners) {
    const middle = [0, 0];
    for (const [x, y] of corners) {
      middle[0] += x / corners.length;
      middle[1] += y / corners.length;
    }
    const du = middle[0] - hit[0];
    const dv = middle[1] - hit[1];
    const away = Math.hypot(du, dv) + 0.01;
    const force = 1 / (1 + away * 0.13);
    // The further out, the faster, so that the screen bursts evenly and no
    // smaller plate stays in the middle.
    const out = (3 + 3.2 * away) * (0.8 + 0.4 * random());
    const flight = [
      (du / away) * out,
      (dv / away) * out + 3 * force,
      (7 + 26 * random()) * force + 1,
    ];
    const spin = new THREE.Vector3(
      random() - 0.5,
      random() - 0.5,
      random() - 0.5
    )
      .normalize()
      .toArray();
    spin.push((2 + 9 * random()) * (0.3 + force));

    function put([x, y], rim) {
      lists.position.push(x, y, 0);
      lists.aMiddle.push(middle[0], middle[1], 0);
      lists.aFlight.push(...flight);
      lists.aSpin.push(...spin);
      lists.aDelay.push(away / CRACK_SPEED);
      lists.aRim.push(rim);
      lists.aSeen.push(x / width + 0.5, y / height + 0.5);
    }
    corners.forEach(function (corner, i) {
      put(middle, 1);
      put(corner, 0);
      put(corners[(i + 1) % corners.length], 0);
    });
  }
  for (const outline of crack(crackGrid(hit[0], hit[1]))) {
    const corners = clipToScreen(outline, width * MARGIN, height * MARGIN);
    if (corners.length > 2) add(corners);
  }

  const geometry = new THREE.BufferGeometry();
  for (const name in SIZES) {
    geometry.setAttribute(
      name,
      new THREE.Float32BufferAttribute(lists[name], SIZES[name])
    );
  }
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: Object.assign({}, uniforms, {
      uAge: { value: 0 },
      uSpread: { value: 1 },
      uPicture: { value: options.picture },
      uBrightness: { value: options.brightness },
    }),
    vertexShader: vertex,
    fragmentShader: fragment,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return {
    mesh: mesh,
    show: function (age, spread) {
      material.uniforms.uAge.value = age;
      material.uniforms.uSpread.value = spread;
    },
  };
}
