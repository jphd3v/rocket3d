import * as THREE from 'three';
import { clamp01, lerp, smoothstep } from '../math.js';
import { LIGHTING_GLSL } from '../render/shared-uniforms.js';

const SAMPLES = 32;
const STREAK_SEGMENTS = 18;
// About a fifth of the engine: a ship that lets itself drift is carried along,
// one that fights still flies where it wants.
const STRENGTH = 0.0065;
// The pull to the middle that takes ships around bends, at the rim.
const GATHER = 0.002;
const STREAK_SPEED = 80;
// How much stronger winds blow in a passing storm.
const SQUALL_GAIN = 1.2;

// Streaks are ribbons that ride along the path and slowly wind around it.
const streakVertex = /* glsl */ `
${LIGHTING_GLSL}
#define SAMPLES ${SAMPLES}
uniform vec4 uPath[SAMPLES];
uniform vec3 uReference;
uniform float uLength;
uniform float uSpeed;
in vec4 seed;
out float vAlong;
out float vFade;

vec4 pathAt(float s) {
  float f = clamp(s / uLength, 0.0, 1.0) * float(SAMPLES - 1);
  int i = min(int(f), SAMPLES - 2);
  return mix(uPath[i], uPath[i + 1], f - float(i));
}

vec3 streakAt(float s, out vec3 direction) {
  vec4 center = pathAt(s);
  direction = normalize(pathAt(s + 4.0).xyz - pathAt(s - 4.0).xyz);
  vec3 side = normalize(cross(direction, uReference));
  vec3 up = cross(side, direction);
  float angle = seed.y * 6.2831853 + s * 0.012 + sin(s * 0.05 + seed.x * 20.0) * 0.25;
  return center.xyz + (side * cos(angle) + up * sin(angle)) * center.w * sqrt(seed.x) * 0.92;
}

void main() {
  float reach = mix(16.0, 44.0, seed.w);
  float lap = (uTime * uSpeed * mix(0.75, 1.3, seed.w) / uLength) + seed.z;
  float head = fract(lap) * (uLength + reach);
  float s = head - position.y * reach;
  vec3 direction;
  vec3 center = streakAt(s, direction);
  vec3 eye = cameraPosition - center;
  float range = length(eye);
  vec3 flat_ = normalize(cross(direction, eye));
  float taper = sin(position.y * 3.14159265);
  float width = mix(0.1, 0.34, seed.w) * taper * (1.0 + range * 0.004) * (1.0 + 0.7 * uSquall);
  width = min(width, range * 0.007);
  center += flat_ * position.x * width;
  vAlong = position.y;
  vFade = smoothstep(4.0, 16.0, range) * smoothstep(420.0, 160.0, range)
    * step(0.0, s) * step(s, uLength)
    * smoothstep(0.0, 30.0, s) * smoothstep(0.0, 30.0, uLength - s);
  gl_Position = projectionMatrix * viewMatrix * vec4(center, 1.0);
}
`;

const streakFragment = /* glsl */ `
uniform vec3 uTint;
in float vAlong;
in float vFade;
out vec4 outColor;
void main() {
  float alpha = vFade * smoothstep(1.0, 0.25, vAlong) * 0.75;
  if (alpha < 0.01) discard;
  outColor = vec4(uTint, alpha);
}
`;

function createStreakGeometry(count) {
  const geometry = new THREE.InstancedBufferGeometry();
  const strip = new THREE.PlaneGeometry(2, 1, 1, STREAK_SEGMENTS);
  strip.translate(0, 0.5, 0);
  geometry.setAttribute('position', strip.getAttribute('position'));
  geometry.setIndex(strip.getIndex());
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = count;
  return geometry;
}

// The axis that the path runs along the least, to hang the streaks on.
function pickReference(points) {
  const travel = new THREE.Vector3();
  for (let i = 1; i < points.length; i++) {
    travel.x += Math.abs(points[i].x - points[i - 1].x);
    travel.y += Math.abs(points[i].y - points[i - 1].y);
    travel.z += Math.abs(points[i].z - points[i - 1].z);
  }
  if (travel.y <= travel.x && travel.y <= travel.z) {
    return new THREE.Vector3(0, 1, 0);
  }
  return travel.x <= travel.z
    ? new THREE.Vector3(1, 0, 0)
    : new THREE.Vector3(0, 0, 1);
}

// Lays the path of a wind through the caves: evenly spaced points with their
// radius, along the middle of the tunnel and with its corners rounded off.
function layPath(path, locate) {
  const plan = new THREE.CurvePath();
  const from = new THREE.Vector3();
  for (let i = 0; i < path.length - 1; i++) {
    plan.add(
      new THREE.LineCurve3(
        from.clone().fromArray(path[i]),
        from.clone().fromArray(path[i + 1])
      )
    );
  }
  const lengths = plan.getCurveLengths();
  const total = lengths[lengths.length - 1];
  const samples = [];
  for (let i = 0; i < SAMPLES; i++) {
    const at = (i / (SAMPLES - 1)) * total;
    const point = plan.getPoint(at / total);
    let k = 0;
    while (k < lengths.length - 1 && lengths[k] < at) k++;
    const start = k === 0 ? 0 : lengths[k - 1];
    const along = clamp01((at - start) / (lengths[k] - start));
    const radius = lerp(path[k][3], path[k + 1][3], along);
    const [x, z] = locate(point.x, point.z);
    samples.push(new THREE.Vector4(x, point.y, z, radius));
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < SAMPLES - 1; i++) {
      samples[i].lerp(samples[i - 1], 0.25).lerp(samples[i + 1], 0.33);
    }
  }
  return samples;
}

// Air that streams along a path of [x, y, z, radius] points and carries ships
// with it. The path is written in the plan of the caves, like a tunnel.
//
// wind: { path, tint, strength (1 is a breeze that a ship hardly notices),
//         streaks (share of the usual number of them) }
export function createWind(stage, wind, locate) {
  const { strength = 1, streaks = 1 } = wind;
  const samples = layPath(wind.path, locate);
  const points = samples.map(function (sample) {
    return new THREE.Vector3(sample.x, sample.y, sample.z);
  });
  let length = 0;
  for (let i = 1; i < SAMPLES; i++) {
    length += points[i].distanceTo(points[i - 1]);
  }

  const mesh = new THREE.Mesh(
    createStreakGeometry(
      Math.round((clamp01(length / 500) * 130 + 30) * streaks)
    ),
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: Object.assign({}, stage.uniforms, {
        uPath: { value: samples },
        uReference: { value: pickReference(points) },
        uLength: { value: length },
        uSpeed: { value: STREAK_SPEED * strength },
        uTint: { value: new THREE.Vector3().fromArray(wind.tint || [1, 1, 1]) },
      }),
      vertexShader: streakVertex,
      fragmentShader: streakFragment,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  stage.scene.add(mesh);

  const segment = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const push = new THREE.Vector3();

  // Pushes a ship along. Returns how much of the wind is around it, 0 to 1.
  function act(ship) {
    const { position } = ship.rocket;
    let force = 0;
    for (let i = 0; i < SAMPLES - 1; i++) {
      const a = points[i];
      segment.subVectors(points[i + 1], a);
      offset.subVectors(position, a);
      const along = clamp01(offset.dot(segment) / segment.lengthSq());
      const distance = offset.addScaledVector(segment, -along).length();
      const radius = lerp(samples[i].w, samples[i + 1].w, along);
      const here = smoothstep(radius, radius * 0.55, distance);
      if (here <= force) continue;
      force = here;
      push
        .copy(segment)
        .normalize()
        .multiplyScalar(STRENGTH * strength)
        .addScaledVector(offset, (-GATHER * strength) / radius);
    }
    if (force > 0) {
      const { value: squall } = stage.uniforms.uSquall;
      push.multiplyScalar(force * (1 + SQUALL_GAIN * squall));
      ship.physics.applyImpulse(push);
    }
    return force;
  }

  return { act: act };
}
