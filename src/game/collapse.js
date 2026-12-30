import * as THREE from 'three';
import { clamp01 } from '../math.js';
import { LOOK } from '../render/particles.js';
import { CHUNK, SECTION_H, SECTION_PAD } from '../world/dimensions.js';
import { liquidAt, surfaceAt } from '../world/liquids.js';
import { createRandom, hash3 } from '../world/noise.js';
import {
  createLooseMesh,
  destroyVoxel,
  getVoxel,
  isSolidAt,
  removeMesh,
  setVoxel,
} from '../world/voxel-world.js';
import { BOX, createFlood } from './flood.js';

const VOXELS_PER_STEP = 9000;
const MAX_SEARCHES = 40;
// A search looks further than its hole, so it also covers the next one of the
// same size, if that is no further away than this share of the reach.
const SAME_HOLE = 0.6;
// Smaller parts just crumble.
const MIN_VOXELS = 14;
const MAX_PARTS = 12;
const TREMBLE_STEPS = 16;
const GRAVITY = 0.0085;
const TOP_SPEED = 2.2;
const SINK_SPEED = 0.35;
const RUBBLE_PER_PART = 140;
// How small parts crumble and big ones shatter, see `blastTerrain`.
const CRUMBS = {
  normal: null,
  rubble: { jet: 0, burst: 0, spray: 0.35, big: 0.16 },
};
const SHARDS = {
  normal: null,
  rubble: { jet: 0, burst: 0, spray: 0.6, big: 0.3 },
};
// Terrain needs a moment to show what has come to rest in it.
const LINGER_STEPS = 40;
// Numbers of parts travel in two bytes.
const MAX_ID = 0x7fff;
const SHIP_REACH = 2;

const DUST = {
  look: LOOK.MIST,
  color: [0.8, 0.76, 0.72],
  alpha: 0.9,
  size: 1.6,
  growth: 1.8,
  gravity: -1,
  drag: 2.6,
  life: 1.3,
};

const STATE = {
  // Cut off, but not to be seen on its own yet.
  WAITING: 0,
  TREMBLING: 1,
  FALLING: 2,
  // Reached the ground, or a ship.
  DOWN: 3,
  LANDED: 4,
  GONE: 5,
};

// Rock and branches that a hole has cut off come loose, fall, break and turn
// into terrain again. In a room one computer finds out what comes loose and
// where it lands, and all others follow, see terrain.js.
//
// options: world, terrain, particles, ships, onRubble (see voxel-world.js),
// onCrack(position, size), onLand(position, force), onSink(position, size),
// all from 0 to 1
export function createCollapse(options) {
  const { world, terrain, particles, ships } = options;
  // One looks around each hole, the other takes parts out that come loose.
  const probe = createFlood(world);
  const cutter = createFlood(world);
  const searches = [];
  const parts = [];
  const spot = new THREE.Vector3();
  const push = new THREE.Vector3();
  // The search in progress. It is spread over several steps.
  let search = null;
  let seed = 0;
  // Where the probe has begun.
  const seedSpot = { x: 0, y: 0, z: 0 };
  let partCount = 0;

  // Looks for parts that a hole at (x, y, z) has cut off.
  function check(x, y, z, reach) {
    if (searches.length >= MAX_SEARCHES) return;
    if (!terrain.decides()) return;
    const last = searches[searches.length - 1];
    if (
      last &&
      last.reach >= reach &&
      Math.abs(last.x - x) + Math.abs(last.y - y) + Math.abs(last.z - z) <
        Math.max(3, reach * SAME_HOLE)
    ) {
      return;
    }
    searches.push({ x, y, z, reach });
  }

  // Begins with the next voxel around the hole. Returns false after the last.
  function nextSeed() {
    const { reach } = search;
    const span = Math.min(BOX / 2 - 2, Math.ceil(reach * 1.25) + 2);
    const stride = span > 8 ? 2 : 1;
    const n = Math.floor((span * 2) / stride) + 1;
    if (seed >= n * n * n) return false;
    seedSpot.x = search.x - span + (seed % n) * stride;
    seedSpot.y = search.y - span + (Math.floor(seed / n) % n) * stride;
    seedSpot.z = search.z - span + Math.floor(seed / (n * n)) * stride;
    seed++;
    probe.start(seedSpot);
    return true;
  }

  function searchOn() {
    for (let i = 0; i < VOXELS_PER_STEP; i++) {
      if (!search) {
        if (searches.length === 0) return;
        search = searches.shift();
        seed = 0;
        probe.open(search);
      }
      if (probe.isGrowing()) {
        if (!probe.grow()) probe.close();
        else if (!probe.isGrowing()) {
          probe.close();
          terrain.fall(seedSpot, search, parts.length >= MAX_PARTS);
          return;
        }
      } else if (!nextSeed()) {
        search = null;
      }
    }
  }

  // Lets the part that has a voxel at `from` fall, unless something holds it
  // inside the box around `middle`. It crumbles if it is small or has to.
  function fall(from, middle, crumbles) {
    cutter.open(middle);
    cutter.start(from);
    if (!cutter.isGrowing()) return;
    while (cutter.isGrowing()) if (!cutter.grow()) return;
    if (crumbles || cutter.count < MIN_VOXELS) crumble();
    else comeLoose();
  }

  // Makes what the cutter has found a part of its own.
  function comeLoose() {
    let x0 = Number.POSITIVE_INFINITY;
    let y0 = Number.POSITIVE_INFINITY;
    let z0 = Number.POSITIVE_INFINITY;
    let x1 = 0;
    let y1 = 0;
    let z1 = 0;
    cutter.forEach(function (x, y, z) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
      z1 = Math.max(z1, z);
    });
    const part = {
      id: partCount++ & MAX_ID,
      state: STATE.WAITING,
      x: x0,
      y: y0,
      z: z0,
      width: x1 - x0 + 1,
      height: y1 - y0 + 1,
      depth: z1 - z0 + 1,
      count: cutter.count,
      voxels: null,
      // Voxels with nothing of the part below them.
      feet: [],
      meshes: [],
      steps: 0,
      speed: 0,
      fallen: 0,
      // How far down it is known to be free, in whole voxels.
      free: 0,
      isWet: false,
      hasHitShip: false,
      // How much of it breaks when it is down, and whether that is told.
      share: 0,
      isReported: false,
      hasMeshes: false,
    };
    const { width, height, depth } = part;
    const voxels = new Uint8Array(width * height * depth);
    cutter.forEach(function (x, y, z) {
      voxels[y - y0 + height * (x - x0 + width * (z - z0))] = getVoxel(
        world,
        x,
        y,
        z
      );
    });
    part.voxels = voxels;
    forEachVoxel(part, function (x, y, z, material, at) {
      if (y === 0 || voxels[at - 1] === 0) part.feet.push(x, y, z);
    });
    cutter.forEach(function (x, y, z) {
      setVoxel(world, x, y, z, 0);
    });
    parts.push(part);
  }

  function crumble() {
    cutter.forEach(function (x, y, z) {
      const material = destroyVoxel(world, x, y, z);
      if (material !== 0 && Math.random() < RUBBLE_PER_PART / cutter.count) {
        options.onRubble(x, y, z, material, CRUMBS);
      }
    });
  }

  function forEachVoxel({ width, height, depth, voxels }, visitVoxel) {
    let at = 0;
    for (let z = 0; z < depth; z++) {
      for (let x = 0; x < width; x++) {
        for (let y = 0; y < height; y++, at++) {
          if (voxels[at] !== 0) visitVoxel(x, y, z, voxels[at], at);
        }
      }
    }
  }

  // A box of the part, padded by SECTION_PAD on every side.
  function cutOut({ width, height, depth, voxels }, x0, y0, z0) {
    const w = CHUNK + 2 * SECTION_PAD;
    const h = SECTION_H + 2 * SECTION_PAD;
    const out = new Uint8Array(w * w * h);
    const left = x0 - SECTION_PAD;
    const bottom = y0 - SECTION_PAD;
    const back = z0 - SECTION_PAD;
    for (let z = Math.max(0, back); z < Math.min(depth, back + w); z++) {
      for (let x = Math.max(0, left); x < Math.min(width, left + w); x++) {
        const from = height * (x + width * z);
        const start = Math.max(0, bottom);
        const end = Math.min(height, bottom + h);
        out.set(
          voxels.subarray(from + start, from + end),
          start - bottom + h * (x - left + w * (z - back))
        );
      }
    }
    return out;
  }

  function buildMeshes(part) {
    const jobs = [];
    part.hasMeshes = true;
    for (let z = 0; z < part.depth; z += CHUNK) {
      for (let x = 0; x < part.width; x += CHUNK) {
        for (let y = 0; y < part.height; y += SECTION_H) {
          const vox = cutOut(part, x, y, z);
          jobs.push(
            world.pool
              .run({ type: 'section', vox: vox, isLoose: true }, [vox.buffer])
              .then(function (data) {
                if (!data || part.state === STATE.GONE) return;
                spot.set(part.x + x, part.y + y, part.z + z);
                const mesh = createLooseMesh(world, data, spot);
                mesh.userData.home = spot.clone();
                part.meshes.push(mesh);
              })
          );
        }
      }
    }
    // Even one that can't be shown has to come down.
    Promise.allSettled(jobs).then(function () {
      breakOff(part);
    });
  }

  function breakOff(part) {
    if (part.state !== STATE.WAITING) return;
    part.state = STATE.TREMBLING;
    part.steps = 0;
    options.onCrack(center(part), clamp01(part.count / 6000));
    for (let i = 0; i < 10; i++) raiseDust(part, part.height, 3);
  }

  function center(part) {
    return spot.set(
      part.x + part.width / 2,
      part.y + part.height / 2 - part.fallen,
      part.z + part.depth / 2
    );
  }

  function raiseDust(part, height, speed) {
    if (terrain.isJoining) return;
    particles.emit(
      part.x + Math.random() * part.width,
      part.y + height - part.fallen,
      part.z + Math.random() * part.depth,
      (Math.random() - 0.5) * speed * 4,
      Math.random() * speed,
      (Math.random() - 0.5) * speed * 4,
      DUST,
      1 + Math.min(2, part.width / 24)
    );
  }

  function isBlocked({ x, y, z, feet }, drop) {
    for (let i = 0; i < feet.length; i += 3) {
      if (
        isSolidAt(world, x + feet[i], y + feet[i + 1] - drop, z + feet[i + 2])
      ) {
        return true;
      }
    }
    return false;
  }

  function hasVoxel(part, x, y, z) {
    if (x < 0 || y < 0 || z < 0) return false;
    if (x >= part.width || y >= part.height || z >= part.depth) return false;
    return part.voxels[y + part.height * (x + part.width * z)] !== 0;
  }

  function isOnShip(part, { x, y, z }) {
    const lx = Math.floor(x - part.x);
    const ly = Math.floor(y - part.y + part.fallen);
    const lz = Math.floor(z - part.z);
    for (let d = -SHIP_REACH; d <= SHIP_REACH; d += SHIP_REACH) {
      if (hasVoxel(part, lx + d, ly, lz)) return true;
      if (hasVoxel(part, lx, ly + d, lz)) return true;
      if (hasVoxel(part, lx, ly, lz + d)) return true;
    }
    return false;
  }

  // Returns true when the part comes down on a ship.
  function hitShips(part) {
    if (part.hasHitShip) return false;
    for (const { rocket, physics } of ships) {
      if (!physics.state.active || !isOnShip(part, rocket.position)) continue;
      const weight = clamp01(part.count / 3000);
      const damage = 8 + 30 * weight * part.speed;
      physics.hurt(damage, 0.5 + 0.5 * weight, 'FALLING ROCK');
      physics.applyImpulse(push.set(0, -1.5 * weight - 0.3, 0));
      part.hasHitShip = true;
      return true;
    }
    return false;
  }

  // Breaks a share of the voxels off as rubble, most of them at the bottom. The
  // others become terrain where they are, unless all of it breaks. Which ones
  // follows from the place.
  function shatter(part, share) {
    const drop = part.fallen;
    const random = createRandom(
      hash3(part.x, part.y - drop, part.z) * 0xffffffff
    );
    const chance = Math.min(1, RUBBLE_PER_PART / (part.count * share + 1));
    forEachVoxel(part, function (x, y, z, material) {
      const wx = part.x + x;
      const wy = part.y + y - drop;
      const wz = part.z + z;
      const breaks =
        share === 1 || random() < share * (1.5 - (1.2 * y) / part.height);
      if (!breaks) {
        if (!isSolidAt(world, wx, wy, wz)) {
          setVoxel(world, wx, wy, wz, material);
        }
      } else if (Math.random() < chance) {
        options.onRubble(wx, wy, wz, material, SHARDS);
      }
    });
    for (let i = 0; i < 14; i++) raiseDust(part, 1, 7);
  }

  // The part stays where it is until `land` is called for it.
  function stopFalling(part, drop, share) {
    part.state = STATE.DOWN;
    part.fallen = drop;
    part.share = share;
    report(part);
  }

  function report(part) {
    if (part.isReported || !terrain.decides()) return;
    part.isReported = true;
    terrain.land(part.id, part.fallen, part.share);
  }

  // A part has reached the ground, or a ship if all of it breaks.
  function land(id, drop, share) {
    const part = parts.find(function (candidate) {
      return candidate.id === id;
    });
    if (!part) return;
    part.fallen = drop;
    shatter(part, share);
    if (share === 1) {
      part.state = STATE.GONE;
      return;
    }
    options.onLand(center(part), clamp01((part.speed * part.count) / 5000));
    part.state = STATE.LANDED;
    part.steps = 0;
    const { x, y, z } = center(part);
    const reach = Math.max(part.width, part.height, part.depth) / 2;
    check(Math.floor(x), Math.floor(y), Math.floor(z), reach);
  }

  function touchLiquid(part) {
    if (part.isWet) return;
    const { x, z } = center(part);
    const liquid = liquidAt(world.level, x, z, part.y);
    if (!liquid) return;
    const surface = surfaceAt(liquid, x, z);
    if (part.y - part.fallen > surface || part.y < surface) return;
    part.isWet = true;
    options.onSink(spot.set(x, surface, z), clamp01(part.count / 4000));
  }

  function sink(part) {
    const top = part.isWet ? SINK_SPEED : TOP_SPEED;
    part.speed = Math.min(top, part.speed + GRAVITY);
    const next = part.fallen + part.speed;
    while (part.free < next) {
      if (isBlocked(part, part.free + 1)) {
        stopFalling(part, part.free, clamp01((part.speed - 0.3) * 0.45));
        return;
      }
      part.free++;
    }
    part.fallen = next;
    touchLiquid(part);
  }

  function isTerrainReady() {
    return world.dirtySections.size + world.busySections.size === 0;
  }

  function move(part) {
    part.steps++;
    if (part.state === STATE.WAITING) {
      if (!part.hasMeshes) buildMeshes(part);
    } else if (part.state === STATE.TREMBLING) {
      if (part.steps >= TREMBLE_STEPS) part.state = STATE.FALLING;
    } else if (part.state === STATE.FALLING) {
      if (hitShips(part) && terrain.decides()) {
        stopFalling(part, Math.round(part.fallen), 1);
      } else sink(part);
    } else if (part.state === STATE.DOWN) {
      report(part);
    } else if (part.state === STATE.LANDED) {
      const isSeen = part.steps >= 3 && isTerrainReady();
      if (isSeen || part.steps > LINGER_STEPS) part.state = STATE.GONE;
    }
  }

  // Once per physics step.
  function update() {
    searchOn();
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i];
      move(part);
      if (part.state !== STATE.GONE) continue;
      part.meshes.forEach(removeMesh);
      parts.splice(i, 1);
    }
  }

  // Once per frame. `progress` 0..1 leads from the last step to the next.
  function draw(progress) {
    for (const part of parts) {
      const isMoving = part.state === STATE.FALLING;
      const drop = Math.min(
        part.free,
        part.fallen + (isMoving ? part.speed * progress : 0)
      );
      const shake =
        part.state === STATE.TREMBLING ? (Math.random() - 0.5) * 0.35 : 0;
      for (const mesh of part.meshes) {
        const { home, shift } = mesh.userData;
        shift.set(shake, -drop, 0);
        mesh.position.copy(home).add(shift);
        mesh.matrixWorld.setPosition(mesh.position);
        for (const child of mesh.children) {
          child.matrixWorld.copy(mesh.matrixWorld);
        }
      }
    }
  }

  terrain.onFall = fall;
  terrain.onLand = land;
  return { check: check, update: update, draw: draw };
}
