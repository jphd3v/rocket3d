import * as THREE from 'three';
import { clamp01, distanceSqToSegment, lerp } from '../math.js';
import { createPool } from '../pool.js';
import { BOLT } from '../render/bolts.js';
import { packTroopers, visitTroopers } from '../net/trooper-state.js';
import { LOOK } from '../render/particles.js';
import { SHEER_GLSL } from '../render/shared-uniforms.js';
import { getRocketUpVector } from '../rocket-orientation.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { TROOPERS } from '../weapons/troopers.js';
import { isUnderLiquid } from '../world/liquids.js';
import { MAT } from '../world/materials.js';
import { getVoxel, isSolidAt } from '../world/voxel-world.js';
import { createBoxGeometry } from './box-geometry.js';

const PER_DROP = 3;
const MAX_PER_SHIP = 6;
const MAX_TROOPERS = 96;
const MAX_SHOTS = 96;

// The parts below are drawn at this scale.
const SCALE = 1.25;
const HEIGHT = 6;
const CHEST = 3;
const WALK_SPEED = 0.12;
const PANIC_SPEED = 0.3;
const MAX_STEP_UP = 2;
const MAX_STEP_DOWN = 4;
const GRAVITY = 0.012;
const CHUTE_DELAY = 22;
const CHUTE_SPEED = 0.36;
// A black hole lifts them off the ground when it pulls harder than this.
const FIRM_STAND = 0.008;
// Falling faster than this ends badly.
const SAFE_LANDING = 0.75;

// Guards hit softer than troopers that a player drops.
const GUARD_POWER = 0.5;
// How far around their pad they go, how far above or below it, how high they jump
// to get back, and how fast they fly there. After so many steps they give up.
const GUARD_ROOM = 16;
const GUARD_RISE = 10;
const SPOT_TRIES = 8;
const MAX_JUMP = 20;
const JUMP_ROOM = 2;
const JUMP_SPEED = 0.16;
const AWAY_STEPS = 900;

// So near to the height of a pad somebody stands on it.
const DECK_REACH = 3;

const LOOK_STEPS = 24;
const SIGHT = 95;
const TROOPER_SIGHT = 55;
const BURST = 3;
const BURST_GAP = 8;
const SHOT_SPEED = 2.6;
const SHOT_LIFE = 50;
const SHOT_SPREAD = 0.075;
const SHOT_DAMAGE = 3;
const SHOT_COLOR = [4, 3, 1.1];
const SHIP_RADIUS = 3.4;
// From the boots to the helmet.
const TROOPER_RADIUS = 3.6;

const FIRE_STEPS = 9;
const FIRE_FEAR = 16;
const FIRE_REACH = 4;
const BURN_STEPS = 110;
const PANIC_STEPS = 150;
const DEAD_STEPS = 70;

// How a trooper from another computer comes to where it was seen last: this
// share of the way per step, and at once from farther away than that.
const MIME_SHARE = 0.2;
const MIME_REACH = 25;
// What is less than that is no walking.
const MIME_STILL = 0.02;
// Steps until it is given up when nothing more is heard of it.
const SILENCE_STEPS = 150;
const COUNT_MASK = 255;

const MODE = { FALL: 0, WALK: 1, AIM: 2, PANIC: 3, DEAD: 4 };

const DARK = 0x2a2030;
const SKIN = 0xffeed6;
// Keeps them from drowning in the plants around them.
const SHINE = 0x35282c;
const UP = new THREE.Vector3(0, 1, 0);
const LEFT_HIP = [-0.42, 1.5, 0];
const RIGHT_HIP = [0.42, 1.5, 0];
const SHOULDER = [0, 2.7, 0.1];

// The parts of a trooper, who faces +z with the feet at the origin. Those with
// `isPainted` take the color of the ship, those with `isSheer` turn see-through
// at the lens. `hinge` is where a part turns, around x.
const PARTS = {
  suit: {
    isPainted: true,
    boxes: [
      [0, 2.3, 0, 1.6, 1.7, 1],
      [0, 4.65, 0, 1.75, 0.6, 1.75],
      [0, 4.35, 0.2, 2, 0.22, 2],
    ],
  },
  head: {
    boxes: [
      [0, 3.8, 0, 1.4, 1.3, 1.4, SKIN],
      [-0.33, 3.85, 0.71, 0.24, 0.42, 0.08, DARK],
      [0.33, 3.85, 0.71, 0.24, 0.42, 0.08, DARK],
    ],
  },
  leftLeg: {
    hinge: LEFT_HIP,
    boxes: [
      [0, -0.7, 0, 0.6, 1.5, 0.65, DARK],
      [0, -1.3, 0.2, 0.7, 0.4, 1, DARK],
    ],
  },
  rightLeg: {
    hinge: RIGHT_HIP,
    boxes: [
      [0, -0.7, 0, 0.6, 1.5, 0.65, DARK],
      [0, -1.3, 0.2, 0.7, 0.4, 1, DARK],
    ],
  },
  arms: {
    hinge: SHOULDER,
    boxes: [
      [-0.85, -0.1, 0.5, 0.42, 0.42, 1.4, SKIN],
      [0.85, -0.1, 0.5, 0.42, 0.42, 1.4, SKIN],
      [0, -0.1, 1.2, 1.5, 0.36, 0.4, SKIN],
      [0, 0.05, 1.5, 0.42, 0.5, 2.4, DARK],
    ],
  },
  chute: {
    isPainted: true,
    isSheer: true,
    boxes: [
      [0, 10.6, 0, 3.4, 0.7, 3.4],
      [0, 10, 0, 5.4, 0.7, 5.4],
      [-2.75, 9.4, 0, 0.7, 0.8, 5],
      [2.75, 9.4, 0, 0.7, 0.8, 5],
      [-2.3, 6.8, 0, 0.14, 5, 0.14, DARK],
      [2.3, 6.8, 0, 0.14, 5, 0.14, DARK],
      [0, 4.9, 0, 4.7, 0.14, 0.14, DARK],
    ],
  },
};

const DUST = {
  look: LOOK.MIST,
  color: [0.85, 0.8, 0.8],
  alpha: 0.9,
  size: 0.7,
  growth: 1.6,
  gravity: -1,
  drag: 3,
  life: 0.7,
};
const FLAME = {
  look: LOOK.FLAME,
  color: [3.6, 1.15, 0.14],
  alpha: 1,
  size: 1.2,
  growth: 0.4,
  gravity: -7,
  drag: 1.6,
  life: 0.45,
};
const STAR = {
  look: LOOK.STAR,
  color: [3, 2.6, 1.6],
  alpha: 1,
  size: 3,
  growth: 0.5,
  gravity: 0,
  drag: 0,
  life: 0.1,
};

function jitter(size) {
  return (Math.random() - 0.5) * size;
}

// Droppers fly through their own parachutes.
function makeSheer(material) {
  material.alphaToCoverage = true;
  material.onBeforeCompile = function (shader) {
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', SHEER_GLSL + 'void main() {')
      .replace(
        '#include <opaque_fragment>',
        '#include <opaque_fragment>\ngl_FragColor.a = sheerAtLens(gl_FragCoord);'
      );
  };
}

function randomSteps(low, high) {
  return Math.round(lerp(low, high, Math.random()));
}

// Little soldiers on parachutes. They wander about where they land, shoot at
// ships and troopers of other colors, and are easily squashed, burnt and
// drowned, but never by a ship of their own team. Their aim is poor enough to hit
// their own ship as well. Guards have a pad as their `post`: they stay around it,
// come back when something has driven them off, and don't count for their ship.
//
// In a room the computer that flies a ship decides what becomes of its troopers
// and what their shots hit. At the others they are mimes, which only show it.
//
// options: stage, ships, sounds, isBurningNear(position, reach),
// onHit(owner, ship) (not for the shots of guards), onKill(killer) (the ship that
// did it), onSink(position)
export function createTroopers(options) {
  const { stage, ships, sounds } = options;
  const { scene, world, particles, bolts, elements } = stage;
  const pool = createPool(MAX_TROOPERS, function () {
    return {
      owner: null,
      // The pad that it guards, or null, and for how long it has been off it.
      post: null,
      away: 0,
      power: 1,
      color: new THREE.Color(),
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      yaw: 0,
      // How far the arms point up.
      aim: 0,
      tilt: 0,
      stride: 0,
      mode: MODE.FALL,
      hasChute: false,
      // Steps since the drop, until the mode ends, and left to burn.
      age: 0,
      timer: 0,
      burn: 0,
      // A ship or another trooper.
      target: null,
      shotsLeft: 0,
      phase: 0,
      // The ship that has killed it, or null.
      killer: null,
      // What other computers know it by, and how many shots it has fired.
      id: 0,
      shots: 0,
      isMime: false,
      // Of a mime: the seat of its computer, when that has last told about it,
      // where it is there, and the shots that are not shown yet.
      source: 0,
      heardTick: 0,
      goal: new THREE.Vector3(),
      shotsDue: 0,
    };
  });
  const shots = createPool(MAX_SHOTS, function () {
    return {
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      owner: null,
      post: null,
      power: 1,
      age: 0,
      isShow: false,
    };
  });
  const meshes = {};
  for (const name in PARTS) meshes[name] = createMesh(PARTS[name]);

  const chest = new THREE.Vector3();
  const spot = new THREE.Vector3();
  const next = new THREE.Vector3();
  const body = new THREE.Matrix4();
  const limb = new THREE.Matrix4();
  const swing = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const pose = new THREE.Euler(0, 0, 0, 'YXZ');
  const scale = new THREE.Vector3(SCALE, SCALE, SCALE);
  let hasPull = false;
  let tick = 0;
  let lastId = 0;
  let hasTold = false;

  function createMesh({ boxes, isPainted, isSheer }) {
    const material = new THREE.MeshLambertMaterial({
      vertexColors: true,
      emissive: SHINE,
    });
    if (isSheer) makeSheer(material);
    const mesh = new THREE.InstancedMesh(
      createBoxGeometry(boxes),
      material,
      MAX_TROOPERS
    );
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (isPainted) {
      for (let i = 0; i < MAX_TROOPERS; i++)
        mesh.setColorAt(i, new THREE.Color());
    }
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
    return mesh;
  }

  function isSolid(x, y, z) {
    return isSolidAt(world, Math.floor(x), Math.floor(y), Math.floor(z));
  }

  function hasRoom(x, y, z) {
    for (let h = 0.5; h < HEIGHT; h++) if (isSolid(x, y + h, z)) return false;
    return true;
  }

  function isMate(ship, { owner }) {
    return ship.team === owner.team;
  }

  function getChest({ position }, out) {
    return out.set(position.x, position.y + CHEST, position.z);
  }

  function puff(position, count) {
    for (let i = 0; i < count; i++) {
      particles.emit(
        position.x + jitter(2),
        position.y + 0.5 + Math.random() * 2,
        position.z + jitter(2),
        jitter(9),
        2 + Math.random() * 4,
        jitter(9),
        DUST,
        0.8 + Math.random() * 0.8
      );
    }
  }

  // Throws a trooper through the air. `killer` is the ship behind it, if any.
  function kill(trooper, killer) {
    if (trooper.mode === MODE.DEAD) return;
    trooper.mode = MODE.DEAD;
    trooper.killer = killer;
    trooper.timer = DEAD_STEPS;
    trooper.hasChute = false;
    trooper.velocity.set(jitter(0.5), 0.3 + Math.random() * 0.25, jitter(0.5));
    getChest(trooper, chest);
    particles.emit(chest.x, chest.y, chest.z, 0, 0, 0, STAR, 1);
    sounds.yelp(chest);
    if (killer) options.onKill(killer);
  }

  function setMode(trooper, mode, timer) {
    trooper.mode = mode;
    trooper.timer = timer;
  }

  function scare(trooper) {
    if (trooper.mode === MODE.DEAD || trooper.mode === MODE.FALL) return;
    if (trooper.mode !== MODE.PANIC) {
      trooper.yaw = Math.random() * Math.PI * 2;
      if (Math.random() < 0.4) sounds.yelp(getChest(trooper, chest));
    }
    setMode(trooper, MODE.PANIC, PANIC_STEPS);
  }

  // Points at a ship, ahead of where it is, or at a trooper.
  function findAim(target, distance, out) {
    if (!target.rocket) return getChest(target, out);
    const { physics } = target;
    const lead = (distance / SHOT_SPEED) * physics.movementScale;
    return out
      .copy(target.rocket.position)
      .addScaledVector(
        physics.state.velocity,
        lead * lerp(0.4, 1.2, Math.random())
      );
  }

  function getPlace(target) {
    return target.rocket ? target.rocket.position : target.position;
  }

  function isAlive(target) {
    return target.rocket
      ? target.physics.state.active
      : target.mode !== MODE.DEAD;
  }

  // Infinite when `target` is out of sight.
  function distanceTo(trooper, target, sight) {
    if (!isAlive(target)) return Number.POSITIVE_INFINITY;
    const distance = getPlace(target).distanceTo(trooper.position);
    return distance < sight ? distance : Number.POSITIVE_INFINITY;
  }

  // The nearest enemy, unless there is rock in the way.
  function look(trooper) {
    let nearest = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const ship of ships) {
      if (isMate(ship, trooper)) continue;
      const distance = distanceTo(trooper, ship, SIGHT);
      if (distance >= nearestDistance) continue;
      nearest = ship;
      nearestDistance = distance;
    }
    for (const other of pool.active) {
      if (other.owner.team === trooper.owner.team) continue;
      const distance = distanceTo(trooper, other, TROOPER_SIGHT);
      if (distance >= nearestDistance) continue;
      nearest = other;
      nearestDistance = distance;
    }
    trooper.target = null;
    if (!nearest) return;
    getChest(trooper, chest);
    spot.copy(getPlace(nearest));
    if (!nearest.rocket) spot.y += CHEST;
    if (!raycastVoxelSegment(world, chest, spot)) trooper.target = nearest;
  }

  function shoot(trooper) {
    getChest(trooper, chest);
    const distance = getPlace(trooper.target).distanceTo(chest);
    findAim(trooper.target, distance, spot).sub(chest).normalize();
    next.randomDirection().multiplyScalar(SHOT_SPREAD * 2 * Math.random());
    fire(trooper, spot.add(next).normalize());
  }

  function fire(trooper, direction) {
    const shot = shots.acquire();
    if (!shot) return;
    trooper.shots = (trooper.shots + 1) & COUNT_MASK;
    getChest(trooper, chest);
    shot.position.copy(chest).addScaledVector(direction, 2.5);
    shot.velocity.copy(direction).multiplyScalar(SHOT_SPEED);
    shot.isShow = trooper.isMime;
    shot.owner = trooper.owner;
    shot.post = trooper.post;
    shot.power = trooper.power;
    shot.age = 0;
    particles.emit(
      shot.position.x,
      shot.position.y,
      shot.position.z,
      0,
      0,
      0,
      STAR,
      0.45
    );
    sounds.pistol(chest);
  }

  // Turns to the target and fires short bursts.
  function aim(trooper) {
    const { target } = trooper;
    getChest(trooper, chest);
    spot.copy(getPlace(target)).sub(chest);
    trooper.yaw = Math.atan2(spot.x, spot.z);
    const pitch = Math.atan2(spot.y, Math.hypot(spot.x, spot.z));
    trooper.aim += (pitch - trooper.aim) * 0.3;
    if (--trooper.timer > 0) return;
    if (trooper.shotsLeft === 0) {
      trooper.shotsLeft = BURST;
      trooper.timer = randomSteps(70, 150);
      return;
    }
    trooper.shotsLeft--;
    trooper.timer = BURST_GAP;
    shoot(trooper);
  }

  function hasTarget({ target }) {
    return target !== null && isAlive(target);
  }

  function land(trooper) {
    const { position, velocity } = trooper;
    const speed = -velocity.y;
    position.y = Math.floor(position.y) + 1;
    velocity.set(0, 0, 0);
    trooper.tilt = 0;
    if (speed > SAFE_LANDING) {
      kill(trooper, null);
      return;
    }
    if (trooper.hasChute) puff(position, 3);
    trooper.hasChute = false;
    setMode(trooper, MODE.WALK, randomSteps(20, 60));
  }

  function sway({ age, phase }) {
    return Math.sin(age * 0.06 + phase) * 0.22;
  }

  // How far a guard is from the middle of its pad.
  function distanceToPost({ post, position }) {
    return Math.hypot(post.x - position.x, post.z - position.z);
  }

  function faceTo(trooper, { x, z }) {
    const { position } = trooper;
    trooper.yaw = Math.atan2(x - position.x, z - position.z);
  }

  // A guard in the air steers towards its pad.
  function steer(trooper) {
    const { post, position, velocity } = trooper;
    const distance = distanceToPost(trooper);
    if (distance < post.radius + GUARD_ROOM) return;
    const pace = JUMP_SPEED / distance;
    velocity.x += ((post.x - position.x) * pace - velocity.x) * 0.2;
    velocity.z += ((post.z - position.z) * pace - velocity.z) * 0.2;
  }

  function fall(trooper) {
    const { position, velocity } = trooper;
    velocity.y -= GRAVITY;
    if (trooper.post) steer(trooper);
    if (trooper.hasChute && trooper.age > CHUTE_DELAY) {
      if (trooper.age === CHUTE_DELAY + 1) sounds.chute(position);
      velocity.x *= 0.97;
      velocity.z *= 0.97;
      velocity.y += (Math.max(velocity.y, -CHUTE_SPEED) - velocity.y) * 0.2;
      trooper.tilt = sway(trooper);
      if (hasTarget(trooper)) aim(trooper);
    }
    const { x, y, z } = position;
    if (!hasRoom(x + velocity.x * 2, y + 1, z)) velocity.x = 0;
    if (!hasRoom(x, y + 1, z + velocity.z * 2)) velocity.z = 0;
    position.add(velocity);
    if (isSolid(position.x, position.y, position.z)) land(trooper);
  }

  // Height of the ground that a step leads to, or null when it is no step for a
  // trooper.
  function findFooting(x, y, z, isCareful) {
    for (let h = 0; h <= MAX_STEP_UP; h++) {
      if (!hasRoom(x, y + h, z)) continue;
      if (h > 0 || !isCareful) return y + h;
      for (let depth = 0; depth < MAX_STEP_DOWN; depth++) {
        if (isUnderLiquid(world.level, x, y - depth, z)) return null;
        if (isSolid(x, y - 0.5 - depth, z)) return y;
      }
      return null;
    }
    return null;
  }

  // Returns false when something is in the way.
  function walk(trooper, speed, isCareful) {
    const { position, velocity, yaw } = trooper;
    velocity.set(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
    const footing = findFooting(
      position.x + velocity.x * 6,
      position.y,
      position.z + velocity.z * 6,
      isCareful
    );
    if (footing === null) {
      velocity.set(0, 0, 0);
      trooper.yaw += 1.5 + Math.random() * 2;
      return false;
    }
    if (footing > position.y) position.y = footing;
    position.add(velocity);
    trooper.stride += speed * 2.6;
    return true;
  }

  function jump(trooper, height) {
    const { x, y, z } = trooper.position;
    for (let h = HEIGHT; h < height + HEIGHT; h++) {
      if (isSolid(x, y + h, z)) return;
    }
    trooper.position.y += 0.5;
    trooper.velocity.set(0, Math.sqrt(2 * GRAVITY * height), 0);
    setMode(trooper, MODE.FALL, 0);
  }

  // Brings a guard back to its pad. Returns whether it is there.
  function returnToPost(trooper) {
    const { post, position } = trooper;
    const rise = post.y + 1 - position.y;
    const distance = distanceToPost(trooper);
    const isNear = distance < post.radius + GUARD_ROOM;
    if (isNear && Math.abs(rise) < GUARD_RISE) {
      trooper.away = 0;
      return true;
    }
    if (++trooper.away > AWAY_STEPS) trooper.post = null;
    faceTo(trooper, post);
    const isBelow = rise > MAX_STEP_UP && distance < post.radius + JUMP_ROOM;
    if (isBelow || !walk(trooper, PANIC_SPEED, false)) {
      jump(trooper, Math.min(MAX_JUMP, Math.max(0, rise) + JUMP_ROOM));
    }
    return false;
  }

  function wander(trooper) {
    trooper.aim *= 0.9;
    if (hasTarget(trooper)) {
      setMode(trooper, MODE.AIM, randomSteps(10, 40));
      return;
    }
    if (trooper.post && !returnToPost(trooper)) return;
    if (--trooper.timer <= 0) {
      trooper.timer = randomSteps(90, 260);
      trooper.yaw += jitter(3);
    }
    // Stops for a look around now and then.
    if (trooper.timer < 45) trooper.velocity.set(0, 0, 0);
    else walk(trooper, WALK_SPEED, true);
  }

  function run(trooper) {
    if (Math.random() < 0.03) trooper.yaw += jitter(2.5);
    walk(trooper, PANIC_SPEED, false);
    // Arms up.
    trooper.aim = 1.3 + Math.sin(trooper.age * 0.7) * 0.3;
    if (--trooper.timer <= 0) setMode(trooper, MODE.WALK, 60);
  }

  function stand(trooper) {
    trooper.velocity.set(0, 0, 0);
    if (hasTarget(trooper)) aim(trooper);
    else setMode(trooper, MODE.WALK, randomSteps(50, 90));
  }

  function showFlames({ position }) {
    if (tick % 3 !== 0) return;
    particles.emit(
      position.x + jitter(1),
      position.y + 1 + Math.random() * 3,
      position.z + jitter(1),
      0,
      5,
      0,
      FLAME,
      1
    );
  }

  function burnOn(trooper) {
    showFlames(trooper);
    if (--trooper.burn === 0) kill(trooper, null);
  }

  // Returns false when a black hole has swallowed the trooper.
  function resistPull(trooper) {
    spot.set(0, 0, 0);
    if (!elements.attract(trooper.position, spot)) return false;
    if (trooper.mode !== MODE.FALL && trooper.mode !== MODE.DEAD) {
      if (spot.length() < FIRM_STAND) return true;
      trooper.position.y += 0.5;
      setMode(trooper, MODE.FALL, 0);
    }
    trooper.hasChute = false;
    trooper.velocity.add(spot);
    return true;
  }

  function isFoam(x, y, z) {
    const material = getVoxel(
      world,
      Math.floor(x),
      Math.floor(y),
      Math.floor(z)
    );
    return material === MAT.FOAM;
  }

  // What the surroundings do to a trooper.
  function suffer(trooper) {
    const { position } = trooper;
    const { x, y, z } = position;
    if (isUnderLiquid(world.level, x, y + 1, z)) {
      options.onSink(position);
      kill(trooper, null);
      trooper.timer = 1;
      return;
    }
    if (trooper.mode !== MODE.FALL && isSolid(x, y + CHEST, z)) {
      // They climb out of foam, or wait in it under a rock, but suffocate in
      // anything else.
      const above = y + CHEST + 1;
      if (!isFoam(x, y + CHEST, z)) kill(trooper, null);
      else if (isFoam(x, above, z) || !isSolid(x, above, z)) position.y++;
      return;
    }
    getChest(trooper, chest);
    for (const ship of ships) {
      const { state } = ship.physics;
      if (!state.active || isMate(ship, trooper)) continue;
      const distanceSq = ship.rocket.position.distanceToSquared(chest);
      if (
        distanceSq < SHIP_RADIUS * SHIP_RADIUS &&
        state.velocity.lengthSq() > 0.5
      ) {
        kill(trooper, ship);
        return;
      }
    }
    if ((tick + trooper.phase) % FIRE_STEPS !== 0 || trooper.burn > 0) return;
    if (options.isBurningNear(chest, FIRE_REACH)) {
      trooper.burn = BURN_STEPS;
      scare(trooper);
    } else if (options.isBurningNear(chest, FIRE_FEAR)) scare(trooper);
  }

  // Returns true when the trooper is gone.
  function tumble(trooper) {
    const { position, velocity } = trooper;
    velocity.y -= GRAVITY * 1.6;
    trooper.tilt += 0.24;
    if (isSolid(position.x, position.y + velocity.y, position.z)) {
      velocity.y *= -0.4;
      velocity.x *= 0.6;
      velocity.z *= 0.6;
    }
    if (
      isSolid(position.x + velocity.x, position.y + 1, position.z + velocity.z)
    ) {
      velocity.x *= -0.5;
      velocity.z *= -0.5;
    }
    position.add(velocity);
    if (--trooper.timer > 0) return false;
    puff(position, 4);
    return true;
  }

  // Does what a trooper at another computer was last seen to do. Returns true
  // when it is gone.
  function mime(trooper) {
    const { position, velocity, goal } = trooper;
    trooper.age++;
    if (trooper.mode === MODE.DEAD) return tumble(trooper);
    if (tick - trooper.heardTick > SILENCE_STEPS) return true;
    velocity.subVectors(goal, position);
    if (velocity.length() > MIME_REACH) {
      position.copy(goal);
      velocity.set(0, 0, 0);
    }
    velocity.multiplyScalar(MIME_SHARE);
    if (velocity.length() < MIME_STILL) velocity.set(0, 0, 0);
    position.add(velocity);
    trooper.stride += velocity.length() * 2.6;
    trooper.tilt = trooper.hasChute ? sway(trooper) : 0;
    if (trooper.burn > 0) showFlames(trooper);
    if (--trooper.timer <= 0 && trooper.shotsDue > 0) {
      const { yaw, aim: pitch } = trooper;
      spot.set(Math.sin(yaw), Math.tan(pitch), Math.cos(yaw)).normalize();
      trooper.shotsDue--;
      trooper.timer = BURST_GAP;
      fire(trooper, spot);
    }
    return false;
  }

  // Returns true when the trooper is gone.
  function live(trooper) {
    if (trooper.isMime) return mime(trooper);
    trooper.age++;
    if (hasPull && !resistPull(trooper)) return true;
    if (trooper.mode === MODE.DEAD) return tumble(trooper);
    suffer(trooper);
    if (trooper.mode === MODE.DEAD) return false;
    if (trooper.burn > 0) burnOn(trooper);
    if ((tick + trooper.phase) % LOOK_STEPS === 0) look(trooper);
    const { position, mode } = trooper;
    if (
      mode !== MODE.FALL &&
      !isSolid(position.x, position.y - 0.5, position.z)
    ) {
      // Down a step, or into a hole that somebody has blown.
      if (isSolid(position.x, position.y - 1.5, position.z)) position.y--;
      else setMode(trooper, MODE.FALL, 0);
    }
    if (trooper.mode === MODE.FALL) fall(trooper);
    else if (mode === MODE.WALK) wander(trooper);
    else if (mode === MODE.AIM) stand(trooper);
    else if (mode === MODE.PANIC) run(trooper);
    return false;
  }

  function hitShip(shot) {
    for (const ship of ships) {
      const { physics, rocket } = ship;
      if (!physics.state.active) continue;
      const distanceSq = distanceSqToSegment(
        rocket.position,
        shot.position,
        next
      );
      if (distanceSq > SHIP_RADIUS * SHIP_RADIUS) continue;
      if (shot.isShow) return true;
      const attacker = ship.team === shot.owner.team ? null : shot.owner;
      const damage = SHOT_DAMAGE * shot.power;
      const hasHurt = physics.hurt(
        damage,
        0.1,
        TROOPERS.label,
        attacker,
        shot.post
      );
      if (hasHurt && attacker && !shot.post) options.onHit(attacker, ship);
      return true;
    }
    return false;
  }

  function strike(start, end, shooter) {
    for (const trooper of pool.active) {
      if (trooper.mode === MODE.DEAD || trooper.isMime) continue;
      if (isMate(shooter, trooper)) continue;
      getChest(trooper, chest);
      if (
        distanceSqToSegment(chest, start, end) <
        TROOPER_RADIUS * TROOPER_RADIUS
      ) {
        kill(trooper, shooter);
      }
    }
  }

  // Returns true when the shot is spent.
  function fly(shot) {
    const { position, velocity } = shot;
    shot.age++;
    next.copy(position).add(velocity);
    world.onProjectileStep(position, next);
    const hit = raycastVoxelSegment(world, position, next);
    if (hit) {
      spot.set(hit.voxelX + 0.5, hit.voxelY + 0.5, hit.voxelZ + 0.5);
      spot.add(hit.normal);
      particles.emit(spot.x, spot.y, spot.z, 0, 3, 0, DUST, 0.8);
      return true;
    }
    if (hitShip(shot)) {
      particles.emit(next.x, next.y, next.z, 0, 0, 0, STAR, 0.7);
      return true;
    }
    for (const trooper of pool.active) {
      if (trooper.mode === MODE.DEAD) continue;
      if (trooper.owner.team === shot.owner.team) continue;
      getChest(trooper, chest);
      if (distanceSqToSegment(chest, position, next) > 2.2) continue;
      if (!trooper.isMime) kill(trooper, shot.post ? null : shot.owner);
      return true;
    }
    spot.copy(position);
    position.copy(next);
    bolts.add(BOLT.TRACER, position, spot, velocity, 0.24, SHOT_COLOR, 0);
    return shot.age > SHOT_LIFE;
  }

  function isFreeTrooperOf(owner, trooper) {
    return trooper.owner === owner && trooper.post === null;
  }

  // The oldest troopers of a ship leave the field, until no more than `most` are
  // left. Guards stay.
  function retire(owner, most) {
    let count = 0;
    for (const trooper of pool.active) {
      if (isFreeTrooperOf(owner, trooper)) count++;
    }
    for (let i = 0; i < pool.active.length && count > most;) {
      if (!isFreeTrooperOf(owner, pool.active[i])) {
        i++;
        continue;
      }
      puff(pool.active[i].position, 4);
      pool.release(i);
      count--;
    }
  }

  function enlist(trooper, owner, id) {
    trooper.owner = owner;
    trooper.post = null;
    trooper.away = 0;
    trooper.id = id;
    trooper.isMime = false;
    trooper.color.set(owner.livery.hull).multiplyScalar(1.4);
    trooper.tilt = 0;
    trooper.burn = 0;
    trooper.shots = 0;
    trooper.target = null;
    trooper.killer = null;
    trooper.shotsLeft = 0;
    trooper.phase = Math.floor(Math.random() * 72);
  }

  function findMime(source, id) {
    return pool.active.find(function (trooper) {
      return trooper.isMime && trooper.source === source && trooper.id === id;
    });
  }

  function createMime(source, state) {
    const owner = ships[state.owner];
    const trooper = owner && pool.acquire();
    if (!trooper) return null;
    enlist(trooper, owner, state.id);
    trooper.isMime = true;
    trooper.source = source;
    trooper.position.copy(state.position);
    trooper.velocity.set(0, 0, 0);
    trooper.shots = state.shots;
    trooper.shotsDue = 0;
    trooper.age = 0;
    trooper.timer = 0;
    trooper.mode = state.mode;
    return trooper;
  }

  // `state` is what net/trooper-state.js has read.
  function follow(source, state) {
    const known = findMime(source, state.id);
    const isDead = state.mode === MODE.DEAD;
    if (known ? known.mode === MODE.DEAD : isDead) return;
    const trooper = known || createMime(source, state);
    if (!trooper) return;
    trooper.heardTick = tick;
    if (isDead) {
      kill(trooper, ships[state.killer] || null);
      return;
    }
    trooper.goal.copy(state.position);
    trooper.mode = state.mode;
    trooper.yaw = state.yaw;
    trooper.aim = state.aim;
    trooper.hasChute = state.hasChute;
    trooper.burn = state.isBurning ? 1 : 0;
    const fired = (state.shots - trooper.shots) & COUNT_MASK;
    trooper.shotsDue = Math.min(fired, BURST);
    trooper.shots = (state.shots - trooper.shotsDue) & COUNT_MASK;
  }

  function isOurs(trooper) {
    return !trooper.isMime;
  }

  // A new trooper of this computer, or null when there are too many.
  function recruit(owner, power, post) {
    const trooper = pool.acquire();
    if (!trooper) return null;
    lastId = (lastId + 1) & COUNT_MASK;
    enlist(trooper, owner, lastId);
    trooper.power = power;
    trooper.post = post;
    trooper.yaw = Math.random() * Math.PI * 2;
    trooper.aim = 0;
    trooper.hasChute = true;
    trooper.age = 0;
    setMode(trooper, MODE.FALL, randomSteps(20, 60));
    return trooper;
  }

  function jumpOut(ship, count, power, post) {
    const { rocket, physics } = ship;
    getRocketUpVector(rocket, spot);
    for (let i = 0; i < count; i++) {
      const trooper = recruit(ship, power, post);
      if (!trooper) return;
      const { position, velocity } = trooper;
      position.copy(rocket.position).addScaledVector(spot, -3);
      position.y -= CHEST;
      velocity
        .copy(physics.state.velocity)
        .multiplyScalar(physics.movementScale * lerp(0.35, 0.75, i / 2))
        .addScaledVector(spot, -0.15);
      velocity.x += jitter(0.3);
      velocity.z += jitter(0.3);
      trooper.age = -i * 6;
    }
    sounds.troopers(rocket.position);
  }

  function drop(ship, power) {
    retire(ship, MAX_PER_SHIP - PER_DROP);
    jumpOut(ship, PER_DROP, power, null);
  }

  // Finds ground on a pad or around it for a guard, and puts it into `spot`.
  // Returns whether there is some.
  function findGuardSpot({ x, y, z, radius }) {
    const angle = Math.random() * Math.PI * 2;
    const off = Math.sqrt(Math.random()) * (radius + GUARD_ROOM - 2);
    spot.set(
      x + Math.cos(angle) * off,
      y + GUARD_RISE,
      z + Math.sin(angle) * off
    );
    next.copy(spot);
    next.y = y - GUARD_RISE;
    const ground = raycastVoxelSegment(world, spot, next);
    if (!ground || ground.distance === 0) return false;
    spot.y = ground.voxelY + 1.5;
    return !isUnderLiquid(world.level, spot.x, spot.y, spot.z);
  }

  // Has a guard come down at a pad from `height` above it. Returns false when a
  // roof over the pad is in the way, or there is no place.
  function sendGuard(owner, post, height) {
    spot.set(post.x, post.y + 1.5, post.z);
    next.copy(spot);
    next.y += height + HEIGHT;
    if (raycastVoxelSegment(world, next, spot)) return false;
    for (let i = 0; i < SPOT_TRIES; i++) {
      if (!findGuardSpot(post)) continue;
      next.copy(spot);
      next.y += height + HEIGHT;
      if (raycastVoxelSegment(world, next, spot)) continue;
      const trooper = recruit(owner, GUARD_POWER, post);
      if (!trooper) return false;
      trooper.position.copy(spot);
      trooper.position.y += height;
      trooper.velocity.set(0, 0, 0);
      return true;
    }
    return false;
  }

  function isStandingOn({ x, y, z, radius }, { mode, position }) {
    if (mode === MODE.FALL || mode === MODE.DEAD) return false;
    if (Math.abs(position.y - y - 1) > DECK_REACH) return false;
    return Math.hypot(position.x - x, position.z - z) < radius + 1;
  }

  function isGuarding(trooper, post) {
    return trooper.post === post && trooper.mode !== MODE.DEAD;
  }

  function setPart(name, index, angle) {
    const [x, y, z] = PARTS[name].hinge;
    limb.makeTranslation(x, y, z).premultiply(body);
    meshes[name].setMatrixAt(index, limb.multiply(swing.makeRotationX(angle)));
  }

  function drawOne(trooper, index, progress) {
    const { position, velocity, yaw, tilt, mode, stride, aim: lift } = trooper;
    spot.copy(position).addScaledVector(velocity, progress - 1);
    if (mode === MODE.DEAD) pose.set(tilt, yaw, 0);
    else pose.set(0, yaw, tilt);
    turn.setFromEuler(pose);
    // The dead spin around the middle of the body, the others stand on it.
    if (mode === MODE.DEAD) {
      spot.addScaledVector(next.copy(UP).applyQuaternion(turn), -CHEST);
      spot.y += CHEST;
    }
    body.compose(spot, turn, scale);
    meshes.suit.setMatrixAt(index, body);
    meshes.head.setMatrixAt(index, body);
    const isDangling = mode === MODE.FALL || mode === MODE.DEAD;
    const step = isDangling
      ? Math.sin(trooper.age * 0.2) * 0.35
      : velocity.lengthSq() > 0
        ? Math.sin(stride) * 0.75
        : 0;
    setPart('leftLeg', index, step);
    setPart('rightLeg', index, -step);
    setPart('arms', index, -lift);
    // The parachute unfolds, and is gone on the ground.
    const open = trooper.hasChute
      ? clamp01((trooper.age - CHUTE_DELAY) / 10)
      : 0;
    limb.copy(body).scale(next.set(open, 0.4 + 0.6 * open, open));
    meshes.chute.setMatrixAt(index, limb);
    meshes.suit.setColorAt(index, trooper.color);
    meshes.chute.setColorAt(index, trooper.color);
  }

  return {
    drop: drop,
    // For the pads of bases: three ways to get guards, and who is there.
    sendGuard: sendGuard,
    leaveGuards: function (ship, post, count) {
      jumpOut(ship, count, GUARD_POWER, post);
    },
    joinGuards: function (trooper, post) {
      trooper.post = post;
    },
    countGuards: function (post) {
      let count = 0;
      for (const trooper of pool.active) if (isGuarding(trooper, post)) count++;
      return count;
    },
    visitGuards: function (post, visit) {
      for (const trooper of pool.active) {
        if (isGuarding(trooper, post)) visit(trooper);
      }
    },
    visitOn: function (pad, visit) {
      for (const trooper of pool.active) {
        if (isStandingOn(pad, trooper)) visit(trooper);
      }
    },
    // Somebody else flies the ship from here on.
    dismiss: function (ship) {
      retire(ship, 0);
    },
    // What the other computers in a room need to show those of this one, or null
    // while there are none.
    pack: function () {
      const hadAny = hasTold;
      hasTold = pool.active.some(isOurs);
      // Once more after the last one is gone.
      if (!hadAny && !hasTold) return null;
      return packTroopers(pool.active, isOurs, ships);
    },
    // Shows those of another computer, which has the seat `source`.
    follow: function (message, source) {
      visitTroopers(message, function (state) {
        follow(source, state);
      });
      for (let i = pool.active.length - 1; i >= 0; i--) {
        const trooper = pool.active[i];
        if (!trooper.isMime || trooper.source !== source) continue;
        if (trooper.heardTick === tick || trooper.mode === MODE.DEAD) continue;
        puff(trooper.position, 4);
        pool.release(i);
      }
    },
    // A shot of a weapon flew from `start` to `end`.
    strike: strike,
    // A blast of a weapon. Those who survive it run.
    blast: function (position, radius, shooter) {
      for (const trooper of pool.active) {
        if (trooper.isMime) continue;
        getChest(trooper, chest);
        const distance = chest.distanceTo(position);
        if (distance < radius * 0.8 && !isMate(shooter, trooper)) {
          kill(trooper, shooter);
        } else if (distance < radius * 2.5) scare(trooper);
      }
    },
    // Once per physics step.
    update: function () {
      tick++;
      hasPull = elements.hasOpenHoles();
      for (let i = pool.active.length - 1; i >= 0; i--) {
        if (live(pool.active[i])) pool.release(i);
      }
      for (let i = shots.active.length - 1; i >= 0; i--) {
        if (fly(shots.active[i])) shots.release(i);
      }
    },
    // Once per frame. `progress` 0..1 leads from the previous step to the last.
    draw: function (progress) {
      const { active } = pool;
      for (let i = 0; i < active.length; i++) drawOne(active[i], i, progress);
      for (const name in meshes) {
        const mesh = meshes[name];
        mesh.count = active.length;
        if (active.length === 0) continue;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
    clear: function () {
      for (let i = pool.active.length - 1; i >= 0; i--) pool.release(i);
      for (let i = shots.active.length - 1; i >= 0; i--) shots.release(i);
    },
  };
}
