import * as THREE from 'three';
import { LAYER } from './frame.js';
import { LIGHTING_GLSL } from './shared-uniforms.js';

const MAX_PARTICLES = 6000;

// How a particle is drawn: MIST a lit cartoon puff, DROP a crisp lit chip,
// GLOW a ball of fire with a hot core, SPARK a crisp chip of light, RING an
// expanding hoop of air, FLAME a tongue of fire that points along its flight
// and tears apart, STAR the spiky flash of a hit, LEAF a leaf that tumbles.
export const LOOK = {
  MIST: 0,
  DROP: 1,
  GLOW: 2,
  SPARK: 3,
  RING: 4,
  FLAME: 5,
  STAR: 6,
  LEAF: 7,
};

const vertex = /* glsl */ `
${LIGHTING_GLSL}
in vec4 aStart;
in vec4 aMotion;
in vec4 aColor;
in vec4 aShape;
in float aLook;
out vec2 vCorner;
out vec4 vTint;
flat out float vLook;
flat out float vAge;
flat out float vSeed;
flat out float vSoft;
void main() {
  float age = uTime - aStart.w;
  float t = age / aMotion.w;
  if (t < 0.0 || t >= 1.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  // aShape = size, growth, gravity, drag
  float travel = aShape.w > 0.0 ? (1.0 - exp(-aShape.w * age)) / aShape.w : age;
  vec3 center = aStart.xyz + aMotion.xyz * travel;
  center.y -= 0.5 * aShape.z * age * age;
  bool puff = aLook < 0.5 || (aLook > 1.5 && aLook < 2.5);
  bool flame = aLook > 4.5 && aLook < 5.5;
  bool star = aLook > 5.5 && aLook < 6.5;
  bool leaf = aLook > 6.5;
  // Puffs swell and then come apart, see cloudAt. Their ragged outline lies well
  // inside of the square.
  float vanish = puff ? 1.4 * smoothstep(0.0, 0.08, t) * (1.0 - 0.5 * pow(t, 5.0))
    : leaf ? 1.0 - pow(t, 4.0) : star ? 1.0 - 0.6 * t : aLook > 3.5 ? 1.0 : 1.0 - t * t;
  float size = aShape.x * (1.0 + aShape.y * sqrt(t)) * vanish;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vCorner = position.xy;
  vSeed = fract(sin(dot(aStart.xyz + aStart.w, vec3(12.9898, 78.233, 37.719)))
    * 43758.5453);
  if (flame) {
    vec2 flight = vec2(dot(aMotion.xyz, right), dot(aMotion.xyz, up));
    float aside = length(flight) / max(length(aMotion.xyz), 0.001);
    vec2 along = aside > 0.02 ? normalize(flight) : vec2(0.0, 1.0);
    vec3 forward = right * along.x + up * along.y;
    right = right * along.y - up * along.x;
    up = forward * (1.0 + 0.7 * aside);
  } else if (star) {
    float turn = vSeed * 6.283;
    vec3 spun = right * cos(turn) + up * sin(turn);
    up = up * cos(turn) - right * sin(turn);
    right = spun;
  } else if (leaf) {
    float turn = vSeed * 6.283 + age * (vSeed - 0.5) * 9.0;
    vec3 along = right * cos(turn) + up * sin(turn);
    right = (right * sin(turn) - up * cos(turn)) * (0.25 + 0.5 * abs(sin(age * 7.0 + vSeed * 40.0)));
    up = along;
  }
  // A puff right in front of the lens would fill the screen. A large one fades
  // later, but always before the camera flies through it.
  float ahead = -(viewMatrix * vec4(center, 1.0)).z;
  float range = length(vec2(distance(center, cameraPosition), 1.414 * size));
  center += (right * position.x + up * position.y) * size;
  float fade = puff ? smoothstep(6.0, 18.0, range) : smoothstep(1.5, 7.0, range);
  if (aLook > 3.5) fade = flame || star ? smoothstep(2.0, 9.0, range) : 1.0 - t * t;
  if (leaf) fade = smoothstep(4.0, 11.0, range);
  fade *= smoothstep(0.2, 4.0, ahead);
  vec3 color = aColor.rgb;
  if (aLook < 1.5 || leaf) {
    vec4 baked = sampleLight(center);
    color *= baked.rgb + uSunColor * baked.a * 0.3
      + dynamicLight(center, vec3(0.0, 1.0, 0.0));
  }
  vTint = vec4(color, aColor.a * fade);
  vLook = aLook;
  vAge = t;
  // Puffs and rings fade where they meet rock, over this distance.
  vSoft = puff || (aLook > 3.5 && aLook < 4.5) ? clamp(size * 0.5, 0.2, 2.5) : 0.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(center, 1.0);
}
`;

const fragment = /* glsl */ `
in vec2 vCorner;
in vec4 vTint;
flat in float vLook;
flat in float vAge;
flat in float vSeed;
flat in float vSoft;
uniform sampler2D uSceneDepth;
uniform mat4 projectionMatrix;
out vec4 outColor;

// How far the scene lies behind this pixel.
float roomBehind() {
  float depth = texelFetch(uSceneDepth, ivec2(gl_FragCoord.xy), 0).r * 2.0 - 1.0;
  return projectionMatrix[3][2] / (depth + projectionMatrix[2][2]) - 1.0 / gl_FragCoord.w;
}

float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1137));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x * 7.0);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
    mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// The white heat inside a color, and the deeper tone at its rim.
vec3 heat(vec3 c) {
  return vec3(max(c.r, max(c.g, c.b))) * mix(vec3(1.0), c / max(c.r, max(c.g, c.b)), 0.35);
}
vec3 rim(vec3 c) {
  return c * c / max(c.r, max(c.g, c.b)) * 0.7;
}

// How deep inside a torn cloud a place is, below 0 outside of it. Holes open in
// it while it grows old. The second value is the light on its billows.
vec2 cloudAt(vec2 corner, float r) {
  float turn = vSeed * 6.283;
  vec2 p = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * corner;
  p.x *= 0.85 + 0.4 * fract(vSeed * 7.3);
  vec2 drift = vec2(vSeed * 61.0, vSeed * 17.0 + vAge * 0.7);
  float large = noise(p * 1.9 + drift);
  float small = noise(p * 4.6 + drift * 1.7);
  float billow = large * 0.62 + small * 0.38;
  float torn = smoothstep(0.42, 1.0, vAge);
  float body = 1.0 - length(p) - (1.0 - billow) * 0.62
    - torn * (0.35 + 1.1 * noise(p * 3.1 + drift + 40.0));
  return vec2(r > 0.99 ? -1.0 : body, dot(corner, vec2(-0.45, 0.75)) + (small - 0.5) * 1.3 + (large - 0.5) * 0.9);
}

void main() {
  float alpha = vTint.a;
  vec3 color = vTint.rgb;
  float r = length(vCorner);
  float soften = fwidth(r) * 1.5;
  if (vLook < 0.5) {
    vec2 cloud = cloudAt(vCorner, r);
    if (cloud.x < 0.0) discard;
    float soft = fwidth(cloud.x) * 1.3;
    // A thin wash around the body, and three flat tones from belly to crown.
    alpha *= smoothstep(0.0, soft, cloud.x) * mix(0.5, 1.0, smoothstep(0.1, 0.1 + soft, cloud.x));
    float step = fwidth(cloud.y);
    color *= 0.68 + 0.24 * smoothstep(-0.2, -0.2 + step, cloud.y)
      + 0.24 * smoothstep(0.32, 0.32 + step, cloud.y);
  } else if (vLook > 1.5 && vLook < 2.5) {
    vec2 cloud = cloudAt(vCorner, r);
    if (cloud.x < 0.0) discard;
    float soft = fwidth(cloud.x) * 1.3;
    alpha *= smoothstep(0.0, soft, cloud.x);
    float hot = cloud.x - 0.1 - vAge * 0.75;
    vec3 white = vec3(max(color.r, max(color.g, color.b))) * vec3(1.0, 0.9, 0.55);
    color *= 1.0 - vAge * 0.6;
    color = mix(rim(color), color, smoothstep(0.0, soft, cloud.x - 0.1));
    color = mix(color, white, smoothstep(0.12, 0.12 + soft, hot));
  } else if (vLook > 6.5) {
    float edge = 1.0 - vCorner.y * vCorner.y - abs(vCorner.x);
    float soft = fwidth(edge);
    alpha *= smoothstep(0.0, soft, edge);
    // The vein in the middle.
    color *= mix(0.7, 1.0, smoothstep(0.08, 0.08 + soft, abs(vCorner.x)));
  } else if (vLook > 5.5) {
    // Long and short spikes take turns.
    float turn = atan(vCorner.y, vCorner.x) / 6.283 * 8.0;
    float spike = abs(fract(turn) - 0.5) * 2.0;
    float reach = mix(0.95, 0.55, mod(floor(turn), 2.0)) - hash(vec2(floor(turn), vSeed * 91.0)) * 0.25;
    float edge = mix(0.2, reach, pow(spike, 3.0));
    float soft = fwidth(r) * 1.2;
    if (r > edge + soft) discard;
    alpha *= smoothstep(edge + soft, edge, r);
    color = r < edge * 0.62 ? heat(color) : color;
  } else if (vLook > 4.5) {
    vec2 p = vec2(vCorner.x * (1.15 + vCorner.y * 0.35), vCorner.y);
    float tear = noise(p * 2.1 + vec2(vSeed * 61.0, vSeed * 17.0 + vAge * 2.2));
    tear += 0.5 * noise(p * 4.6 + vec2(vSeed * 23.0, vAge * 3.6));
    float body = 0.92 - length(p) + (tear - 0.75) * (0.55 + vAge) - vAge * 0.42;
    float soft = fwidth(body) * 1.2;
    if (body < 0.0) discard;
    alpha *= smoothstep(0.0, soft, body);
    float hot = body - vAge * 0.5;
    color = hot > 0.42 ? heat(color) : hot > 0.12 ? color : rim(color);
  } else if (vLook > 3.5) {
    // A stroke of uneven width that breaks up on its way.
    vec2 way = vCorner / max(r, 0.001);
    float width = noise(way * 2.3 + vSeed * 61.0) * 0.6 + noise(way * 6.0 + vSeed * 23.0) * 0.4;
    float hoop = 0.985 - (0.02 + 0.1 * (1.0 - vAge)) * (width * 1.7 - 0.2 - 0.5 * vAge);
    alpha *= smoothstep(1.0, 1.0 - soften, r) * smoothstep(hoop - soften, hoop, r);
  }
  if (vSoft > 0.0) alpha *= clamp(roomBehind() / vSoft, 0.0, 1.0);
  if (alpha < 0.01) discard;
  // Premultiplied: sparks add light, everything else covers.
  outColor = vec4(color * alpha, vLook > 2.5 && vLook < 3.5 ? 0.0 : alpha);
}
`;

// Fire-and-forget particles. The vertex shader moves them, so the CPU only
// writes a particle once, when it is born.
export function createParticles(uniforms, frame) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
      3
    )
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.instanceCount = MAX_PARTICLES;

  function add(name, size) {
    const attribute = new THREE.InstancedBufferAttribute(
      new Float32Array(MAX_PARTICLES * size),
      size
    );
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
    return attribute;
  }
  const start = add('aStart', 4);
  const motion = add('aMotion', 4);
  const color = add('aColor', 4);
  const shape = add('aShape', 4);
  const look = add('aLook', 1);
  const attributes = [start, motion, color, shape, look];
  for (let i = 0; i < MAX_PARTICLES; i++) start.setW(i, -1000);
  motion.array.fill(1);

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: Object.assign({}, uniforms, frame.uniforms),
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    // Leaves in the alpha channel how much of the solid scene still shows,
    // so the ink pass can skip edges hidden behind smoke.
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.onBeforeRender = frame.before(LAYER.CRYSTAL);
  let next = 0;
  let first = -1;
  let written = 0;

  // style: { look, color: [r, g, b], alpha, size, growth, gravity, drag, life }
  function emit(x, y, z, vx, vy, vz, style, scale) {
    const i = next;
    next = (next + 1) % MAX_PARTICLES;
    if (first < 0) first = i;
    written++;
    const vary = 0.7 + Math.random() * 0.6;
    start.setXYZW(i, x, y, z, uniforms.uTime.value);
    motion.setXYZW(i, vx, vy, vz, style.life * vary);
    color.setXYZW(
      i,
      style.color[0],
      style.color[1],
      style.color[2],
      style.alpha
    );
    shape.setXYZW(
      i,
      style.size * vary * scale,
      style.growth,
      style.gravity,
      style.drag
    );
    look.setX(i, style.look);
  }

  // Throws particles outwards from a point in every direction.
  function burst(position, style, count, reach, speed, scale) {
    for (let i = 0; i < count; i++) {
      const up = Math.random() * 2 - 1;
      const flat = Math.sqrt(1 - up * up);
      const angle = Math.random() * Math.PI * 2;
      const dx = Math.cos(angle) * flat;
      const dz = Math.sin(angle) * flat;
      const pace = speed * (0.25 + 0.75 * Math.random());
      const offset = reach * Math.random();
      emit(
        position.x + dx * offset,
        position.y + up * offset,
        position.z + dz * offset,
        dx * pace,
        up * pace,
        dz * pace,
        style,
        scale
      );
    }
  }

  function upload() {
    if (written === 0) return;
    const wraps = first + written > MAX_PARTICLES;
    for (let i = 0; i < attributes.length; i++) {
      const attribute = attributes[i];
      attribute.clearUpdateRanges();
      if (!wraps) {
        attribute.addUpdateRange(
          first * attribute.itemSize,
          written * attribute.itemSize
        );
      }
      attribute.needsUpdate = true;
    }
    first = -1;
    written = 0;
  }

  return { mesh: mesh, emit: emit, burst: burst, upload: upload };
}
