import * as THREE from 'three';
import { terrainLayer } from '../world/voxel-world.js';
import { LIGHTING_GLSL, NOISE_GLSL, SKY_GLSL } from './shared-uniforms.js';

const BLOOM_LEVELS = 6;

const screenVertex = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const RECONSTRUCT_GLSL = /* glsl */ `
uniform sampler2D uDepth;
uniform mat4 uInverseViewProjection;
vec3 worldAt(vec2 uv, float depth) {
  vec4 p = uInverseViewProjection * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
`;

// Half-resolution march through the air: sunlight that survives the shadow map
// becomes god rays, the baked light volume tints the haze around anything that
// glows. rgb = light scattered towards the eye, a = how much passes through.
const airFragment = /* glsl */ `
${LIGHTING_GLSL}
${SKY_GLSL}
${RECONSTRUCT_GLSL}
uniform vec4 uFog;
uniform vec3 uFogTint;
uniform vec2 uFogGain;
uniform float uBanks;
uniform vec2 uMist;
uniform vec4 uClearing;
uniform vec3 uEye;
uniform bool uIndoors;
in vec2 vUv;
out vec4 outColor;
const int STEPS = 22;
const float REACH = 560.0;

// Banks of haze along the open borders of a level, where the wind turns ships
// back. They roll inwards with it, thick above the sea and in wisps higher up.
float bankAt(vec3 p) {
  vec2 side = min(p.xz, uWorldSize.xz - p.xz);
  float inside = min(side.x, side.y);
  if (inside > 75.0 || inside < -90.0) return 0.0;
  float along = side.x < side.y ? p.z : p.x;
  float billow = valueNoise(vec3(along * 0.021, p.y * 0.034, inside * 0.026 - uTime * 0.22)) * 0.65
    + valueNoise(vec3(along * 0.06, p.y * 0.085, inside * 0.07 - uTime * 0.4)) * 0.35;
  float reach = smoothstep(75.0, 15.0, inside) * smoothstep(-90.0, -30.0, inside);
  float top = uFog.z + mix(-6.0, 62.0, valueNoise(vec3(along * 0.012, uTime * 0.02, 3.0)));
  float body = smoothstep(top, top - 14.0, p.y + (0.5 - billow) * 56.0);
  return uBanks * reach * max(body, 0.3 * smoothstep(0.5, 0.64, billow));
}

// Mist that hides what is far away: up to a height, or all around a clearing. It
// stays out of caves and away from the eye, so that pilots see where they fly.
// mistAt in world/mist.js is the same for the rules of the game.
float mistAt(vec3 p, float sky) {
  float open = smoothstep(uClearing.z, uClearing.w, distance(p.xz, uClearing.xy))
    * smoothstep(12.0, 80.0, distance(p, uEye)) * smoothstep(0.1, 0.5, sky);
  if (open == 0.0 || p.y > uMist.y + 60.0) return 0.0;
  float billow = valueNoise(vec3(p.x * 0.013 + uTime * 0.07, p.y * 0.026, p.z * 0.013)) * 0.65
    + valueNoise(vec3(p.x * 0.046, p.y * 0.06, p.z * 0.046 - uTime * 0.13)) * 0.35;
  float body = smoothstep(uMist.y + 12.0, uMist.y - 12.0, p.y + (0.5 - billow) * 90.0);
  return uMist.x * open * body * smoothstep(0.2, 0.65, billow);
}

float airDensity(vec3 p) {
  float height = uFog.y * exp(-max(p.y - uFog.z, 0.0) / uFog.w);
  float drift = valueNoise(p * vec3(0.022, 0.045, 0.022)
    + vec3(uTime * 0.11, 0.0, uTime * 0.07));
  return (uFog.x + height * (0.35 + 1.3 * drift)) * (1.0 + 0.5 * uSquall);
}

// Beams of sunlight that the waves bundle and sweep through the water.
vec3 beamsAt(vec3 p) {
  vec2 q = waterEntry(p) * 0.055;
  float beam = valueNoise(vec3(q, uTime * 0.12)) * valueNoise(vec3(q * 2.7 + 5.0, uTime * 0.19));
  return uSunColor * sunInWater(p) * smoothstep(0.2, 0.5, beam) * sunShadowHard(p);
}

void main() {
  float depth = textureLod(uDepth, vUv, 0.0).r;
  vec3 end = worldAt(vUv, min(depth, 0.999999));
  vec3 ray = end - uEye;
  float distanceToEnd = length(ray);
  ray /= distanceToEnd;
  bool isSky = depth >= 0.99999;
  if (isSky) distanceToEnd = REACH;
  if (uIndoors) {
    // The haze of a cave ends at its windows, or it would hide the backdrop.
    vec3 exits = max(-uEye / ray, (uWorldSize - uEye) / ray);
    distanceToEnd = min(distanceToEnd, max(0.0, min(exits.x, min(exits.y, exits.z))));
  }
  float marched = min(distanceToEnd, REACH);
  bool isDiving = uWaterLoss.x > 0.0 && isInWater(uEye);

  float cosine = dot(ray, uSunDirection);
  float phase = 0.16 + 0.95 * pow(max(0.0, cosine * 0.5 + 0.5), 7.0);
  float jitter = interleavedNoise(gl_FragCoord.xy);
  float through = 1.0;
  vec3 scattered = vec3(0.0);
  float previous = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float f = (float(i) + 1.0) / float(STEPS);
    float next = marched * f * f;
    float span = next - previous;
    vec3 p = uEye + ray * (previous + span * jitter);
    previous = next;
    // Water has a haze of its own, see composeFragment.
    bool isWet = isDiving && isInWater(p);
    vec4 baked = sampleLight(p);
    float bank = uBanks > 0.0 ? bankAt(p) : 0.0;
    if (uMist.x > 0.0) bank += mistAt(p, baked.a);
    float density = airDensity(p) + bank;
    float amount = isWet ? 0.0 : 1.0 - exp(-density * span);
    vec3 light = baked.rgb * uFogGain.x
      + uSunColor * (phase * uFogGain.y * sunShadowHard(p));
    light *= 1.0 + 0.7 * bank / density;
    for (int k = 0; k < uPointCount; k++) {
      vec3 d = uPointPositions[k].xyz - p;
      float window = max(0.0, 1.0 - dot(d, d) / (uPointPositions[k].w * uPointPositions[k].w));
      light += uPointColors[k] * window * window * 0.12;
    }
    scattered += through * amount * light * uFogTint;
    if (isWet) {
      scattered += beamsAt(p) * exp(-0.01 * length(p - uEye)) * span * 0.0016;
    }
    through *= 1.0 - amount;
  }
  float rest = distanceToEnd - marched;
  if (rest > 0.0) {
    float amount = 1.0 - exp(-uFog.x * rest);
    scattered += through * amount
      * skyGradient(normalize(vec3(ray.x, max(ray.y, 0.02), ray.z)), uSunDirection);
    through *= 1.0 - amount;
  }
  outColor = vec4(scattered, through);
}
`;

const airBlurFragment = /* glsl */ `
uniform sampler2D uSource;
uniform sampler2D uDepth;
uniform vec2 uTexel;
uniform vec2 uRange;
in vec2 vUv;
out vec4 outColor;
float linearDepth(vec2 uv) {
  float z = textureLod(uDepth, uv, 0.0).r;
  return uRange.x * uRange.y / (uRange.y - z * (uRange.y - uRange.x));
}
void main() {
  float center = linearDepth(vUv);
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int y = -2; y <= 1; y++) {
    for (int x = -2; x <= 1; x++) {
      vec2 uv = vUv + (vec2(x, y) + 0.5) * uTexel;
      float w = 1.0 / (0.02 + abs(linearDepth(uv) - center) / center);
      sum += textureLod(uSource, uv, 0.0) * w;
      total += w;
    }
  }
  outColor = sum / total;
}
`;

const bloomDownFragment = /* glsl */ `
uniform sampler2D uSource;
uniform sampler2D uAir;
uniform vec2 uTexel;
uniform float uFirst;
in vec2 vUv;
out vec4 outColor;
vec3 tap(vec2 offset) {
  vec2 uv = vUv + offset * uTexel;
  vec3 c = textureLod(uSource, uv, 0.0).rgb;
  if (uFirst > 0.5) {
    vec4 air = textureLod(uAir, uv, 0.0);
    c = min(c * air.a + air.rgb, vec3(24.0));
    c /= 1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.04;
  }
  return c;
}
void main() {
  vec3 c = tap(vec2(0.0)) * 0.25;
  c += (tap(vec2(-1, -1)) + tap(vec2(1, -1)) + tap(vec2(-1, 1)) + tap(vec2(1, 1))) * 0.125;
  c += (tap(vec2(-2, 0)) + tap(vec2(2, 0)) + tap(vec2(0, -2)) + tap(vec2(0, 2))) * 0.0625;
  outColor = vec4(c, 1.0);
}
`;

const bloomUpFragment = /* glsl */ `
uniform sampler2D uSource;
uniform sampler2D uBase;
uniform vec2 uTexel;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec3 c = textureLod(uSource, vUv, 0.0).rgb * 4.0;
  for (int i = 0; i < 4; i++) {
    vec2 d = i < 2 ? vec2(float(i * 2 - 1), 0.0) : vec2(0.0, float(i * 2 - 5));
    c += textureLod(uSource, vUv + d * uTexel, 0.0).rgb * 2.0;
    vec2 e = vec2((i & 1) == 0 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0);
    c += textureLod(uSource, vUv + e * uTexel, 0.0).rgb;
  }
  outColor = vec4(mix(textureLod(uBase, vUv, 0.0).rgb, c / 16.0, 0.62), 1.0);
}
`;

// Scene plus air, exposed and squeezed into 0..1. Scaling all three channels by
// the brightest one keeps colors saturated where a film curve would wash out.
const composeFragment = /* glsl */ `
${NOISE_GLSL}
${RECONSTRUCT_GLSL}
uniform sampler2D uScene;
uniform sampler2D uAir;
uniform sampler2D uBloom;
uniform float uExposure;
uniform float uBloomAmount;
uniform float uTime;
uniform vec3 uEye;
uniform vec4 uUnder;
uniform vec4 uMist;
uniform vec3 uGrade;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 seen = vUv;
  if (uUnder.w > 0.0) {
    seen += vec2(sin(vUv.y * 23.0 + uTime * 2.1), cos(vUv.x * 19.0 + uTime * 1.7)) * 0.0028;
  }
  vec4 air = textureLod(uAir, seen, 0.0);
  vec4 drawn = textureLod(uScene, seen, 0.0);
  vec3 color = drawn.rgb * air.a + air.rgb;
  if (uUnder.w > 0.0) {
    float depth = textureLod(uDepth, vUv, 0.0).r;
    float d = min(distance(worldAt(vUv, min(depth, 0.99999)), uEye), 400.0);
    vec3 passes = exp(-d * uUnder.w * vec3(1.9, 1.0, 0.8));
    color = mix(uUnder.rgb, color * vec3(0.55, 0.88, 0.95), passes);
    drawn.a *= passes.g;
  }
  vec3 bloom = textureLod(uBloom, vUv, 0.0).rgb * uBloomAmount;
  if (uMist.w > 0.0) {
    float depth = textureLod(uDepth, vUv, 0.0).r;
    vec3 way = worldAt(vUv, min(depth, 0.99999)) - uEye;
    float d = length(way);
    // It never hides everything, so that a pilot can tell up from down.
    float seenThrough = exp(-min(d, 45.0) * uMist.w);
    // Billows in flat tones, close enough to drift past a moving ship.
    vec3 at = uEye + way / d * 26.0;
    float billow = valueNoise(at * 0.045 + uTime * 0.05) * 0.65 + valueNoise(at * 0.13) * 0.35;
    float tone = smoothstep(0.42, 0.5, billow) + smoothstep(0.58, 0.66, billow);
    color = mix(uMist.rgb * (0.84 + 0.17 * tone), color, seenThrough);
    drawn.a *= seenThrough;
    bloom *= seenThrough;
  }
  color += bloom;
  color = max(color * uExposure, 0.0);
  float peak = max(max(color.r, color.g), max(color.b, 1e-4));
  float shown = peak * (1.0 + peak * 0.12) / (0.55 + peak);
  color *= min(shown, 1.0) / peak;
  // Light too bright for the screen burns towards white.
  color = mix(color, vec3(1.0), smoothstep(2.5, 14.0, peak) * 0.85);
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(luma), color, uGrade.x);
  color = pow(max(color, 0.0), vec3(uGrade.y));
  outColor = vec4(sqrt(color), drawn.a);
}
`;

// Turns the picture into a painted cel. Every pixel takes the average of the
// calmest of four neighboring patches, which melts texture into brush strokes
// but keeps edges sharp, and large steps in depth get an ink line.
const paintFragment = /* glsl */ `
uniform sampler2D uSource;
uniform sampler2D uDepth;
uniform vec2 uTexel;
uniform vec2 uRange;
uniform vec3 uInk;
in vec2 vUv;
out vec4 outColor;

float distanceAt(vec2 uv) {
  float z = textureLod(uDepth, uv, 0.0).r;
  return uRange.x * uRange.y / (uRange.y - z * (uRange.y - uRange.x));
}

void main() {
  float scale = uTexel.x > 0.0 ? 1.0 / (uTexel.y * 1080.0) : 1.0;
  float center = distanceAt(vUv);
  // Close surfaces stay crisp, the background is laid down with a wide brush.
  float brush = mix(0.55, 1.45, smoothstep(20.0, 170.0, center)) * max(scale, 0.7);

  vec3 best = vec3(0.0);
  float bestSpread = 1e9;
  for (int k = 0; k < 4; k++) {
    vec2 way = vec2((k & 1) == 0 ? -1.0 : 1.0, k < 2 ? -1.0 : 1.0);
    vec3 sum = vec3(0.0);
    vec3 squares = vec3(0.0);
    for (int y = 0; y < 3; y++) {
      for (int x = 0; x < 3; x++) {
        vec3 c = textureLod(uSource, vUv + way * vec2(x, y) * uTexel * brush, 0.0).rgb;
        sum += c;
        squares += c * c;
      }
    }
    sum /= 9.0;
    vec3 spread = abs(squares / 9.0 - sum * sum);
    float total = spread.r + spread.g + spread.b;
    if (total < bestSpread) {
      bestSpread = total;
      best = sum;
    }
  }

  // The nearer side of an edge is measured against what lies behind it, so
  // lines sit on silhouettes and not on slopes.
  vec2 pen = uTexel * max(scale, 0.75) * mix(1.35, 0.8, smoothstep(30.0, 240.0, center));
  float left = distanceAt(vUv - vec2(pen.x, 0.0));
  float right = distanceAt(vUv + vec2(pen.x, 0.0));
  float below = distanceAt(vUv - vec2(0.0, pen.y));
  float above = distanceAt(vUv + vec2(0.0, pen.y));
  // Surfaces seen at a flat angle fall away on both sides; only the part of
  // the step that is one-sided counts as an edge.
  float across = left + right - 2.0 * center
    - 3.0 * min(abs(left - center), abs(right - center));
  float upright = below + above - 2.0 * center
    - 3.0 * min(abs(below - center), abs(above - center));
  float bump = max(across, upright);
  float limit = 2.2 + center * 0.035;
  float line = smoothstep(limit, limit * 1.7, bump);
  line *= 1.0 - smoothstep(160.0, 520.0, center) * 0.75;
  // Alpha holds how much of the solid scene shows past the particles.
  line *= textureLod(uSource, vUv, 0.0).a;
  best = mix(best, best * uInk, line * 0.9);
  outColor = vec4(best * best, 1.0);
}
`;

const finalFragment = /* glsl */ `
uniform sampler2D uPicture;
uniform float uAspect;
uniform float uRush;
uniform float uHurt;
uniform float uTime;
uniform float uImpactFrame;
in vec2 vUv;
out vec4 outColor;

float hash(float n) {
  return fract(sin(n * 91.345) * 47453.545);
}

// Wedges that shoot in from the border, redrawn twelve times a second like
// hand-drawn animation.
float speedLines(vec2 p, float amount) {
  float angle = atan(p.y, p.x) / 6.2831853 + 0.5;
  float drawing = floor(uTime * 12.0);
  float lines = 0.0;
  for (int i = 0; i < 2; i++) {
    float count = i == 0 ? 90.0 : 150.0;
    float slot = floor(angle * count);
    float roll = hash(slot + drawing * 13.7 + float(i) * 57.0);
    float across = abs(fract(angle * count) - 0.5) * 2.0;
    float start = mix(0.98, 0.5, amount) + 0.45 * hash(roll * 71.0);
    float width = smoothstep(start, start + 0.7, length(p)) * 0.8;
    lines = max(lines, step(1.0 - amount * 0.3, roll)
      * smoothstep(width, width * 0.5, across));
  }
  return lines;
}

void main() {
  vec2 fromCenter = vUv - 0.5;
  vec2 p = fromCenter * vec2(uAspect, 1.0) * 1.3;
  float edge = dot(fromCenter, fromCenter);
  vec3 color = textureLod(uPicture, vUv, 0.0).rgb;
  if (uRush > 0.01) {
    float pull = uRush * smoothstep(0.05, 0.42, edge) * 0.032;
    for (int i = 1; i < 5; i++) {
      color += textureLod(uPicture, vUv - fromCenter * pull * float(i), 0.0).rgb;
    }
    color /= 5.0;
    float lines = speedLines(p, smoothstep(0.35, 1.0, uRush));
    color = mix(color, vec3(1.0), lines * 0.5 * smoothstep(0.35, 0.7, uRush));
  }
  color *= 1.0 - edge * 0.28;
  color = mix(color, vec3(0.8, 0.03, 0.05), uHurt * smoothstep(0.08, 0.5, edge));
  if (uImpactFrame > 0.0) {
    float luma = dot(color, vec3(0.3, 0.6, 0.1));
    float ink = step(luma, 0.16) + speedLines(p * 1.7, 1.0);
    color = mix(vec3(0.02, 0.02, 0.05), vec3(1.0, 0.97, 0.9), min(ink, 1.0));
  }
  color = mix(color * 12.92, 1.055 * pow(max(color, 0.0), vec3(1.0 / 2.4)) - 0.055,
    step(0.0031308, color));
  outColor = vec4(color, 1.0);
}
`;

const copyFragment = /* glsl */ `
uniform sampler2D uSource;
in vec2 vUv;
out vec4 outColor;
void main() {
  outColor = vec4(min(texture(uSource, vUv).rgb, 40.0), 1.0);
}
`;

const triangle = new THREE.BufferGeometry();
triangle.setAttribute(
  'position',
  new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)
);

function createPass(uniforms, fragmentShader) {
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: uniforms,
    vertexShader: screenVertex,
    fragmentShader: fragmentShader,
    depthTest: false,
    depthWrite: false,
  });
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(triangle, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return { scene: scene, uniforms: uniforms };
}

function createSceneTarget() {
  const target = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    samples: 4,
  });
  target.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
  return target;
}

function createColorTarget() {
  return new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
  });
}

export function createPipeline(renderer, level, shared, frame) {
  const atmosphere = level.atmosphere;
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const target = createSceneTarget();
  frame.target = target;
  const airRaw = createColorTarget();
  const air = createColorTarget();
  const downs = [];
  const ups = [];
  for (let i = 0; i < BLOOM_LEVELS; i++) {
    downs.push(createColorTarget());
    if (i < BLOOM_LEVELS - 1) ups.push(createColorTarget());
  }
  const inverseViewProjection = { value: new THREE.Matrix4() };
  const viewProjection = new THREE.Matrix4();
  const depth = { value: null };
  const eye = { value: new THREE.Vector3() };
  const fog = atmosphere.fog;
  const { amount = 0, top = 1000, clearing } = fog.mist || {};

  const airPass = createPass(
    Object.assign({}, shared, {
      uDepth: depth,
      uInverseViewProjection: inverseViewProjection,
      uEye: eye,
      uIndoors: { value: fog.isIndoors === true },
      uFog: {
        value: new THREE.Vector4(fog.base, fog.low, fog.y, fog.falloff),
      },
      uFogTint: { value: new THREE.Vector3().fromArray(fog.tint) },
      uFogGain: { value: new THREE.Vector2(fog.ambient, fog.sun) },
      uBanks: { value: fog.banks || 0 },
      uMist: { value: new THREE.Vector2(amount, top) },
      // Middle, and from where to where the mist sets in around it.
      uClearing: {
        value: clearing
          ? new THREE.Vector4(
              clearing.x,
              clearing.z,
              clearing.from,
              clearing.to
            )
          : new THREE.Vector4(0, 0, -2, -1),
      },
    }),
    airFragment
  );
  const blurPass = createPass(
    {
      uSource: { value: airRaw.texture },
      uDepth: depth,
      uTexel: { value: new THREE.Vector2() },
      uRange: { value: new THREE.Vector2() },
    },
    airBlurFragment
  );
  const downPass = createPass(
    {
      uSource: { value: null },
      uAir: { value: air.texture },
      uTexel: { value: new THREE.Vector2() },
      uFirst: { value: 1 },
    },
    bloomDownFragment
  );
  const upPass = createPass(
    {
      uSource: { value: null },
      uBase: { value: null },
      uTexel: { value: new THREE.Vector2() },
    },
    bloomUpFragment
  );
  const grade = atmosphere.grade || [1.08, 1];
  const composed = createColorTarget();
  const painted = createColorTarget();
  const composePass = createPass(
    {
      uDepth: depth,
      uInverseViewProjection: inverseViewProjection,
      uScene: { value: target.texture },
      uAir: { value: air.texture },
      uBloom: { value: ups[0].texture },
      uExposure: { value: 1 },
      uBloomAmount: { value: atmosphere.bloom },
      uTime: shared.uTime,
      uEye: eye,
      uUnder: { value: null },
      uMist: { value: null },
      uGrade: { value: new THREE.Vector3(grade[0], grade[1], 1) },
    },
    composeFragment
  );
  const paintPass = createPass(
    {
      uSource: { value: composed.texture },
      uDepth: depth,
      uTexel: { value: new THREE.Vector2() },
      uRange: { value: new THREE.Vector2() },
      uInk: {
        value: new THREE.Vector3().fromArray(
          atmosphere.ink || [0.34, 0.3, 0.42]
        ),
      },
    },
    paintFragment
  );
  const finalPass = createPass(
    {
      uPicture: { value: painted.texture },
      uAspect: { value: 1 },
      uRush: { value: 0 },
      uHurt: { value: 0 },
      uTime: shared.uTime,
      uImpactFrame: { value: 0 },
    },
    finalFragment
  );

  const copyPass = createPass(
    { uSource: { value: target.texture } },
    copyFragment
  );

  const drawSize = new THREE.Vector2();
  let width = 0;
  let height = 0;

  function resize() {
    if (drawSize.x === width && drawSize.y === height) return;
    width = Math.max(4, drawSize.x);
    height = Math.max(4, drawSize.y);
    target.setSize(width, height);
    // A multisampled target does not resize an attached depth texture.
    target.depthTexture.dispose();
    target.depthTexture = new THREE.DepthTexture(
      width,
      height,
      THREE.UnsignedIntType
    );
    composed.setSize(width, height);
    painted.setSize(width, height);
    const halfW = Math.ceil(width / 2);
    const halfH = Math.ceil(height / 2);
    airRaw.setSize(halfW, halfH);
    air.setSize(halfW, halfH);
    let w = halfW;
    let h = halfH;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      downs[i].setSize(w, h);
      if (i < BLOOM_LEVELS - 1) ups[i].setSize(w, h);
      w = Math.max(2, w >> 1);
      h = Math.max(2, h >> 1);
    }
  }

  function draw(pass, output) {
    renderer.setRenderTarget(output);
    renderer.render(pass.scene, flat);
  }

  // Draws the bare scene, before air, bloom and paint, into `target`.
  function renderScene(scene, camera) {
    resize();
    camera.updateMatrixWorld();
    viewProjection.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse
    );
    inverseViewProjection.value.copy(viewProjection).invert();
    frame.uniforms.uSceneColor.value = target.texture;
    frame.uniforms.uSceneDepth.value = target.depthTexture;
    frame.uniforms.uViewProjection.value.copy(viewProjection);
    frame.uniforms.uInverse.value.copy(inverseViewProjection.value);
    frame.layer = 0;

    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
  }

  // The scene all around a point, as a cube texture.
  function capture(scene, position, pixels) {
    const cube = new THREE.WebGLCubeRenderTarget(pixels, {
      type: THREE.HalfFloatType,
    });
    const rig = new THREE.CubeCamera(0.5, 1500, cube);
    rig.layers.enable(terrainLayer(0));
    rig.coordinateSystem = renderer.coordinateSystem;
    rig.updateCoordinateSystem();
    rig.position.copy(position);
    rig.updateMatrixWorld(true);
    drawSize.set(pixels, pixels);
    for (let i = 0; i < 6; i++) {
      renderScene(scene, rig.children[i]);
      renderer.setRenderTarget(cube, i);
      renderer.render(copyPass.scene, flat);
    }
    renderer.setRenderTarget(null);
    return cube.texture;
  }

  // Prepares the shaders of everything in the scene, also of what is hidden
  // until its first use, which would otherwise freeze the game for a moment.
  async function compile(scene, camera) {
    renderer.setRenderTarget(target);
    const ready = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    await ready;
    drawEverything(scene, camera);
  }

  // The first use of a shader takes time as well, even of one that is ready.
  function drawEverything(scene, camera) {
    const changed = [];
    scene.traverse(function (object) {
      if (object.visible && !object.frustumCulled) return;
      changed.push([object, object.visible, object.frustumCulled]);
      object.visible = true;
      object.frustumCulled = false;
    });
    renderer.getDrawingBufferSize(drawSize);
    renderScene(scene, camera);
    renderer.setRenderTarget(null);
    for (const [object, isVisible, isCulled] of changed) {
      object.visible = isVisible;
      object.frustumCulled = isCulled;
    }
  }

  // Hands the exposure, water, mist and effects of a view to the shaders.
  function show(picture) {
    composePass.uniforms.uExposure.value = picture.exposure;
    composePass.uniforms.uUnder.value = picture.under;
    composePass.uniforms.uMist.value = picture.mist;
    finalPass.uniforms.uRush.value = picture.rush;
    finalPass.uniforms.uHurt.value = picture.hurt;
    finalPass.uniforms.uImpactFrame.value = picture.impactFrame;
  }

  // Draws one of several pictures that share the screen side by side.
  function render(scene, { camera, picture, index }, count) {
    renderer.getDrawingBufferSize(drawSize);
    drawSize.x = Math.floor(drawSize.x / count);
    show(picture);
    renderScene(scene, camera);
    eye.value.setFromMatrixPosition(camera.matrixWorld);
    depth.value = target.depthTexture;

    draw(airPass, airRaw);
    blurPass.uniforms.uTexel.value.set(1 / airRaw.width, 1 / airRaw.height);
    blurPass.uniforms.uRange.value.set(camera.near, camera.far);
    draw(blurPass, air);

    let source = target.texture;
    let sourceWidth = width;
    let sourceHeight = height;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      downPass.uniforms.uSource.value = source;
      downPass.uniforms.uTexel.value.set(1 / sourceWidth, 1 / sourceHeight);
      downPass.uniforms.uFirst.value = i === 0 ? 1 : 0;
      draw(downPass, downs[i]);
      source = downs[i].texture;
      sourceWidth = downs[i].width;
      sourceHeight = downs[i].height;
    }
    for (let i = BLOOM_LEVELS - 2; i >= 0; i--) {
      const smaller = i === BLOOM_LEVELS - 2 ? downs[i + 1] : ups[i + 1];
      upPass.uniforms.uSource.value = smaller.texture;
      upPass.uniforms.uBase.value = downs[i].texture;
      upPass.uniforms.uTexel.value.set(1 / smaller.width, 1 / smaller.height);
      draw(upPass, ups[i]);
    }

    draw(composePass, composed);
    paintPass.uniforms.uTexel.value.set(1 / width, 1 / height);
    paintPass.uniforms.uRange.value.set(camera.near, camera.far);
    draw(paintPass, painted);
    finalPass.uniforms.uAspect.value = width / height;
    // Both take CSS pixels. The scissor keeps the other pictures.
    const ratio = renderer.getPixelRatio();
    const left = (index * width) / ratio;
    renderer.setViewport(left, 0, width / ratio, height / ratio);
    renderer.setScissor(left, 0, width / ratio, height / ratio);
    renderer.setScissorTest(true);
    draw(finalPass, null);
  }

  return {
    render: render,
    capture: capture,
    compile: compile,
  };
}
