import * as THREE from 'three';
import { smoothstep } from '../math.js';
import { LIGHTING_GLSL } from '../render/shared-uniforms.js';
import { createLightning } from './lightning.js';

// How far out the clouds go, and how high the wall of the eye rises.
const CLOUD_REACH = 2400;
const WALL_HEIGHT = 520;
const AROUND = 144;
const OUTWARD = 40;
// How much higher than the edge of the eye the clouds lie away from it.
const RISE = 12;
// How thick the mist is inside the clouds (share per voxel). It begins where
// the wind does that turns ships back, and leaves a ship in sight.
const MIST = 0.035;

const cloudVertex = /* glsl */ `
${LIGHTING_GLSL}
out vec3 vWorld;
out vec2 vFlow;
out float vLump;
void main() {
  vec3 p = position;
  vec2 q = p.xz - uStorm.xy;
  float r = length(q);
  // Everything turns around the eye, and faster close to it.
  float turn = log(r / uStorm.z) * 1.7 - uTime * 0.03;
  vFlow = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * q;
  float lump = valueNoise(vec3(vFlow * 0.013, p.y * 0.013)) * 0.65
    + valueNoise(vec3(vFlow * 0.034, p.y * 0.034 + 9.0)) * 0.35;
  vLump = lump;
  float wall = smoothstep(uStorm.w + 10.0, uStorm.w + 90.0, p.y);
  p.xz += q / r * (lump - 0.5) * mix(26.0, 90.0, wall);
  p.y -= (lump - 0.45) * mix(38.0, 0.0, wall);
  vWorld = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const cloudFragment = /* glsl */ `
${LIGHTING_GLSL}
uniform vec3 uDark;
uniform vec3 uMiddle;
uniform vec3 uLit;
uniform vec4 uStrike;
in vec3 vWorld;
in vec2 vFlow;
in float vLump;
out vec4 outColor;
void main() {
  vec3 at = vec3(vFlow, vWorld.y);
  float billow = 1.0 - abs(valueNoise(at * 0.013) * 2.0 - 1.0);
  billow = billow * 0.62 + (1.0 - abs(valueNoise(at * 0.031) * 2.0 - 1.0)) * 0.3
    + valueNoise(at * 0.09) * 0.08;
  float tone = billow * 0.7 + (0.5 - vLump) * 0.9;
  vec3 color = mix(uDark, uMiddle, smoothstep(0.24, 0.29, tone));
  color = mix(color, uMiddle * 1.45, smoothstep(0.5, 0.54, tone) * 0.6);

  // The sun reaches the inside of the wall, more of it further up and on the
  // side across from it.
  float r = distance(vWorld.xz, uStorm.xy);
  float up = smoothstep(uStorm.w - 14.0, uStorm.w + 150.0, vWorld.y);
  float across = dot(normalize(vWorld.xz - uStorm.xy), -normalize(uSunDirection.xz));
  float rim = smoothstep(uStorm.z * 1.5, uStorm.z, r);
  float sun = up * 0.5 + rim * 0.34 + across * 0.26 * max(up, rim) + (billow - 0.5) * 1.5;
  sun *= max(up, rim);
  color = mix(color, uLit * vec3(0.3, 0.38, 0.54), smoothstep(0.2, 0.24, sun));
  color = mix(color, uLit * vec3(0.58, 0.62, 0.72), smoothstep(0.55, 0.59, sun));
  color = mix(color, uLit, smoothstep(0.92, 0.97, sun));

  float near = exp(-distance(vWorld.xz, uStrike.xy) / uStrike.z);
  color += vec3(0.62, 0.72, 1.1) * uStrike.w * near * (0.35 + billow);
  // A camera close to the clouds or in them looks through a hole that opens
  // around it, or they would hide the ship.
  float hole = 85.0 * smoothstep(uStorm.w - 30.0, uStorm.w - 6.0, cameraPosition.y);
  float away = distance(vWorld, cameraPosition) + 40.0 * (billow - 0.5);
  float seen = hole > 0.0 ? smoothstep(hole * 0.6, hole, away) : 1.0;
  outColor = vec4(color, floor(seen * 4.0 + 0.5) * 0.25);
}
`;

const veilVertex = /* glsl */ `
out vec3 vWorld;
void main() {
  vWorld = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

// Torn cloud that drifts across the eye, so that the open sky has a top as well.
const veilFragment = /* glsl */ `
${LIGHTING_GLSL}
uniform vec3 uLit;
in vec3 vWorld;
out vec4 outColor;
void main() {
  vec2 q = vWorld.xz - uStorm.xy;
  float r = length(q);
  float turn = r * 0.006 - uTime * 0.02;
  // Noise along the ring is coarser than across it, which pulls streaks.
  vec2 way = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * q / max(r, 1.0);
  float cloud = valueNoise(vec3(way * 2.6, r * 0.03 + 4.0)) * 0.55
    + valueNoise(vec3(way * 7.0, r * 0.075)) * 0.3
    + valueNoise(vec3(q * 0.09, uTime * 0.04)) * 0.15;
  cloud += 0.16 * smoothstep(uStorm.z * 0.55, uStorm.z, r);
  float cover = smoothstep(0.52, 0.7, cloud) * 0.75;
  cover *= smoothstep(6.0, 60.0, distance(vWorld, cameraPosition));
  outColor = vec4(uLit * mix(vec3(0.62, 0.68, 0.8), vec3(0.85), smoothstep(0.62, 0.65, cloud)), cover);
}
`;

// A flat disc of clouds that curls up into the wall of the eye.
function createCloudGeometry(eye, radius, height) {
  const positions = [];
  const index = [];
  for (let ring = 0; ring <= OUTWARD; ring++) {
    const t = ring / OUTWARD;
    // The first third climbs the wall from the top down to its lower edge.
    const isWall = t < 0.35;
    const up = isWall ? 1 - t / 0.35 : 0;
    const out = isWall ? 0 : (t - 0.35) / 0.65;
    const r =
      radius * (1 + 0.95 * up * up) +
      (CLOUD_REACH - radius) * out * out * out +
      radius * 0.6 * out;
    const y = height + WALL_HEIGHT * up * up + RISE * smoothstep(0, 0.3, out);
    for (let i = 0; i <= AROUND; i++) {
      const angle = (i / AROUND) * Math.PI * 2;
      positions.push(
        eye[0] + Math.cos(angle) * r,
        y,
        eye[1] + Math.sin(angle) * r
      );
      if (ring === OUTWARD || i === AROUND) continue;
      const a = ring * (AROUND + 1) + i;
      const b = a + AROUND + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setIndex(index);
  return geometry;
}

function createVeil(uniforms, { eye, radius, clouds, lit }) {
  const geometry = new THREE.CircleGeometry(radius * 1.2, 48);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(eye[0], clouds, eye[1]);
  return new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: Object.assign({}, uniforms, {
        uLit: { value: new THREE.Vector3().fromArray(lit) },
      }),
      vertexShader: veilVertex,
      fragmentShader: veilFragment,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
    })
  );
}

// How far a place is from the middle of the sunlight in the eye of a storm.
function fromSunlight(storm, toSun, { x, y, z }) {
  const slant = (storm.clouds - y) / toSun.y;
  return Math.hypot(
    x + toSun.x * slant - storm.eye[0],
    z + toSun.z * slant - storm.eye[1]
  );
}

export function isInEye(storm, toSun, position) {
  return fromSunlight(storm, toSun, position) < storm.radius;
}

// Clouds that turn around an open eye, with lightning in them.
//
// storm: { eye: [x, z] (middle of the hole in the clouds), radius, clouds (their
// height), gloom (share of the daylight that comes through them), period and
// rods (see lightning.js), dark, middle, lit (colors of the clouds) }
export function createStorm(stage, storm) {
  const { uniforms, scene } = stage;
  const { lid } = stage.world;
  const { eye, radius, clouds } = storm;
  // xy = where, z = how far its light goes, w = how bright it is
  const strike = new THREE.Vector4(0, 0, 200, 0);
  const sky = new THREE.Mesh(
    createCloudGeometry(eye, radius, clouds),
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: Object.assign({}, uniforms, {
        uDark: { value: new THREE.Vector3().fromArray(storm.dark) },
        uMiddle: { value: new THREE.Vector3().fromArray(storm.middle) },
        uLit: { value: new THREE.Vector3().fromArray(storm.lit) },
        uStrike: { value: strike },
      }),
      vertexShader: cloudVertex,
      fragmentShader: cloudFragment,
      side: THREE.DoubleSide,
      alphaToCoverage: true,
    })
  );
  sky.frustumCulled = false;
  // Behind all voxels and before the sky.
  sky.renderOrder = 890;

  scene.add(sky);
  scene.add(createVeil(uniforms, storm));
  const lightning = createLightning(stage, storm);

  return {
    // The wind that pushes ships out of the clouds is part of the flight model,
    // like that of every ceiling. Returns how much of it is around the ship.
    act: function ({ rocket }) {
      return smoothstep(lid, lid + 16, rocket.position.y);
    },
    // Once per frame. Calls onStrike(position) when lightning hits a rod.
    update: function (onStrike, ticks) {
      lightning.update(onStrike, ticks, 1);
      const { position, hit, far, farAngle } = lightning;
      if (hit > far) strike.set(position.x, position.z, 260, hit);
      else {
        strike.set(
          eye[0] + Math.cos(farAngle) * radius * 2.6,
          eye[1] + Math.sin(farAngle) * radius * 2.6,
          240,
          far * 4.5
        );
      }
    },
    // Fills `mist` (rgb = color, w = thickness) for an eye at a place that is
    // close to the clouds or in them.
    mistAt: function ({ x, y, z }, mist) {
      const { middle, lit } = storm;
      const away = Math.hypot(x - eye[0], z - eye[1]);
      const sun = 0.55 * smoothstep(radius * 1.2, radius * 0.7, away);
      mist.set(
        middle[0] * 1.3 + (lit[0] - middle[0]) * sun,
        middle[1] * 1.3 + (lit[1] - middle[1]) * sun,
        middle[2] * 1.3 + (lit[2] - middle[2]) * sun,
        MIST * smoothstep(lid, clouds + 4, y)
      );
    },
    // How hard it rains at a place under the open sky, 0..1.
    rainAt: function (position) {
      const away = fromSunlight(storm, uniforms.uSunDirection.value, position);
      return smoothstep(radius - 25, radius + 35, away);
    },
  };
}
