import * as THREE from 'three';
import { lerp } from '../math.js';
import { BOLT } from '../render/bolts.js';
import { LOOK } from '../render/particles.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { DESTRUCTIBLE, SOLID } from '../world/materials.js';
import { getVoxel } from '../world/voxel-world.js';

export const DRILL_BEAM = {
  id: 'drill-beam',
  label: 'DRILL BEAM',
  fireIntervalMs: 4000,
  chargeMs: 700,
  kick: 4,
  recoil: 2.6,
  shake: 0.65,
  create: createDrillBeam,
};

const RANGE = 230;
// Wide enough for the ship to follow.
const BORE = 8;
const BORE_STEP = 4;
// The tunnel opens within a moment, behind the light of the beam: all of it at
// once would stop the picture.
const BLASTS_PER_STEP = 8;
const BORE_HEAT = 0.1;
// Gravel that trickles out of the tunnel.
const RUBBLE = { count: 9, jet: 0, burst: 0, spray: 0.12, big: 0.12 };
// Every ship has one beside its special, so it is made for rock more than for ships.
const DAMAGE = 45;
const GLOW_STEPS = 20;
const RADIUS = 1.5;
const COLOR = [0.75, 2.6, 5.2];
const LIGHT = 0x5ab4ff;
const STILL = new THREE.Vector3();

const GATHER = {
  look: LOOK.SPARK,
  color: [1.2, 3, 5],
  alpha: 1,
  size: 0.14,
  growth: 0,
  gravity: 0,
  drag: 0,
  life: 0.2,
};
const SHARD = {
  look: LOOK.SPARK,
  color: [1, 2.8, 5],
  alpha: 1,
  size: 0.2,
  growth: 0,
  gravity: 0,
  drag: 2.2,
  life: 0.6,
};
const HOOP = {
  look: LOOK.RING,
  color: [1.1, 2.6, 4.4],
  alpha: 0.9,
  size: 1.8,
  growth: 2.6,
  gravity: 0,
  drag: 0,
  life: 0.35,
};

// A ray that has to charge up, goes through everything in its way and leaves
// a tunnel behind.
function createDrillBeam(kit) {
  const { gunnery, world, terrain, bolts, particles, lights, effects, sounds } =
    kit;
  const start = new THREE.Vector3();
  const end = new THREE.Vector3();
  const spot = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const seed = Math.random();
  let glow = 0;
  // The places along the beam that are still to be bored: x, y, z of each.
  const bores = [];

  // Plans the tunnel along the ray. Returns how far the beam gets.
  function plan(first) {
    for (let t = first; t < RANGE; t += BORE_STEP) {
      spot.copy(start).addScaledVector(gunnery.forward, t).floor();
      const material = getVoxel(world, spot.x, spot.y, spot.z);
      if (SOLID[material] === 1 && DESTRUCTIBLE[material] === 0) return t;
      bores.push(spot.x, spot.y, spot.z);
    }
    return RANGE;
  }

  function bore() {
    const next = bores.splice(0, BLASTS_PER_STEP * 3);
    for (let i = 0; i < next.length; i += 3) {
      terrain.blast(next[i], next[i + 1], next[i + 2], BORE, {
        heat: BORE_HEAT,
        rubble: RUBBLE,
      });
    }
  }

  function throwSparks(reach) {
    for (let t = 6; t < reach; t += 2.5) {
      offset.randomDirection();
      spot
        .copy(start)
        .addScaledVector(gunnery.forward, t)
        .addScaledVector(offset, RADIUS * 0.6);
      particles.emit(
        spot.x,
        spot.y,
        spot.z,
        offset.x * 14,
        offset.y * 14,
        offset.z * 14,
        SHARD,
        1
      );
    }
    for (let t = 4; t < Math.min(reach, 90); t += 13) {
      spot.copy(start).addScaledVector(gunnery.forward, t);
      particles.emit(spot.x, spot.y, spot.z, 0, 0, 0, HOOP, 1 + t * 0.012);
    }
  }

  function gather(charge) {
    offset.randomDirection();
    spot.copy(gunnery.muzzle).addScaledVector(offset, 4.5);
    particles.emit(
      spot.x,
      spot.y,
      spot.z,
      offset.x * -26,
      offset.y * -26,
      offset.z * -26,
      GATHER,
      1
    );
    const flutter = 0.85 + Math.random() * 0.3;
    spot
      .copy(gunnery.muzzle)
      .addScaledVector(gunnery.forward, 0.4 + charge * 0.6);
    bolts.add(
      BOLT.COMET,
      spot,
      spot,
      kit.getDrift(),
      lerp(0.2, 1.3, charge) * flutter,
      COLOR,
      seed
    );
    lights.flash(spot, LIGHT, 4 * charge, 26, 0.08);
  }

  return {
    fire: function () {
      start.copy(gunnery.muzzle);
      end.copy(start).addScaledVector(gunnery.forward, RANGE);
      const hit = raycastVoxelSegment(world, start, end);
      const reach = hit ? plan(Math.max(0, hit.distance)) : RANGE;
      end.copy(start).addScaledVector(gunnery.forward, reach);
      world.onProjectileStep(start, end);
      gunnery.strike(start, end, DAMAGE, 1, 2.6);
      glow = GLOW_STEPS;
      throwSparks(reach);
      effects.muzzle(start, gunnery.forward, COLOR, 3);
      if (reach < RANGE) effects.pop(end, COLOR, LIGHT, 2);
      sounds.beam(start);
    },
    // `charge` 0..1 is how far the next shot is.
    update: function (charge) {
      if (charge > 0) gather(charge);
      if (bores.length > 0) bore();
      if (glow === 0) return;
      const strength = glow / GLOW_STEPS;
      bolts.add(
        BOLT.BEAM,
        end,
        start,
        STILL,
        RADIUS * Math.pow(strength, 0.7),
        COLOR,
        seed
      );
      spot.lerpVectors(start, end, Math.min(1, 26 / start.distanceTo(end)));
      lights.flash(spot, LIGHT, 9 * strength, 60, 0.05);
      glow--;
    },
  };
}
