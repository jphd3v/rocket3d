import * as THREE from 'three';
import { MAT } from '../world/materials.js';
import { LIGHTING_GLSL, WAKE_POINTS, WASH_GLSL } from './shared-uniforms.js';

// Kinds as in mesher.js. Every plant is six strips of six segments; the vertex
// shader bends them into fronds, stalks with a lantern, hanging strands, or a
// bunch of long creepers.
const vertex = /* glsl */ `
${LIGHTING_GLSL}
${WASH_GLSL}
#define FERN 1u
#define LANTERN 2u
#define STRAND 3u
#define CREEPER 4u
#define KELP 5u
#define SUNFLOWER 6u
#define MEADOW 7u
#define BAMBOO 8u
uniform sampler2D uPalette;
uniform vec4 uWake[${WAKE_POINTS}];
in uint plant;
centroid out vec2 vLeaf;
centroid out vec3 vColor;
centroid out vec3 vGlow;
out vec3 vWorld;
out vec3 vAmbient;
flat out float vCover;
flat out float vNotches;
// How many joints a cane has.
flat out float vJoints;
// The color in the middle of a flower.
flat out vec3 vHeart;

// A stalk takes the first four rows of its strip. The others span a square at
// its end, on which the fragment shader draws a glowing flower.
const float FLOWER_HEIGHT = 2.3;

vec3 tones(int id, float mixAmount) {
  return mix(texelFetch(uPalette, ivec2(id, 0), 0).rgb,
    texelFetch(uPalette, ivec2(id, 1), 0).rgb, mixAmount);
}

void main() {
  vec3 cell = vec3(plant & 31u, ((plant >> 5) & 63u) + (plant >> 20) * 64u, (plant >> 11) & 31u);
  uint kind = (plant >> 16) & 15u;
  bool hangs = kind == STRAND;
  vec3 root = (modelMatrix * vec4(cell + vec3(0.5, hangs ? 0.0 : 1.0, 0.5), 1.0)).xyz;
  float leaf = position.z;
  int row = int(position.y + 0.5);
  float r1 = hash13(root + 3.7);
  float r2 = hash13(root.zxy + leaf * 3.1 + 4.0);
  float r3 = hash13(root.yzx + leaf * 5.7 + 9.0);
  float range = distance(root, cameraPosition);
  float size = mix(0.7, 1.5, r1) * (1.0 - smoothstep(110.0, 148.0, range));

  // Light runs through the plants where a ship has just passed.
  float wake = 0.0;
  for (int i = 0; i < ${WAKE_POINTS}; i++) {
    wake = max(wake, uWake[i].w * smoothstep(34.0, 8.0, distance(root, uWake[i].xyz)));
  }

  // Slow breathing of the air, and the push of the ship.
  vec2 bend = vec2(
    sin(uTime * 0.9 + root.x * 0.07 + root.z * 0.05) + 0.4 * sin(uTime * 2.3 + r3 * 6.0),
    cos(uTime * 0.7 + root.z * 0.08) + 0.4 * sin(uTime * 1.9 + r2 * 6.0)) * 0.16
    + shipWash(root, 28.0).xz * (1.1 + 0.3 * sin(uTime * 23.0 + r2 * 9.0));

  float angle = (leaf + r1 * 6.0 + r2 * 0.5) * 1.0471976;
  vec2 outward = vec2(cos(angle), sin(angle));
  bool isDaisy = kind == SUNFLOWER || kind == MEADOW;
  bool isStalk = hangs || (kind == LANTERN && leaf < 2.5)
    || (kind == SUNFLOWER && leaf < 1.5) || (kind == MEADOW && leaf < 4.5);
  vec3 p = root;
  vec3 side;
  float width;
  float t;
  vGlow = vec3(0.0);
  vNotches = 0.0;
  vJoints = 0.0;
  vHeart = vec3(0.0);
  if (kind == CREEPER || kind == KELP || kind == BAMBOO) {
    // Long enough for a wave to run along, and a ship parts them at its height.
    // Creepers hang from a roof, kelp stands on the ground of the sea, and
    // bamboo is stiff.
    bool isCane = kind == BAMBOO;
    bool stands = kind == KELP || isCane;
    float limp = isCane ? 0.3 : 1.0;
    float way = stands ? 1.0 : -1.0;
    t = position.y / 6.0;
    float reach = stands ? mix(22.0, 64.0, r1) * mix(0.6, 1.0, r2) : mix(6.0, 28.0, r1 * r3);
    if (isCane) reach = mix(15.0, 30.0, r1) * mix(0.7, 1.0, r2);
    vec3 beside = root;
    beside.y = clamp(uShipPosition.y, min(root.y, root.y + way * reach), max(root.y, root.y + way * reach));
    p.xz += outward * (0.4 + 1.6 * r2) * (isCane ? 1.0 + 1.6 * t * t : 1.0);
    p.y += way * t * reach;
    p.xz += vec2(sin(uTime * 0.9 + root.x * 0.07 + root.z * 0.05 - t * 2.6),
      cos(uTime * 0.7 + root.z * 0.08 - t * 2.2)) * 0.1 * t * reach * limp;
    p.xz += vec2(sin(uTime * 1.7 + r2 * 9.0 - t * 5.0),
      cos(uTime * 1.5 + r3 * 9.0 - t * 5.0)) * 0.35 * t * limp;
    p.xz += shipWash(beside, 13.0).xz * 14.0 * smoothstep(0.0, 0.6, t);
    side = normalize(cross(vec3(0.0, 1.0, 0.0), p - cameraPosition));
    width = mix(0.75, 0.3, t) * (0.7 + 0.6 * r2) * (1.0 - smoothstep(125.0, 148.0, range));
    vNotches = reach * 0.6;
    if (isCane) {
      width = 1.15 * (1.0 - smoothstep(125.0, 148.0, range));
      vJoints = reach * 0.3;
    } else if (stands) width *= 1.6 * smoothstep(1.05, 0.7, t);
    int look = isCane ? ${MAT.BAMBOO} : stands ? ${MAT.KELP} : ${MAT.VINE};
    vec3 leaves = tones(look, step(0.5, valueNoise(root * 0.05 + leaf * 0.4)));
    vColor = leaves * mix(0.75, 1.3, t);
    vGlow = leaves * wake * t * 1.2;
    vWorld = p;
    vec4 there = sampleLight(p);
    vAmbient = there.rgb;
    vCover = cloudOver(root, there.a);
    vLeaf = vec2(position.x, t);
    gl_Position = projectionMatrix * viewMatrix * vec4(p + side * position.x * width, 1.0);
    return;
  }
  vec3 frond = tones(${MAT.FERN}, step(0.5, valueNoise(root * 0.07)));
  vec3 light = tones(${MAT.LANTERN}, step(0.52, valueNoise(root * 0.021 + 5.0)));
  float pulse = 0.75 + 0.25 * sin(uTime * 1.4 + r1 * 40.0 + leaf);
  if (isStalk) {
    t = min(position.y / 3.0, 1.0);
    float reach = (hangs ? mix(4.0, 15.0, r3) : mix(4.0, 8.5, r3)) * size;
    if (kind == SUNFLOWER) reach = mix(6.5, 10.5, r3) * size;
    if (kind == MEADOW) reach = mix(1.6, 3.6, r3) * size;
    p.xz += outward * (hangs ? 0.8 : kind == MEADOW ? 0.5 + 1.1 * r2 : 0.3 + 0.16 * t * reach) * size;
    p.y += (hangs ? -t : t) * reach;
    p.xz += bend * t * t * reach * (hangs ? 0.5 : 0.4);
    p.xz += vec2(sin(uTime * 1.3 + t * 4.0 + r2 * 9.0), cos(uTime * 1.1 + t * 4.0)) * 0.05 * t * reach * 0.6;
    side = normalize(cross(vec3(0.0, 1.0, 0.0), p - cameraPosition));
    if (row < 4) {
      width = (hangs ? 0.24 * (1.0 - 0.5 * t) : 0.1) * size;
      vNotches = hangs ? reach * 0.8 : 0.0;
    } else {
      // The flower faces the eye from every side.
      float radius = (hangs ? 0.36 : kind == SUNFLOWER ? 1.45 : kind == MEADOW ? 0.62 : 0.55)
        * size * (1.0 + 0.5 * wake);
      float along = (position.y - 4.0) * 0.5;
      vec3 stem = vec3(bend.x, 1.0, bend.y);
      vec3 toEye = normalize(cameraPosition - p);
      vec3 tip = mix(normalize(stem - toEye * dot(stem, toEye) + 0.001), stem, 0.4);
      p += normalize(tip) * (hangs ? -1.0 : 1.0) * along * FLOWER_HEIGHT * radius;
      width = radius;
      t = (isDaisy ? 4.0 : 2.0) + along;
      if (kind == SUNFLOWER) {
        light = tones(${MAT.SUNFLOWER}, r2);
        vHeart = vec3(0.11, 0.04, 0.02);
      } else if (kind == MEADOW) {
        // Most of a patch blooms in one color.
        float hue = valueNoise(root * 0.06) + 0.24 * (r2 - 0.5);
        light = hue < 0.4 ? tones(${MAT.MEADOW}, 0.0)
          : hue < 0.6 ? vec3(0.95, 0.92, 0.86) : tones(${MAT.MEADOW}, 1.0);
        vHeart = vec3(1.0, 0.62, 0.08);
      }
      vGlow = light * (isDaisy ? 0.06 + 1.2 * wake : 1.1 * pulse + 3.2 * wake);
    }
    vColor = row < 4 ? frond : light;
  } else {
    t = position.y / 6.0;
    float reach = (kind == FERN ? mix(3.0, 5.2, r3) : 1.9) * size;
    p.xz += outward * reach * t * 0.9;
    p.y += reach * (1.5 * t - 1.25 * t * t);
    p.xz += bend * t * t * reach * 0.6;
    p.y -= length(bend) * t * t * reach * 0.25;
    side = vec3(-outward.y, 0.0, outward.x);
    width = 0.17 * reach * sin(3.1416 * pow(t * 0.96 + 0.02, 0.7));
    vNotches = 9.0;
    vColor = frond * mix(0.75, 1.35, t) * mix(0.9, 1.1, r2);
    vGlow = mix(frond, light, 0.5) * wake * t * 0.9;
  }
  p += side * position.x * width;
  vLeaf = vec2(position.x, t);
  vWorld = root + vec3(0.0, hangs ? -2.0 : 1.0, 0.0);
  vec4 baked = sampleLight(root + vec3(0.0, hangs ? -3.0 : 2.5, 0.0));
  vAmbient = baked.rgb;
  vCover = cloudOver(root, baked.a);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const fragment = /* glsl */ `
${LIGHTING_GLSL}
uniform vec3 uShade;
centroid in vec2 vLeaf;
centroid in vec3 vColor;
centroid in vec3 vGlow;
in vec3 vWorld;
in vec3 vAmbient;
flat in float vCover;
flat in float vNotches;
flat in float vJoints;
flat in vec3 vHeart;
out vec4 outColor;
void main() {
  float edge = abs(vLeaf.x);
  vec3 color = vColor;
  vec3 glow = vGlow;
  if (vLeaf.y >= 4.0) {
    // Petals around a round heart.
    vec2 spot = vec2(vLeaf.x, (vLeaf.y - 4.5) * 2.0);
    float reach = length(spot);
    if (reach > 0.7 + 0.3 * abs(cos(atan(spot.y, spot.x) * 4.0))) discard;
    if (reach < 0.36) {
      color = vHeart;
      glow *= 0.2;
    } else color *= 0.8 + 0.4 * reach;
  } else if (vLeaf.y >= 2.0) {
    // A cup that opens into three petals, brightest in its heart.
    float height = vLeaf.y - 2.0;
    float cup = 0.72 * sqrt(min(1.0, height * 2.6)) + 0.26 * height * height;
    float rim = 0.68 + 0.32 * abs(cos(vLeaf.x * 4.7));
    if (edge > cup || height > rim) discard;
    float heart = length(vec2(vLeaf.x, (height - 0.34) * 1.5));
    glow = heart < 0.3 ? glow * 1.2 + 0.5
      : glow * (abs(edge - 0.34) < 0.05 && height > 0.3 ? 0.55 : 0.9);
  }
  if (vJoints > 0.0) {
    // Bare at the foot, with leaves around the upper part of the cane.
    if (edge > 0.17 + 0.7 * smoothstep(0.42, 0.75, vLeaf.y)) discard;
    if (edge < 0.17 && fract(vLeaf.y * vJoints) < 0.1) color *= 0.55;
  }
  if (vNotches > 0.0 && (vJoints == 0.0 || edge > 0.17)) {
    // Leaflets on both sides of the rib.
    float leaflet = fract(vLeaf.y * vNotches - edge * 0.55);
    if (edge > 0.3 + 0.7 * leaflet) discard;
    color *= edge < 0.16 ? 1.25 : 1.0;
  }
  vec3 up = vec3(0.0, 1.0, 0.0);
  float sun = max(0.0, uSunDirection.y) * 0.8 + 0.2;
  float lit = smoothstep(0.35, 0.65, sunShadow(vWorld, up, gl_FragCoord.xy));
  vec3 daylight = isInWater(vWorld) ? uSunColor * sunInWater(vWorld) : uSunColor;
  vec3 lighting = inShade(vAmbient * uShade + daylight * sun * lit, vCover)
    + dynamicLight(vWorld, up);
  if (vLeaf.y < 2.0 || vLeaf.y >= 4.0) glow += throughLeaf(color, vWorld, daylight * lit * (1.0 - 0.6 * vCover));
  outColor = vec4(color * lighting + glow, sheerAtLens(gl_FragCoord));
}
`;

export function createPlantMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: uniforms,
    vertexShader: vertex,
    fragmentShader: fragment,
    side: THREE.DoubleSide,
    alphaToCoverage: true,
  });
}
