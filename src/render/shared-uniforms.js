import * as THREE from 'three';
import { MAX_SHIPS } from '../game/liveries.js';
import { LIGHT_RANGE } from '../world/light-baker.js';
import {
  deepWaterOf,
  FUNNEL_BEND,
  liquidArea,
  lossIn,
  WAVES,
} from '../world/liquids.js';
import { CLOUD_SPAN, createCloudMap } from './cloud-shadows.js';

export const MAX_POINT_LIGHTS = 10;
// Eleven points outlast their fading time, see game/wake.js.
export const WAKE_POINTS = 11;
// Waves of light that run through the rock at the same time, and the points
// that ships leave in its veins, see elements/veins.js.
export const MAX_ECHOES = 6;
export const TRAIL_SHIPS = 8;
export const MAX_TRAIL_POINTS = 22;

function createVectors(count, Vector) {
  return Array.from({ length: count }, function () {
    return new Vector();
  });
}

// One uniform object shared by reference between every world shader, so the
// frame loop updates each value exactly once.
export function createSharedUniforms(level) {
  const light = level.light;
  const atmosphere = level.atmosphere;
  const water =
    deepWaterOf(level) ||
    level.liquids.find(function (liquid) {
      return liquid.type === 'water';
    });
  const { low = [0, 0, 0], high = [0, 0, 0] } = atmosphere.aurora || {};
  const cloudShade = atmosphere.clouds?.shadow || 0;
  const waterArea = new THREE.Vector4();
  const storm = new THREE.Vector4();
  if (level.storm) {
    const { eye, radius, clouds } = level.storm;
    storm.set(eye[0], eye[1], radius, clouds);
  }
  const whirl = new THREE.Vector4();
  if (water?.whirlpool) {
    const { x, z, radius, throat } = water.whirlpool;
    whirl.set(x, z, radius, throat);
  }
  if (water) {
    const area = liquidArea(level, water);
    waterArea.set(area.x0, area.z0, area.x1, area.z1);
  }
  return {
    uTime: { value: 0 },
    uWorldSize: {
      value: new THREE.Vector3(level.size.x, level.size.y, level.size.z),
    },
    uSunDirection: {
      value: new THREE.Vector3().fromArray(light.sunDirection).normalize(),
    },
    uSunColor: { value: new THREE.Vector3().fromArray(light.sunColor) },
    // Tints everything the sun does not reach.
    uShade: {
      value: new THREE.Vector3().fromArray(light.shade || [0.9, 0.95, 1.25]),
    },
    // The hole in the clouds of a storm, see elements/storm.js: x, z, radius,
    // and the height of the clouds.
    uStorm: { value: storm },
    // How much the clouds that drift over an open level darken the land, 0 to 1.
    uCloudShade: { value: cloudShade },
    uCloudMap: { value: cloudShade > 0 ? createCloudMap(level) : null },
    // Lightning, on everything that sees the sky.
    uFlash: { value: 0 },
    // How much of a passing storm there is, and of the rainbow after it, see
    // elements/squall.js.
    uSquall: { value: 0 },
    uRainbow: { value: 0 },
    uAuroraLow: { value: new THREE.Vector3().fromArray(low) },
    uAuroraHigh: { value: new THREE.Vector3().fromArray(high) },
    uLightVolume: { value: null },
    uShadowMap: { value: null },
    uShadowMatrix: { value: new THREE.Matrix4() },
    uShadowTexel: { value: 1 },
    uShipShadowMap: { value: null },
    // Turns a place into the view of the sun; then one shift for each ship.
    uShipShadowTurn: { value: new THREE.Matrix3() },
    uShipShadows: { value: createVectors(MAX_SHIPS, THREE.Vector3) },
    uShipShadowCount: { value: 0 },
    uPalette: { value: null },
    // How far terrain has moved from where it was generated.
    uShift: { value: new THREE.Vector3() },
    uPointPositions: { value: createVectors(MAX_POINT_LIGHTS, THREE.Vector4) },
    uPointColors: { value: createVectors(MAX_POINT_LIGHTS, THREE.Vector3) },
    uPointCount: { value: 0 },
    uHeadPosition: { value: new THREE.Vector3() },
    uHeadDirection: { value: new THREE.Vector3(0, 0, 1) },
    uHeadIntensity: { value: light.headlight || 0 },
    uShipPosition: { value: new THREE.Vector3() },
    uShipWash: { value: 0 },
    // How far rock between the eye and the ship is see-through, 0 to 1.
    uPeek: { value: 0 },
    uWake: { value: createVectors(WAKE_POINTS, THREE.Vector4) },
    // w = how far the wave has come
    uEchoes: { value: createVectors(MAX_ECHOES, THREE.Vector4) },
    uEchoColors: { value: createVectors(MAX_ECHOES, THREE.Vector3) },
    uEchoCount: { value: 0 },
    // w = how fresh the point is
    uTrails: {
      value: createVectors(TRAIL_SHIPS * MAX_TRAIL_POINTS, THREE.Vector4),
    },
    uTrailColors: { value: createVectors(TRAIL_SHIPS, THREE.Vector3) },
    uTrailCount: { value: 0 },
    // How many points each ship has.
    uTrailPoints: { value: 1 },
    uRipples: { value: null },
    uRippleFrame: { value: new THREE.Vector3(0, 0, 1) },
    // From the bed to the surface.
    uWaterSpan: {
      value: new THREE.Vector2(water?.bed || 0, water ? water.y : -1),
    },
    uWaterArea: { value: waterArea },
    // Middle, radius and throat of the whirlpool, see surfaceAt.
    uWhirl: { value: whirl },
    uWhirlDepth: { value: water?.whirlpool?.depth || 0 },
    uSwell: { value: water?.swell || 0 },
    uWaterLoss: { value: new THREE.Vector3().fromArray(lossIn(water || {})) },
    uSkyCube: { value: null },
    uZenith: { value: new THREE.Vector3().fromArray(atmosphere.zenith) },
    uHorizon: { value: new THREE.Vector3().fromArray(atmosphere.horizon) },
    uNadir: { value: new THREE.Vector3().fromArray(atmosphere.nadir) },
    uSunGlow: { value: new THREE.Vector3().fromArray(atmosphere.sunGlow) },
  };
}

export const NOISE_GLSL = /* glsl */ `
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float valueNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x),
        mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x),
        mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`;

// How plants give way to the ship: which way, and how far.
export const WASH_GLSL = /* glsl */ `
uniform vec3 uShipPosition;
uniform float uShipWash;
vec3 shipWash(vec3 place, float reach) {
  vec3 away = place - uShipPosition;
  // Nothing right below the ship, so that a plant swings over to the other side
  // as the ship passes, and does not jump there.
  vec3 way = away / (length(away.xz) + 3.0);
  way.y = clamp(way.y, -1.0, 1.0);
  return way * uShipWash * max(0.0, 1.0 - length(away) / reach);
}
`;

// The shape of the water of a level, as in surfaceAt in world/liquids.js.
export const SURFACE_GLSL = /* glsl */ `
uniform float uTime;
uniform vec3 uWorldSize;
uniform vec2 uWaterSpan;
uniform vec4 uWhirl;
uniform float uWhirlDepth;
uniform float uSwell;

// How far it has sunk in the whirlpool.
float waterDrop(vec2 p) {
  float away = max(6.0, distance(p, uWhirl.xy));
  if (away >= uWhirl.z) return 0.0;
  return uWhirlDepth * pow(uWhirl.w / away, ${FUNNEL_BEND})
    * smoothstep(uWhirl.z, uWhirl.z * 0.5, away);
}

// How far waves lift it. Far outside of the level there are none.
float waveAt(vec2 p) {
  if (uSwell == 0.0) return 0.0;
  float height = 0.0;
  float rise;
${WAVES.map(function ([alongX, alongZ, speed, share]) {
  const phase = `dot(p, vec2(${alongX}, ${alongZ})) - uTime * ${speed}`;
  return `  rise = 0.5 + 0.5 * sin(${phase});
  height += ${share} * (rise * rise * 2.0 - 0.75);`;
}).join('\n')}
  if (uWhirl.z > 0.0) {
    height *= smoothstep(uWhirl.z * 0.75, uWhirl.z * 1.3, distance(p, uWhirl.xy));
  }
  return height * uSwell
    * smoothstep(1500.0, 900.0, distance(p, uWorldSize.xz * 0.5));
}

float waterTop(vec2 p) {
  return uWaterSpan.y - waterDrop(p) + waveAt(p);
}
`;

// For materials with `alphaToCoverage`, which turn see-through by giving up some
// of the four samples of a pixel and stay solid for everything else.
export const SHEER_GLSL = /* glsl */ `
float interleavedNoise(vec2 pixel) {
  return fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715))));
}
float sheer(vec4 fragCoord, float share) {
  return floor(share * 4.0 + interleavedNoise(fragCoord.xy)) * 0.25;
}
// What comes close to the lens would hide the ship. It stays visible itself.
float sheerAtLens(vec4 fragCoord) {
  return sheer(fragCoord, mix(0.3, 1.0, smoothstep(6.0, 15.0, 1.0 / fragCoord.w)));
}
`;

export const LIGHTING_GLSL = /* glsl */ `
#define MAX_POINT_LIGHTS ${MAX_POINT_LIGHTS}
#define MAX_ECHOES ${MAX_ECHOES}
#define MAX_SHIPS ${MAX_SHIPS}
#define LIGHT_RANGE ${LIGHT_RANGE.toFixed(1)}
precision highp sampler3D;
precision highp sampler2DShadow;
uniform vec3 uSunDirection;
uniform vec3 uSunColor;
uniform vec4 uStorm;
uniform float uCloudShade;
uniform sampler2D uCloudMap;
uniform float uFlash;
uniform float uSquall;
uniform float uRainbow;
uniform samplerCube uSkyCube;
uniform vec3 uAuroraLow;
uniform vec3 uAuroraHigh;
uniform vec4 uWaterArea;
uniform vec3 uWaterLoss;
uniform sampler3D uLightVolume;
uniform sampler2DShadow uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowTexel;
uniform sampler2DShadow uShipShadowMap;
uniform mat3 uShipShadowTurn;
uniform vec3 uShipShadows[MAX_SHIPS];
uniform int uShipShadowCount;
uniform vec4 uPointPositions[MAX_POINT_LIGHTS];
uniform vec3 uPointColors[MAX_POINT_LIGHTS];
uniform int uPointCount;
uniform vec4 uEchoes[MAX_ECHOES];
uniform vec3 uEchoColors[MAX_ECHOES];
uniform int uEchoCount;
uniform vec3 uHeadPosition;
uniform vec3 uHeadDirection;
uniform float uHeadIntensity;

${NOISE_GLSL}
${SURFACE_GLSL}
${SHEER_GLSL}
// The curtains of northern lights in a direction of the sky. Each step looks at
// them a little higher up, which draws them out into rays.
vec3 auroraIn(vec3 dir) {
  if (uAuroraLow == vec3(0.0) || dir.y < 0.02) return vec3(0.0);
  vec3 sum = vec3(0.0);
  vec2 flat2 = dir.xz / (dir.y + 0.16);
  for (int i = 0; i < 14; i++) {
    float up = float(i) / 14.0;
    vec2 q = flat2 * (1.0 + up * 0.62);
    q += 2.4 * (vec2(valueNoise(vec3(q * 0.6, uTime * 0.045)),
      valueNoise(vec3(q * 0.6 + 9.0, uTime * 0.045))) - 0.5);
    float band = abs(fract(q.x * 0.55 + q.y * 0.17) * 2.0 - 1.0);
    float rays = smoothstep(0.1, 0.85, valueNoise(vec3(q.y * 9.0, q.x * 3.0, uTime * 0.35)));
    float edge = smoothstep(0.72, 0.93, band);
    sum += mix(uAuroraLow, uAuroraHigh, smoothstep(0.1, 0.75, up))
      * edge * rays * (1.0 - up);
  }
  float gaps = smoothstep(0.3, 0.62, valueNoise(vec3(flat2 * 0.45, uTime * 0.03)));
  return sum * 0.36 * gaps * smoothstep(0.02, 0.3, dir.y);
}

// Clouds of a passing storm in three flat tones. They race over the sky and
// cover it from the horizon that the wind comes from.
vec4 squallIn(vec3 dir) {
  vec2 q = dir.xz / (max(dir.y, 0.0) + 0.24);
  vec2 flow = q * 1.15 + vec2(uTime * 0.09, uTime * -0.035);
  vec2 bend = vec2(valueNoise(vec3(flow * 0.9, uTime * 0.03)),
    valueNoise(vec3(flow * 0.9 + 7.0, uTime * 0.03))) - 0.5;
  flow += bend * 1.1;
  float ridges = 1.0 - abs(valueNoise(vec3(flow * 3.1 + bend * 2.0, 5.0)) * 2.0 - 1.0);
  float billow = valueNoise(vec3(flow * 1.3, 1.0)) * 0.42 + ridges * 0.3
    + (1.0 - abs(valueNoise(vec3(flow * 7.3, 9.0)) * 2.0 - 1.0)) * 0.17
    + valueNoise(vec3(flow * 15.0, 3.0)) * 0.11;
  vec3 color = mix(vec3(0.04, 0.055, 0.085), vec3(0.1, 0.13, 0.175), smoothstep(0.42, 0.45, billow));
  color = mix(color, vec3(0.2, 0.245, 0.3), smoothstep(0.62, 0.65, billow));
  color = mix(color, vec3(0.2, 0.25, 0.31), smoothstep(0.22, 0.0, dir.y) * 0.8);
  color += vec3(0.5, 0.6, 0.95) * uFlash * (0.25 + billow);
  float front = uSquall * 2.4 - 0.55 - 0.65 * (0.5 + 0.5 * dot(normalize(dir.xz + 1e-4), vec2(0.93, -0.36)))
    + (billow - 0.5) * 0.5;
  return vec4(color, smoothstep(0.0, 0.16, front));
}

vec3 rainbowIn(vec3 dir) {
  // It hangs higher than the sun would have it.
  vec3 middle = normalize(vec3(-uSunDirection.x, -0.16, -uSunDirection.z));
  float t = (acos(clamp(dot(dir, middle), -1.0, 1.0)) - 0.74) / 0.075;
  if (t < 0.0 || t > 1.0) return vec3(0.0);
  vec3 hue = clamp(abs(fract(vec3(0.78, 0.44, 0.11) - t * 0.78) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  return hue * smoothstep(0.0, 0.2, t) * smoothstep(1.0, 0.8, t) * smoothstep(-0.02, 0.12, dir.y);
}

// The sky in a direction, with all that moves in it.
vec3 skyAt(vec3 dir) {
  vec3 color = texture(uSkyCube, dir).rgb + auroraIn(dir);
  if (uRainbow > 0.0) color += rainbowIn(dir) * uRainbow * 0.42;
  if (uSquall > 0.0) {
    vec4 clouds = squallIn(dir);
    color = mix(color, clouds.rgb, clouds.a);
  }
  return color;
}

// What the northern lights throw on the land: colors that wander over it.
vec3 auroraOn(vec3 p) {
  float a = 0.5 + 0.5 * sin(p.x * 0.011 + uTime * 0.23 + 1.8 * sin(p.z * 0.008 - uTime * 0.11));
  float b = 0.5 + 0.5 * sin(p.z * 0.013 - uTime * 0.17 + 1.4 * sin(p.x * 0.006 + uTime * 0.09));
  return uAuroraLow * a * a * 0.7 + uAuroraHigh * b * b * b * 0.6;
}

vec4 sampleLight(vec3 p) {
  vec4 t = texture(uLightVolume, p / uWorldSize);
  vec3 sky = vec3(0.75, 0.85, 1.25) * uFlash + auroraOn(p);
  // Under the open sky most of the light is daylight.
  vec3 left = mix(vec3(1.0), vec3(0.3, 0.37, 0.48), uSquall * smoothstep(0.0, 0.4, t.a));
  return vec4(t.rgb * t.rgb * LIGHT_RANGE * left + sky * t.a, t.a);
}

// The clouds of a storm let the sun through in its eye only.
float sunThroughClouds(vec3 p) {
  if (uStorm.z == 0.0) return 1.0;
  vec2 q = p.xz - uStorm.xy
    + uSunDirection.xz / uSunDirection.y * (uStorm.w - p.y);
  float angle = atan(q.y, q.x) + uTime * 0.02;
  float ragged = 7.0 * sin(angle * 5.0) + 5.0 * sin(angle * 11.0 + 2.0);
  return smoothstep(uStorm.z + 9.0, uStorm.z - 9.0, length(q) + ragged);
}

// How much a drifting cloud covers a place that sees so much of the sky. A
// passing storm hides these clouds.
float cloudOver(vec3 p, float sky) {
  if (uCloudShade == 0.0) return 0.0;
  vec2 q = p.xz - uSunDirection.xz / uSunDirection.y * p.y
    - vec2(5.0, 3.0) * uTime;
  float cloud = textureLod(uCloudMap, q / ${CLOUD_SPAN.toFixed(1)}, 0.0).r;
  return uCloudShade * smoothstep(0.42, 0.58, cloud) * smoothstep(0.0, 0.4, sky)
    * (1.0 - uSquall);
}

// What shade leaves of the light at a place. On open ground the sun is a small
// part of it, so a shadow that only takes the sun away would hardly show. Bright
// places lose more than dark ones, which would turn black otherwise.
vec3 inShade(vec3 light, float cover) {
  float bright = dot(light, vec3(0.3333));
  return light * mix(vec3(1.0), vec3(0.84, 0.98, 1.28) / (1.0 + 1.2 * bright), cover);
}

// How much of the sun on a leaf shines through it towards an eye that looks at the
// sun. It comes out warmer and in a deeper color.
vec3 throughLeaf(vec3 color, vec3 p, vec3 sun) {
  vec3 view = normalize(p - cameraPosition);
  float toward = dot(view, normalize(uSunDirection * vec3(1.0, 0.5, 1.0)));
  // Capped, because the strong suns of the caves would burn it to white.
  sun *= 2.6 / max(2.6, sun.r);
  return color * mix(color, vec3(1.0), 0.35) * vec3(1.25, 1.15, 0.75) * sun
    * smoothstep(0.35, 0.9, toward);
}

bool isInWater(vec3 p) {
  return p.y < waterTop(p.xz) && p.y > uWaterSpan.x
    && p.x > uWaterArea.x && p.x < uWaterArea.z
    && p.z > uWaterArea.y && p.z < uWaterArea.w;
}

// What water leaves of the sunlight, by color.
vec3 sunInWater(vec3 p) {
  return exp(-uWaterLoss * max(0.0, waterTop(p.xz) - p.y));
}

// Where the sunlight at a place came through the surface.
vec2 waterEntry(vec3 p) {
  return p.xz + uSunDirection.xz / uSunDirection.y * (uWaterSpan.y - p.y);
}

// 0 where rock stands between a place and the sun.
float rockShadow(vec3 p) {
  vec4 s = uShadowMatrix * vec4(p, 1.0);
  return s.z >= 1.0 ? 1.0 : texture(uShadowMap, s.xyz);
}

float sunShadowHard(vec3 p) {
  return sunThroughClouds(p) * rockShadow(p);
}

// 0 where a ship is before the sun.
float shipShadow(vec3 p) {
  float light = 1.0;
  vec3 turned = uShipShadowTurn * p;
  for (int i = 0; i < uShipShadowCount; i++) {
    vec3 d = turned + uShipShadows[i];
    if (d == clamp(d, 0.0, 1.0)) {
      d.x = (d.x + float(i)) / float(MAX_SHIPS);
      light *= textureLod(uShipShadowMap, d, 0.0);
    }
  }
  return light;
}

// The shadow of the level alone, with a soft edge.
float landShadow(vec3 p, vec3 normal, vec2 pixel) {
  vec4 s = uShadowMatrix * vec4(p + normal * 0.7 + uSunDirection * 0.35, 1.0);
  float angle = interleavedNoise(pixel) * 6.2831853;
  vec2 r = vec2(cos(angle), sin(angle)) * uShadowTexel * 1.5;
  vec2 q = vec2(-r.y, r.x) * 0.55;
  float sum = texture(uShadowMap, vec3(s.xy + r, s.z))
    + texture(uShadowMap, vec3(s.xy - r, s.z))
    + texture(uShadowMap, vec3(s.xy + q, s.z))
    + texture(uShadowMap, vec3(s.xy - q, s.z));
  return sum * 0.25 * sunThroughClouds(p);
}

float sunShadow(vec3 p, vec3 normal, vec2 pixel) {
  float light = landShadow(p, normal, pixel);
  return light > 0.0 ? light * shipShadow(p) : 0.0;
}

// Waves of light with a sharp front; fade is how soon it gets dark behind it.
vec3 echoLight(vec3 p, float fade) {
  vec3 total = vec3(0.0);
  for (int i = 0; i < uEchoCount; i++) {
    float behind = uEchoes[i].w - distance(p, uEchoes[i].xyz);
    total += uEchoColors[i] * (behind > 0.0 ? exp(-behind * fade)
      : smoothstep(-7.0, 0.0, behind));
  }
  return total;
}

vec3 dynamicLight(vec3 p, vec3 normal) {
  vec3 total = vec3(0.0);
  for (int i = 0; i < uPointCount; i++) {
    vec3 d = uPointPositions[i].xyz - p;
    float radius = uPointPositions[i].w;
    float r2 = dot(d, d);
    float window = max(0.0, 1.0 - r2 / (radius * radius));
    float facing = max(0.0, dot(normal, d * inversesqrt(r2 + 0.01))) * 0.8 + 0.2;
    total += uPointColors[i] * window * window * facing / (1.0 + r2 * 0.02);
  }
  // Only a narrow band of rock is lit, so that the wave is seen to pass.
  if (uEchoCount > 0) total += echoLight(p, 0.07) * (0.75 + 0.25 * normal.y);
  if (uHeadIntensity > 0.0) {
    vec3 d = p - uHeadPosition;
    float dist = length(d);
    d /= max(dist, 0.001);
    float cone = smoothstep(0.6, 1.0, dot(d, uHeadDirection));
    float facing = max(0.0, -dot(d, normal));
    total += vec3(1.0, 0.93, 0.8) * (uHeadIntensity * cone * facing
      / (1.0 + dist * dist * 0.0009));
  }
  return total;
}
`;

export const SKY_GLSL = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uNadir;
uniform vec3 uSunGlow;
vec3 skyGradient(vec3 dir, vec3 toSun) {
  float up = dir.y;
  vec3 color = up > 0.0
    ? mix(uHorizon, uZenith, pow(smoothstep(0.0, 0.85, up), 0.6))
    : mix(uHorizon, uNadir, smoothstep(0.0, 0.5, -up));
  float toward = max(0.0, dot(dir, toSun));
  color += uSunGlow * (pow(toward, 6.0) * 0.35 + pow(toward, 48.0) * 0.5);
  return color;
}
`;
