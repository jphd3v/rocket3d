import * as THREE from 'three';
import { STEP_SECONDS } from '../time-step.js';
import { LOOK } from '../render/particles.js';
import { TEAM_LIVERIES } from './liveries.js';

const HEAL_PER_SECOND = 14;
// Cruising speed is 3.6, so a ship has to slow down for its repair.
const MAX_SPEED = 2;
const HEIGHT = 34;
const MARGIN = 3;
const HOVER_HEIGHT = 14;
// The beam that shows from afar who holds a base.
const BEAM_HEIGHT = 230;
const BEAM_RADIUS = 2.4;
const LIGHT_COLOR = 0x5dffb0;
const COLUMN_COLOR = new THREE.Color(0.3, 1.7, 0.95);
// A base that nobody holds, and how bright the colors of the teams are.
const FREE_COLOR = new THREE.Color(0xc8d2dc);
const TEAM_SHINE = 1.9;
const LIGHT_REACH = 40;
const TEAM_COLORS = Object.fromEntries(
  Object.entries(TEAM_LIVERIES).map(function ([team, { hull }]) {
    return [team, new THREE.Color(hull)];
  })
);
const SPARK = {
  look: LOOK.SPARK,
  color: [0.6, 2.6, 1.4],
  alpha: 1,
  size: 0.24,
  growth: 0,
  gravity: -9,
  drag: 0.6,
  life: 1.1,
};

// `team` may be null.
function colorOf(team) {
  return TEAM_COLORS[team] || FREE_COLOR;
}

// Where a ship hovers over a pad.
export function placeOver({ x, y, z }, out) {
  return out.set(x, y + HOVER_HEIGHT, z);
}

// Whether something is in the light over a pad.
export function isOverPad(pad, { x, y, z }) {
  const height = y - pad.y - 1;
  if (height < 0 || height > HEIGHT) return false;
  return Math.hypot(x - pad.x, z - pad.z) < pad.radius + MARGIN;
}

const vertex = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
// Rings of light climb the column and fade towards its top. The color of those who
// are taking a base climbs with them.
const fragment = /* glsl */ `
uniform float uClimb;
uniform float uPower;
uniform float uTaken;
uniform vec3 uColor;
uniform vec3 uTakerColor;
in vec2 vUv;
out vec4 outColor;
void main() {
  float ring = step(0.62, fract(vUv.y * 5.0 - uClimb));
  float fade = (1.0 - vUv.y) * (1.0 - vUv.y);
  float alpha = fade * (0.12 + 0.16 * ring) * (1.0 + 1.4 * uPower);
  vec3 color = vUv.y < uTaken ? uTakerColor : uColor;
  outColor = vec4(color * (1.0 + uPower), alpha);
}
`;

const beamFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uBeam;
in vec2 vUv;
out vec4 outColor;
void main() {
  outColor = vec4(uColor * 1.4, 0.55 * uBeam * (1.0 - vUv.y));
}
`;

// Columns of light over the pads of a level. They repair every ship that flies
// slowly inside, where players can also change their weapons, and hold none of
// them. A base does that only for the team that holds it, and shines in its color.
// Sets `isAtPad` of the ships, and `pad`, where they are even if it does nothing
// for them.
//
// options: pads (of the level), bases (see bases.js, or null), stage, ships,
// players (the ships whose repairs are heard), sounds
export function createRepairPads(options) {
  const { stage, bases, ships, players, sounds } = options;
  function addLight(radius, height, uniforms, glsl) {
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, height, 40, 1, true),
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: uniforms,
        vertexShader: vertex,
        fragmentShader: glsl,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    column.renderOrder = 4;
    stage.scene.add(column);
    return column;
  }

  const pads = options.pads.map(function (place) {
    const { x, y, z, radius } = place;
    const uniforms = {
      uClimb: { value: 0 },
      uPower: { value: 0 },
      uTaken: { value: 0 },
      uBeam: { value: 0 },
      uColor: { value: COLUMN_COLOR.clone() },
      uTakerColor: { value: new THREE.Color() },
    };
    const column = addLight(radius, HEIGHT, uniforms, fragment);
    column.position.set(x, y + 1 + HEIGHT / 2, z);
    const base = bases && bases.find(place);
    if (base) {
      const beam = addLight(BEAM_RADIUS, BEAM_HEIGHT, uniforms, beamFragment);
      beam.position.set(x, y + 1 + BEAM_HEIGHT / 2, z);
    }
    const light = stage.lights.addSteady(LIGHT_COLOR, LIGHT_REACH);
    light.position.set(x, y + 8, z);
    return {
      place: place,
      base: base,
      uniforms: uniforms,
      light: light,
      isBusy: false,
    };
  });
  const inRepair = new Set();

  // Returns null when the ship is at none.
  function findPad(ship) {
    const { state } = ship.physics;
    if (!state.active || state.velocity.length() > MAX_SPEED) return null;
    for (const pad of pads) {
      if (isOverPad(pad.place, ship.rocket.position)) return pad;
    }
    return null;
  }

  function showOwner({ base, uniforms, light }) {
    light.color.copy(colorOf(base.owner));
    uniforms.uColor.value.copy(light.color).multiplyScalar(TEAM_SHINE);
    uniforms.uTakerColor.value
      .copy(colorOf(base.taker))
      .multiplyScalar(TEAM_SHINE);
    uniforms.uTaken.value = base.progress;
    uniforms.uBeam.value +=
      ((base.owner ? 1 : 0) - uniforms.uBeam.value) * 0.05;
  }

  // Returns false when there is nothing to repair.
  function repair(ship) {
    if (ship.physics.state.health >= 100) return false;
    const { position } = ship.rocket;
    ship.physics.heal(HEAL_PER_SECOND * STEP_SECONDS);
    stage.particles.emit(
      position.x + (Math.random() - 0.5) * 7,
      position.y - 2,
      position.z + (Math.random() - 0.5) * 7,
      0,
      5,
      0,
      SPARK,
      1
    );
    return true;
  }

  // Runs once per physics step.
  return function updateRepairPads() {
    for (const pad of pads) pad.isBusy = false;
    for (const ship of ships) {
      const pad = findPad(ship);
      ship.pad = pad && pad.place;
      ship.isAtPad =
        pad !== null && (!pad.base || pad.base.owner === ship.team);
      if (pad) pad.isBusy = true;
      if (!ship.isAtPad || !repair(ship)) inRepair.delete(ship);
      else if (!inRepair.has(ship)) {
        inRepair.add(ship);
        if (players.includes(ship)) sounds.repair();
      }
    }
    for (const pad of pads) {
      const { uniforms, light, isBusy } = pad;
      if (pad.base) showOwner(pad);
      const power = uniforms.uPower;
      power.value += ((isBusy ? 1 : 0) - power.value) * 0.08;
      uniforms.uClimb.value += (0.35 + power.value) * STEP_SECONDS;
      light.strength = 0.7 + 1.3 * power.value;
    }
  };
}
