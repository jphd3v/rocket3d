import { lerp } from '../math.js';
import { MAT } from './materials.js';
import { crystalCluster, limb, prism, spike, waterfall } from './stamps.js';

const PAD_ROOM = 46;
const PILLAR_ROOM = 70;
const SHAFT_ROOM = 26;
const FALL_SPACING = 90;

// Whether a seam of MAT.VEIN runs through the rock at a place: thin, crooked, and
// with gaps. `width` says how thick.
export function isVeinAt(noise, x, y, z, width = 0.021) {
  const n = noise.noise3(x * 0.017, y * 0.021, z * 0.017);
  if (n > 0.16 || n < -0.16) return false;
  const crook = noise.noise3(x * 0.08, y * 0.08, z * 0.08) * 0.13;
  return Math.abs(n + crook) < width;
}

// Furnishes the caverns of a level.
//
// options: noise, random, caves (from createCaves), shafts, pads, and the
// lists `carves` and `stamps` of the generator that features are added to
export function createCaveFeatures(options) {
  const { noise, random, caves, shafts, pads, carves, stamps } = options;
  const { castRock, density } = caves;

  function somewhereIn(cave, spread) {
    const angle = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * spread;
    return [
      cave.x + Math.cos(angle) * cave.rx * r,
      cave.z + Math.sin(angle) * cave.rz * r,
    ];
  }

  function nearShaft(x, z) {
    return shafts.some(function (shaft) {
      return Math.hypot(x - shaft.x, z - shaft.z) < shaft.r + SHAFT_ROOM;
    });
  }

  function nearPad(x, z, room) {
    return pads.some(function (pad) {
      return Math.hypot(x - pad.x, z - pad.z) < room;
    });
  }

  // Dripstone and pillars join the rock before painting, so they carry on its
  // layers and moss.
  function pickRock() {
    return MAT.STONE;
  }

  function dripstone(cave, count) {
    const look = { noise: noise, pick: pickRock };
    for (let i = 0; i < count; i++) {
      const [x, z] = somewhereIn(cave, 0.9);
      if (nearPad(x, z, PAD_ROOM)) continue;
      const top = castRock(x, cave.y, z, 1);
      const bottom = castRock(x, cave.y, z, -1);
      const room = top - bottom;
      if (top < 0 || bottom < 0 || room < 40 || density(cave.y) > 0) continue;
      const length = (0.14 + random() * random() * 0.5) * room;
      const radius = 3 + length * 0.13;
      if (!nearShaft(x, z)) {
        carves.push(spike([x, top + 5, z], length + 5, radius, look));
      }
      if (random() < 0.45) {
        carves.push(
          spike([x, bottom - 4, z], -(length * 0.6 + 4), radius * 1.15, look)
        );
      }
    }
  }

  function pillars(cave, count, thickness) {
    for (let i = 0; i < count; i++) {
      const [x, z] = somewhereIn(cave, 0.84);
      if (nearShaft(x, z) || nearPad(x, z, PILLAR_ROOM)) continue;
      const top = castRock(x, cave.y, z, 1);
      const bottom = castRock(x, cave.y, z, -1);
      if (top < 0 || bottom < 0 || top - bottom < 60) continue;
      const r = thickness * (1 + random() * 1.17);
      const lean = (random() - 0.5) * 22;
      const points = [0, 0.14, 0.34, 0.6, 0.84, 1].map(function (t) {
        const flare = Math.pow(Math.abs(t - 0.45) / 0.55, 2.4);
        return [
          x + Math.sin(t * Math.PI) * lean,
          lerp(bottom - 6, top + 6, t),
          z + Math.sin(t * Math.PI) * lean * 0.6,
          r * (0.8 + flare * 1.9),
        ];
      });
      carves.push(limb(points, { material: MAT.STONE, noise: noise, bump: 4 }));
    }
  }

  // Bundles of six-sided basalt columns stand in a liquid at height `level`
  // like broken organ pipes.
  function basaltColumns(cave, count, level) {
    for (let i = 0; i < count; i++) {
      const [x, z] = somewhereIn(cave, 0.86);
      const bottom = castRock(x, cave.y, z, -1);
      if (bottom < 0 || density(cave.y) > 0) continue;
      const tall = 10 + random() * random() * 58;
      for (let k = 0; k < 7; k++) {
        const angle = (k / 6) * Math.PI * 2;
        const step = k === 0 ? 0 : 9.4;
        carves.push(
          prism(
            [
              x + Math.cos(angle) * step,
              bottom - 8,
              z + Math.sin(angle) * step,
            ],
            Math.max(6, level - bottom) + 8 + tall * (0.45 + random() * 0.55),
            5.4,
            MAT.BASALT
          )
        );
      }
    }
  }

  // Roots of a forest above that break through the roof.
  function roots(cave, count) {
    for (let i = 0; i < count; i++) {
      const [x, z] = somewhereIn(cave, 0.85);
      const top = castRock(x, cave.y, z, 1);
      if (top < 0 || nearShaft(x, z)) continue;
      const reach = 40 + random() * 80;
      const r = 2.5 + random() * 4;
      const points = [];
      let ax = x;
      let az = z;
      for (let k = 0; k <= 7; k++) {
        points.push([ax, top + 8 - (k / 7) * reach, az, r * (1 - k / 9)]);
        ax += (random() - 0.5) * 17;
        az += (random() - 0.5) * 17;
      }
      stamps.push(
        limb(points, { material: MAT.BARK, noise: noise, bump: 1.5 })
      );
    }
  }

  // Crystals grow out of the floor below or the roof above an open point.
  function crystals(x, y, z, up, size, count, material) {
    const at = castRock(x, y, z, up ? -1 : 1);
    if (at < 0) return;
    stamps.push.apply(
      stamps,
      crystalCluster(
        [x, at + (up ? -3 : 3), z],
        [0, up ? 1 : -1, 0],
        size,
        count,
        material,
        random
      )
    );
  }

  // Falls that drop from the roof straight into a liquid at height `level`.
  function roofFalls(cave, count, width, level, material) {
    const placed = [];
    for (let i = 0; i < 400 && placed.length < count; i++) {
      const [x, z] = somewhereIn(cave, 0.8);
      const isCrowded = placed.some(function (p) {
        return Math.hypot(p[0] - x, p[1] - z) < FALL_SPACING;
      });
      if (isCrowded || nearShaft(x, z)) continue;
      const top = castRock(x, cave.y, z, 1);
      if (top < 0 || castRock(x, cave.y, z, -1) > level - 5) continue;
      placed.push([x, z]);
      const angle = random() * Math.PI * 2;
      stamps.push(
        waterfall(
          [x, top + 2, z],
          [Math.cos(angle), Math.sin(angle)],
          width * (0.7 + random() * 0.6),
          level - 2,
          material
        )
      );
    }
  }

  // Streams over the rim of a shaft into a liquid at height `level`. `top` is
  // the height of the land above, and `rims` holds [angle, width] of each.
  function rimFalls(shaft, top, level, rims) {
    for (const [angle, width] of rims) {
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);
      let r = shaft.r - 30;
      for (; r < shaft.r + 50; r++) {
        caves.column(shaft.x + dx * r, shaft.z + dz * r);
        if (density(top - 12) > 0) break;
      }
      const lip = [shaft.x + dx * (r + 1), top - 7, shaft.z + dz * (r + 1)];
      stamps.push(waterfall(lip, [-dx, -dz], width, level - 2));
    }
  }

  return {
    somewhereIn: somewhereIn,
    nearShaft: nearShaft,
    dripstone: dripstone,
    pillars: pillars,
    basaltColumns: basaltColumns,
    roots: roots,
    crystals: crystals,
    roofFalls: roofFalls,
    rimFalls: rimFalls,
  };
}
