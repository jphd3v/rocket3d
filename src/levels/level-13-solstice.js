import { lerp, smoothstep } from '../math.js';
import { createCaveFeatures, isVeinAt } from '../world/cave-features.js';
import { createCaves } from '../world/caves.js';
import {
  baobab,
  cactus,
  candelabra,
  datePalm,
  dragonTree,
  tajinaste,
} from '../world/exotic-trees.js';
import { MAT } from '../world/materials.js';
import {
  createNoise,
  createRandom,
  hash1,
  hashSeed,
  smax,
  smin,
} from '../world/noise.js';
import {
  bridgeTowers,
  broadTree,
  createOpenLand,
  palm,
  pine,
} from '../world/open-land.js';
import { orrery } from '../world/orrery.js';
import {
  CARVE,
  creepers,
  crystalCluster,
  forBox,
  ivy,
  landingPad,
  limb,
  sprouts,
} from '../world/stamps.js';
import { giantTree, hollowOut } from '../world/trees.js';

const SIZE = { x: 1024, y: 384, z: 1024 };
const MIDDLE = 512;

// Four valleys lie around a well in the middle of the world, one for each season,
// and over the well hangs the machine that turns them. All four are built on the
// same plan, so that no side has a better start: `place` below puts it into
// each of them.
const SPRING = 0;
const SUMMER = 1;
const AUTUMN = 2;
const WINTER = 3;
const SEASONS = [SPRING, SUMMER, AUTUMN, WINTER];

// A place in the plan of a season in world coordinates: `out` from the middle
// of the world and `side` across.
function place(season, out, side = 0) {
  const angle = (season + 0.5) * (Math.PI / 2);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [MIDDLE + c * out - s * side, MIDDLE + s * out + c * side];
}

// The yaw of a ship that looks from there to the middle.
function yawIn(season) {
  const [x, z] = place(season, 1);
  return Math.atan2(MIDDLE - x, MIDDLE - z);
}

const GROUND = 150;
const HUB = 138;
const VALLEY = { out: 305, r: 166 };
const NECK = 80;
const WELL = 60;
const DEEP_Y = 50;
const LAKE_Y = 162;
const LAKE_R = 84;
const POND = { out: 114, r: 24, y: 147 };
const HEART = {
  x: MIDDLE,
  y: 78,
  z: MIDDLE,
  rx: 152,
  ry: 54,
  rz: 152,
  floor: 32,
};
const MACHINE = { y: 262, radius: 124 };
// The landmark of each valley stands here.
const MARK = 380;
const PAD_OUT = 258;
const PAD_Y = 172;
// Rocks in every valley: out, side, radius, height of their top.
const ROCKS = [
  [232, 92, 13, 238],
  [250, -98, 16, 262],
  [334, 112, 20, 286],
  [366, -112, 14, 244],
  [420, 74, 17, 268],
];
// Out of the cave below the well, under the valley, and back up into it through
// the cliff at its end: out, height, side, radius.
const LOOP = [
  [70, 78, 0, 44],
  [180, 74, 0, 32],
  [300, 84, 8, 29],
  [410, 94, 4, 29],
  [492, 120, -20, 31],
  [524, 166, -46, 32],
  [496, 210, -62, 32],
  [424, 226, -58, 40],
];
const LOOPS = SEASONS.map(function (season) {
  return LOOP.map(function ([out, y, side, r]) {
    const [x, z] = place(season, out, side);
    return [x, y, z, r];
  });
});
// Through the ridges from season to season.
const GATE_Y = 200;
const GATES = SEASONS.map(function (season) {
  const from = place(season, 292, 96);
  const to = place((season + 1) % 4, 292, -96);
  return [
    [from[0], GATE_Y, from[1], 40],
    [to[0], GATE_Y, to[1], 40],
  ];
});
const TINTS = [
  [1.6, 0.8, 1.2],
  [0.8, 1.5, 1.0],
  [1.7, 1.0, 0.45],
  [0.7, 1.2, 1.7],
];
// Each leads to the opposite time of the year.
const PORTALS = [
  [SPRING, AUTUMN],
  [SUMMER, WINTER],
].map(function (pair) {
  return {
    ends: pair.map(function (season) {
      const [x, z] = place(season, 330, -62);
      return { position: [x, 198, z], yaw: yawIn(season) + Math.PI };
    }),
    radius: 12,
    tint: TINTS[pair[1]],
  };
});
const PADS = SEASONS.map(function (season) {
  const [x, z] = place(season, PAD_OUT);
  return { x: x, y: PAD_Y, z: z, radius: 13 };
});
// More pads, hidden in the tunnels under the valleys. They are stamped last, so
// that nothing else depends on them.
const NOOKS = SEASONS.map(function (season) {
  const [x, z] = place(season, 408, 4);
  return { x: x, y: 64, z: z, radius: 13 };
});
const LAKES = [SUMMER, WINTER].map(function (season) {
  const [x, z] = place(season, VALLEY.out + 10);
  return { x: x, z: z, r: LAKE_R, y: LAKE_Y, season: season };
});
const PONDS = SEASONS.map(function (season) {
  const [x, z] = place(season, POND.out);
  return { x: x, z: z, r: POND.r, y: POND.y, season: season };
});
const POOLS = LAKES.concat(PONDS);
// The hill of autumn is a kiln with an open top and a door.
const KILN = { r: 46, top: 262, mouth: 17, lavaY: 170 };
const [KILN_X, KILN_Z] = place(AUTUMN, MARK);

const TOWERS = SEASONS.flatMap(function (season) {
  return ROCKS.map(function ([out, side, r, top]) {
    const [x, z] = place(season, out, side);
    return { x: x, z: z, r: r, top: top, season: season };
  });
});
// A needle of rock stands in the lake of summer, with a gate through its foot.
const [NEEDLE_X, NEEDLE_Z] = place(SUMMER, MARK);
TOWERS.push({ x: NEEDLE_X, z: NEEDLE_Z, r: 36, top: 312, season: SUMMER });

function away(x, z, to) {
  return Math.hypot(x - to.x, z - to.z);
}

function createGenerator() {
  const noise = createNoise('solstice:rocket3d-review');
  const random = createRandom(hashSeed('solstice-features:rocket3d-review'));
  const carves = [];
  const stamps = [];

  // Of the current column: its season, distance over the edge of the open land,
  // the height of its ground, and of the rock beside it.
  let px = 0;
  let pz = 0;
  let season = SPRING;
  let over = 0;
  let ground = 0;
  let summit = 0;
  let step = 0;
  let calm = 0;
  let kiln = 0;
  const near = [];

  const caves = createCaves({
    noise: noise,
    caverns: [HEART],
    tunnels: LOOPS.concat(GATES),
    shafts: [{ x: MIDDLE, z: MIDDLE, r: WELL, from: 90 }],
    top: function () {
      return summit;
    },
    warp: 10,
    hills: 20,
    rough: 15,
    clearings: [],
  });

  function findSeason(x, z) {
    const angle = Math.atan2(z - MIDDLE, x - MIDDLE) / (Math.PI / 2) + 4;
    return Math.floor(angle) % 4;
  }

  function findLand(x, z) {
    const [vx, vz] = place(findSeason(x, z), VALLEY.out);
    const out = Math.hypot(x - MIDDLE, z - MIDDLE);
    const [dx, dz] = [vx - MIDDLE, vz - MIDDLE];
    const t = Math.min(
      1,
      Math.max(0, (x - MIDDLE) * dx + (z - MIDDLE) * dz) / VALLEY.out ** 2
    );
    const neck = Math.hypot(x - MIDDLE - dx * t, z - MIDDLE - dz * t) - NECK;
    over = smin(out - HUB, Math.hypot(x - vx, z - vz) - VALLEY.r, 30);
    over = smin(over, neck, 24);
    ground = lerp(GROUND, 182, smoothstep(HUB, 460, out));
  }

  function column(x, z) {
    px = x;
    pz = z;
    const out = Math.hypot(x - MIDDLE, z - MIDDLE);
    // The middle stays round.
    const free = smoothstep(70, 200, out);
    const wide = noise.fbm2(x * 0.008 + 20, z * 0.008, 3) * 34 * free;
    const bent = noise.fbm2(x * 0.008, z * 0.008 + 60, 3) * 34 * free;
    const ragged = noise.fbm2(x * 0.03, z * 0.03, 3) * 22;
    season = findSeason(
      x + wide * 3 + ragged * 1.6,
      z + bent * 3 - ragged * 1.6
    );
    findLand(x + wide, z + bent);
    over += noise.fbm2(x * 0.02, z * 0.02, 3) * 18 * lerp(0.4, 1, free);
    let hills = noise.fbm2(x * 0.014, z * 0.014, 3) * lerp(6, 26, free);
    if (season === SPRING) {
      // Terraces.
      const tier = (hills + 60) / 7;
      hills = (Math.floor(tier) + smoothstep(0.72, 1, tier % 1)) * 7 - 60;
    }
    ground += hills;
    step = noise.fbm2(x * 0.009 + 31, z * 0.009, 2) * 40;

    const wave = 1 - Math.abs(noise.fbm2(x * 0.007, z * 0.007, 4)) * 2;
    const crag = 1 - Math.abs(noise.fbm2(x * 0.017 + 3, z * 0.017, 3)) * 2;
    const inland = Math.min(x, z, SIZE.x - x, SIZE.z - z) + wide * 0.5;
    const ridge = 236 + wave * wave * 44 + crag * crag * 26;
    const rim = 326 + crag * crag * 56;
    summit = Math.min(
      SIZE.y - 5,
      lerp(ridge, rim, smoothstep(110, 40, inland))
    );

    // No rough ground beside water, or it would hang over the hollows.
    calm = 0;
    for (const pool of POOLS) {
      const off = away(x, z, pool) + wide * 0.15;
      const bank = smoothstep(pool.r + 48, pool.r + 22, off);
      ground = lerp(ground, Math.max(ground, pool.y + 3), bank);
      calm = Math.max(calm, bank);
      const bed = pool.y - (LAKES[1] === pool ? 26 : 13);
      ground = lerp(ground, bed, smoothstep(pool.r + 6, pool.r - 14, off));
    }
    for (const pad of PADS) {
      const flat = smoothstep(42, 20, away(x, z, pad));
      ground = lerp(ground, pad.y - 5, flat);
    }
    // The streams from the ponds into the well.
    if (out < POND.out) {
      const [ax, az] = place(findSeason(x, z), 1);
      const across = Math.abs(
        (x - MIDDLE) * (az - MIDDLE) - (z - MIDDLE) * (ax - MIDDLE)
      );
      ground = lerp(ground, POND.y - 9, smoothstep(22, 11, across));
    }
    kiln = Math.hypot(x - KILN_X, z - KILN_Z);

    near.length = 0;
    for (const tower of TOWERS) {
      if (away(x, z, tower) < tower.r * 2.4 + 14) near.push(tower);
    }
    caves.column(x, z);
  }

  function land(y) {
    const rise = Math.max(0, y - ground + step) / 48;
    const terrace = Math.floor(rise) + smoothstep(0.85, 1, rise % 1);
    let d = smax(over - terrace * 9, ground - y, 18);
    const wear = noise.fbm3(px * 0.021, y * 0.022, pz * 0.021, 3);
    if (d > -70 && d < 45) {
      d += wear * 17 * (1 - 0.85 * calm);
      d += noise.noise3(px * 0.009, y * 0.055, pz * 0.009) * 7 * (1 - calm);
    }
    for (let i = 0; i < near.length; i++) {
      const tower = near[i];
      const up = smoothstep(ground, tower.top, y);
      // Broad feet, a waist and a wider head.
      const girth = 1.5 - 0.75 * smoothstep(0, 0.45, up) + 0.3 * up;
      const lump = wear * Math.min(20, tower.r * 0.9);
      const wall = tower.r * girth - away(px, pz, tower) + lump;
      d = smax(d, smin(tower.top - y, wall, 10), 8);
    }
    if (kiln < KILN.r * 2) {
      const up = smoothstep(ground, KILN.top, y);
      const wall = KILN.r * lerp(1.5, 0.62, Math.sqrt(up)) - kiln + wear * 16;
      d = smax(d, smin(KILN.top - y + wear * 14, wall, 8), 8);
    }
    return d;
  }

  function density(y) {
    const d = smin(caves.density(y), land(y), 12);
    return Math.max(Math.min(d, (summit - y) * 6), 8 - y);
  }

  const { castRock, groundAt, cliffFall } = createOpenLand({
    column: column,
    density: density,
    top: function () {
      return summit;
    },
    height: SIZE.y,
  });

  let strata = 0;
  let patch = 0;
  function paintColumn(x, z) {
    column(x, z);
    strata = noise.noise2(x * 0.011, z * 0.011) * 18;
    patch = noise.fbm2(x * 0.03, z * 0.03, 2);
  }

  function paintBelow(y, depth, steep) {
    if (isVeinAt(noise, px, y, pz)) return MAT.VEIN;
    if (depth <= 1 && steep <= 3 && y > DEEP_Y && patch > -0.1) return MAT.MOSS;
    return hash1(Math.floor((y + strata) / 9)) < 0.5
      ? MAT.STONE_DARK
      : MAT.BASALT;
  }

  function paintGreen(y, depth, steep, roof) {
    if (depth === 0 && steep <= 3) {
      // Fallen petals.
      return season === SPRING && patch > 0.12 ? MAT.BLOSSOM : MAT.GRASS;
    }
    if (depth <= 2 && steep <= 3) return MAT.DIRT;
    const cover = noise.noise3(px * 0.024, y * 0.03, pz * 0.024);
    if (roof && cover > -0.05) return MAT.MOSS;
    if (depth <= 1 && cover > (steep <= 5 ? -0.1 : 0.16)) return MAT.MOSS;
    if (season === SUMMER) return MAT.STONE;
    const roll = hash1(Math.floor((y + strata) / 8));
    return roll < 0.35 ? MAT.CLAY_CREAM : MAT.STONE_LIGHT;
  }

  function paintAutumn(y, depth, steep) {
    if (kiln < KILN.r * 1.4 && y > LAKE_Y - 14) {
      const crack = noise.noise3(px * 0.05, y * 0.05, pz * 0.05);
      if (depth <= 1 && crack > 0.34) return MAT.MAGMA_ROCK;
      if (steep > 3 || kiln < KILN.mouth + 8) return MAT.BASALT;
    }
    if (depth === 0 && steep <= 3) return MAT.DRY_GRASS;
    if (depth <= 2 && steep <= 3) return MAT.DIRT;
    const roll = hash1(Math.floor((y + strata) / 6));
    if (roll < 0.3) return MAT.CLAY_CREAM;
    return roll < 0.68 ? MAT.CLAY_ORANGE : MAT.CLAY_RED;
  }

  function paintWinter(y, depth, steep, roof) {
    if (!roof && steep <= 2 && depth < 4 && y > LAKE_Y - 8) return MAT.SNOW;
    const ice = noise.noise3(px * 0.013, y * 0.012, pz * 0.013) + patch * 0.3;
    if (ice > 0.02) return y < 206 + strata ? MAT.DEEP_ICE : MAT.ICE;
    return hash1(Math.floor((y + strata) / 13)) < 0.5
      ? MAT.STONE_DARK
      : MAT.BASALT;
  }

  function paint(y, depth, steep, roof) {
    if (y < 3) return MAT.BEDROCK;
    if (y < 128 + patch * 20) return paintBelow(y, depth, steep);
    if (season === WINTER) return paintWinter(y, depth, steep, roof);
    if (season === AUTUMN) return paintAutumn(y, depth, steep);
    for (const pool of POOLS) {
      const isShore = y < pool.y + 3 && away(px, pz, pool) < pool.r + 14;
      if (isShore && depth < 4) return MAT.SAND;
    }
    return paintGreen(y, depth, steep, roof);
  }

  const features = createCaveFeatures({
    noise: noise,
    random: random,
    caves: { castRock: castRock, density: density, column: column },
    shafts: [{ x: MIDDLE, z: MIDDLE, r: WELL }],
    // Room for the ways out of the cave.
    pads: SEASONS.map(function (each) {
      const [x, z] = place(each, 112);
      return { x: x, z: z };
    }),
    carves: carves,
    stamps: stamps,
  });
  features.dripstone(HEART, 34);
  features.pillars(HEART, 7, 7);

  // Four arms of rock hold the machine over the well.
  for (const each of SEASONS) {
    const turn = each * (Math.PI / 2);
    const arm = [
      [186, 196, 26],
      [160, 232, 17],
      [136, 256, 11],
      [MACHINE.radius - 2, MACHINE.y, 7],
    ].map(function ([out, y, r]) {
      return [
        MIDDLE + Math.cos(turn) * out,
        y,
        MIDDLE + Math.sin(turn) * out,
        r,
      ];
    });
    carves.push(limb(arm, { material: MAT.STONE, noise: noise, bump: 5 }));
  }
  const gems = [
    MAT.CRYSTAL_PINK,
    MAT.CRYSTAL_GREEN,
    MAT.CRYSTAL_GOLD,
    MAT.CRYSTAL_CYAN,
  ];
  stamps.push(
    ...orrery([MIDDLE, MACHINE.y, MIDDLE], {
      noise: noise,
      random: random,
      radius: MACHINE.radius,
      planets: SEASONS.map(function (each) {
        return { turn: (each + 0.5) * (Math.PI / 2), material: gems[each] };
      }),
    })
  );

  const bridges = bridgeTowers(TOWERS, {
    count: 8,
    low: 206,
    noise: noise,
    random: random,
  });
  carves.push(...bridges.carves);
  stamps.push(...bridges.stamps);

  // The kiln: hollow, with a door towards the middle and one across.
  const flue = [KILN_X, KILN.lavaY - 14, KILN_Z, KILN.mouth + 8];
  const doors = [place(AUTUMN, MARK - 78, 10), place(AUTUMN, MARK + 10, 84)];
  const hollow = { mode: CARVE, noise: noise, bump: 3 };
  stamps.push(
    limb([flue, [KILN_X, KILN.top + 24, KILN_Z, KILN.mouth]], hollow)
  );
  for (const [x, z] of doors) {
    stamps.push(
      limb(
        [
          [KILN_X, 196, KILN_Z, 15],
          [x, 202, z, 17],
        ],
        hollow
      )
    );
  }

  // Through the needle, and streams from its head into the lake.
  const gate = [place(SUMMER, MARK - 70), place(SUMMER, MARK + 70)];
  carves.push(
    limb(
      gate.map(function ([x, z]) {
        return [x, 194, z, 19];
      }),
      { mode: CARVE, noise: noise, bump: 4 }
    )
  );
  for (let i = 0; i < 3; i++) {
    const turn = 1.4 + i * 2.1;
    const way = [Math.cos(turn), Math.sin(turn)];
    const fall = cliffFall([NEEDLE_X, NEEDLE_Z], way, 60, 14, LAKE_Y - 2);
    if (fall) stamps.push(fall);
  }

  // The great tree of spring, hollow and lit from inside.
  function onLand(x, z) {
    return groundAt(x, z, 236);
  }
  const [treeX, treeZ] = place(SPRING, MARK);
  const tree = giantTree([treeX, onLand(treeX, treeZ), treeZ], {
    noise: noise,
    random: random,
    height: 122,
    radius: 22,
    sway: 0.2,
    branches: 9,
    levels: 2,
    roots: 11,
    rootLength: 60,
    leafSize: 21,
    leafy: 0.95,
    accent: -0.8,
    blossom: MAT.BLOSSOM,
    groundAt: onLand,
  });
  stamps.push(
    ...tree.features,
    ...hollowOut(tree.trunk, {
      noise: noise,
      random: random,
      doors: [
        { at: 1, angle: Math.PI * 1.25 },
        { at: 2, angle: Math.PI * 0.25 },
        { at: 4, angle: Math.PI * 0.75 },
      ],
      room: 0.74,
      doorSize: 12,
    })
  );

  // The spires of winter, clear ice with a colored heart.
  const [spireX, spireZ] = place(WINTER, MARK);
  for (const [dx, dz, size, count, material] of [
    [0, 0, 128, 11, MAT.CRYSTAL_CYAN],
    [-34, 22, 74, 7, MAT.CRYSTAL_CYAN],
    [30, 30, 62, 6, MAT.CRYSTAL_CYAN],
    [10, -30, 40, 7, MAT.CRYSTAL_PINK],
  ]) {
    const foot = [spireX + dx, LAKE_Y - 20, spireZ + dz];
    stamps.push(
      ...crystalCluster(foot, [0, 1, 0], size, count, material, random, 0.09)
    );
  }

  // Dark ice on the lake and the pond of winter, open in places.
  for (const pool of POOLS) {
    if (pool.season !== WINTER) continue;
    const reach = pool.r + 14;
    stamps.push({
      minX: pool.x - reach,
      maxX: pool.x + reach,
      minZ: pool.z - reach,
      maxZ: pool.z + reach,
      stamp: function (tile) {
        forBox(
          tile,
          pool.x - reach,
          pool.y,
          pool.z - reach,
          pool.x + reach,
          pool.y,
          pool.z + reach,
          function (x, _y, z, index) {
            const crack = Math.abs(noise.noise2(x * 0.017, z * 0.017));
            const hole = noise.noise2(x * 0.024 + 40, z * 0.024);
            if (hole > 0.4 || away(x, z, pool) > reach) return;
            const drift = noise.fbm2(x * 0.02, z * 0.05, 2);
            for (let up = 0; up < 2 + (drift > 0.2 ? 1 : 0); up++) {
              if (tile.vox[index - up] !== 0) continue;
              if (crack < 0.012 && up === 0) continue;
              tile.vox[index - up] = MAT.CLEAR_ICE;
            }
            if (drift > 0.26 && tile.vox[index + 1] === 0) {
              tile.vox[index + 1] = MAT.SNOW;
            }
          }
        );
      },
    });
  }

  // Water runs from the ponds over the rim of the well, and off the cliffs.
  for (const { season: each, x, z } of PONDS) {
    const [dx, dz] = place(each, 1).map(function (value) {
      return MIDDLE - value;
    });
    const fall = cliffFall([x, z], [dx, dz], 80, 22, DEEP_Y - 2);
    if (!fall) continue;
    if (each !== WINTER) {
      stamps.push(fall);
      continue;
    }
    // In winter it has frozen on its way.
    const [lx, ly, lz] = fall.fall.lip;
    for (let k = -14; k <= 14; k += 3.4) {
      const long = 30 + random() * 46;
      const r = 2.6 + random() * 2.4;
      const [sx, sz] = [lx - dz * k, lz + dx * k];
      stamps.push(
        limb(
          [
            [sx - dx * 8, ly, sz - dz * 8, r],
            [sx, ly - 4, sz, r * 1.2],
            [sx + dx * 3, ly - long, sz + dz * 3, 0.8],
          ],
          { material: random() < 0.3 ? MAT.CRYSTAL_CYAN : MAT.ICE }
        )
      );
    }
  }
  for (const each of [SPRING, SUMMER]) {
    for (let i = 0; i < 7; i++) {
      const turn = i * 0.9 + random() * 0.5;
      const [dx, dz] = [Math.cos(turn), Math.sin(turn)];
      const [vx, vz] = place(each, VALLEY.out);
      const from = [vx - dx * 210, vz - dz * 210];
      const wide = 8 + random() * 12;
      const fall = cliffFall(from, [dx, dz], 130, wide, 130);
      if (!fall || fall.fall.lip[1] < 210 || fall.fall.lip[1] > 340) continue;
      stamps.push(fall);
    }
  }

  function isFlat(x, y, z) {
    return (
      Math.abs(groundAt(x + 4, z, y + 8) - y) <= 4 &&
      Math.abs(groundAt(x, z + 4, y + 8) - y) <= 4
    );
  }
  // The way from each landmark to the middle stays free of trees.
  function isOnWay(x, z) {
    const [ax, az] = place(findSeason(x, z), 1);
    const [dx, dz] = [ax - MIDDLE, az - MIDDLE];
    const out = (x - MIDDLE) * dx + (z - MIDDLE) * dz;
    const side = Math.abs((x - MIDDLE) * dz - (z - MIDDLE) * dx);
    return out < 345 && side < 30;
  }
  function plant(x, z, size) {
    const y = groundAt(x, z, 350);
    if (y < POND.y + 3 || y > 336 || !isFlat(x, y, z)) return;
    const look = { noise: noise, random: random };
    if (season === WINTER) {
      if (size > 0.8) return;
      stamps.push(...pine([x, y, z], 14 + size * size * 44, noise, true));
    } else if (season === AUTUMN) {
      if (kiln < KILN.r * 1.6) return;
      Object.assign(look, { accent: -0.9 });
      stamps.push(...broadTree([x, y, z], 13 + size * 22, look));
    } else if (season === SPRING) {
      Object.assign(look, { accent: -0.25, blossom: MAT.BLOSSOM });
      stamps.push(...broadTree([x, y, z], 12 + size * 20, look));
    } else if (y < LAKE_Y + 12) {
      stamps.push(...palm([x, y, z], 17 + size * 16, random));
    } else {
      Object.assign(look, { accent: 0.5 });
      stamps.push(...broadTree([x, y, z], 13 + size * 24, look));
    }
  }
  function isTaken(x, z) {
    return (
      PADS.some(function (pad) {
        return away(x, z, pad) < 34;
      }) ||
      isOnWay(x, z) ||
      PORTALS.some(function ({ ends }) {
        return ends.some(function ({ position }) {
          return Math.hypot(x - position[0], z - position[2]) < 36;
        });
      }) ||
      POOLS.some(function (pool) {
        return away(x, z, pool) < pool.r + 4;
      }) ||
      Math.hypot(x - treeX, z - treeZ) < 44 ||
      Math.hypot(x - spireX, z - spireZ) < 44
    );
  }
  const trees = [];
  for (let i = 0; i < 1900; i++) {
    const x = 46 + random() * (SIZE.x - 92);
    const z = 46 + random() * (SIZE.z - 92);
    const size = random();
    if (noise.fbm2(x * 0.016 + 70, z * 0.016, 2) < -0.02) continue;
    if (isTaken(x, z)) continue;
    plant(x, z, size);
    trees.push({ x: x, z: z });
  }

  // Lamps on the land, in the color of the season.
  for (const each of SEASONS) {
    for (let i = 0; i < 16; i++) {
      const [x, z] = place(each, 190 + random() * 250, (random() - 0.5) * 230);
      const y = groundAt(x, z, 236);
      if (y < LAKE_Y - 30 || y > 226) continue;
      const size = 7 + random() * random() * 22;
      stamps.push(
        ...crystalCluster([x, y - 2, z], [0, 1, 0], size, 5, gems[each], random)
      );
    }
  }
  // Below, each season colors its side of the cave.
  for (let i = 0; i < 74; i++) {
    const [x, z] = features.somewhereIn(HEART, 0.92);
    const size = 9 + random() * random() * 34;
    const material = gems[findSeason(x, z)];
    features.crystals(x, HEART.y, z, random() < 0.6, size, 5, material);
  }
  LOOPS.forEach(function (path, each) {
    for (let i = 1; i < path.length - 1; i++) {
      for (let k = 0; k < 3; k++) {
        const t = (k + random()) / 3;
        const [a, b] = [path[i], path[i + 1]];
        const x = lerp(a[0], b[0], t) + (random() - 0.5) * 32;
        const z = lerp(a[2], b[2], t) + (random() - 0.5) * 32;
        const y = lerp(a[1], b[1], t);
        const up = random() < 0.5;
        features.crystals(x, y, z, up, 8 + random() * 10, 5, gems[each]);
      }
    }
  });

  stamps.push(creepers([MIDDLE, MIDDLE], 130, 146, 376, 0.05));
  for (const { x, z, r, season: each } of TOWERS) {
    if (each === SPRING || each === SUMMER) {
      stamps.push(creepers([x, z], r + 22, 166, SIZE.y - 40, 0.04));
    }
  }
  for (const each of [SPRING, SUMMER]) {
    const [x, z] = place(each, VALLEY.out);
    stamps.push(creepers([x, z], 200, 176, SIZE.y - 40, 0.02));
  }
  growWild();
  for (const { x, y, z, radius } of PADS.concat(NOOKS)) {
    stamps.push(landingPad(x, y, z, radius));
  }

  // What grows between the trees has a chance of its own, so that all the rest
  // stays where it is.
  function growWild() {
    const wild = createRandom(hashSeed('solstice-wild:rocket3d-review'));
    const look = { noise: noise, random: wild };

    // Grows up to `count` plants of a kind on level ground of a season, each
    // with `room` around it.
    function scatter(each, count, room, grow) {
      let left = count;
      for (let i = 0; i < count * 40 && left > 0; i++) {
        const [x, z] = place(each, 150 + wild() * 300, (wild() - 0.5) * 290);
        const isCrowded = trees.some(function (other) {
          return away(x, z, other) < room;
        });
        const isFree = [-room, 0, room].every(function (by) {
          return !isTaken(x + by, z) && !isTaken(x, z + by);
        });
        if (isCrowded || !isFree || findSeason(x, z) !== each) continue;
        const y = groundAt(x, z, 250);
        if (season !== each || kiln < KILN.r * 1.7) continue;
        if (y < LAKE_Y - 8 || y > 236 || !isFlat(x, y, z)) continue;
        stamps.push(...[grow([x, y, z], wild())].flat());
        trees.push({ x: x, z: z });
        left--;
      }
    }
    function field(material, radius, share) {
      return function ([x, y, z]) {
        const options = { material: material, density: share };
        return sprouts([x, z], radius, y - 14, y + 14, options);
      };
    }

    scatter(SPRING, 7, 13, field(MAT.BAMBOO, 15, 0.045));
    scatter(SUMMER, 5, 24, function (at, size) {
      return dragonTree(at, 28 + size * 14, look);
    });
    scatter(SUMMER, 5, 20, function (at, size) {
      return datePalm(at, 22 + size * 12, look);
    });
    scatter(SUMMER, 5, 14, field(MAT.SUNFLOWER, 26, 0.13));
    scatter(SUMMER, 12, 7, function (at, size) {
      return tajinaste(at, 9 + size * 8, look);
    });
    scatter(SUMMER, 7, 10, function (at, size) {
      return candelabra(at, 8 + size * 6, look);
    });
    scatter(AUTUMN, 4, 24, function (at, size) {
      return baobab(at, 36 + size * 16, look);
    });
    scatter(AUTUMN, 22, 8, function (at, size) {
      return cactus(at, 12 + size * 14, look);
    });
    scatter(AUTUMN, 7, 10, function (at, size) {
      return candelabra(at, 8 + size * 6, look);
    });

    for (const [each, amount] of [
      [SPRING, 0.4],
      [SUMMER, 0.36],
    ]) {
      const middle = place(each, VALLEY.out);
      const meadow = { material: MAT.MEADOW, density: 0.045, groves: 0.5 };
      stamps.push(
        sprouts(middle, 170, LAKE_Y - 10, 240, meadow),
        ivy(middle, 175, LAKE_Y, 300, { noise: noise, amount: amount })
      );
    }
  }

  return {
    height: SIZE.y,
    column: column,
    density: density,
    detailAmp: 1.5,
    detail: caves.detail,
    locate: function (x, z) {
      return [x, z];
    },
    paintColumn: paintColumn,
    paint: paint,
    carves: carves,
    stamps: stamps,
  };
}

function square({ x, z }, half) {
  return { x0: x - half, z0: z - half, x1: x + half, z1: z + half };
}

function startOf(season) {
  const [x, z] = place(season, 322);
  return [x, 208, z];
}

function view(season, from, to) {
  const [fx, fz] = place(season, from[0], from[2]);
  const [tx, tz] = place(season, to[0], to[2]);
  return { from: [fx, from[1], fz], to: [tx, to[1], tz] };
}

const MOODS = ['spring', 'summer', 'autumn', 'winter'];
const MACHINE_REACH = 110;

// Each season has a music of its own, and so has the machine between them.
function moodAt(x, z) {
  const [dx, dz] = [x - MIDDLE, z - MIDDLE];
  if (Math.hypot(dx, dz) < MACHINE_REACH) return 'open';
  return MOODS[(Math.floor(Math.atan2(dz, dx) / (Math.PI / 2)) + 4) % 4];
}

const [START_X, START_Y, START_Z] = startOf(SPRING);

export const level13Solstice = {
  id: 'level13',
  name: 'Solstice',
  created: '2026-12-26',
  size: SIZE,
  createGenerator: createGenerator,
  start: { x: START_X, y: START_Y, z: START_Z, yaw: yawIn(SPRING) },
  rivalStarts: [AUTUMN, SUMMER, WINTER].map(startOf),
  pads: PADS.concat(NOOKS),
  // The first two, on opposite sides, are the homes of the teams.
  recommended: {
    mode: 'bases',
    ships: 8,
    weapons: ['fireblaster', 'missile', 'troopers'],
  },
  bases: [
    { name: 'Spring', pad: PADS[SPRING] },
    { name: 'Autumn', pad: PADS[AUTUMN] },
    { name: 'Summer', pad: PADS[SUMMER] },
    { name: 'Winter', pad: PADS[WINTER] },
  ],
  portals: PORTALS,
  winds: LOOPS.map(function (path, season) {
    return { path: path, tint: TINTS[season], strength: 2.4 };
  }).concat(
    GATES.map(function (path, season) {
      return { path: path, tint: TINTS[season], strength: 1.6 };
    }),
    // Up out of the well, through the machine.
    {
      path: [
        [MIDDLE, 74, MIDDLE, 40],
        [MIDDLE, 150, MIDDLE, 34],
        [MIDDLE, 222, MIDDLE, 34],
      ],
      strength: 1.8,
    }
  ),
  vents: [
    {
      x: KILN_X,
      y: KILN.lavaY,
      z: KILN_Z,
      radius: 13,
      height: 150,
      period: 17,
    },
  ],
  veins: {
    heart: [MIDDLE, 60, MIDDLE],
    period: 11,
    reach: 620,
    tint: [1, 0.72, 0.36],
  },
  cover: 0,
  views: [
    view(SPRING, [322, 208, 0], [0, 236, 0]),
    view(SUMMER, [318, 206, 0], [0, 236, 0]),
    view(AUTUMN, [322, 208, 0], [0, 236, 0]),
    view(WINTER, [322, 208, 0], [0, 236, 0]),
    view(SPRING, [200, 196, 40], [380, 214, -10]),
    view(SUMMER, [210, 226, 60], [380, 190, -20]),
    view(AUTUMN, [220, 214, 60], [384, 206, -10]),
    view(WINTER, [210, 200, 50], [384, 196, -10]),
    view(WINTER, [140, 180, 20], [0, 256, 0]),
    view(SUMMER, [160, 190, 0], [0, 110, 0]),
    view(AUTUMN, [80, 76, 40], [0, 200, 0]),
    view(SPRING, [100, 80, -30], [-60, 60, 40]),
    view(SPRING, [292, 204, 90], [292, 200, 400]),
    view(SUMMER, [496, 210, -58], [300, 190, 0]),
    view(AUTUMN, [300, 88, 8], [420, 92, 0]),
    { from: [512, 170, 512], to: [530, 264, 500] },
    { from: [850, 470, 260], to: [470, 170, 560] },
    { from: [512, 900, 520], to: [512, 100, 512] },
  ],
  flyers: [
    { type: 'bird', flocks: 7, minY: 190, maxY: 340 },
    { type: 'butterfly', flocks: 12, minY: 160, maxY: 230 },
    { type: 'firefly', flocks: 10, minY: 60, maxY: 118 },
  ],
  flora: { ferns: 0.05, lanterns: 0.02, strands: 0.05 },
  weather: [
    ['petals', SPRING],
    ['leaves', AUTUMN],
    ['snow', WINTER],
  ].map(function ([kind, season]) {
    const [x, z] = place(season, VALLEY.out + 20);
    return { kind: kind, x: x, z: z, radius: 255 };
  }),
  motes: { color: [1.3, 1.1, 0.7], size: 0.1 },
  palette: {
    STONE: { a: '#8b8f92', b: '#6b7280' },
    STONE_LIGHT: { a: '#dad2c6', b: '#bdb2ae' },
    STONE_DARK: { a: '#4c5474', b: '#383f5c' },
    BASALT: { a: '#423c56', b: '#2e2a40' },
    CLAY_RED: { a: '#a85a48', b: '#8a4440' },
    CLAY_ORANGE: { a: '#cf8450', b: '#b46a44' },
    CLAY_CREAM: { a: '#ecd2ae', b: '#d6b28e' },
    GRASS: { a: '#7aae56', b: '#418a5c' },
    DRY_GRASS: { a: '#eab040', b: '#cc7a30' },
    MOSS: { a: '#5c8e52', b: '#357060' },
    LEAF: { a: '#559a4c', b: '#287458' },
    BLOOM: { a: '#ffa038', b: '#e2502e' },
    BLOSSOM: { a: '#ffc8dc', b: '#f792ba' },
    SAND: { a: '#f0dcb0', b: '#dcc090' },
    VINE: { a: '#669c52', b: '#36785a' },
    FERN: { a: '#74b466', b: '#359078' },
    LANTERN: { a: '#ffd27a', b: '#ff9ac8' },
    BARK: { a: '#8a6250', b: '#5e4244' },
    // The rings of the machine and their borders.
    MARBLE: { a: '#bcc0ba', b: '#8e9a98' },
    BONE: { a: '#e2bd72', b: '#a37a40' },
    CRYSTAL_CYAN: { a: '#c4f0ff', b: '#58b4f4', glow: 0.6 },
    CRYSTAL_PINK: { glow: 1.2 },
    CRYSTAL_GREEN: { glow: 1 },
    CRYSTAL_GOLD: { glow: 2 },
    WATERFALL: { a: '#ffffff', b: '#a6e2ea', glow: 0.12 },
    MAGMA_ROCK: { glow: 1.8 },
  },
  liquids: [
    {
      type: 'lava',
      y: KILN.lavaY,
      bed: 140,
      area: square({ x: KILN_X, z: KILN_Z }, 30),
    },
  ].concat(
    POOLS.map(function (pool) {
      return {
        type: 'water',
        y: pool.season === WINTER ? pool.y - 5 : pool.y,
        bed: pool.y - 30,
        area: square(pool, pool.r + 7),
        shallow: [0.08, 0.66, 0.62],
        deep: [0.01, 0.26, 0.42],
        clarity: 0.06,
      };
    }),
    {
      type: 'water',
      y: DEEP_Y,
      isDeep: true,
      murk: 0.014,
      gloom: 0.01,
      shallow: [0.05, 0.5, 0.56],
      deep: [0.004, 0.1, 0.22],
      clarity: 0.045,
      area: { x0: 0, z0: 0, x1: SIZE.x, z1: SIZE.z },
    }
  ),
  light: {
    sunDirection: [0.62, 0.62, -0.34],
    sunColor: [3.7, 2.95, 2.1],
    skyColor: [0.4, 0.5, 0.82],
    shade: [0.98, 0.94, 1.16],
    bounce: 0.85,
    glow: 2.6,
    floor: [0.05, 0.055, 0.09],
    headlight: 0,
  },
  moodAt: moodAt,
  ambience: {
    echo: 0.35,
    air: 0.6,
    airPitch: 400,
    drips: 0.25,
    depths: 0.03,
    chimes: 0.2,
  },
  atmosphere: {
    zenith: [0.05, 0.16, 0.52],
    horizon: [0.88, 0.52, 0.42],
    nadir: [0.24, 0.2, 0.32],
    stars: 0.35,
    planet: {
      place: [-0.62, 0.42, 0.5, 0.2],
      light: [1.5, 1.05, 0.95],
      shade: [0.42, 0.3, 0.62],
    },
    backdrop: {
      y: GROUND,
      near: [0.2, 0.16, 0.34],
      far: [0.62, 0.38, 0.46],
      light: 2,
      peaks: 0.5,
      gaps: 0.15,
      seed: 21,
    },
    sunGlow: [1.0, 0.5, 0.24],
    sunDisc: [40, 28, 16],
    clouds: {
      amount: 0.5,
      scale: 1.2,
      tall: 0.8,
      seed: 9.3,
      shadow: 1,
      light: [2.3, 1.55, 1.2],
      shade: [0.4, 0.36, 0.72],
    },
    fog: {
      base: 0.00016,
      low: 0.0005,
      y: 160,
      falloff: 50,
      tint: [1.04, 0.98, 1.0],
      ambient: 0.6,
      sun: 0.5,
    },
    exposure: 0.74,
    bloom: 0.15,
    grade: [1.1, 1.0],
  },
};
