import * as THREE from 'three';
import { LOOK } from '../render/particles.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { SHEDS } from '../world/materials.js';
import { getVoxel } from '../world/voxel-world.js';

const POINTS = 44;
const WING_TIPS = [
  new THREE.Vector3(-3.4, 0, -5.6),
  new THREE.Vector3(3.4, 0, -5.6),
];
// Longer gaps between two points come from a jump, not from flying.
const MAX_GAP = 9;
const PROBE_REACH = 16;
const FAST = 2.6;
const DUST = {
  look: LOOK.MIST,
  color: [1, 1, 1],
  alpha: 0.9,
  size: 0.9,
  growth: 1.4,
  gravity: -1,
  drag: 2.4,
  life: 0.7,
};
const CHIP = {
  look: LOOK.DROP,
  color: [1, 1, 1],
  alpha: 1,
  size: 0.2,
  growth: 0,
  gravity: 16,
  drag: 0.8,
  life: 0.9,
};
// Fine ground rises in a wide cloud that hangs behind the ship.
const POWDER = Object.assign({}, DUST, {
  color: [1, 1, 1],
  size: 1.05,
  growth: 1.7,
  gravity: -0.5,
  life: 1,
});
// Leaves and petals sail down.
const LEAF = Object.assign({}, CHIP, {
  look: LOOK.LEAF,
  color: [1, 1, 1],
  size: 0.55,
  gravity: 3,
  drag: 2.2,
  life: 1.9,
});
const GLITTER = Object.assign({}, CHIP, {
  color: [1, 1, 1],
  look: LOOK.SPARK,
  size: 0.16,
  gravity: 6,
  life: 1.1,
});
const FLOATING_EMBER = Object.assign({}, GLITTER, {
  color: [4, 1.5, 0.3],
  gravity: -4,
  drag: 1.8,
  life: 1.4,
});
// What each kind of ground sheds: `clouds` is how many of the particles are
// `cloud`, the others are `piece`. `glow` is the light of pieces that shine.
const SHED = {
  grit: { cloud: DUST, clouds: 1, piece: CHIP, glow: 1.3 },
  powder: { cloud: POWDER, clouds: 2, piece: CHIP, glow: 1.3 },
  leaves: { cloud: null, clouds: 0, piece: LEAF, glow: 2 },
  glitter: { cloud: null, clouds: 0, piece: GLITTER, glow: 3 },
  embers: { cloud: DUST, clouds: 1, piece: FLOATING_EMBER, glow: 0 },
};
const RING = {
  look: LOOK.RING,
  color: [1.5, 1.5, 1.5],
  alpha: 0.9,
  size: 1.6,
  growth: 7,
  gravity: 0,
  drag: 6,
  life: 0.4,
};

const vertex = /* glsl */ `
in vec3 aAlong;
in float aReach;
in float aAlpha;
out float vAlpha;
void main() {
  // One that brushes the lens would fill the picture.
  vAlpha = aAlpha * smoothstep(1.5, 6.0, distance(cameraPosition, position));
  // The ribbon always turns its flat side to the camera.
  vec3 side = cross(cameraPosition - position, aAlong);
  vec3 p = position + side * (aReach / max(length(side), 1e-4));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;
const fragment = /* glsl */ `
in float vAlpha;
out vec4 outColor;
void main() {
  if (vAlpha < 0.02) discard;
  outColor = vec4(1.0, 1.0, 1.0, vAlpha);
}
`;

// Ribbons of white vapor drawn from both wing tips of a hull.
export function createTrails(scene, hull) {
  const ribbons = WING_TIPS.map(function (tip) {
    const geometry = new THREE.BufferGeometry();
    function addAttribute(name, size) {
      const values = new Float32Array(POINTS * 2 * size);
      const attribute = new THREE.BufferAttribute(values, size);
      attribute.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
      return attribute;
    }
    const index = [];
    for (let i = 0; i < POINTS - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geometry.setIndex(index);
    const points = [];
    for (let i = 0; i < POINTS; i++) {
      points.push({ position: new THREE.Vector3(), strength: 0 });
    }
    return {
      tip: tip,
      positions: addAttribute('position', 3),
      // Which way the ribbon runs, how far a corner is to its side.
      alongs: addAttribute('aAlong', 3),
      reaches: addAttribute('aReach', 1),
      alphas: addAttribute('aAlpha', 1),
      points: points,
      head: 0,
      geometry: geometry,
    };
  });
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < ribbons.length; i++) {
    const mesh = new THREE.Mesh(ribbons[i].geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    scene.add(mesh);
  }
  const along = new THREE.Vector3();

  function placeHead(ribbon) {
    hull.localToWorld(ribbon.points[ribbon.head].position.copy(ribbon.tip));
  }

  // Once per physics step.
  function record(strength) {
    for (let i = 0; i < ribbons.length; i++) {
      const ribbon = ribbons[i];
      ribbon.head = (ribbon.head + 1) % POINTS;
      ribbon.points[ribbon.head].strength = strength;
      placeHead(ribbon);
    }
  }

  // Once per frame. The ship is drawn between two physics steps, and the
  // ribbons start there.
  function draw() {
    for (let r = 0; r < ribbons.length; r++) {
      const ribbon = ribbons[r];
      placeHead(ribbon);
      for (let i = 0; i < POINTS; i++) {
        const point = ribbon.points[(ribbon.head - i + POINTS) % POINTS];
        const next =
          ribbon.points[
            (ribbon.head - Math.min(i + 1, POINTS - 1) + POINTS) % POINTS
          ];
        const age = i / (POINTS - 1);
        const isCut = point.position.distanceTo(next.position) > MAX_GAP;
        if (i < POINTS - 1) along.subVectors(point.position, next.position);
        const reach = 0.05 + 0.26 * point.strength * (1 - age);
        const alpha = isCut ? 0 : point.strength * (1 - age) * 0.85;
        const { x, y, z } = point.position;
        for (let corner = i * 2; corner <= i * 2 + 1; corner++) {
          ribbon.positions.setXYZ(corner, x, y, z);
          ribbon.alongs.setXYZ(corner, along.x, along.y, along.z);
          ribbon.reaches.setX(corner, corner % 2 === 0 ? reach : -reach);
          ribbon.alphas.setX(corner, alpha);
        }
      }
      ribbon.positions.needsUpdate = true;
      ribbon.alongs.needsUpdate = true;
      ribbon.reaches.needsUpdate = true;
      ribbon.alphas.needsUpdate = true;
    }
  }

  return { record: record, draw: draw };
}

// What fast flight does to the world around the ship: dust and leaves torn
// off nearby surfaces, a ring of air when the turbo kicks in, and motes that
// drift past so that speed reads even in the open.
export function createSlipstream(stage, level) {
  const { particles, world } = stage;
  const end = new THREE.Vector3();
  const probes = [
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 1, 0),
  ];
  const direction = new THREE.Vector3();
  const mote = Object.assign(
    {
      look: LOOK.DROP,
      color: [1, 0.9, 0.7],
      alpha: 1,
      size: 0.13,
      growth: 0,
      gravity: 0.6,
      drag: 0,
      life: 5,
    },
    level.motes
  );
  let tick = 0;
  let brush = 0;

  function kickUp(ship, velocity, speed) {
    // The belly is probed most often, the other sides take turns.
    const probe = tick % 4 === 1 ? 1 + ((tick >> 2) % 3) : 0;
    direction.copy(probes[probe]);
    if (probe > 0) direction.applyQuaternion(ship.quaternion);
    end.copy(ship.position).addScaledVector(direction, PROBE_REACH);
    const hit = raycastVoxelSegment(world, ship.position, end, 0);
    if (!hit) return 0;
    const material = getVoxel(world, hit.voxelX, hit.voxelY, hit.voxelZ);
    const tint = world.palette[material];
    if (!tint) return 0;
    const { cloud, clouds, piece, glow } = SHED[SHEDS[material]];
    const closeness = 1 - hit.distance / PROBE_REACH;
    const x = hit.voxelX + 0.5 + hit.normal.x;
    const y = hit.voxelY + 0.5 + hit.normal.y;
    const z = hit.voxelZ + 0.5 + hit.normal.z;
    const strength = closeness * Math.min(1, speed / 5);
    const count = 1 + Math.floor(strength * 4);
    for (let i = 0; i < count; i++) {
      const style = i < clouds ? cloud : piece;
      const tone = Math.random() < 0.5 ? tint.a : tint.b;
      for (let c = 0; c < 3; c++) {
        if (style === cloud) style.color[c] = tint.a[c] * 0.5 + 0.35;
        else if (glow > 0) style.color[c] = tone[c] * glow;
      }
      const sx = (Math.random() - 0.5) * 9;
      const sy = (Math.random() - 0.5) * 9;
      const sz = (Math.random() - 0.5) * 9;
      particles.emit(
        x + sx * 0.3 * (1 - Math.abs(hit.normal.x)),
        y + sy * 0.3 * (1 - Math.abs(hit.normal.y)),
        z + sz * 0.3 * (1 - Math.abs(hit.normal.z)),
        velocity.x * 4 + hit.normal.x * 6 + sx,
        velocity.y * 4 + hit.normal.y * 6 + sy,
        velocity.z * 4 + hit.normal.z * 6 + sz,
        style,
        0.6 + strength
      );
    }
    return strength;
  }

  return {
    boom: function (position, backward) {
      particles.emit(
        position.x + backward.x * 7,
        position.y + backward.y * 7,
        position.z + backward.z * 7,
        backward.x * 14,
        backward.y * 14,
        backward.z * 14,
        RING,
        1
      );
    },
    // Once per physics step. Returns how close and fast rock rushes past, 0
    // to 1.
    update: function (ship, velocity) {
      tick++;
      brush *= 0.93;
      const speed = velocity.length();
      if (tick % 2 === 0) {
        particles.emit(
          ship.position.x + velocity.x * 14 + (Math.random() - 0.5) * 80,
          ship.position.y + velocity.y * 14 + (Math.random() - 0.5) * 50,
          ship.position.z + velocity.z * 14 + (Math.random() - 0.5) * 80,
          2 + Math.random() * 2,
          (Math.random() - 0.5) * 2,
          (Math.random() - 0.5) * 3,
          mote,
          1
        );
      }
      if (speed > FAST) brush = Math.max(brush, kickUp(ship, velocity, speed));
      return brush;
    },
  };
}
