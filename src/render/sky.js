import * as THREE from 'three';
import { LIGHTING_GLSL, SKY_GLSL } from './shared-uniforms.js';

// The sky is painted once into a cube map, so elaborate clouds cost one
// texture read per frame.
const FACE_PIXELS = 1024;

const skyVertex = /* glsl */ `
out vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const skyFragment = /* glsl */ `
${SKY_GLSL}
uniform vec3 uSunDirection;
uniform vec3 uSunDisc;
uniform vec3 uCloudLight;
uniform vec3 uCloudShade;
uniform vec4 uCloud;
uniform float uStars;
uniform vec4 uPlanet;
uniform vec3 uPlanetLight;
uniform vec3 uPlanetShade;
in vec3 vDirection;
out vec4 outColor;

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
float fbm(vec3 p) {
  float sum = 0.0;
  float a = 0.5;
  for (int i = 0; i < 6; i++) {
    sum += noise(p) * a;
    p = p * 2.07 + 11.3;
    a *= 0.5;
  }
  return sum;
}
// Heaps of overlapping balls standing on the horizon, the way background
// painters build a cumulus: x = coverage, y = light on the ball in front.
vec2 cumulus(vec3 dir, vec3 toSun, float cells, float base, float tall, float seed) {
  float around = atan(dir.z, dir.x) / 6.2831853 + 0.5;
  float up = asin(clamp(dir.y, -1.0, 1.0));
  // Billows on billows roughen every outline.
  vec3 q = dir * 9.0 + seed;
  float ragged = (1.0 - abs(noise(q * 1.7) * 2.0 - 1.0)) * 0.55
    + (1.0 - abs(noise(q * 4.1) * 2.0 - 1.0)) * 0.3
    + (1.0 - abs(noise(q * 9.0) * 2.0 - 1.0)) * 0.15;
  float unit = 6.2831853 / cells;
  vec2 p = vec2(around * cells, (up - base) / unit);
  float sunAround = atan(toSun.z, toSun.x) / 6.2831853 + 0.5;
  float side = fract(sunAround - around + 0.5) - 0.5;
  vec3 light = normalize(vec3(clamp(side * 7.0, -0.8, 0.8), 0.85, 0.35));
  float cover = 0.0;
  float shade = 0.0;
  float nearest = -1.0;
  for (int c = -2; c <= 2; c++) {
    float id = mod(floor(p.x) + float(c), cells);
    float h1 = hash(vec3(id, seed, 1.0));
    float h2 = hash(vec3(id, seed, 2.0));
    float height = tall * h1 * h1;
    if (height < 0.12) continue;
    float middle = floor(p.x) + float(c) + 0.3 + 0.4 * h2;
    float wide = 0.45 + 0.75 * h2;
    for (int i = 0; i < 16; i++) {
      float k = float(i);
      float a = hash(vec3(id, seed + k, 3.0)) * 2.0 - 1.0;
      float b = hash(vec3(id, seed + k, 4.0));
      float roof = height * pow(max(0.0, 1.0 - a * a), 0.7);
      vec2 center = vec2(middle + a * wide, b * roof);
      float radius = (0.16 + 0.24 * hash(vec3(id, seed + k, 5.0)))
        * (1.15 - 0.5 * b) * (0.6 + 0.5 * height);
      vec2 d = (p - center) / radius;
      float r = length(d) + (0.62 - ragged) * 0.55;
      if (r >= 1.0) continue;
      float z = sqrt(1.0 - r * r) * radius + hash(vec3(id, seed + k, 6.0)) * 0.2;
      cover = 1.0;
      if (z > nearest) {
        nearest = z;
        vec3 n = normalize(vec3(d, sqrt(max(0.05, 1.0 - dot(d, d)))));
        shade = dot(n, light) + (ragged - 0.6) * 0.5 + (center.y + d.y * radius) * 0.22;
      }
    }
  }
  return vec2(cover, shade);
}

vec3 stars(vec3 dir) {
  vec3 color = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float cells = 34.0 + 26.0 * float(i);
    vec3 cell = floor(dir * cells);
    vec3 jitter = vec3(hash(cell), hash(cell + 7.0), hash(cell + 19.0));
    float far = distance(dir * cells, cell + 0.2 + 0.6 * jitter);
    float size = 0.05 + 0.13 * pow(hash(cell + 31.0), 6.0);
    float lit = step(0.72, hash(cell + 3.0)) * smoothstep(size, size * 0.6, far);
    color += mix(vec3(0.7, 0.85, 1.3), vec3(1.4, 1.05, 0.75), jitter.x) * lit
      * (0.6 + 2.4 * jitter.y);
  }
  return color * uStars;
}

// A banded planet with a ring. uPlanet = direction and angular radius.
vec4 planet(vec3 dir, vec3 toSun) {
  vec3 to = normalize(uPlanet.xyz);
  vec3 side = normalize(cross(to, vec3(0.25, 1.0, 0.1)));
  vec3 up = cross(side, to);
  vec2 p = vec2(dot(dir, side), dot(dir, up)) / uPlanet.w;
  if (dot(dir, to) < 0.0) return vec4(0.0);
  float r = length(p);
  float loop = length(vec2(p.x, p.y * 4.2));
  bool isFront = p.y < 0.0;
  float ring = smoothstep(1.4, 1.43, loop) * smoothstep(2.3, 2.27, loop)
    * (1.0 - 0.75 * smoothstep(0.03, 0.01, abs(loop - 1.85)));
  vec3 ringColor = mix(uPlanetLight, uPlanetShade, 0.35 + 0.3 * step(1.85, loop));
  if (r < 1.0) {
    vec3 n = vec3(p, sqrt(1.0 - r * r));
    vec3 light = vec3(dot(toSun, side), dot(toSun, up), -dot(toSun, to) + 0.5);
    float lit = dot(n, normalize(light)) + (noise(vec3(p * 5.0, 1.0)) - 0.5) * 0.12;
    float bands = noise(vec3(p.x * 0.8, p.y * 7.0 + p.x * 0.7, 3.0));
    vec3 ground = mix(uPlanetLight, uPlanetShade, 0.45 * smoothstep(0.48, 0.52, bands));
    vec3 color = ground * mix(0.12, 1.0, smoothstep(0.04, 0.08, lit));
    color *= mix(0.75, 1.0, smoothstep(0.42, 0.46, lit));
    if (isFront) color = mix(color, ringColor, ring);
    return vec4(color, 1.0);
  }
  return vec4(ringColor, ring * 0.9);
}

void main() {
  vec3 dir = normalize(vDirection);
  vec3 toSun = uSunDirection;
  vec3 color = skyGradient(dir, toSun);
  if (uStars > 0.0) color += stars(dir);
  if (uPlanet.w > 0.0) {
    vec4 disc = planet(dir, toSun);
    color = mix(color, disc.rgb, disc.a);
  }
  float toward = max(0.0, dot(dir, toSun));
  color += uSunDisc * smoothstep(0.9988, 0.9993, toward);

  if (uCloud.x > 0.0 && dir.y > -0.3) {
    vec3 haze = skyGradient(normalize(vec3(dir.x, 0.05, dir.z)), toSun);
    // Brushed high cloud.
    vec3 streak = vec3(dir.xz / (max(dir.y, 0.0) + 0.35), uCloud.w);
    streak.xy = mat2(0.8, 0.6, -0.6, 0.8) * streak.xy;
    float wisp = fbm(vec3(streak.x * 1.1, streak.y * 6.0, streak.z)
      + fbm(streak * 1.7) * 1.4);
    wisp = smoothstep(0.54, 0.7, wisp) * smoothstep(0.12, 0.5, dir.y);
    color = mix(color, uCloudLight, wisp * 0.5);

    for (int i = 0; i < 3; i++) {
      float k = float(i);
      // Far, low banks first, then the towers in front of them.
      vec2 heap = cumulus(dir, toSun, floor((26.0 - k * 7.0) / uCloud.y),
        -0.07 - k * 0.05, uCloud.z * (1.1 + k * 0.75), uCloud.w + k * 19.0);
      if (heap.x < 0.5) continue;
      float tone = heap.y;
      vec3 cloud = mix(uCloudShade, uCloudLight, 0.42);
      cloud = mix(uCloudShade, cloud, smoothstep(0.12, 0.16, tone));
      cloud = mix(cloud, uCloudLight, smoothstep(0.5, 0.55, tone));
      cloud += uSunGlow * smoothstep(0.86, 0.92, tone) * 0.25;
      float sink = smoothstep(0.22, -0.02, dir.y) * (0.85 - k * 0.18);
      color = mix(color, mix(cloud, haze, sink), uCloud.x);
    }
  }
  outColor = vec4(color, 1.0);
}
`;

const backdropVertex = /* glsl */ `
out vec3 vDirection;
uniform mat4 uInverseProjection;
uniform mat4 uCameraWorld;
void main() {
  vec4 view = uInverseProjection * vec4(position.xy, 1.0, 1.0);
  vDirection = mat3(uCameraWorld) * (view.xyz / view.w);
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

const backdropFragment = /* glsl */ `
${LIGHTING_GLSL}
in vec3 vDirection;
out vec4 outColor;
void main() {
  outColor = vec4(skyAt(normalize(vDirection)), 1.0);
}
`;

function vector(values) {
  return new THREE.Vector3().fromArray(values || [0, 0, 0]);
}

export function createSky(renderer, level, uniforms) {
  const atmosphere = level.atmosphere;
  const clouds = atmosphere.clouds || {};
  const planet = atmosphere.planet || {};
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.BackSide,
    uniforms: {
      uZenith: uniforms.uZenith,
      uHorizon: uniforms.uHorizon,
      uNadir: uniforms.uNadir,
      uSunGlow: uniforms.uSunGlow,
      uSunDirection: uniforms.uSunDirection,
      uSunDisc: { value: vector(atmosphere.sunDisc) },
      uCloudLight: { value: vector(clouds.light) },
      uCloudShade: { value: vector(clouds.shade) },
      uStars: { value: atmosphere.stars || 0 },
      uPlanet: {
        value: new THREE.Vector4().fromArray(planet.place || [0, 0, 0, 0]),
      },
      uPlanetLight: { value: vector(planet.light) },
      uPlanetShade: { value: vector(planet.shade) },
      uCloud: {
        value: new THREE.Vector4(
          clouds.amount || 0,
          clouds.scale || 1,
          clouds.tall || 1,
          clouds.seed || 0
        ),
      },
    },
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
  });
  const bakeScene = new THREE.Scene();
  const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material);
  bakeScene.add(box);
  const target = new THREE.WebGLCubeRenderTarget(FACE_PIXELS, {
    type: THREE.HalfFloatType,
    generateMipmaps: false,
  });
  new THREE.CubeCamera(0.1, 10, target).update(renderer, bakeScene);
  box.geometry.dispose();
  material.dispose();
  uniforms.uSkyCube.value = target.texture;

  const cameraUniforms = Object.assign({}, uniforms, {
    uInverseProjection: { value: new THREE.Matrix4() },
    uCameraWorld: { value: new THREE.Matrix4() },
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)
  );
  const backdrop = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: cameraUniforms,
      vertexShader: backdropVertex,
      fragmentShader: backdropFragment,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
    })
  );
  backdrop.frustumCulled = false;
  // Drawn after all opaque geometry so hidden sky pixels cost nothing.
  backdrop.renderOrder = 1000;
  backdrop.onBeforeRender = function (_renderer, _scene, camera) {
    cameraUniforms.uInverseProjection.value.copy(
      camera.projectionMatrixInverse
    );
    cameraUniforms.uCameraWorld.value.copy(camera.matrixWorld);
  };
  return backdrop;
}
