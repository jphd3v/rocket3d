import { clamp, lerp } from '../math.js';
import { MAT } from './materials.js';
import { blob, creepers, limb, spike, waterfall } from './stamps.js';

const CLIFF = 50;
const BRIDGE_SPAN = 118;

// Tools for levels under the open sky whose own density field shapes the land.
//
// options:
//   column, density   as in the generator
//   top               how high the current column of land goes
//   height            of the level
export function createOpenLand({ column, density, top, height }) {
  // First solid voxel below (way -1) or above (way 1) an open point, or -1.
  function castRock(x, y, z, way) {
    column(x, z);
    const summit = top();
    while (y > 1 && y < summit - 6) {
      if (density(y) > 0) return y;
      y += way;
    }
    return -1;
  }

  // Highest solid voxel at or below `from`.
  function groundAt(x, z, from = height - 4) {
    column(x, z);
    let y = from;
    while (y > 4 && density(y) <= 0) y -= 4;
    while (y < from && density(y + 1) > 0) y++;
    return y;
  }

  // A stream over the first cliff on the way from a place in direction
  // [dx, dz], or null when there is none within `reach`.
  function cliffFall([x, z], [dx, dz], reach, width, dropTo) {
    for (let gone = 0; gone < reach; gone += 2) {
      const sx = x + dx * gone;
      const sz = z + dz * gone;
      const lip = groundAt(sx, sz);
      if (groundAt(sx + dx * 10, sz + dz * 10, lip + 8) > lip - CLIFF) continue;
      return waterfall([sx, lip + 1, sz], [dx, dz], width, dropTo);
    }
    return null;
  }

  return { castRock: castRock, groundAt: groundAt, cliffFall: cliffFall };
}

// How far a place is from a path of [x, z] points, and how far along it (0..1) the nearest point
// lies.
export function nearPath(path, x, z) {
  let off = Number.POSITIVE_INFINITY;
  let along = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i];
    const bx = path[i + 1][0] - ax;
    const bz = path[i + 1][1] - az;
    const t = clamp(
      ((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz),
      0,
      1
    );
    const distance = Math.hypot(x - ax - bx * t, z - az - bz * t);
    if (distance >= off) continue;
    off = distance;
    along = (i + t) / (path.length - 1);
  }
  return [off, along];
}

// Up to `count` natural bridges with creepers between towers { x, z, top } that
// stand close to each other. No bridge is lower than `low`.
export function bridgeTowers(towers, { count, low, noise, random }) {
  const carves = [];
  const stamps = [];
  for (let i = 0; i < towers.length && carves.length < count; i++) {
    for (let k = i + 1; k < towers.length; k++) {
      const [a, b] = [towers[i], towers[k]];
      const span = Math.hypot(a.x - b.x, a.z - b.z);
      const high = Math.min(a.top, b.top) - 14;
      if (span > BRIDGE_SPAN || high < low + 6) continue;
      const y = lerp(low, high, random());
      const thick = 5 + random() * 4;
      const points = [0, 0.25, 0.5, 0.75, 1].map(function (t) {
        const bow = Math.sin(t * Math.PI);
        return [
          lerp(a.x, b.x, t),
          y + bow * 9,
          lerp(a.z, b.z, t),
          thick * (1.7 - bow * 0.8),
        ];
      });
      const middle = [(a.x + b.x) / 2, (a.z + b.z) / 2];
      carves.push(limb(points, { material: MAT.STONE, noise: noise, bump: 4 }));
      stamps.push(creepers(middle, span / 2, y - 16, y + 12, 0.07));
      break;
    }
  }
  return { carves: carves, stamps: stamps };
}

// Snow leaves only the rim of each tier green.
export function pine([x, y, z], height, noise, isSnowy = false) {
  const features = [
    limb(
      [
        [x, y - 3, z, height * 0.055 + 0.6],
        [x, y + height * 0.8, z, 0.7],
      ],
      { material: MAT.BARK }
    ),
  ];
  const look = {
    noise: noise,
    pick: function (_, t) {
      return isSnowy && t > 0.24 ? MAT.SNOW : MAT.LEAF;
    },
  };
  for (let i = 0; i < 4; i++) {
    const low = y + height * (0.16 + i * 0.2);
    features.push(
      spike(
        [x, low, z],
        -height * (0.4 - i * 0.03),
        height * (0.25 - i * 0.045),
        look
      )
    );
  }
  return features;
}

// A bent trunk with a star of drooping fronds.
export function palm([x, y, z], height, random) {
  const lean = random() * Math.PI * 2;
  const reach = height * (0.15 + random() * 0.35);
  function trunkAt(t) {
    const out = reach * t * t;
    return [
      x + Math.cos(lean) * out,
      y - 2 + (height + 2) * t,
      z + Math.sin(lean) * out,
      lerp(height * 0.055 + 0.4, 0.8, t),
    ];
  }
  const features = [
    limb([0, 0.35, 0.7, 1].map(trunkAt), { material: MAT.BARK }),
  ];
  const [cx, cy, cz] = trunkAt(1);
  const long = height * 0.42;
  for (let i = 0; i < 8; i++) {
    const angle = ((i + random() * 0.5) / 8) * Math.PI * 2;
    const [dx, dz] = [Math.cos(angle) * long, Math.sin(angle) * long];
    features.push(
      limb(
        [
          [cx, cy, cz, 0.9],
          [cx + dx * 0.5, cy + long * 0.28, cz + dz * 0.5, 1.5],
          [cx + dx, cy - long * 0.25, cz + dz, 0.6],
        ],
        { material: MAT.LEAF }
      )
    );
  }
  return features;
}

// A round crown on a short trunk, green with blossom in it. `accent` is how
// green it is: from -1 all blossom to 1 all leaves. `blossom` is what blooms.
export function broadTree([x, y, z], height, options) {
  const { noise, random, accent = 0.05, blossom = MAT.BLOOM } = options;
  const features = [
    limb(
      [
        [x, y - 3, z, height * 0.07 + 0.6],
        [x + height * 0.08, y + height * 0.6, z, 1],
      ],
      { material: MAT.BARK }
    ),
  ];
  const look = {
    noise: noise,
    bump: 0.4,
    ragged: 0.1,
    pick: function (lx, ly, lz) {
      return noise.noise3(lx * 0.05, ly * 0.05, lz * 0.05) > accent
        ? blossom
        : MAT.LEAF;
    },
  };
  for (let i = 0; i < 3; i++) {
    const turn = (i + random()) * 2.1;
    const r = height * lerp(0.24, 0.32, random());
    const at = [
      x + Math.cos(turn) * height * 0.17,
      y + height * (0.62 + i * 0.1),
      z + Math.sin(turn) * height * 0.17,
    ];
    features.push(blob(at, [r, r * 0.7, r], look));
  }
  return features;
}
