import * as THREE from 'three';
import { liquidAt } from '../world/liquids.js';
import { ASHES, FLAMMABLE, MAT } from '../world/materials.js';
import { isSolidAt } from '../world/voxel-world.js';

const MAX_DEBRIS = 2400;
const GRAVITY = 0.0085;
// The rest shrinks away.
const SETTLE_SHARE = 0.75;
const SETTLE_SPEED = 0.05;
// Nothing comes to rest this close to a ship, where it would be in the way.
const SHIP_ROOM = 14;
const SIDES = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

// Voxels knocked out of the terrain tumble away, bounce, roll downhill and turn
// into terrain again where they come to rest. One instanced mesh with a ring
// buffer, so heavy fire recycles the oldest pieces.
export function createDebris(stage, ships, terrain) {
  const { scene, world, elements } = stage;
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const mesh = new THREE.InstancedMesh(geometry, material, MAX_DEBRIS);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const pieces = [];
  const color = new THREE.Color();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < MAX_DEBRIS; i++) {
    pieces.push({
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      rotation: new THREE.Euler(),
      spinX: 0,
      spinZ: 0,
      size: 0,
      life: 0,
      maxLife: 1,
      material: 0,
      settles: false,
    });
    mesh.setMatrixAt(i, hidden);
    mesh.setColorAt(i, color.setRGB(1, 1, 1));
  }
  scene.add(mesh);

  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  let next = 0;

  // How a blast throws a piece, see `blastTerrain`.
  function launch({ position, velocity }, { x, y, z, normal, rubble }) {
    const { jet, burst, spray } = rubble;
    velocity.set(0, 0, 0);
    if (burst > 0) {
      velocity.set(position.x - x, position.y - y, position.z - z);
      velocity.normalize().multiplyScalar(burst * (0.4 + 0.8 * Math.random()));
    }
    velocity.x += (Math.random() - 0.5) * spray;
    velocity.y += (Math.random() - 0.2) * spray;
    velocity.z += (Math.random() - 0.5) * spray;
    if (normal) {
      const push = jet * (0.4 + Math.random() * 0.9);
      velocity.x += normal.x * push;
      velocity.y += normal.y * push;
      velocity.z += normal.z * push;
    }
  }

  // Throws a voxel that is no longer part of the terrain. `blast` is what
  // broke it off: { x, y, z, normal, rubble }, see `blastTerrain`. The place is
  // only needed for a `burst`.
  function spawn(x, y, z, materialId, blast) {
    const index = next;
    next = (next + 1) % MAX_DEBRIS;
    const piece = pieces[index];
    piece.position.set(x + 0.5, y + 0.5, z + 0.5);
    launch(piece, blast);
    piece.spinX = (Math.random() - 0.5) * 0.32;
    piece.spinZ = (Math.random() - 0.5) * 0.32;
    piece.rotation.set(0, 0, 0);
    // Big pieces fill 2 x 2 x 2 voxels when they come to rest.
    const isBig = Math.random() < blast.rubble.big;
    piece.size = isBig ? 1.9 : 0.45 + Math.random() * 0.55;
    // Grass and wood splinter, leaves blow away.
    piece.settles =
      Math.random() < SETTLE_SHARE &&
      (FLAMMABLE[materialId] === 0 || ASHES[materialId] !== 0);
    piece.material = materialId === MAT.GRASS ? MAT.DIRT : materialId;
    piece.maxLife = piece.settles
      ? 400 + Math.random() * 100
      : 70 + Math.random() * 90;
    piece.life = piece.maxLife;
    const tint = world.palette[materialId];
    const mix = Math.random();
    color.setRGB(
      tint.a[0] + (tint.b[0] - tint.a[0]) * mix,
      tint.a[1] + (tint.b[1] - tint.a[1]) * mix,
      tint.a[2] + (tint.b[2] - tint.a[2]) * mix
    );
    mesh.setColorAt(index, color);
    mesh.instanceColor.needsUpdate = true;
  }

  function isSolid(x, y, z) {
    return isSolidAt(world, Math.floor(x), Math.floor(y), Math.floor(z));
  }

  function isNearShip(position) {
    for (const { rocket } of ships) {
      if (!rocket.visible) continue;
      if (rocket.position.distanceToSquared(position) < SHIP_ROOM * SHIP_ROOM) {
        return true;
      }
    }
    return false;
  }

  // Rolls on when there is a step down beside it. Returns false when it lies.
  function roll({ position: p, velocity: v }) {
    const first = Math.floor(Math.random() * 4);
    for (let i = 0; i < 4; i++) {
      const [dx, dz] = SIDES[(first + i) % 4];
      if (isSolid(p.x + dx, p.y, p.z + dz)) continue;
      if (isSolid(p.x + dx, p.y - 1, p.z + dz)) continue;
      v.x += dx * 0.12;
      v.z += dz * 0.12;
      return true;
    }
    return false;
  }

  function settle(piece) {
    const x = Math.floor(piece.position.x);
    const y = Math.floor(piece.position.y);
    const z = Math.floor(piece.position.z);
    const wide = piece.size > 1 ? 2 : 1;
    for (let dy = 0; dy < wide; dy++) {
      for (let dz = 0; dz < wide; dz++) {
        for (let dx = 0; dx < wide; dx++) {
          terrain.replace(x + dx, y + dy, z + dz, 0, piece.material);
        }
      }
    }
    // Stays in sight until the terrain has it.
    piece.settles = false;
    piece.life = piece.maxLife = 24;
  }

  function rest(piece) {
    const { position, velocity } = piece;
    if (!piece.settles || velocity.lengthSq() > SETTLE_SPEED * SETTLE_SPEED) {
      return;
    }
    if (roll(piece) || isNearShip(position)) return;
    settle(piece);
  }

  function sinksInLava({ x, y, z }) {
    const liquid = liquidAt(world.level, x, z, y);
    return liquid !== null && liquid.type === 'lava' && y < liquid.y;
  }

  // Returns false when the piece is gone.
  function move(piece) {
    const { position: p, velocity: v } = piece;
    piece.life--;
    if (piece.life <= 0 || sinksInLava(p)) {
      piece.life = 0;
      return false;
    }
    v.y -= GRAVITY;
    if (isSolid(p.x + v.x, p.y, p.z)) v.x *= -0.4;
    if (isSolid(p.x, p.y, p.z + v.z)) v.z *= -0.4;
    if (isSolid(p.x, p.y + v.y - 0.3 * piece.size, p.z)) {
      v.y *= -0.38;
      v.x *= 0.7;
      v.z *= 0.7;
      piece.spinX *= 0.6;
      piece.spinZ *= 0.6;
      if (Math.abs(v.y) < 0.02) v.y = 0;
      rest(piece);
    }
    p.add(v);
    piece.rotation.x += piece.spinX;
    piece.rotation.z += piece.spinZ;
    return true;
  }

  function update() {
    const hasPull = elements.hasOpenHoles();
    let moved = false;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const piece = pieces[i];
      if (piece.life <= 0) continue;
      moved = true;
      if (hasPull && !elements.attract(piece.position, piece.velocity)) {
        piece.life = 0;
      }
      if (!move(piece)) {
        mesh.setMatrixAt(i, hidden);
        continue;
      }
      const size = piece.size * Math.min(1, (piece.life / piece.maxLife) * 3);
      quaternion.setFromEuler(piece.rotation);
      matrix.compose(piece.position, quaternion, scale.setScalar(size));
      mesh.setMatrixAt(i, matrix);
    }
    if (moved) mesh.instanceMatrix.needsUpdate = true;
  }

  return { spawn: spawn, update: update };
}
