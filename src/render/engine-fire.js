import * as THREE from 'three';

const SIDES = 12;
const RINGS = 14;
const SHELLS = 3;
// Pictures per second of the flickering, like fire that is drawn by hand.
const DRAWN_RATE = 24;

const vertex = /* glsl */ `
#define NOZZLES __NOZZLES__
uniform float uTime;
uniform vec2 uFire[NOZZLES];
uniform vec3 uSway;
uniform float uTurbo;
uniform float uSeed;
in vec3 aOrigin;
in vec3 aAxis;
in vec2 aPart;
out vec2 vAround;
out float vAlong;
flat out float vClock;
flat out float vShell;
flat out float vPale;
void main() {
  int nozzle = int(aPart.x);
  float shell = aPart.y;
  float size = uFire[nozzle].x;
  float width = uFire[nozzle].y;
  float t = position.z;
  float clock = floor(uTime * ${DRAWN_RATE}.0) / ${DRAWN_RATE}.0 + uSeed + aPart.x * 3.7;
  vec3 side = abs(aAxis.y) > 0.5 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 across = normalize(cross(aAxis, side));
  side = cross(across, aAxis);

  // Out of the nozzle, a belly, and a long tip.
  float girth = mix(0.62, 1.0, smoothstep(0.0, 0.2, t)) * pow(1.0 - t, 0.8);
  float around = atan(position.y, position.x);
  girth *= 1.0 + t * 0.5 * sin(around * 3.0 + t * 7.0 - clock * 31.0)
    + t * 0.3 * sin(around * 5.0 - t * 12.0 + clock * 47.0);
  // The beads in the core of a jet that is faster than sound.
  if (shell > 1.5) girth *= 1.0 + uTurbo * 0.45 * sin(t * 24.0 - 1.2);
  girth *= shell < 0.5 ? 1.0 : shell < 1.5 ? 0.66 : 0.32;
  float reach = shell < 0.5 ? 1.0 : shell < 1.5 ? 0.8 : mix(0.52, 0.72, uTurbo);
  reach *= 1.0 + 0.12 * sin(clock * 53.0 + shell);

  float along = t * reach;
  vec3 place = aOrigin + aAxis * along * size
    + (across * position.x + side * position.y) * girth * width
    + uSway * along * along * size;
  vAround = position.xy;
  vAlong = t;
  vClock = clock;
  vShell = shell;
  vPale = aPart.x > 1.5 ? 1.0 : 0.0;
  gl_Position = size < 0.02
    ? vec4(2.0, 2.0, 2.0, 1.0)
    : projectionMatrix * modelViewMatrix * vec4(place, 1.0);
}
`;

const fragment = /* glsl */ `
uniform float uTurbo;
in vec2 vAround;
in float vAlong;
flat in float vClock;
flat in float vShell;
flat in float vPale;
out vec4 outColor;

float hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0.0, 1.0);
  return mix(
    mix(mix(hash(i + e.xxx), hash(i + e.yxx), f.x),
        mix(hash(i + e.xyx), hash(i + e.yyx), f.x), f.y),
    mix(mix(hash(i + e.xxy), hash(i + e.yxy), f.x),
        mix(hash(i + e.xyy), hash(i + e.yyy), f.x), f.y), f.z);
}

void main() {
  // The end is torn into tongues that run backwards.
  vec3 p = vec3(normalize(vAround) * 1.9 + 9.0, vAlong * 3.6 - vClock * 9.0);
  float tear = smoothstep(vShell > 1.5 ? 0.45 : 0.1, 1.0, vAlong);
  if (noise(p) < tear * 0.95) discard;

  vec3 fire = vShell < 0.5 ? vec3(3.2, 0.42, 0.04)
    : vShell < 1.5 ? vec3(3.8, 1.45, 0.1) : vec3(4.6, 3.6, 1.7);
  vec3 blue = vShell < 0.5 ? vec3(0.16, 0.6, 4.2)
    : vShell < 1.5 ? vec3(0.6, 2.4, 5.4) : vec3(4.0, 5.0, 6.0);
  // The turbo pushes its blue out from the nozzle and draws it back in.
  float front = uTurbo * 1.7 - 0.35 * noise(p);
  vec3 color = vAlong < front ? blue : fire;
  color = mix(color, vec3(3.0, 2.7, 2.2), vPale);
  outColor = vec4(color, 1.0);
}
`;

// One flame per nozzle, each of three shells inside each other. They are drawn
// from the outside in without depth, so that the hot core shows from any side.
function createGeometry(nozzles) {
  const positions = [];
  const origins = [];
  const axes = [];
  const parts = [];
  const index = [];
  nozzles.forEach(function ({ origin, axis }, n) {
    for (let shell = 0; shell < SHELLS; shell++) {
      const first = positions.length / 3;
      for (let ring = 0; ring <= RINGS; ring++) {
        for (let side = 0; side <= SIDES; side++) {
          const angle = (side / SIDES) * Math.PI * 2;
          positions.push(Math.cos(angle), Math.sin(angle), ring / RINGS);
          origins.push(origin.x, origin.y, origin.z);
          axes.push(axis.x, axis.y, axis.z);
          parts.push(n, shell);
          if (ring === RINGS || side === SIDES) continue;
          const a = first + ring * (SIDES + 1) + side;
          const b = a + SIDES + 1;
          index.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute(
    'aOrigin',
    new THREE.Float32BufferAttribute(origins, 3)
  );
  geometry.setAttribute('aAxis', new THREE.Float32BufferAttribute(axes, 3));
  geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 2));
  geometry.setIndex(index);
  return geometry;
}

// The fire of all engines of one ship, to be added to its hull. Being a part of
// the hull, it can't fall behind it.
//
// nozzles   [{ origin, axis }] on the hull. The first two are the main engines,
//           the others blow pale gas.
//
// Returns the `mesh`, and what drives it: `fire` has the length and the width
// of each flame, `sway` bends all ends, `turbo` 0..1 turns the fire blue.
export function createEngineFire(uniforms, nozzles) {
  const fire = nozzles.map(function () {
    return new THREE.Vector2();
  });
  const sway = new THREE.Vector3();
  const turbo = { value: 0 };
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: uniforms.uTime,
      uFire: { value: fire },
      uSway: { value: sway },
      uTurbo: turbo,
      uSeed: { value: Math.random() * 10 },
    },
    vertexShader: vertex.replace('__NOZZLES__', nozzles.length),
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    // Like the particles: covers what is behind, and the ink lines there.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(createGeometry(nozzles), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return { mesh: mesh, fire: fire, sway: sway, turbo: turbo };
}
