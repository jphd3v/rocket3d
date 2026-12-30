import * as THREE from 'three';
import { smoothstep } from '../math.js';
import { BEHIND_GLSL, LAYER } from '../render/frame.js';
import { LOOK } from '../render/particles.js';
import { LIGHTING_GLSL } from '../render/shared-uniforms.js';

const LIFT = 0.036;
const BLAST = 0.17;
const RUMBLE_SECONDS = 1.8;
const BLAST_SECONDS = 3.2;
const VISIBLE_RANGE = 420;
const BURN = 14;
// Hot water throws higher than lava and burns nobody.
const GEYSER_BLAST = 0.26;

// What a vent spits out: sparks all the time, bombs and clouds in an eruption,
// and the colors of its light, its haze and its jet from hot to cool.
const LAVA = {
  light: 0xff6a1a,
  haze: [1, 0.36, 0.1],
  // How full its jet is.
  body: 0.42,
  jet: [
    [3.4, 2.1, 0.55],
    [3, 0.95, 0.12],
    [1.9, 0.32, 0.04],
  ],
  bomb: {
    look: LOOK.GLOW,
    color: [2.6, 0.75, 0.1],
    alpha: 1,
    size: 1.5,
    growth: 0.2,
    gravity: 34,
    drag: 0.15,
    life: 2.8,
  },
  spark: {
    look: LOOK.SPARK,
    color: [3.2, 1.1, 0.2],
    alpha: 1,
    size: 0.2,
    growth: 0,
    gravity: -3,
    drag: 0.4,
    life: 4,
  },
  cloud: {
    look: LOOK.MIST,
    color: [0.5, 0.36, 0.34],
    alpha: 0.55,
    size: 4,
    growth: 2,
    gravity: -4,
    drag: 0.6,
    life: 3,
  },
};
const WATER = {
  light: 0x9fe4ff,
  haze: [0.5, 0.62, 0.7],
  body: 0.2,
  jet: [
    [1.5, 1.7, 1.8],
    [0.75, 1.1, 1.3],
    [0.35, 0.72, 0.95],
  ],
  bomb: {
    look: LOOK.MIST,
    color: [0.8, 0.95, 1.05],
    alpha: 0.75,
    size: 1.3,
    growth: 1.4,
    gravity: 34,
    drag: 0.15,
    life: 2.6,
  },
  spark: {
    look: LOOK.MIST,
    color: [0.6, 0.68, 0.74],
    alpha: 0.16,
    size: 2.4,
    growth: 2.2,
    gravity: -2.4,
    drag: 0.7,
    life: 4.5,
  },
  cloud: {
    look: LOOK.MIST,
    color: [0.72, 0.82, 0.9],
    alpha: 0.4,
    size: 4,
    growth: 2.6,
    gravity: -3,
    drag: 0.6,
    life: 4,
  },
};

const columnVertex = /* glsl */ `
${LIGHTING_GLSL}
uniform float uFlare;
uniform float uBoil;
out vec3 vWorld;
out vec3 vNormal;
out float vHeight;
void main() {
  vHeight = position.y;
  vec3 p = position;
  float wave = valueNoise(vec3(p.x * 2.0, p.y * 5.0 - uTime * uBoil, p.z * 2.0)) - 0.5;
  p.xz *= mix(1.0, uFlare, p.y) * (1.0 + wave * 0.35);
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(vec3(position.x, 0.0, position.z));
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

// Hot air: nothing but a shimmer in the picture behind it, and a few thin
// wisps that rise with it.
const hazeFragment = /* glsl */ `
${LIGHTING_GLSL}
${BEHIND_GLSL}
uniform vec3 uTint;
in vec3 vWorld;
in vec3 vNormal;
in float vHeight;
out vec4 outColor;
void main() {
  vec3 view = normalize(vWorld - cameraPosition);
  float core = clamp(dot(-view, vNormal), 0.0, 1.0);
  float strength = smoothstep(0.05, 0.75, core)
    * smoothstep(1.0, 0.45, vHeight) * smoothstep(0.0, 0.05, vHeight);
  vec3 rising = vec3(vWorld.x, vWorld.y - uTime * 17.0, vWorld.z);
  vec2 wobble = vec2(
    valueNoise(rising * vec3(0.32, 0.16, 0.32)) - 0.5,
    valueNoise(rising * vec3(0.3, 0.2, 0.3) + 40.0) - 0.5);
  float range = distance(vWorld, cameraPosition);
  vec2 screen = gl_FragCoord.xy / vec2(textureSize(uSceneDepth, 0));
  vec2 uv = clamp(screen + wobble * strength * 2.6 / (12.0 + range * 0.35),
    vec2(0.002), vec2(0.998));
  if (distance(sceneAt(uv), cameraPosition) < range) uv = screen;
  vec3 color = textureLod(uSceneColor, uv, 0.0).rgb;
  // Around the shaft and up: strokes that taper as they climb.
  float around = atan(vNormal.x, vNormal.z) * 26.0;
  float wisp = valueNoise(vec3(around + sin(vWorld.y * 0.09 + uTime) * 0.6,
    rising.y * 0.04, 3.0));
  float line = smoothstep(0.76 + 0.14 * vHeight, 0.82 + 0.14 * vHeight, wisp);
  color += uTint * strength * (0.05 + line * 0.28);
  outColor = vec4(color, 1.0);
}
`;

// The jet of an eruption.
const jetFragment = /* glsl */ `
${LIGHTING_GLSL}
uniform float uPower;
uniform vec3 uTones[3];
uniform float uBody;
in vec3 vWorld;
in vec3 vNormal;
in float vHeight;
out vec4 outColor;
void main() {
  float angle = atan(vNormal.x, vNormal.z);
  float flow = vWorld.y * 0.07 - uTime * 5.0;
  float strand = valueNoise(vec3(sin(angle) * 3.0, flow, cos(angle) * 3.0));
  float thread = valueNoise(vec3(sin(angle) * 9.0, flow * 2.1, cos(angle) * 9.0));
  float heat = strand * 0.6 + thread * 0.4;
  float hold = heat + uBody - vHeight * vHeight * 0.75 - (1.0 - uPower) * 0.5;
  if (hold < 0.42) discard;
  vec3 color = heat > 0.62 ? uTones[0] : heat > 0.42 ? uTones[1] : uTones[2];
  outColor = vec4(color, 1.0);
}
`;

function createColumn(vent, material, radius, height, order) {
  const geometry = new THREE.CylinderGeometry(1, 1, 1, 28, 24, true);
  geometry.translate(0, 0.5, 0);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(vent.x, vent.y, vent.z);
  mesh.scale.set(radius, height, radius);
  mesh.renderOrder = order;
  return mesh;
}

// A shaft of hot air that lifts ships, and now and then an eruption that throws
// them up. A jet of lava burns whatever is in it, a geyser is only water.
//
// vent: { x, y, z, radius, height, period (seconds, 0 for heat only), offset,
// isGeyser }
export function createVent(stage, vent) {
  const { particles, uniforms, frame, scene } = stage;
  const { radius, height, period = 0, offset = 0, isGeyser } = vent;
  const style = isGeyser ? WATER : LAVA;
  const lift = isGeyser ? GEYSER_BLAST : BLAST;
  const glow = stage.lights.addSteady(style.light, height * 0.8);
  glow.position.set(vent.x, vent.y + height * 0.25, vent.z);

  const haze = createColumn(
    vent,
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: Object.assign({}, uniforms, frame.uniforms, {
        uFlare: { value: 1.5 },
        uBoil: { value: 1.2 },
        uTint: { value: new THREE.Vector3().fromArray(style.haze) },
      }),
      vertexShader: columnVertex,
      fragmentShader: hazeFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.NoBlending,
    }),
    radius,
    height,
    2
  );
  haze.onBeforeRender = frame.before(LAYER.AIR);
  const jetPower = { value: 0 };
  const jet = createColumn(
    vent,
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: Object.assign({}, uniforms, {
        uFlare: { value: 1.35 },
        uBoil: { value: 9 },
        uPower: jetPower,
        uBody: { value: style.body },
        uTones: {
          value: style.jet.map(function (tone) {
            return new THREE.Vector3().fromArray(tone);
          }),
        },
      }),
      vertexShader: columnVertex,
      fragmentShader: jetFragment,
      side: THREE.DoubleSide,
    }),
    radius * 0.5,
    height,
    0
  );
  scene.add(haze, jet);

  let rumble = 0;
  let blast = 0;
  let wasBlasting = false;
  let burnTime = 0;
  const push = new THREE.Vector3();

  // Where the vent is in its cycle.
  function advance(time) {
    if (period === 0) return;
    const left = period - ((time + offset) % period);
    rumble = left < RUMBLE_SECONDS + BLAST_SECONDS ? 1 : 0;
    blast =
      smoothstep(BLAST_SECONDS, BLAST_SECONDS - 0.35, left) *
      smoothstep(0, 0.9, left);
  }

  function throwFrom(piece, spread, up, scale) {
    const angle = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * radius * 0.5;
    const out = Math.random() * spread;
    particles.emit(
      vent.x + Math.cos(angle) * r,
      vent.y + 1,
      vent.z + Math.sin(angle) * r,
      Math.cos(angle) * out,
      up * (0.6 + Math.random() * 0.5),
      Math.sin(angle) * out,
      piece,
      scale
    );
  }

  function isInRange({ x, z }) {
    return Math.hypot(x - vent.x, z - vent.z) < VISIBLE_RANGE;
  }

  function throwAll() {
    if (Math.random() < 0.35 + rumble) throwFrom(style.spark, 5, 16, 1);
    if (rumble > 0 && Math.random() < 0.5) throwFrom(style.bomb, 9, 15, 0.6);
    if (blast > 0.3) {
      const speed = Math.sqrt(2 * style.bomb.gravity * height) * 0.95;
      for (let i = 0; i < 3; i++) throwFrom(style.bomb, 22, speed, 1);
      if (Math.random() < 0.4) throwFrom(style.cloud, 6, speed * 0.7, 1);
    }
  }

  // Once per frame. Calls onErupt when a jet breaks out. `ticks` see
  // elements/index.js.
  function update(viewers, ticks, onErupt) {
    advance(uniforms.uTime.value);
    const isNear = viewers.some(isInRange);
    jet.visible = isNear && blast > 0.02;
    haze.visible = isNear;
    jetPower.value = blast;
    jet.scale.y = height * (0.25 + 0.75 * blast);
    glow.strength = isNear
      ? (rumble * 0.8 + blast * 6) * (isGeyser ? 0.25 : 1)
      : 0;
    if (blast > 0 && !wasBlasting && onErupt) onErupt(glow.position);
    wasBlasting = blast > 0;
    if (!isNear) return;
    for (let i = 0; i < ticks; i++) throwAll();
  }

  // Lifts a ship. Returns how strong the rush of air is around it, 0 to 1.
  function act(ship) {
    const { position } = ship.rocket;
    const up = position.y - vent.y;
    if (up < -4 || up > height) return 0;
    const distance = Math.hypot(position.x - vent.x, position.z - vent.z);
    const reach = radius * (1 + 0.5 * (up / height));
    const force =
      smoothstep(reach, reach * 0.5, distance) *
      smoothstep(height, height * 0.6, up);
    if (force === 0) return 0;
    push.set(0, force * (LIFT + lift * blast), 0);
    ship.physics.applyImpulse(push);
    const now = uniforms.uTime.value;
    if (
      !isGeyser &&
      blast > 0.4 &&
      distance < radius * 0.6 &&
      now - burnTime > 0.4
    ) {
      burnTime = now;
      ship.physics.hurt(BURN, 0.7, 'ERUPTION');
    }
    return force * (0.4 + 0.6 * blast);
  }

  return { act: act, update: update };
}
