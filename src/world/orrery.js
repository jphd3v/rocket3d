import { MAT } from './materials.js';
import { blob, crystalCluster, forBox, limb } from './stamps.js';

// Of its rings: how wide and how thick the bands are.
const WIDE = 15;
const THICK = 7;
// Share of a band that is a golden border, and the angle between two marks.
const BORDER = 0.7;
const MARK = Math.PI / 18;
const MARK_WIDTH = 0.026;

// A band around `center` whose axis is `axis`, of old stone with golden borders
// and marks like those of a clock. `gaps` are the [from, to] angles that have
// broken out of it, counted from `start`, a direction across the axis.
function band(center, axis, radius, { noise, start, gaps = [] }) {
  const [ax, ay, az] = axis;
  // Two directions in the plane of the ring.
  const along = start[0] * ax + start[1] * ay + start[2] * az;
  const flat = start.map(function (value, i) {
    return value - axis[i] * along;
  });
  const long = Math.hypot(...flat);
  const [ux, uy, uz] = flat.map(function (value) {
    return value / long;
  });
  const [vx, vy, vz] = [
    ay * uz - az * uy,
    az * ux - ax * uz,
    ax * uy - ay * ux,
  ];
  const reach = radius + THICK;
  // How far the ring gets along each axis of the world.
  const [rx, ry, rz] = axis.map(function (value) {
    return reach * Math.sqrt(1 - value * value) + WIDE / 2 + 1;
  });

  function isBroken(angle, x, y, z) {
    const ragged = noise.noise3(x * 0.12, y * 0.12, z * 0.12) * 0.09;
    return gaps.some(function ([from, to]) {
      const into = (angle - from + Math.PI * 4) % (Math.PI * 2);
      return into > ragged && into < to - from + ragged;
    });
  }

  return {
    minX: center[0] - rx,
    maxX: center[0] + rx,
    minZ: center[2] - rz,
    maxZ: center[2] + rz,
    stamp: function (tile) {
      forBox(
        tile,
        center[0] - rx,
        center[1] - ry,
        center[2] - rz,
        center[0] + rx,
        center[1] + ry,
        center[2] + rz,
        function (x, y, z, index) {
          const dx = x + 0.5 - center[0];
          const dy = y + 0.5 - center[1];
          const dz = z + 0.5 - center[2];
          const off = dx * ax + dy * ay + dz * az;
          if (Math.abs(off) > WIDE / 2) return;
          const out = Math.sqrt(dx * dx + dy * dy + dz * dz - off * off);
          const deep = Math.abs(out - radius);
          if (deep > THICK / 2 || tile.vox[index] !== 0) return;
          const angle = Math.atan2(
            dx * vx + dy * vy + dz * vz,
            dx * ux + dy * uy + dz * uz
          );
          if (isBroken(angle, x, y, z)) return;
          const isBorder = Math.abs(off) > (WIDE / 2) * BORDER;
          const mark = Math.abs(angle / MARK - Math.round(angle / MARK)) * MARK;
          if (isBorder || (mark < MARK_WIDTH && deep > THICK / 2 - 1.2)) {
            tile.vox[index] = MAT.BONE;
            return;
          }
          const wear = noise.noise3(x * 0.05, y * 0.05, z * 0.05);
          tile.vox[index] = wear > 0.24 ? MAT.MOSS : MAT.MARBLE;
        }
      );
    },
  };
}

function tilted(angle, turn) {
  const flat = Math.sin(angle);
  return [flat * Math.cos(turn), Math.cos(angle), flat * Math.sin(turn)];
}

// A machine of stone rings, as large as a hill, around a crystal sun. Each of the
// `planets` { turn, material } sits on the level ring, whose radius is `radius`.
//
// options: noise, random, radius, planets
export function orrery(center, { noise, random, radius, planets }) {
  const [cx, cy, cz] = center;
  const ecliptic = tilted(0.41, 0.6);
  const features = [
    band(center, [0, 1, 0], radius, { noise: noise, start: [1, 0, 0] }),
    band(center, tilted(Math.PI / 2, 0.36), radius * 0.88, {
      noise: noise,
      start: [0, 1, 0],
      gaps: [[0.5, 1.05]],
    }),
    band(center, ecliptic, radius * 0.75, {
      noise: noise,
      start: [1, 0, 0],
      gaps: [[2.1, 2.5]],
    }),
    band(center, tilted(1.12, 3.4), radius * 0.56, {
      noise: noise,
      start: [0, 1, 0],
      gaps: [[3.6, 4.5]],
    }),
  ];
  const arm = radius * 0.75;
  for (const way of [-1, 1]) {
    const end = ecliptic.map(function (value, i) {
      return center[i] + value * way * arm;
    });
    features.push(
      limb(
        [
          [...center, 3],
          [...end, 2],
        ],
        { material: MAT.BONE }
      )
    );
  }
  features.push(
    blob(center, [13, 13, 13], {
      noise: noise,
      bump: 0.1,
      material: MAT.CRYSTAL_GOLD,
    })
  );
  // Rays in all directions, evenly spread.
  for (let i = 0; i < 18; i++) {
    const up = 1 - (2 * i + 1) / 18;
    const turn = i * 2.4;
    const flat = Math.sqrt(1 - up * up);
    const way = [flat * Math.cos(turn), up, flat * Math.sin(turn)];
    features.push(
      ...crystalCluster(
        [cx + way[0] * 9, cy + way[1] * 9, cz + way[2] * 9],
        way,
        18 + random() * 14,
        1,
        MAT.CRYSTAL_GOLD,
        random,
        0.16
      )
    );
  }
  for (const { turn, material } of planets) {
    const at = [
      cx + Math.cos(turn) * radius,
      cy + 10,
      cz + Math.sin(turn) * radius,
    ];
    features.push(
      blob(at, [8, 8, 8], { noise: noise, bump: 0.08, material: material })
    );
  }
  return features;
}
