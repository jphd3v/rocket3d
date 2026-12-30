import * as THREE from 'three';
import { MAT } from '../world/materials.js';
import { BEHIND_GLSL, LAYER, MIRROR_GLSL } from './frame.js';
import { createPlantMaterial } from './plant-material.js';
import {
  LIGHTING_GLSL,
  MAX_TRAIL_POINTS,
  TRAIL_SHIPS,
  WASH_GLSL,
} from './shared-uniforms.js';

const UNPACK_GLSL = /* glsl */ `
in uvec2 quad;
const vec3 FACE_N[6] = vec3[6](
  vec3(1, 0, 0), vec3(-1, 0, 0), vec3(0, 1, 0),
  vec3(0, -1, 0), vec3(0, 0, 1), vec3(0, 0, -1));
// Lays a 2D offset onto the plane of a face.
vec3 onFace(vec2 q, vec3 normal) {
  return abs(normal.x) > 0.5 ? vec3(0.0, q.y, q.x)
    : abs(normal.y) > 0.5 ? vec3(q.x, 0.0, q.y) : vec3(q, 0.0);
}
vec3 unpackQuad(out vec3 normal, out vec2 corner, out vec2 extent) {
  uint a = quad.x;
  uint b = quad.y;
  vec3 cell = vec3(a & 63u, (a >> 6) & 511u, (a >> 15) & 63u);
  uint face = (a >> 21) & 7u;
  extent = vec2((b & 63u) + 1u, ((b >> 6) & 127u) + 1u);
  normal = FACE_N[face];
  corner = position.xy;
  // Faces whose (u, v) basis is left-handed walk the corners the other way.
  if (face == 0u || face == 2u || face == 5u) corner.x = 1.0 - corner.x;
  vec2 q = corner * extent;
  return cell + onFace(q, normal) + max(normal, 0.0);
}
`;

const terrainVertex = /* glsl */ `
${UNPACK_GLSL}
uniform sampler2D uPalette;
uniform float uTime;
${WASH_GLSL}
out vec3 vWorld;
out vec2 vCorner;
flat out vec3 vNormal;
flat out vec4 vAo;
flat out int vMaterial;
flat out float vScale;

// Leaves flutter, vines swing, and both give way to a ship. Everything moves by
// its place in the world alone, so that neighboring faces stay together.
vec3 stir(vec3 p, float amount) {
  return amount * (vec3(
    sin(uTime * 1.1 + p.y * 0.13 + p.z * 0.09),
    0.4 * sin(uTime * 1.7 + p.x * 0.11 + p.z * 0.12),
    cos(uTime * 0.9 + p.y * 0.11 + p.x * 0.1))
    + shipWash(p, 24.0) * (2.4 + sin(uTime * 19.0 + p.y * 0.2)));
}

void main() {
  vec3 normal;
  vec2 corner;
  vec2 extent;
  vec3 local = unpackQuad(normal, corner, extent);
  vec4 world = modelMatrix * vec4(local, 1.0);
  // Merged faces meet in T-junctions that leave pinholes. Growing every face
  // by a fraction of a pixel covers them.
  vec3 outward = onFace(corner * 2.0 - 1.0, normal);
  world.xyz += outward * 0.0007 * distance(world.xyz, cameraPosition);
  vWorld = world.xyz;
  vCorner = corner;
  vNormal = normal;
  vMaterial = int((quad.y >> 13) & 255u);
  uint ao = quad.y >> 21;
  vAo = vec4(ao & 3u, (ao >> 2) & 3u, (ao >> 4) & 3u, (ao >> 6) & 3u) / 3.0;
  vScale = modelMatrix[0][0];
  int pattern = int(texelFetch(uPalette, ivec2(vMaterial, 2), 0).a + 0.5);
  if (pattern == 4) world.xyz += stir(world.xyz, 0.3);
  else if (pattern == 5) world.xyz += stir(world.xyz, 0.8);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const terrainFragment = /* glsl */ `
${LIGHTING_GLSL}
uniform sampler2D uPalette;
uniform vec3 uShade;
uniform vec3 uShift;
uniform vec4 uTrails[${TRAIL_SHIPS * MAX_TRAIL_POINTS}];
uniform vec3 uTrailColors[${TRAIL_SHIPS}];
uniform int uTrailCount;
uniform int uTrailPoints;
uniform vec3 uShipPosition;
uniform float uPeek;
in vec3 vWorld;
in vec2 vCorner;
flat in vec3 vNormal;
flat in vec4 vAo;
flat in int vMaterial;
flat in float vScale;
out vec4 outColor;

// Sunlight focused by the waves overhead.
float caustics(vec2 p) {
  vec2 q = mod(p * 0.42, 6.2831853) - 250.0;
  vec2 i = q;
  float c = 1.0;
  for (int n = 0; n < 4; n++) {
    float t = uTime * 0.7 * (1.0 - 3.5 / float(n + 1));
    i = q + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
    c += 1.0 / length(vec2(q.x / (sin(i.x + t) / 0.005), q.y / (cos(i.y + t) / 0.005)));
  }
  c = 1.17 - pow(c / 4.0, 1.4);
  return pow(abs(c), 8.0);
}

// Light in a vein: it wakes where ships have been and when a wave runs through.
vec3 veinLight(vec3 color) {
  float woken = 0.0;
  vec3 tint = color;
  for (int i = 0; i < uTrailCount; i++) {
    float near = uTrails[i].w * smoothstep(44.0, 10.0, distance(vWorld, uTrails[i].xyz));
    if (near > woken) {
      woken = near;
      tint = uTrailColors[i / uTrailPoints];
    }
  }
  float flow = 0.85 + 0.15 * sin(dot(vWorld, vec3(0.21, 0.27, 0.23)) - uTime * 2.0);
  return tint * woken * flow * 1.5 + color * echoLight(vWorld, 0.013) * 0.9;
}

// Ice mirrors the sky in large flat pieces, more of it at a low angle.
vec3 mirroredSky(vec3 cell, float open) {
  if (open == 0.0) return vec3(0.0);
  vec3 view = normalize(vWorld - cameraPosition);
  vec3 piece = floor(cell * 0.11 + valueNoise(cell * 0.07) * 2.0);
  vec3 tilt = vec3(hash13(piece), hash13(piece + 17.0), hash13(piece + 41.0)) - 0.5;
  vec3 bounce = reflect(view, normalize(vNormal + tilt * 0.3));
  bounce.y = abs(bounce.y) + 0.04;
  float shine = 0.16 + 0.6 * pow(1.0 - max(0.0, dot(-view, vNormal)), 3.0);
  bounce = normalize(bounce);
  return skyAt(bounce) * shine * open;
}

// Rock between the eye and the ship.
float shareSeen() {
  vec3 way = uShipPosition - cameraPosition;
  float along = dot(vWorld - cameraPosition, way) / dot(way, way);
  float aside = distance(vWorld, cameraPosition + way * along);
  return 1.0 - 0.75 * uPeek * smoothstep(9.0, 5.0, aside) * smoothstep(0.95, 0.8, along);
}

void main() {
  vec4 toneA = texelFetch(uPalette, ivec2(vMaterial, 0), 0);
  vec4 toneB = texelFetch(uPalette, ivec2(vMaterial, 1), 0);
  vec4 params = texelFetch(uPalette, ivec2(vMaterial, 2), 0);
  float vary = toneA.a;
  float glow = toneB.a;
  int pattern = int(params.a + 0.5);

  vec3 inside = vWorld - uShift - vNormal * 0.5;
  vec3 cell = floor(inside);
  float footprint = length(fwidth(vWorld));
  float nearDetail = clamp(1.4 - footprint * 1.1, 0.0, 1.0);

  float voxelHash = hash13(cell);
  // Two flat tones laid down in large patches with a clean edge between them.
  float broad = valueNoise(cell * 0.043 + 7.0) * 0.6
    + valueNoise(cell * 0.13) * 0.4;
  float mixAmount = smoothstep(0.46, 0.54,
    broad + (voxelHash - 0.5) * 0.07 * nearDetail);
  vec3 albedo = mix(toneA.rgb, toneB.rgb, mixAmount);
  albedo *= 1.0 + (hash13(cell + 31.7) - 0.5) * 0.7 * vary * nearDetail;

  // A thin drawn outline per voxel, faded out before it can alias.
  vec3 local = inside - cell;
  vec2 faceUv = abs(vNormal.x) > 0.5 ? local.zy
    : abs(vNormal.y) > 0.5 ? local.xz : local.xy;
  float close = clamp(1.0 - footprint * 9.0, 0.0, 1.0);
  if (close > 0.0) {
    vec2 edge = min(faceUv, 1.0 - faceUv);
    float bevel = smoothstep(0.03, 0.06, min(edge.x, edge.y));
    albedo *= mix(1.0, 0.86 + 0.14 * bevel, close);
  }

  vec3 emission = params.rgb * glow;
  if (pattern == 1) {
    float grain = hash13(vec3(cell.xz, floor(cell.y * 0.12 + voxelHash)));
    albedo *= 0.78 + 0.44 * grain;
  } else if (pattern == 2) {
    float crack = abs(valueNoise(cell * 0.21) - 0.5) * 2.0;
    float heat = smoothstep(0.16, 0.0, crack - voxelHash * 0.05);
    float pulse = 0.7 + 0.3 * sin(uTime * 1.3 + cell.x * 0.07 + cell.z * 0.05);
    emission *= heat * pulse;
  } else if (pattern == 3) {
    vec2 plate = abs(vNormal.y) > 0.5 ? vWorld.xz
      : vec2(abs(vNormal.x) > 0.5 ? vWorld.z : vWorld.x, vWorld.y);
    plate = fract(plate / vec2(6.0, 3.0)
      + vec2(0.5 * step(0.5, fract(plate.y / 6.0)), 0.0));
    float seam = step(plate.x, 0.14) + step(plate.y, 0.3);
    albedo *= 1.0 - 0.28 * min(seam, 1.0) * nearDetail;
  } else if (pattern == 4) {
    float hole = hash13(floor(vWorld * 2.0 - vNormal * 0.25) + 5.0);
    albedo *= mix(1.0, hole < 0.3 ? 0.55 : 1.08, nearDetail);
  } else if (pattern == 7) {
    // Layers of old snow, and cracks deep in the ice.
    float layer = valueNoise(cell * vec3(0.012, 0.1, 0.012) + 5.0) * 0.65
      + valueNoise(cell * vec3(0.03, 0.31, 0.03)) * 0.35;
    albedo *= 0.62 + 0.75 * smoothstep(0.36, 0.42, layer) * smoothstep(0.66, 0.6, layer)
      + 0.7 * smoothstep(0.6, 0.66, layer);
    float bend = valueNoise(cell * 0.09) * 6.0;
    float crack = abs(valueNoise(cell * vec3(0.05, 0.035, 0.05) + bend * 0.2) - 0.5);
    albedo = mix(albedo, toneA.rgb * 1.7, smoothstep(0.022, 0.012, crack));
  } else if (pattern == 6) {
    emission += veinLight(params.rgb) * mix(1.0, 0.3 + voxelHash * 1.2, nearDetail);
  } else if (glow > 1.0) {
    emission *= mix(1.0, 0.45 + voxelHash * 1.1, nearDetail);
  }

  float ao = mix(mix(vAo.x, vAo.y, vCorner.x), mix(vAo.z, vAo.w, vCorner.x),
    vCorner.y);
  // Contact shadows have a shape of their own instead of a gradient.
  float occlusion = mix(0.52, 1.0, smoothstep(0.3, 0.62, ao));

  vec4 baked = sampleLight(vWorld + vNormal * (2.2 + vScale * 0.5));
  if (pattern == 7) emission += mirroredSky(cell, smoothstep(0.1, 0.6, baked.a));
  float ambientFacing = 0.78 + 0.22 * vNormal.y
    + 0.06 * abs(vNormal.x) - 0.06 * abs(vNormal.z);
  vec3 lighting = baked.rgb * ambientFacing * occlusion * uShade;

  float facing = dot(vNormal, uSunDirection);
  float wrap = pattern == 4 ? max(0.0, facing * 0.6 + 0.4) : max(0.0, facing);
  float cover = cloudOver(vWorld, baked.a);
  if (wrap > 0.0) {
    vec3 focus = vec3(1.0);
    if (isInWater(vWorld)) {
      focus = (0.55 + min(caustics(waterEntry(vWorld)), 1.6) * 1.5) * sunInWater(vWorld);
    }
    // Every lit face gets nearly the same sun, so light falls in flat shapes.
    float flatSun = mix(wrap, smoothstep(0.02, 0.2, wrap), 0.6);
    float lit = smoothstep(0.35, 0.65,
      landShadow(vWorld, vNormal, gl_FragCoord.xy));
    float past = lit > 0.0 ? shipShadow(vWorld) : 1.0;
    lighting += uSunColor * flatSun * lit * past * focus;
    cover = max(cover, lit * (1.0 - past));
  }
  if (pattern == 4 && facing < 0.3) {
    // Where the sun reaches a little deeper into a crown, it is thin.
    vec3 behind = vWorld + uSunDirection * 9.0;
    emission += throughLeaf(albedo, vWorld,
      uSunColor * sunShadowHard(behind) * (1.0 - 0.6 * cover));
  }
  lighting = inShade(lighting, cover);
  lighting += dynamicLight(vWorld, vNormal) * mix(0.6, 1.0, ao);
  if (uSquall > 0.0) {
    // Rain darkens what it reaches, and flat ground starts to shine.
    float wet = uSquall * smoothstep(0.1, 0.5, baked.a);
    albedo *= 1.0 - 0.3 * wet;
    if (vNormal.y > 0.5) {
      vec3 view = normalize(vWorld - cameraPosition);
      float shine = pow(1.0 - max(0.0, -view.y), 3.0) * 0.55
        * smoothstep(0.42, 0.5, valueNoise(vec3(cell.xz * 0.11, 4.0)));
      emission += skyAt(vec3(view.x, abs(view.y), view.z)) * shine * wet;
    }
  }

  outColor = vec4(albedo * lighting + emission,
    uPeek > 0.0 ? sheer(gl_FragCoord, shareSeen()) : 1.0);
}
`;

// Tinted glass drawn the way a painter would: what lies behind shows through
// bent and colored, a few hard-edged streaks of light slide across as the eye
// moves, and the cut edges shine.
const clearFragment = /* glsl */ `
${LIGHTING_GLSL}
${BEHIND_GLSL}
${MIRROR_GLSL}
uniform sampler2D uPalette;
in vec3 vWorld;
flat in vec3 vNormal;
flat in int vMaterial;
out vec4 outColor;

// The place on a face, in voxels.
vec2 onFace(vec3 p) {
  return abs(vNormal.x) > 0.5 ? p.zy : abs(vNormal.y) > 0.5 ? p.xz : p.xy;
}

// Straight cracks that meet at corners, like in a pane that broke.
float crackAt(vec2 p, float width) {
  p += 0.12 * (vec2(valueNoise(vec3(p * 2.3, 1.0)), valueNoise(vec3(p * 2.3, 7.0))) - 0.5);
  vec2 corner = floor(p);
  float nearest = 9.0;
  float second = 9.0;
  for (int i = -1; i <= 1; i++) {
    for (int k = -1; k <= 1; k++) {
      vec2 cell = corner + vec2(i, k);
      vec2 off = cell - p + vec2(hash13(vec3(cell, 3.0)), hash13(vec3(cell, 9.0)));
      float d = dot(off, off);
      second = min(second, max(nearest, d));
      nearest = min(nearest, d);
    }
  }
  float gap = sqrt(second) - sqrt(nearest);
  float broken = smoothstep(0.35, 0.6, valueNoise(vec3(p * 0.6, 5.0)));
  return smoothstep(width, width * 0.4, gap) * broken;
}

// A dark sheet of ice: a mirror at low angles and a window from above, with
// cracks at two depths and patches of frost.
vec3 iceSheet(vec3 pale, vec3 deep, vec3 view) {
  vec2 p = onFace(vWorld);
  vec3 wave = vec3(valueNoise(vec3(p * 0.09, 2.0)), valueNoise(vec3(p * 0.09, 5.0)),
    valueNoise(vec3(p * 0.09, 8.0))) - 0.5;
  vec3 normal = normalize(vNormal + wave * 0.05);
  vec3 light = sampleLight(vWorld + vNormal * 2.5).rgb + dynamicLight(vWorld, vNormal)
    + uSunColor * sunShadow(vWorld, vNormal, gl_FragCoord.xy)
      * max(0.0, dot(vNormal, uSunDirection));

  vec2 screen = gl_FragCoord.xy / vec2(textureSize(uSceneDepth, 0));
  vec3 ground = sceneAt(screen);
  vec3 behind = textureLod(uSceneColor, screen, 0.0).rgb;
  // Below a frozen lake the water goes on.
  float murk = isInWater(ground) || isInWater(vWorld) ? 0.045 : 0.004;
  vec3 passes = exp(-distance(ground, vWorld) * murk * vec3(1.8, 0.8, 0.6));
  vec3 color = mix(deep * (light * 0.6 + 0.12), behind * 0.92, passes);

  vec2 below = p + onFace(view) * 5.0 / max(0.25, abs(dot(view, vNormal)));
  float cracks = max(crackAt(p * 0.028, 0.022), 0.4 * crackAt(below * 0.05 + 40.0, 0.05));
  color += pale * cracks * (light * 0.5 + 0.04);

  vec3 bounce = reflect(view, normal);
  float facing = clamp(dot(-view, normal), 0.0, 1.0);
  float shine = 0.12 + 0.88 * pow(1.0 - facing, 3.0);
  color = mix(color, mirrored(vWorld, vNormal, bounce), min(shine, 0.92));

  float frost = valueNoise(vec3(p.x * 0.021, p.y * 0.034, 4.0)) * 0.7
    + valueNoise(vec3(p * 0.16, 6.0)) * 0.3;
  frost = smoothstep(0.62, 0.68, frost) * 0.45;
  return mix(color, pale * light * 1.1, frost);
}

void main() {
  vec3 pale = texelFetch(uPalette, ivec2(vMaterial, 0), 0).rgb;
  vec4 toneB = texelFetch(uPalette, ivec2(vMaterial, 1), 0);
  vec3 rich = toneB.rgb;
  float glow = toneB.a;
  float distanceToEye = distance(vWorld, cameraPosition);
  vec3 view = (vWorld - cameraPosition) / distanceToEye;
  if (int(texelFetch(uPalette, ivec2(vMaterial, 2), 0).a + 0.5) == 8) {
    outColor = vec4(iceSheet(pale, rich, view), 1.0);
    return;
  }

  // Every few voxels the inside is cut at another angle.
  vec3 cut = floor((vWorld + view * 3.0) * 0.16);
  vec3 tilt = vec3(hash13(cut), hash13(cut + 17.0), hash13(cut + 41.0)) - 0.5;
  vec3 normal = normalize(vNormal * 0.7 + tilt);

  vec2 screen = gl_FragCoord.xy / vec2(textureSize(uSceneDepth, 0));
  vec2 bend = (viewMatrix * vec4(normal, 0.0)).xy * 0.09 / (1.0 + distanceToEye * 0.012);
  vec2 uv = clamp(screen - bend, vec2(0.002), vec2(0.998));
  vec3 ground = sceneAt(uv);
  if (distance(ground, cameraPosition) < distanceToEye) {
    uv = screen;
    ground = sceneAt(uv);
  }
  float density = 1.0 - exp(-min(distance(ground, vWorld), 14.0) * 0.08);

  vec3 light = sampleLight(vWorld + vNormal * 2.5).rgb
    + dynamicLight(vWorld, vNormal);
  float sun = sunShadow(vWorld, vNormal, gl_FragCoord.xy);
  light += uSunColor * sun * (0.25 + 0.4 * max(0.0, dot(vNormal, uSunDirection)));

  vec3 behind = textureLod(uSceneColor, uv, 0.0).rgb;
  vec3 tint = mix(vec3(1.0), pale * 1.1 + 0.12, 0.3 + 0.7 * density);
  vec3 color = behind * tint * 1.25;

  // The body: deep color where the crystal turns away, pale where it faces up.
  float facing = 0.5 + 0.5 * dot(normal, normalize(vec3(0.45, 0.8, 0.3)));
  vec3 body = mix(rich, pale, smoothstep(0.35, 0.75, facing));
  color += body * (light * 0.16 + glow * (0.05 + 0.3 * facing * facing)) * density;

  // Streaks of light, anchored to the crystal but seen inside it.
  vec3 deep = vWorld + view * 4.0;
  float lane = dot(deep, vec3(0.62, 0.55, -0.56)) * 0.042
    + dot(view, vec3(1.7, 0.9, -1.4)) * 0.7;
  float at = fract(lane);
  float streak = smoothstep(0.80, 0.81, at) * smoothstep(0.95, 0.94, at)
    + 0.6 * smoothstep(0.74, 0.75, at) * smoothstep(0.775, 0.765, at);
  streak *= step(0.35, hash13(vec3(floor(lane), 2.0, 5.0)));
  color += mix(pale, vec3(1.0), 0.45) * streak * (light * 0.3 + glow * 0.22) * density;

  // Voxel edges catch the light until they get too small to draw.
  vec3 local = fract(vWorld - vNormal * 0.5);
  vec2 face = abs(vNormal.x) > 0.5 ? local.zy
    : abs(vNormal.y) > 0.5 ? local.xz : local.xy;
  vec2 edge = min(face, 1.0 - face);
  float footprint = length(fwidth(vWorld));
  float line = smoothstep(0.06 + footprint, 0.03, min(edge.x, edge.y))
    * clamp(1.0 - footprint * 7.0, 0.0, 1.0);
  color += pale * line * (light * 0.18 + glow * 0.12);

  float rim = pow(1.0 - clamp(dot(-view, vNormal), 0.0, 1.0), 3.0);
  color += pale * rim * (light * 0.3 + glow * 0.2);
  outColor = vec4(color, 1.0);
}
`;

const depthVertex = /* glsl */ `
${UNPACK_GLSL}
void main() {
  vec3 normal;
  vec2 corner;
  vec2 extent;
  vec3 local = unpackQuad(normal, corner, extent);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(local, 1.0);
}
`;

const depthFragment = /* glsl */ `
out vec4 outColor;
void main() {
  outColor = vec4(1.0);
}
`;

const tuftVertex = /* glsl */ `
${LIGHTING_GLSL}
uniform sampler2D uPalette;
${WASH_GLSL}
in uint tuft;
// Evaluated outside of a thin blade, the color would fall below zero.
centroid out vec3 vColor;
out vec3 vWorld;
out vec3 vAmbient;
flat out float vCover;
void main() {
  vec3 cell = vec3(tuft & 31u, ((tuft >> 5) & 63u) + (tuft >> 20) * 64u, (tuft >> 11) & 31u);
  uint kind = (tuft >> 16) & 15u;
  vec3 root = (modelMatrix * vec4(cell + vec3(0.5, 1.0, 0.5), 1.0)).xyz;
  float blade = position.z;
  float r1 = hash13(root + blade * 7.3);
  float r2 = hash13(root.zxy + blade * 3.1 + 4.0);
  float r3 = hash13(root.yzx + blade * 5.7 + 9.0);
  float fade = 1.0 - smoothstep(95.0, 145.0, distance(root, cameraPosition));
  float meadow = valueNoise(root * vec3(0.05, 0.02, 0.05));

  float angle = r1 * 6.2831853;
  vec2 side = vec2(cos(angle), sin(angle));
  bool isLong = kind != 2u;
  float tall = (isLong ? mix(0.5, 1.7, meadow) : 0.45)
    * mix(0.6, 1.3, r2) * fade;
  bool flower = isLong && blade > 1.5 && r3 > 0.86;
  float width = (flower ? 0.12 : 0.2) * (1.0 - 0.6 * position.y);
  vec3 p = root;
  p.xz += (vec2(r2, r3) - 0.5) * 0.9;
  p.xz += side * position.x * width;
  p.y += position.y * tall;

  float gust = sin(uTime * 1.7 + root.x * 0.09 + root.z * 0.13)
    + 0.5 * sin(uTime * 3.9 + root.x * 0.31);
  vec2 bend = vec2(0.7, 0.4) * gust * 0.12
    + shipWash(root, 22.0).xz * (1.3 + 0.5 * sin(uTime * 31.0 + r1 * 9.0));
  p.xz += bend * position.y * position.y * tall;
  p.y -= length(bend) * position.y * 0.25 * tall;

  int id = kind == 1u ? ${MAT.GRASS} : kind == 2u ? ${MAT.MOSS} : ${MAT.DRY_GRASS};
  vec3 a = texelFetch(uPalette, ivec2(id, 0), 0).rgb;
  vec3 b = texelFetch(uPalette, ivec2(id, 1), 0).rgb;
  float broad = valueNoise(floor(root) * 0.043 + 7.0);
  vec3 tint = mix(a, b, smoothstep(0.46, 0.54, broad * 0.6
    + valueNoise(floor(root) * 0.13) * 0.4));
  // Bright tips over a base that melts into the ground.
  vColor = tint * mix(0.95, 1.4, position.y) * mix(0.94, 1.08, r2);
  if (flower) {
    vec3 petal = r1 < 0.33 ? vec3(1.0, 0.82, 0.2)
      : r1 < 0.66 ? vec3(1.0, 0.95, 0.92) : vec3(0.95, 0.35, 0.55);
    vColor = mix(vColor, petal, step(0.5, position.y));
  }
  vWorld = root + vec3(0.0, 0.4, 0.0);
  vec4 baked = sampleLight(root + vec3(0.0, 2.0, 0.0));
  vAmbient = baked.rgb;
  vCover = cloudOver(root, baked.a);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const tuftFragment = /* glsl */ `
${LIGHTING_GLSL}
centroid in vec3 vColor;
in vec3 vWorld;
in vec3 vAmbient;
flat in float vCover;
uniform vec3 uShade;
out vec4 outColor;
void main() {
  vec3 up = vec3(0.0, 1.0, 0.0);
  float sun = max(0.0, uSunDirection.y) * 0.8 + 0.2;
  float lit = smoothstep(0.35, 0.65, sunShadow(vWorld, up, gl_FragCoord.xy));
  vec3 lighting = inShade(vAmbient * uShade + uSunColor * sun * lit, vCover)
    + dynamicLight(vWorld, up);
  vec3 through = throughLeaf(vColor, vWorld, uSunColor * lit * (1.0 - 0.6 * vCover));
  outColor = vec4(vColor * lighting + through, sheerAtLens(gl_FragCoord));
}
`;

function createPaletteTexture(palette) {
  const width = palette.length;
  const data = new Float32Array(width * 3 * 4);
  for (let i = 0; i < width; i++) {
    const entry = palette[i];
    data.set([entry.a[0], entry.a[1], entry.a[2], entry.vary], i * 4);
    data.set([entry.b[0], entry.b[1], entry.b[2], entry.glow], (width + i) * 4);
    data.set(
      [entry.light[0], entry.light[1], entry.light[2], entry.pattern],
      (width * 2 + i) * 4
    );
  }
  const texture = new THREE.DataTexture(
    data,
    width,
    3,
    THREE.RGBAFormat,
    THREE.FloatType
  );
  texture.needsUpdate = true;
  return texture;
}

export function createTerrainMaterials(uniforms, palette, frame) {
  uniforms.uPalette.value = createPaletteTexture(palette);
  return {
    terrain: new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: uniforms,
      vertexShader: terrainVertex,
      fragmentShader: terrainFragment,
    }),
    loose: new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: Object.assign({}, uniforms, {
        uShift: { value: new THREE.Vector3() },
      }),
      vertexShader: terrainVertex,
      fragmentShader: terrainFragment,
    }),
    clear: new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: Object.assign({}, uniforms, frame.uniforms),
      vertexShader: terrainVertex,
      fragmentShader: clearFragment,
      // Only so that it draws after everything opaque.
      transparent: true,
      blending: THREE.NoBlending,
    }),
    beforeClear: frame.before(LAYER.CRYSTAL),
    plant: createPlantMaterial(uniforms),
    depth: new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: depthVertex,
      fragmentShader: depthFragment,
      side: THREE.DoubleSide,
    }),
    tuft: new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: uniforms,
      vertexShader: tuftVertex,
      fragmentShader: tuftFragment,
      side: THREE.DoubleSide,
      alphaToCoverage: true,
    }),
  };
}
