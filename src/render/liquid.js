import * as THREE from 'three';
import { LIGHTING_GLSL, SKY_GLSL, SURFACE_GLSL } from './shared-uniforms.js';
import { liquidArea } from '../world/liquids.js';
import { BEHIND_GLSL, LAYER, MIRROR_GLSL } from './frame.js';

// A liquid without an area is a sea that goes on to the horizon.
const SEA_REACH = 2200;
// Of the mesh of a sea with a whirlpool or waves: the rings of the funnel, and
// how far apart they are in the waves around it.
const FUNNEL_RINGS = 60;
const FUNNEL_SEGMENTS = 128;
const WAVE_SEGMENTS = 288;
const WAVE_SPACING = 7;
const WAVE_REACH = 900;

// Planes, or rings for a sea that is not flat; terrain hides them wherever the ground is
// higher. The opaque scene is resolved right before the first liquid draws, so
// water can refract and reflect the very frame it is part of.

const liquidVertex = /* glsl */ `
${SURFACE_GLSL}
out vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
#ifdef IS_SEA
  world.y = waterTop(world.xz);
#endif
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const RIPPLES_GLSL = /* glsl */ `
uniform sampler2D uRipples;
uniform vec3 uRippleFrame;
// xy = slope, z = foam
vec3 ripplesAt(vec2 p) {
  vec2 uv = (p - uRippleFrame.xy) / uRippleFrame.z;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return vec3(0.0);
  float e = 1.5 / float(textureSize(uRipples, 0).x);
  float foam = textureLod(uRipples, uv, 0.0).b;
  return vec3(
    textureLod(uRipples, uv + vec2(e, 0.0), 0.0).r - textureLod(uRipples, uv - vec2(e, 0.0), 0.0).r,
    textureLod(uRipples, uv + vec2(0.0, e), 0.0).r - textureLod(uRipples, uv - vec2(0.0, e), 0.0).r,
    foam);
}
`;

const waterFragment = /* glsl */ `
${LIGHTING_GLSL}
${SKY_GLSL}
${BEHIND_GLSL}
${MIRROR_GLSL}
${RIPPLES_GLSL}
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform float uClarity;
uniform float uRough;
in vec3 vWorld;
out vec4 outColor;

// Sharp-crested waves travelling in many directions, each one bending the
// next. Returns the slope; the crest height goes to 'height'.
vec2 waves(vec2 p, int octaves, out float height) {
  float angle = 0.0;
  float frequency = 0.13;
  float speed = 0.9;
  float weight = 1.0;
  float total = 0.0;
  vec2 slope = vec2(0.0);
  height = 0.0;
  for (int i = 0; i < octaves; i++) {
    vec2 dir = vec2(sin(angle), cos(angle));
    float x = dot(dir, p) * frequency + uTime * speed;
    float crest = exp(sin(x) - 1.0);
    float rise = crest * cos(x);
    slope += dir * rise * weight * frequency;
    p += dir * rise * weight * -0.35 / frequency * 0.12;
    height += crest * weight;
    total += weight;
    weight *= 0.79;
    frequency *= 1.23;
    speed *= 1.075;
    angle += 2.399;
  }
  height /= total;
  return slope / total;
}

// Strands of water on the wall of the whirlpool: long around it, thin across.
// 'down' is the way along the wall.
float strands(float angle, float down) {
  vec2 around = vec2(cos(angle), sin(angle));
  return (1.0 - abs(valueNoise(vec3(around * 1.7, down * 0.13)) * 2.0 - 1.0)) * 0.5
    + valueNoise(vec3(around * 3.6 + 3.0, down * 0.36)) * 0.3
    + valueNoise(vec3(around * 9.0 + 8.0, down * 1.0)) * 0.2;
}

// x = strands, y = how they rise and fall along the wall. The water turns
// faster further in, which winds any pattern up, so two of them take turns in
// starting over.
vec2 whirlAt(vec2 p, float drop) {
  vec2 out_ = p - uWhirl.xy;
  float away = max(length(out_), 6.0);
  float down = drop * 1.1 - away;
  float turn = 0.9 * pow(uWhirl.w / away, 1.7);
  float angle = atan(out_.y, out_.x) + log(away) * 3.0;
  vec2 sum = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    float lap = uTime / 6.0 + 0.5 * float(i);
    float share = 1.0 - abs(fract(lap) * 2.0 - 1.0);
    float at = angle - turn * (fract(lap) - 0.5) * 6.0 + floor(lap) * 2.4 + float(i) * 1.3;
    // All of it slides down.
    float slid = down - uTime * 7.0;
    float here = strands(at, slid);
    sum += vec2(here, strands(at, slid + 0.8) - here) * share;
  }
  return sum;
}

void main() {
  float distanceToEye = distance(vWorld, cameraPosition);
  vec3 view = (vWorld - cameraPosition) / distanceToEye;
  float drop = waterDrop(vWorld.xz);
  vec3 wall = vec3(0.0, 1.0, 0.0);
#ifdef IS_SEA
  wall.x = waterTop(vWorld.xz - vec2(0.5, 0.0)) - waterTop(vWorld.xz + vec2(0.5, 0.0));
  wall.z = waterTop(vWorld.xz - vec2(0.0, 0.5)) - waterTop(vWorld.xz + vec2(0.0, 0.5));
  wall = normalize(wall);
#endif
  // From -1 in the troughs to 1 on top of the waves.
  float lift = uSwell == 0.0 ? 0.0 : waveAt(vWorld.xz) / uSwell;
  // How much of the water around here is whirlpool.
  float whirl = uWhirl.z == 0.0 ? 0.0
    : smoothstep(uWhirl.z, uWhirl.z * 0.6, distance(vWorld.xz, uWhirl.xy));
#ifdef IS_SEA
  bool above = cameraPosition.y > waterTop(cameraPosition.xz);
#else
  bool above = dot(view, wall) < 0.0;
#endif
  vec2 screen = gl_FragCoord.xy / vec2(textureSize(uSceneDepth, 0));

  float crest;
  float far = 1.0 / (1.0 + distanceToEye * 0.006);
  vec2 slope = waves(vWorld.xz, distanceToEye < 160.0 ? 20 : 12, crest) * 2.1 * far;
  slope *= 1.0 + uRough;
  vec3 wake = ripplesAt(vWorld.xz);
  slope += wake.xy * 0.55;
  slope *= 1.0 - whirl * (1.0 - wall.y * 0.6);
  vec3 normal = normalize(wall + vec3(-slope.x, 0.0, -slope.y));
  vec2 strand = vec2(0.0);
  if (whirl > 0.0) {
    strand = whirlAt(vWorld.xz, drop);
    vec3 inward = normalize(vec3(uWhirl.x - vWorld.x, 0.0, uWhirl.y - vWorld.z));
    vec3 along = normalize(inward - wall * dot(inward, wall));
    normal = normalize(normal - along * strand.y * 1.8 * whirl);
  }

  vec4 baked = sampleLight(vWorld + wall * 3.0);
  float land = landShadow(vWorld, wall, gl_FragCoord.xy);
  float shadow = land * shipShadow(vWorld);
  float shade = max(cloudOver(vWorld, baked.a), land - shadow);
  vec3 sun = uSunColor * max(0.0, dot(wall, uSunDirection)) * shadow;
  vec3 light = inShade(baked.rgb + sun * 0.55, shade)
    + dynamicLight(vWorld, wall);

  // What lies behind the surface, seen through the bent ray.
  vec3 straight = sceneAt(screen);
  float reach = clamp(distance(straight, vWorld) * 0.09, 0.0, 1.0);
  vec2 bend = (viewMatrix * vec4(normal.x - wall.x, 0.0, normal.z - wall.z, 0.0)).xy
    * reach * (above ? 0.16 : 0.3) / (1.0 + distanceToEye * 0.02);
  vec2 uv = clamp(screen + bend, vec2(0.002), vec2(0.998));
  vec3 ground = sceneAt(uv);
  float side = dot(ground - vWorld, wall);
  if (above ? side > -0.05 : side < 0.0) {
    uv = screen;
    ground = straight;
  }
  vec3 behind = textureLod(uSceneColor, uv, 0.0).rgb;
  float thickness = distance(ground, vWorld);
  float column = dot(vWorld - straight, wall);

  if (!above) {
    // From below, the world outside squeezes into a bright round window and
    // the rest of the surface mirrors the depths.
    vec3 down = -normal;
    float facing = dot(-view, down);
    float window = smoothstep(0.62, 0.74, facing);
    vec3 mirror = mix(uDeep, uShallow, 0.45 + 0.4 * crest) * light * 1.1;
    vec3 outside = behind * vec3(0.8, 1.0, 0.98);
    float spark = pow(max(0.0, dot(refract(view, down, 1.33), uSunDirection)), 90.0);
    vec3 color = mix(mirror, outside, window) + uSunColor * spark * shadow * 1.5;
    float churned = max(min(wake.z, 1.0), smoothstep(0.62, 0.7, strand.x) * whirl * 0.6);
    color += vec3(0.7, 0.9, 0.95) * light * churned * 0.5;
    outColor = vec4(color, 1.0);
    return;
  }

  // Red goes first, then green; what is lost comes back as scattered teal.
  vec3 passes = exp(-thickness * uClarity * vec3(2.3, 0.62, 0.5));
  float depthMix = 1.0 - exp(-max(column, 0.0) * 0.075);
  vec3 scatter = mix(uShallow, uDeep, depthMix) * light;
  float backlit = pow(max(0.0, dot(view, -vec3(uSunDirection.x, -0.2, uSunDirection.z))), 3.0);
  scatter += uShallow * sun * crest * crest * (0.25 + backlit) * 0.7;
  // Light shines through the tops of the waves, in one flat tone.
  scatter += uShallow * light * 0.5 * smoothstep(0.3, 0.42, lift + crest * 0.25);
  vec3 body = behind * passes + scatter * (1.0 - passes.g);

  vec3 bounce = reflect(view, normal);
  bounce -= wall * (2.0 * min(dot(bounce, wall), 0.0));
  vec3 reflected = mirrored(vWorld, wall, bounce);
  float fresnel = 0.025 + 0.975 * pow(1.0 - clamp(dot(-view, normal), 0.0, 1.0), 5.0);
  fresnel = min(fresnel, 0.9);
  vec3 color = mix(body, reflected, fresnel);
  if (whirl > 0.0) {
    // Two flat tones and white strands, more of them the faster it turns.
    float fast = smoothstep(0.0, 0.7, drop / uWhirlDepth);
    float dark = smoothstep(0.5, 0.46, strand.x);
    color = mix(color, color * vec3(0.6, 0.76, 0.86), dark * whirl);
    float white = smoothstep(0.0, 0.03, strand.x - mix(0.74, 0.63, fast));
    color = mix(color, vec3(0.88, 0.97, 0.99) * light, white * whirl * mix(0.55, 0.9, fast));
  }

  // Foam: lapping bands at the shore, plus whatever got churned up.
  float froth = valueNoise(vec3(vWorld.xz * 1.6, uTime * 0.5)) * 0.6
    + valueNoise(vec3(vWorld.xz * 4.7 + 9.0, uTime * 0.8)) * 0.4;
  float lap = column + sin(column * 3.2 + uTime * 1.5 + froth * 4.0) * 0.4;
  float shore = smoothstep(1.7, 0.0, lap) * step(0.0, column);
  float churn = clamp(wake.z * 0.9, 0.0, 1.0);
  float cover = max(shore, churn);
  if (uRough > 0.0) {
    // Whitecaps where long waves run into each other.
    float swell = valueNoise(vec3(vWorld.x * 0.05 + uTime * 0.5, vWorld.z * 0.016, uTime * 0.13)) * 0.6
      + valueNoise(vec3(vWorld.x * 0.11 + uTime * 0.8, vWorld.z * 0.05, 4.0)) * 0.4;
    float caps = smoothstep(0.62, 0.72, swell) * smoothstep(0.3, 0.42, crest);
    float breaking = smoothstep(0.55, 0.95, lift + (swell - 0.5) * 0.7);
    cover = max(cover, max(caps * uRough, breaking) * (1.0 - whirl));
  }
  float lace = 0.72 - cover * 0.42;
  float foam = smoothstep(lace, lace + 0.16, froth) * min(1.0, cover * 2.2);
  foam *= smoothstep(420.0, 120.0, distanceToEye);
  color = mix(color, vec3(0.88, 0.96, 0.97) * light, foam * 0.85);

  float gloss = distanceToEye < 200.0 ? 420.0 : 160.0;
  float glint = pow(max(0.0, dot(reflect(view, normal), uSunDirection)), gloss);
  color += uSunColor * glint * shadow * 9.0;

  // The last few centimetres dissolve into the shore.
  outColor = vec4(mix(behind, color, smoothstep(0.0, 0.35, thickness)), 1.0);
}
`;

const lavaFragment = /* glsl */ `
${LIGHTING_GLSL}
${BEHIND_GLSL}
${RIPPLES_GLSL}
in vec3 vWorld;
out vec4 outColor;

float fbm(vec2 p, float t) {
  return valueNoise(vec3(p, t)) * 0.5 + valueNoise(vec3(p * 2.1 + 3.7, t * 1.3)) * 0.27
    + valueNoise(vec3(p * 4.4 - 8.1, t * 1.7)) * 0.15
    + valueNoise(vec3(p * 9.3 + 1.3, t * 2.0)) * 0.08;
}

// Glow of a body cooling from white-yellow over orange to dull red.
vec3 blackbody(float heat) {
  return vec3(2.9, 0.85, 0.12) * vec3(pow(heat, 1.3), pow(heat, 2.5), pow(heat, 5.0));
}

void main() {
  float distanceToEye = distance(vWorld, cameraPosition);
  vec2 p = vWorld.xz;
  vec3 wake = ripplesAt(p);
  p += wake.xy * 1.6;

  // Slow convection drags the crust along; the crust splits where it is
  // pulled apart and the melt shows through.
  vec2 flow = vec2(fbm(p * 0.012, uTime * 0.03), fbm(p * 0.012 + 31.0, uTime * 0.03)) - 0.5;
  vec2 q = p * 0.055 + flow * 5.0 + uTime * vec2(0.022, 0.013);
  float body = fbm(q, uTime * 0.05);
  float plates = fbm(q * 2.3 + body * 1.8, uTime * 0.04);
  float crack = 1.0 - smoothstep(0.0, 0.06, abs(plates - 0.5));
  float fine = 1.0 - smoothstep(0.0, 0.035, abs(fbm(q * 5.3 + 7.0, uTime * 0.06) - 0.5));
  float pool = smoothstep(0.57, 0.74, body);
  float heat = max(max(crack * 0.8, fine * 0.3), pool * (0.72 + 0.28 * plates));

  // Hottest against the banks and wherever something stirred it.
  vec3 ground = sceneAt(gl_FragCoord.xy / vec2(textureSize(uSceneDepth, 0)));
  float bank = smoothstep(5.0, 0.0, vWorld.y - ground.y + (plates - 0.5) * 4.0);
  heat = max(heat, bank * 0.85);
  heat = clamp(max(heat, min(wake.z, 1.0)) * (0.9 + 0.1 * sin(uTime * 0.9 + body * 20.0)), 0.0, 1.0);

  float e = 0.7;
  float relief = fbm((p + vec2(e, 0.0)) * 0.3, 1.0) - fbm((p + vec2(0.0, e)) * 0.3, 1.0);
  vec3 normal = normalize(vec3(relief * 3.0 - wake.x, 1.0, -relief * 3.0 - wake.y));
  vec3 crust = vec3(0.035, 0.022, 0.024) * (0.6 + plates);
  vec3 lit = sampleLight(vWorld + vec3(0.0, 3.0, 0.0)).rgb + dynamicLight(vWorld, normal);
  vec3 color = crust * lit * (0.6 + 0.8 * max(0.0, normal.x + normal.z + 0.4));
  color += blackbody(heat) * (1.0 + 0.5 * heat);
  outColor = vec4(color, 1.0);
}
`;

function createPlane(level, liquid) {
  const area = liquidArea(level, liquid);
  const beyond = liquid.area ? 0 : SEA_REACH * 2;
  const geometry = new THREE.PlaneGeometry(
    area.x1 - area.x0 + beyond,
    area.z1 - area.z0 + beyond
  );
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(
    (area.x0 + area.x1) / 2,
    liquid.y,
    (area.z0 + area.z1) / 2
  );
  return geometry;
}

// How wide the rings of a sea are. Those of a whirlpool are closer together where
// it is steep, and the last one is the horizon.
function planRings({ whirlpool, swell }) {
  const rings = [];
  if (whirlpool) {
    const { radius, throat } = whirlpool;
    const inner = throat * 0.8;
    for (let i = 0; i <= FUNNEL_RINGS; i++) {
      rings.push(inner * Math.pow(radius / inner, i / FUNNEL_RINGS));
    }
  } else rings.push(1);
  if (swell) {
    let step = WAVE_SPACING;
    for (let r = rings.at(-1) + step; r < SEA_REACH; r += step) {
      rings.push(r);
      if (r > WAVE_REACH) step *= 1.15;
    }
  }
  rings.push(SEA_REACH * 1.5);
  return rings;
}

function createSea(level, liquid) {
  const { x = level.size.x / 2, z = level.size.z / 2 } = liquid.whirlpool || {};
  const segments = liquid.swell ? WAVE_SEGMENTS : FUNNEL_SEGMENTS;
  const rings = planRings(liquid);
  const positions = [];
  const index = [];
  rings.forEach(function (r, ring) {
    for (let i = 0; i < segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      positions.push(
        x + Math.cos(angle) * r,
        liquid.y,
        z + Math.sin(angle) * r
      );
      if (ring === rings.length - 1) continue;
      const a = ring * segments + i;
      const b = ring * segments + ((i + 1) % segments);
      const [c, d] = [a + segments, b + segments];
      index.push(a, b, c, b, d, c);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setIndex(index);
  return geometry;
}

function createSurface(level, liquid, uniforms, frame) {
  const isSea = Boolean(liquid.whirlpool || liquid.swell);
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    defines: isSea ? { IS_SEA: 1 } : {},
    uniforms: Object.assign({}, uniforms, frame.uniforms, {
      uShallow: {
        value: new THREE.Vector3().fromArray(liquid.shallow || [0, 0, 0]),
      },
      uDeep: { value: new THREE.Vector3().fromArray(liquid.deep || [0, 0, 0]) },
      uClarity: { value: liquid.clarity || 0.08 },
      uRough: { value: liquid.rough || 0 },
    }),
    vertexShader: liquidVertex,
    fragmentShader: liquid.type === 'water' ? waterFragment : lavaFragment,
    // Only so that it draws after everything opaque; the shader composites
    // the background itself.
    transparent: true,
    blending: THREE.NoBlending,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(
    isSea ? createSea(level, liquid) : createPlane(level, liquid),
    material
  );
  // Its shape is made in the shader.
  if (isSea) mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.onBeforeRender = frame.before(LAYER.LIQUID);
  return mesh;
}

// One mesh per liquid. Fire and spray draw later and stay on top.
export function createLiquids(level, uniforms, frame) {
  const group = new THREE.Group();
  for (let i = 0; i < level.liquids.length; i++) {
    group.add(createSurface(level, level.liquids[i], uniforms, frame));
  }
  return group;
}
