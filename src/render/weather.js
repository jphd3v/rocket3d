import * as THREE from 'three';
import { LIGHTING_GLSL } from './shared-uniforms.js';

// Drops fill a box around the eye. Whoever leaves it on one side comes back on
// the other.
const vertex = /* glsl */ `
${LIGHTING_GLSL}
uniform float uReach;
uniform vec3 uFall;
uniform vec2 uSize;
uniform float uSway;
// From where to where it falls, for one that a passing storm brings.
uniform vec2 uSpan;
// Middle and radius of the only place where it falls, if there is one.
uniform vec3 uPlace;
in vec4 aSeed;
out vec2 vCorner;
out vec3 vLight;
out float vFade;
void main() {
  vec3 fall = uFall * mix(0.8, 1.2, aSeed.w);
  vec3 p = aSeed.xyz * uReach * 2.0 + fall * uTime;
  p += uSway * vec3(sin(uTime * 0.9 + aSeed.w * 40.0), 0.0, cos(uTime * 0.7 + aSeed.x * 40.0));
  p = cameraPosition + mod(p - cameraPosition + uReach, uReach * 2.0) - uReach;
  float here = uPlace.z == 0.0 ? 1.0
    : smoothstep(uPlace.z, uPlace.z * 0.8, distance(p.xz, uPlace.xy));
  if (here == 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float range = distance(p, cameraPosition);
  vec4 baked = sampleLight(p);
  // Rock that keeps the sun out keeps out what falls as well. In the eye of a
  // storm nothing falls, except close to the clouds, to show which way is down.
  float open = here * rockShadow(p);
  if (isInWater(p)) open = 0.0;
  if (uStorm.z > 0.0) {
    open *= 1.0 - sunThroughClouds(p) * smoothstep(uStorm.w - 10.0, uStorm.w - 30.0, p.y);
  }
  if (uSpan.y > 0.0) {
    open *= smoothstep(0.35, 0.9, uSquall) * smoothstep(uSpan.x - 9.0, uSpan.x + 9.0, p.y)
      * smoothstep(uSpan.y + 9.0, uSpan.y - 9.0, p.y);
  }
  vFade = open * smoothstep(uReach, uReach * 0.6, range) * smoothstep(2.0, 11.0, range);
  vLight = baked.rgb + dynamicLight(p, vec3(0.0, 1.0, 0.0))
    + uSunColor * 0.2 * sunShadowHard(p);
  vec3 view = (p - cameraPosition) / range;
  vec3 along = uSize.y > uSize.x * 2.0 ? normalize(fall)
    : vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 side = normalize(cross(along, view));
  vCorner = position.xy;
  p += (side * position.x * uSize.x * (1.0 + range * 0.012) + along * position.y * uSize.y)
    * mix(0.6, 1.3, aSeed.w);
  gl_Position = vFade < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0)
    : projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const fragment = /* glsl */ `
uniform vec3 uTint;
uniform float uAlpha;
uniform vec2 uSize;
in vec2 vCorner;
in vec3 vLight;
in float vFade;
out vec4 outColor;
void main() {
  bool isStreak = uSize.y > uSize.x * 2.0;
  if (!isStreak && length(vCorner) > 1.0) discard;
  float body = isStreak ? 1.0 - abs(vCorner.y) : 1.0;
  outColor = vec4(uTint * vLight, uAlpha * vFade * body);
}
`;

// Speeds in voxels per second, sizes in voxels.
const RAIN = {
  count: 3800,
  reach: 70,
  fall: [-22, -105, 9],
  size: [0.045, 2.9],
  sway: 0,
  tint: [1.5, 1.8, 2.1],
  alpha: 0.42,
};
const SNOW = {
  count: 3200,
  reach: 60,
  fall: [-3.4, -6.5, 1.8],
  size: [0.1, 0.1],
  sway: 2.2,
  tint: [1.5, 1.6, 1.8],
  alpha: 0.95,
};
const PETALS = {
  count: 1500,
  reach: 60,
  fall: [-7, -4, 3],
  size: [0.17, 0.17],
  sway: 3.6,
  tint: [2.1, 1.15, 1.5],
  alpha: 0.95,
};
const LEAVES = {
  count: 1100,
  reach: 60,
  fall: [-9, -7.5, 4],
  size: [0.24, 0.24],
  sway: 4.4,
  tint: [2.3, 0.85, 0.2],
  alpha: 0.95,
};
const KINDS = { rain: RAIN, snow: SNOW, petals: PETALS, leaves: LEAVES };
const NO_SPAN = [0, 0];

// One draw call, and the graphics card moves everything.
function createFall(kind, uniforms, span, { x, z, radius } = {}) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
      3
    )
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const seeds = new Float32Array(kind.count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = kind.count;
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: Object.assign({}, uniforms, {
        uReach: { value: kind.reach },
        uFall: { value: new THREE.Vector3().fromArray(kind.fall) },
        uSize: { value: new THREE.Vector2().fromArray(kind.size) },
        uSway: { value: kind.sway },
        uTint: { value: new THREE.Vector3().fromArray(kind.tint) },
        uAlpha: { value: kind.alpha },
        uSpan: { value: new THREE.Vector2(span[0], span[1]) },
        uPlace: { value: new THREE.Vector3(x || 0, z || 0, radius || 0) },
      }),
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

// What falls from the sky of a level: all the time if it has a `weather`, one of
// KINDS or a list of { kind, x, z, radius } for places with a weather of their
// own, or rain and snow while its `squall` passes. Returns a list of meshes.
export function createWeather({ weather, squall, size }, uniforms) {
  if (Array.isArray(weather)) {
    return weather.map(function (place) {
      return createFall(KINDS[place.kind], uniforms, NO_SPAN, place);
    });
  }
  if (weather) return [createFall(KINDS[weather], uniforms, NO_SPAN)];
  if (!squall) return [];
  return [
    createFall(RAIN, uniforms, [-20, squall.snowLine]),
    createFall(SNOW, uniforms, [squall.snowLine, size.y * 2]),
  ];
}
