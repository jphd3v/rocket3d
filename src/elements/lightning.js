import * as THREE from 'three';
import { clamp01, lerp } from '../math.js';
import { LOOK } from '../render/particles.js';
import { LIGHTING_GLSL } from '../render/shared-uniforms.js';
import { hash1 } from '../world/noise.js';

const BOLT_SEGMENTS = 26;
const BRANCHES = 5;
const BRANCH_SEGMENTS = 9;
const BOLT_SECONDS = 0.42;
const WARNING_SECONDS = 1.6;
const FLASH = 1.5;
// Lightning far away that only lights the clouds.
const FAR_FLASH = 0.3;

const SPARK = {
  look: LOOK.SPARK,
  color: [1.6, 2.4, 5],
  alpha: 1,
  size: 0.2,
  growth: 0,
  gravity: -3,
  drag: 2,
  life: 0.6,
};

const boltVertex = /* glsl */ `
${LIGHTING_GLSL}
uniform vec3 uFrom;
uniform vec3 uTo;
uniform float uSeed;
in vec2 aBranch;
out float vAcross;
out float vAlong;

vec3 crooked(float t) {
  float wide = distance(uFrom, uTo) * 0.13 * sin(3.14159 * t);
  float fine = t * 24.0;
  vec3 a = vec3(valueNoise(vec3(t * 5.0, uSeed, 1.0)), 0.5, valueNoise(vec3(t * 5.0, uSeed, 7.0)));
  vec3 b = vec3(valueNoise(vec3(fine, uSeed, 3.0)), 0.5, valueNoise(vec3(fine, uSeed, 5.0)));
  return mix(uFrom, uTo, t) + (a - 0.5) * wide * 2.2 + (b - 0.5) * 9.0 * min(1.0, (1.0 - t) * 12.0);
}

// aBranch: where a branch leaves the trunk (-1 for the trunk), and a random
// number of its own.
vec3 boltAt(float t) {
  if (aBranch.x < 0.0) return crooked(t);
  float turn = aBranch.y * 40.0 + uSeed;
  vec3 way = vec3(cos(turn), -0.75, sin(turn)) * (30.0 + 55.0 * aBranch.y);
  float fine = t * 9.0 + aBranch.y * 50.0;
  vec3 kink = vec3(valueNoise(vec3(fine, uSeed, 3.0)), 0.5, valueNoise(vec3(fine, uSeed, 5.0))) - 0.5;
  return crooked(aBranch.x) + way * t + kink * 14.0 * t;
}

void main() {
  vec3 p = boltAt(position.y);
  vec3 way = boltAt(position.y + 0.01) - boltAt(position.y - 0.01);
  vec3 side = normalize(cross(way, p - cameraPosition));
  float range = distance(p, cameraPosition);
  float width = aBranch.x < 0.0 ? 1.5 : 0.8 * (1.0 - position.y);
  vAcross = position.x;
  vAlong = position.y;
  p += side * position.x * width * (1.0 + range * 0.004);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const boltFragment = /* glsl */ `
uniform float uPower;
in float vAcross;
in float vAlong;
out vec4 outColor;
void main() {
  float core = 1.0 - abs(vAcross);
  if (core < 1.0 - uPower) discard;
  outColor = vec4(core > 0.45 ? vec3(11.0, 12.0, 14.0) : vec3(2.6, 3.6, 9.0), 1.0);
}
`;

function createBoltGeometry() {
  const positions = [];
  const branches = [];
  const index = [];
  function addStrip(segments, from, roll) {
    const first = positions.length / 3;
    for (let i = 0; i <= segments; i++) {
      for (let side = -1; side <= 1; side += 2) {
        positions.push(side, i / segments, 0);
        branches.push(from, roll);
      }
      if (i === segments) continue;
      const a = first + i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  addStrip(BOLT_SEGMENTS, -1, 0);
  for (let i = 0; i < BRANCHES; i++) {
    addStrip(BRANCH_SEGMENTS, 0.2 + (0.62 * i) / BRANCHES, hash1(i + 3));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute(
    'aBranch',
    new THREE.Float32BufferAttribute(branches, 2)
  );
  geometry.setIndex(index);
  return geometry;
}

// Lightning that strikes the rods of a level. A rod crackles for a moment before
// it is struck. Which one is next follows from the time alone, so that it is the
// same on every computer.
//
// options: rods [[x, y, z]], clouds (their height), period (seconds from strike
// to strike)
export function createLightning(stage, { rods, clouds, period }) {
  const { uniforms, scene, particles, lights } = stage;
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const seed = { value: 0 };
  const power = { value: 0 };
  const bolt = new THREE.Mesh(
    createBoltGeometry(),
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: Object.assign({}, uniforms, {
        uFrom: { value: from },
        uTo: { value: to },
        uSeed: seed,
        uPower: power,
      }),
      vertexShader: boltVertex,
      fragmentShader: boltFragment,
      side: THREE.DoubleSide,
    })
  );
  bolt.frustumCulled = false;
  scene.add(bolt);

  let struck = -1;

  // A flash dies away in jerks.
  function brightness(age) {
    if (age < 0 || age > 1.1) return 0;
    const jerk = age > 0.09 && age < 0.15 ? 0.25 : 1;
    return jerk * Math.pow(1 - age / 1.1, 2.4);
  }

  function crackle(amount) {
    if (Math.random() > 0.25 + amount * 0.75) return;
    const angle = Math.random() * Math.PI * 2;
    const r = 1 + Math.random() * 5 * (1 - amount * 0.6);
    particles.emit(
      to.x + Math.cos(angle) * r,
      to.y - 2 + Math.random() * 6,
      to.z + Math.sin(angle) * r,
      -Math.cos(angle) * 7,
      4 + 14 * amount,
      -Math.sin(angle) * 7,
      SPARK,
      1 + amount
    );
  }

  const lightning = {
    // Where it strikes, and how bright that and the flicker far away are.
    position: to,
    hit: 0,
    far: 0,
    farAngle: 0,
    // Once per frame. Calls onStrike(position) when it hits a rod. `share` 0..1
    // is how much of a storm there is; it strikes only in a strong one. `ticks`
    // see elements/index.js.
    update: function (onStrike, ticks, share) {
      const time = uniforms.uTime.value;
      const turn = Math.floor(time / period);
      const at = lerp(WARNING_SECONDS, period - 1.2, hash1(turn * 3 + 1));
      const age = share < 0.7 ? -period : time - turn * period - at;
      const [x, y, z] = rods[Math.floor(hash1(turn * 3 + 2) * rods.length)];
      to.set(x, y, z);
      const lean = hash1(turn * 3 + 3) * Math.PI * 2;
      from.set(x + Math.cos(lean) * 50, clouds + 30, z + Math.sin(lean) * 50);
      seed.value = (turn % 97) * 5.3;

      if (age < 0 && age > -WARNING_SECONDS) {
        for (let i = 0; i < ticks; i++) crackle(1 + age / WARNING_SECONDS);
      }
      // Not one from before the player came.
      if (age >= 0 && age < BOLT_SECONDS && struck !== turn) {
        struck = turn;
        lights.flash(to, 0xbfd4ff, 14, 150, 0.5);
        if (onStrike) onStrike(to);
      }
      const bright = brightness(age);
      power.value = clamp01(1 - age / BOLT_SECONDS) * (bright > 0 ? 1 : 0);
      bolt.visible = power.value > 0.05;

      // Between the strikes it flickers somewhere behind the clouds.
      const farTurn = Math.floor(time / 3.7);
      const flicker = time - farTurn * 3.7 - 2.2 * hash1(farTurn + 500);
      lightning.hit = bright * FLASH;
      lightning.far = brightness(flicker) * FAR_FLASH * share;
      lightning.farAngle = hash1(farTurn + 900) * Math.PI * 2;
      uniforms.uFlash.value = Math.max(lightning.hit, lightning.far);
    },
  };
  return lightning;
}
