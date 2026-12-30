import { clamp, lerp, smoothstep } from '../math.js';
import { createCaveFeatures } from '../world/cave-features.js';
import { createCaves } from '../world/caves.js';
import { FUNNEL_BEND } from '../world/liquids.js';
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
  nearPath,
  palm,
} from '../world/open-land.js';
import {
  blob,
  creepers,
  crystalCluster,
  landingPad,
  limb,
  prism,
  sprouts,
} from '../world/stamps.js';
import { shipwreck } from '../world/shipwreck.js';
import { temple } from '../world/temple.js';
import { giantTree } from '../world/trees.js';

const SIZE = { x: 1152, y: 384, z: 1152 };
const SEA_Y = 206;
const REEF_Y = 164;
const CLOUDS_Y = 376;

// A whirlpool turns in the middle, over an abyss, and the eye of a storm stands
// above it. Its funnel is open down to the ground, where a ring of pillars
// stands dry. Canyons lead to the abyss from all sides, and the ways into the
// hollow islands start down there.
const ABYSS = { x: 576, z: 560, r: 250, floor: 26 };
const WHIRLPOOL = {
  x: ABYSS.x,
  z: ABYSS.z,
  radius: 236,
  throat: 50,
  depth: SEA_Y - ABYSS.floor,
};
const COURT = 58;
const SUN = [0.36, 0.86, -0.36];
// The hole in the clouds is up where the light comes from.
const HOLE = [
  ABYSS.x + (SUN[0] / SUN[1]) * (CLOUDS_Y - SEA_Y),
  ABYSS.z + (SUN[2] / SUN[1]) * (CLOUDS_Y - SEA_Y),
];
// Paths of [x, z] with their half width and the height of their ground.
const CANYONS = [
  {
    path: [
      [590, 500],
      [560, 360],
      [650, 230],
      [640, 96],
    ],
    half: 44,
    floor: 88,
  },
  {
    path: [
      [650, 560],
      [800, 600],
      [940, 560],
      [1064, 620],
    ],
    half: 46,
    floor: 80,
  },
  {
    path: [
      [520, 590],
      [380, 560],
      [230, 600],
      [86, 560],
    ],
    half: 44,
    floor: 84,
  },
  {
    path: [
      [380, 560],
      [310, 700],
      [280, 830],
    ],
    half: 50,
    floor: 96,
  },
  {
    path: [
      [800, 600],
      [850, 700],
      [860, 760],
    ],
    half: 42,
    floor: 100,
  },
];
const KELP = { x: 270, z: 880, r: 170, floor: 112 };

const GARDEN = {
  x: 270,
  y: 230,
  z: 280,
  rx: 114,
  ry: 86,
  rz: 106,
  floor: 196,
};
const GROTTO = {
  x: 872,
  y: 208,
  z: 884,
  rx: 124,
  ry: 78,
  rz: 116,
  floor: 148,
};
const SANCTUARY = {
  x: 590,
  y: 224,
  z: 846,
  rx: 84,
  ry: 68,
  rz: 66,
  floor: 178,
};
const CAVERNS = [GARDEN, GROTTO, SANCTUARY];
const SHAFTS = [
  { x: 262, z: 268, r: 34, from: 270 },
  { x: 890, z: 866, r: 16, from: 250 },
  { x: 604, z: 838, r: 13, from: 260 },
];
const TEMPLE = { x: 590, y: 62, z: 716, depth: 78 };
const TUNNELS = [
  // Out of the canyons and up into the garden.
  [
    [566, 128, 372, 36],
    [440, 150, 320, 34],
    [330, 188, 290, 38],
  ],
  [
    [232, 128, 580, 36],
    [226, 150, 450, 34],
    [262, 188, 330, 38],
  ],
  // The only dry way out of it.
  [
    [290, 248, 270, 36],
    [400, 256, 190, 32],
    [480, 246, 160, 40],
  ],
  // Into the grotto, and on to the sanctuary.
  [
    [862, 136, 740, 38],
    [868, 164, 830, 42],
  ],
  [
    [1020, 128, 610, 38],
    [1016, 156, 750, 34],
    [920, 184, 850, 42],
  ],
  [
    [872, 226, 884, 38],
    [740, 232, 906, 32],
    [620, 226, 850, 36],
  ],
  [
    [320, 140, 860, 42],
    [450, 150, 880, 34],
    [570, 190, 850, 36],
  ],
  // From the back door of the temple.
  [
    [TEMPLE.x, 84, 818, 24],
    [TEMPLE.x + 4, 112, 880, 28],
    [TEMPLE.x, 176, 850, 34],
  ],
  // Through the island with the tree.
  [
    [752, 240, 190, 48],
    [880, 238, 270, 42],
    [1006, 240, 356, 48],
  ],
];

// Islands of rock: place, thickness at the surface, height of their top.
const ARCH = { x: 880, z: 270, r: 104, top: 292 };
const ISLANDS = [
  { x: GARDEN.x, z: GARDEN.z, r: 150, top: 344 },
  { x: GROTTO.x, z: GROTTO.z, r: 156, top: 318 },
  { x: SANCTUARY.x, z: SANCTUARY.z, r: 116, top: 326 },
  ARCH,
];
const SPAN = [
  [414, 90, 456, 38],
  [438, 206, 476, 29],
  [492, 282, 512, 22],
  [572, 314, 556, 17],
  [654, 290, 604, 20],
  [714, 214, 652, 28],
  [738, 90, 676, 40],
];
// Where the rim of the level is open to the sea: place and half its width. A
// row of needles stands in each.
const GATES = [
  { x: 640, z: 0, half: 92 },
  { x: 1152, z: 620, half: 96 },
  { x: 0, z: 560, half: 92 },
];

// Ships that the whirlpool has caught. The first hangs on a rock at its rim and
// leans into it, the last one was thrown on top of an island.
const REEF = { x: 392, z: 566, r: 19, top: SEA_Y - 20 };
const WRECKS = [
  { x: 402, y: SEA_Y - 15, z: 564, yaw: -0.25, pitch: -0.3, roll: 0.3 },
  { x: 694, z: 640, yaw: 2.2, pitch: 0.1, roll: -0.5 },
  { x: 286, z: 880, yaw: 0.9, roll: 0.35 },
  { x: 856, z: 936, yaw: 2.6, pitch: 0.06, roll: -0.2, isStranded: true },
];

const PADS = [
  { x: 214, y: 214, z: 336, radius: 13 },
  { x: 520, y: 176, z: 180, radius: 13 },
  { x: 756, y: 213, z: 420, radius: 13 },
];
// More pads, in places that take some looking for. They are stamped last, so that
// nothing else depends on them.
const NOOKS = [
  { x: 900, y: 158, z: 868, radius: 13 },
  { x: 842, y: 209, z: 244, radius: 13 },
  { x: 553, y: 155, z: 848, radius: 13 },
  { x: 576, y: 28, z: 576, radius: 13 },
  { x: 912, y: 293, z: 240, radius: 13 },
  { x: 834, y: 318, z: 896, radius: 13 },
];
const START = { x: 320, y: 238, z: 700, yaw: 2.07 };

// Everything winds into the whirlpool on the same spiral, its currents and the
// pillars of rock between them. A spiral is told by the turn at which it meets a
// circle of radius SPIRAL_START.
const SPIRAL = 1.5;
const SPIRAL_START = 170;
const DRIFTS = [-0.14, 1.28, 4.18];
const ARMS = [0.57, 2.73, 5.12];

// The turn of a spiral at a distance from the whirlpool.
function windAt(turn, away) {
  return turn - SPIRAL * Math.log(away / SPIRAL_START);
}

// How far a place is from the nearest arm of rock, along its circle.
function offArm(x, z) {
  const away = Math.hypot(x - ABYSS.x, z - ABYSS.z);
  const angle = Math.atan2(z - ABYSS.z, x - ABYSS.x);
  let off = Number.POSITIVE_INFINITY;
  for (const arm of ARMS) {
    const turn = angle - windAt(arm, away);
    off = Math.min(off, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))));
  }
  return off * away;
}

// Pillars of rock along the arms, smaller towards the whirlpool. They keep clear
// of the canyons, the islands and each other.
function growTowers() {
  const random = createRandom(hashSeed('maelstrom-towers'));
  const towers = [REEF];
  for (const { x, z, half } of GATES) {
    const [ax, az] = z === 0 ? [1, 0] : [0, 1];
    for (let i = -1; i <= 1; i++) {
      const away = (i * half * 1.3) / 2;
      towers.push({
        x: clamp(x + ax * away, 36, SIZE.x - 36),
        z: clamp(z + az * away, 36, SIZE.z - 36),
        r: 9 + (i + 1) * 2,
        top: 236 + random() * 60,
      });
    }
  }
  for (let i = 0; i < 6000 && towers.length < 52; i++) {
    const x = 110 + random() * (SIZE.x - 220);
    const z = 110 + random() * (SIZE.z - 220);
    const away = Math.hypot(ABYSS.x - x, ABYSS.z - z);
    const r = 11 + random() * 30 * smoothstep(120, 520, away);
    if (offArm(x, z) > 70) continue;
    const isCrowded =
      towers.some(function (tower) {
        return Math.hypot(tower.x - x, tower.z - z) < tower.r + r + 42;
      }) ||
      ISLANDS.some(function (island) {
        return Math.hypot(island.x - x, island.z - z) < island.r + r + 48;
      }) ||
      PADS.some(function (pad) {
        return Math.hypot(pad.x - x, pad.z - z) < r + 46;
      }) ||
      CANYONS.some(function ({ path, half }) {
        return nearPath(path, x, z)[0] < half + r + 6;
      });
    if (isCrowded) continue;
    if (away < 160 + r) continue;
    if (Math.hypot(START.x - x, START.z - z) < r + 60) continue;
    towers.push({ x: x, z: z, r: r, top: 226 + random() * 116 });
  }
  return towers;
}
const TOWERS = growTowers();

const CORALS = [MAT.CLAY_RED, MAT.CLAY_ORANGE, MAT.CLAY_CREAM, MAT.BONE];

// A place on a circle around the whirlpool. `turn` goes from 0 to 1.
function around(turn, r) {
  const angle = turn * Math.PI * 2;
  return [ABYSS.x + Math.cos(angle) * r, ABYSS.z + Math.sin(angle) * r];
}

function createGenerator() {
  const noise = createNoise('maelstrom:rocket3d-review');
  const random = createRandom(hashSeed('maelstrom-features:rocket3d-review'));
  const carves = [];
  const stamps = [];

  // Of the current column: the ground of the sea, and how far it is into the
  // rim of the level.
  let px = 0;
  let pz = 0;
  let ground = 0;
  let rim = 0;
  let crest = 0;
  const near = [];

  const caves = createCaves({
    noise: noise,
    caverns: CAVERNS,
    tunnels: TUNNELS,
    shafts: SHAFTS,
    top: SIZE.y * 2,
    warp: 13,
    hills: 46,
    rough: 18,
    clearings: [PADS[0]],
  });

  function findGround(x, z) {
    const reef = noise.fbm2(x * 0.014 + 7, z * 0.014, 3);
    let y = REEF_Y + reef * 46 + smoothstep(0.2, 0.5, reef) * 22;
    const wood = Math.hypot(x - KELP.x, z - KELP.z) / KELP.r;
    y = lerp(y, KELP.floor + reef * 30, smoothstep(1, 0.72, wood));
    for (const { path, half, floor } of CANYONS) {
      const [off, along] = nearPath(path, x, z);
      const cut = smoothstep(half * 1.35, half * 0.72, off);
      const bed = floor - 26 * (1 - along) + reef * 20;
      y = Math.min(y, lerp(y, bed, cut));
    }
    const deep = Math.hypot(x - ABYSS.x, z - ABYSS.z) / ABYSS.r;
    const slope = smoothstep(0.3, 0.9, deep);
    const pit = lerp(ABYSS.floor, 84, slope) + reef * 30 * slope;
    return Math.min(y, lerp(y, pit, smoothstep(1.1, 0.88, deep)));
  }

  function column(x, z) {
    px = x;
    pz = z;
    const wide = noise.fbm2(x * 0.009 + 20, z * 0.009, 3) * 40;
    const bentX = x + wide;
    const bentZ = z + noise.fbm2(x * 0.009, z * 0.009 + 60, 3) * 40;
    ground = findGround(bentX, bentZ);
    for (const pad of PADS) {
      if (pad === PADS[0]) continue;
      const flat = smoothstep(54, 24, Math.hypot(x - pad.x, z - pad.z));
      ground = lerp(ground, pad.y - 4, flat);
    }

    const border = Math.min(x, z, SIZE.x - 1 - x, SIZE.z - 1 - z);
    rim = 62 + wide * 0.7 - border;
    const crag = 1 - Math.abs(noise.fbm2(x * 0.011 + 3, z * 0.011, 3)) * 2.4;
    crest = 226 + crag * Math.abs(crag) * 140 + Math.max(0, rim) * 0.5;
    for (const gate of GATES) {
      const off = Math.hypot(x - gate.x, z - gate.z);
      const open = smoothstep(gate.half * 1.2, gate.half * 0.9, off);
      // A reef closes the gates below the surface.
      crest = lerp(crest, SEA_Y - 18, open);
    }

    near.length = 0;
    for (const isle of ISLANDS) {
      if (Math.hypot(x - isle.x, z - isle.z) < isle.r * 1.5 + 20) {
        near.push(isle);
      }
    }
    for (const tower of TOWERS) {
      if (Math.hypot(x - tower.x, z - tower.z) < tower.r * 2.4 + 12) {
        near.push(tower);
      }
    }
    caves.column(x, z);
  }

  function land(y) {
    const cliff = rim - Math.max(0, y - SEA_Y) * 0.24;
    let d = smax(ground - y, smin(cliff, crest - y, 14), 16);
    const wear = noise.fbm3(px * 0.024, y * 0.02, pz * 0.024, 3);
    d += wear * 15 * smoothstep(-60, -20, d);
    // Waves have cut a notch around every rock.
    const notch = Math.exp(-(((y - SEA_Y - 1) / 7) ** 2));
    for (let i = 0; i < near.length; i++) {
      const { x, z, r, top } = near[i];
      const off = Math.hypot(px - x, pz - z);
      const foot = lerp(1.34, 1.05, smoothstep(REEF_Y - 30, SEA_Y - 8, y));
      const head = lerp(1.1, 0.7, smoothstep(SEA_Y + 20, top, y));
      const wide = r * Math.min(foot, y > SEA_Y ? head : 9) - notch * 6;
      const lump = wear * Math.min(24, r * 0.75);
      d = smax(d, smin(top - y, wide - off + lump, 12), 6);
    }
    return d;
  }

  function density(y) {
    const d = smin(caves.density(y), land(y), 10);
    return Math.max(d, 8 - y);
  }

  const { castRock, groundAt, cliffFall } = createOpenLand({
    column: column,
    density: density,
    top: function () {
      return SIZE.y - 8;
    },
    height: SIZE.y,
  });

  let strata = 0;
  let coral = 0;
  function paintColumn(x, z) {
    column(x, z);
    strata = noise.noise2(x * 0.011, z * 0.011) * 16;
    coral = noise.noise2(x * 0.024 + 30, z * 0.024);
  }

  function paintSeabed(y, depth, steep) {
    if (y < 52) {
      const melt = noise.noise2(px * 0.03, pz * 0.03);
      const heart = Math.hypot(px - ABYSS.x, pz - ABYSS.z);
      if (heart < COURT) {
        const ring = Math.floor(heart / 7) + (melt > 0.35 ? 1 : 0);
        return ring % 2 === 0 ? MAT.STONE_DARK : MAT.MOSS;
      }
      return heart < 150 && melt > 0.3 ? MAT.MAGMA_ROCK : MAT.BASALT;
    }
    if (depth <= 1 && steep <= 3) {
      if (y > 126 && coral > 0.3) return MAT.MOSS;
      return MAT.SAND;
    }
    const patch = noise.noise3(px * 0.05, y * 0.05, pz * 0.05);
    if (y > 120 && depth <= 1 && patch > 0.24) {
      return CORALS[Math.floor((coral + 1) * 4) % 3];
    }
    if (depth === 0 && y < 150) {
      const isGlowing = hash1(px * 92821 + y * 689287 + pz * 283923) < 0.012;
      if (isGlowing && patch > -0.1) return MAT.GLOWWORM;
    }
    if (depth <= 1 && patch < -0.22) return MAT.MOSS;
    return y < 110 ? MAT.STONE_DARK : MAT.STONE;
  }

  function paint(y, depth, steep, roof) {
    if (y < 3) return MAT.BEDROCK;
    if (y < SEA_Y - 1) return paintSeabed(y, depth, steep);
    if (y < SEA_Y + 5 && depth < 4 && steep <= 5) return MAT.SAND;
    if (y > SEA_Y + 3) {
      if (depth === 0 && steep <= 3) return MAT.GRASS;
      if (depth <= 2 && steep <= 3) return MAT.DIRT;
      const cover = noise.noise3(px * 0.024, y * 0.03, pz * 0.024);
      if (roof && cover > 0) return MAT.MOSS;
      if (depth <= 1 && cover > (steep <= 5 ? -0.05 : 0.2)) return MAT.MOSS;
    }
    const roll = hash1(Math.floor((y + strata) / 10));
    return roll < 0.55 ? MAT.STONE_LIGHT : MAT.STONE;
  }

  const features = createCaveFeatures({
    noise: noise,
    random: random,
    caves: { castRock: castRock, density: density, column: column },
    shafts: SHAFTS,
    pads: [PADS[0]],
    carves: carves,
    stamps: stamps,
  });
  features.dripstone(GARDEN, 14);
  features.dripstone(GROTTO, 26);
  features.dripstone(SANCTUARY, 12);
  features.pillars(GROTTO, 3, 6);

  const bridges = bridgeTowers(TOWERS, {
    count: 5,
    low: SEA_Y + 26,
    noise: noise,
    random: random,
  });
  carves.push(...bridges.carves);
  stamps.push(...bridges.stamps);

  // The great arch over the abyss.
  carves.push(limb(SPAN, { material: MAT.STONE, noise: noise, bump: 11 }));
  stamps.push(creepers([ABYSS.x, ABYSS.z], 170, SEA_Y + 12, SIZE.y - 60, 0.05));
  stamps.push(temple([TEMPLE.x, TEMPLE.y, TEMPLE.z], TEMPLE.depth, noise));

  // The ring of pillars at the bottom of the whirlpool, around a crystal.
  const heart = [ABYSS.x, ABYSS.floor, ABYSS.z];
  stamps.push(prism([heart[0], heart[1] - 6, heart[2]], 9, 15, MAT.STONE_DARK));
  stamps.push(
    ...crystalCluster(heart, [0, 1, 0], 44, 9, MAT.CRYSTAL_CYAN, random)
  );
  for (let i = 0; i < 10; i++) {
    const [x, z] = around(i / 10, 40);
    const isBroken = i % 5 === 3;
    const tall = isBroken ? 14 + random() * 14 : 46;
    stamps.push(prism([x, heart[1] - 6, z], tall + 6, 4.6, MAT.MARBLE));
    if (isBroken) continue;
    stamps.push(prism([x, heart[1] + tall - 3, z], 3, 6.6, MAT.MARBLE));
    if ((i + 1) % 5 === 3) continue;
    const beam = [0, 0.5, 1].map(function (t) {
      const [bx, bz] = around((i + t) / 10, 40);
      return [bx, heart[1] + tall + 3, bz, 4];
    });
    stamps.push(limb(beam, { material: MAT.MARBLE }));
  }

  for (const wreck of WRECKS) {
    const { x, z, isStranded } = wreck;
    const { y = groundAt(x, z, isStranded ? SIZE.y - 8 : SEA_Y) - 4 } = wreck;
    const pose = Object.assign({ noise: noise }, wreck);
    stamps.push(...shipwreck([x, y, z], pose));
  }

  // What is left of a town around the pad on the reef.
  const ruin = PADS[1];
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    const x = ruin.x + Math.cos(angle) * 34;
    const z = ruin.z + Math.sin(angle) * 34;
    const y = groundAt(x, z, SEA_Y);
    const tall = 14 + random() * random() * 44;
    if (random() < 0.25) {
      const turn = random() * Math.PI * 2;
      const end = [x + Math.cos(turn) * 26, y + 5, z + Math.sin(turn) * 26, 4];
      stamps.push(limb([[x, y + 2, z, 4], end], { material: MAT.MARBLE }));
      continue;
    }
    stamps.push(prism([x, y - 6, z], tall + 6, 4.4, MAT.MARBLE));
    stamps.push(prism([x, y + tall - 2, z], 3, 6.4, MAT.MARBLE));
  }

  function branchCoral([x, y, z], size, material) {
    for (let i = 0; i < 6; i++) {
      const turn = i * 1.05 + random();
      const out = size * (0.3 + random() * 0.45);
      const knee = [
        x + Math.cos(turn) * out * 0.8,
        y + size * 0.4,
        z + Math.sin(turn) * out * 0.8,
        size * 0.075,
      ];
      const tip = [
        x + Math.cos(turn) * out,
        y + size * (0.75 + random() * 0.35),
        z + Math.sin(turn) * out,
        0.8,
      ];
      const foot = [x, y - 2, z, size * 0.1];
      stamps.push(limb([foot, knee, tip], { material: material }));
    }
  }
  function tableCoral([x, y, z], size, material) {
    const pick = {
      noise: noise,
      bump: 0.25,
      pick: function () {
        return material;
      },
    };
    stamps.push(
      limb(
        [
          [x, y - 2, z, size * 0.14],
          [x, y + size * 0.5, z, size * 0.09],
        ],
        { material: material }
      ),
      blob([x, y + size * 0.52, z], [size * 0.7, 1.7, size * 0.7], pick),
      blob([x + 3, y + size * 0.8, z], [size * 0.42, 1.5, size * 0.42], pick)
    );
  }
  function tubeCoral([x, y, z], size, material) {
    for (let i = 0; i < 6; i++) {
      const [dx, dz] = [(random() - 0.5) * size, (random() - 0.5) * size];
      const top = [x + dx, y + size * (0.4 + random() * 0.7), z + dz];
      const thick = 1.2 + size * 0.06;
      const foot = [x + dx * 0.4, y - 2, z + dz * 0.4, thick * 0.7];
      stamps.push(limb([foot, [...top, thick * 1.3]], { material: material }));
    }
  }
  const shapes = [branchCoral, branchCoral, tableCoral, tubeCoral];
  for (let i = 0; i < 1500; i++) {
    const x = 90 + random() * (SIZE.x - 180);
    const z = 90 + random() * (SIZE.z - 180);
    const size = 9 + random() * random() * 30;
    const shape = shapes[Math.floor(random() * shapes.length)];
    const kind = noise.noise2(x * 0.012, z * 0.012) + random() * 0.5;
    if (noise.fbm2(x * 0.016 + 70, z * 0.016, 2) < -0.06) continue;
    if (Math.hypot(x - ruin.x, z - ruin.z) < 32) continue;
    const y = groundAt(x, z, SEA_Y - 4);
    if (y < 122 || y > SEA_Y - 6 - size) continue;
    shape([x, y, z], size, CORALS[Math.floor((kind + 1) * 3) % CORALS.length]);
  }

  // Crystals on the walls of the abyss light the way down.
  const glow = [MAT.CRYSTAL_CYAN, MAT.CRYSTAL_PINK, MAT.CRYSTAL_GREEN];
  for (let i = 0; i < 46; i++) {
    const angle = random() * Math.PI * 2;
    const y = 44 + random() * 104;
    const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
    let r = 40;
    for (; r < 330; r += 2) {
      column(ABYSS.x + dx * r, ABYSS.z + dz * r);
      if (density(y) > 0) break;
    }
    const isTemple = dz > 0.4 && Math.abs(dx * r) < 100;
    if (r >= 330 || isTemple) continue;
    stamps.push(
      ...crystalCluster(
        [ABYSS.x + dx * (r + 3), y, ABYSS.z + dz * (r + 3)],
        [-dx, 0.35, -dz],
        9 + random() * random() * 26,
        6,
        glow[Math.floor(random() * 3)],
        random
      )
    );
  }
  const gardens = [
    [GARDEN, 9, 22, MAT.CRYSTAL_GREEN],
    [GROTTO, 34, 32, MAT.CRYSTAL_CYAN],
    [GROTTO, 12, 24, MAT.CRYSTAL_PINK],
    [SANCTUARY, 16, 26, MAT.CRYSTAL_GOLD],
  ];
  for (const [place, count, tall, material] of gardens) {
    for (let i = 0; i < count; i++) {
      const [x, z] = features.somewhereIn(place, 0.92);
      const size = 8 + random() * random() * tall;
      features.crystals(x, place.y, z, random() < 0.6, size, 5, material);
    }
  }
  // Lamps on the stairs and in the hall of the temple.
  for (const [dx, dz] of [
    [-56, -10],
    [56, -10],
    [-33, 4],
    [33, 4],
    [-20, 60],
    [20, 84],
  ]) {
    const foot = [TEMPLE.x + dx, TEMPLE.y - 2, TEMPLE.z + dz];
    stamps.push(
      ...crystalCluster(foot, [0, 1, 0], 14, 6, MAT.CRYSTAL_GOLD, random)
    );
  }
  for (const path of TUNNELS) {
    for (const [x, y, z] of path) {
      features.crystals(x + 9, y, z - 7, true, 13, 5, MAT.CRYSTAL_CYAN);
    }
  }

  const bed = { material: MAT.KELP, density: 0.05, groves: 0.62 };
  const sparse = Object.assign({}, bed, { density: 0.02 });
  stamps.push(sprouts([KELP.x, KELP.z], KELP.r * 0.95, 70, 150, bed));
  stamps.push(sprouts([380, 560], 120, 60, 150, sparse));
  stamps.push(sprouts([870, 590], 150, 60, 150, sparse));
  for (const { x, z, r } of ISLANDS) {
    stamps.push(creepers([x, z], r + 20, SEA_Y + 10, SIZE.y - 40, 0.03));
  }
  for (const { x, z, r } of TOWERS) {
    stamps.push(creepers([x, z], r + 8, SEA_Y + 8, SIZE.y - 40, 0.03));
  }

  // Streams through the hole in the roof of the garden, and off the islands.
  features.rimFalls(SHAFTS[0], 336, SEA_Y, [
    [0.6, 15],
    [2.4, 9],
    [4.1, 11],
  ]);
  for (const { x, z, r } of ISLANDS) {
    for (let i = 0; i < 3; i++) {
      const angle = i * 2.1 + random();
      const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
      const from = [x + dx * r * 0.5, z + dz * r * 0.5];
      const wide = 8 + random() * 10;
      const fall = cliffFall(from, [dx, dz], r, wide, SEA_Y - 2);
      if (fall) stamps.push(fall);
    }
  }

  const summit = groundAt(ARCH.x, ARCH.z, SIZE.y - 8);
  const tree = giantTree([ARCH.x, summit, ARCH.z], {
    noise: noise,
    random: random,
    height: 78,
    radius: 13,
    sway: 0.2,
    branches: 7,
    levels: 2,
    roots: 9,
    rootLength: 50,
    leafSize: 17,
    leafy: 0.9,
    accent: -0.4,
    groundAt: function (x, z) {
      return groundAt(x, z, SIZE.y - 8);
    },
  });
  stamps.push(...tree.features);

  function plant(x, z, from) {
    const y = groundAt(x, z, from);
    if (y < SEA_Y + 2 || y > SIZE.y - 40) return;
    if (Math.abs(groundAt(x + 4, z, y + 8) - y) > 4) return;
    if (Math.abs(groundAt(x, z + 4, y + 8) - y) > 4) return;
    if (y < SEA_Y + 20) {
      stamps.push(...palm([x, y, z], 17 + random() * 15, random));
      return;
    }
    const look = { noise: noise, random: random, accent: 0.42 };
    stamps.push(...broadTree([x, y, z], 11 + random() * 16, look));
  }
  for (let i = 0; i < 1500; i++) {
    const x = 30 + random() * (SIZE.x - 60);
    const z = 30 + random() * (SIZE.z - 60);
    if (noise.fbm2(x * 0.02 + 10, z * 0.02, 2) < -0.12) continue;
    if (Math.hypot(x - ARCH.x, z - ARCH.z) < 40) continue;
    if (Math.hypot(x - PADS[2].x, z - PADS[2].z) < 24) continue;
    plant(x, z, SIZE.y - 8);
  }
  for (let i = 0; i < 50; i++) {
    const [x, z] = features.somewhereIn(GARDEN, 0.9);
    if (Math.hypot(x - PADS[0].x, z - PADS[0].z) < 30) continue;
    plant(x, z, GARDEN.y);
  }
  for (const { x, y, z, radius } of PADS.concat(NOOKS)) {
    stamps.push(landingPad(x, y, z, radius));
  }

  return {
    height: SIZE.y,
    column: column,
    density: density,
    detailAmp: 1.8,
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

// Currents along the canyons into the abyss, one that winds up out of it, and
// winds over the waves that carry ships to the rim.
const STREAM = { tint: [0.5, 1.1, 1.2], strength: 2.2 };
const currents = CANYONS.slice(0, 3).map(function ({ path }) {
  const course = path
    .slice()
    .reverse()
    .map(function ([x, z], i) {
      return [x, 138 - i * 6, z, 40];
    });
  return Object.assign({ path: course }, STREAM);
});
const spiral = [];
for (let i = 0; i <= 12; i++) {
  const angle = i * 0.8;
  // Just behind the wall of the funnel.
  const y = 52 + i * 9;
  const { throat, depth } = WHIRLPOOL;
  const r = throat * Math.pow(depth / (SEA_Y - y), 1 / FUNNEL_BEND) + 42;
  spiral.push([
    ABYSS.x + Math.cos(angle) * r,
    y,
    ABYSS.z + Math.sin(angle) * r,
    32,
  ]);
}
currents.push(Object.assign({ path: spiral }, STREAM));
for (const drift of DRIFTS) {
  const path = [];
  for (let away = 440; away >= 190; away -= 50) {
    const angle = windAt(drift, away);
    path.push([
      ABYSS.x + Math.cos(angle) * away,
      SEA_Y + 34,
      ABYSS.z + Math.sin(angle) * away,
      38,
    ]);
  }
  currents.push({ path: path, tint: [1, 1.15, 1.2], strength: 1.5 });
}

export const level11Maelstrom = {
  id: 'level11',
  name: 'Maelstrom',
  created: '2026-12-25',
  size: SIZE,
  createGenerator: createGenerator,
  start: START,
  rivalStarts: [
    [796, 240, 404],
    [600, 150, 280],
    [516, 236, 524],
  ],
  pads: PADS.concat(NOOKS),
  // The homes come first. Each has one of the others closer than the enemy.
  recommended: {
    mode: 'dogfight',
    ships: 6,
    weapons: ['missile', 'shotgun', 'black-hole'],
  },
  bases: [
    { name: 'Garden', pad: PADS[0] },
    { name: 'Arch', pad: NOOKS[4] },
    { name: 'Whirlpool', pad: NOOKS[3] },
    { name: 'Wreck', pad: NOOKS[5] },
  ],
  portals: [
    {
      ends: [
        { position: [716, 76, 560], yaw: 1.57 },
        { position: [322, 238, 246], yaw: 4.2 },
      ],
      radius: 12,
      tint: [0.5, 1.9, 2.2],
    },
  ],
  winds: currents,
  storm: {
    eye: HOLE,
    radius: 244,
    clouds: CLOUDS_Y,
    gloom: 0.5,
    period: 6.5,
    rods: TOWERS.filter(function ({ top }) {
      return top > 290;
    }).map(function ({ x, z, top }) {
      return [x, top + 6, z];
    }),
    dark: [0.045, 0.06, 0.1],
    middle: [0.13, 0.17, 0.24],
    lit: [1.75, 1.6, 1.35],
  },
  weather: 'rain',
  cover: 1,
  views: [
    { from: [320, 238, 700], to: [576, 190, 560] },
    { from: [440, 250, 640], to: [600, 110, 550] },
    { from: [470, 226, 690], to: [410, 200, 560] },
    { from: [650, 110, 720], to: [694, 70, 640] },
    { from: [780, 350, 1010], to: [856, 316, 936] },
    { from: [500, 176, 600], to: [600, 50, 545] },
    { from: [576, 84, 604], to: [576, 34, 540] },
    { from: [560, 44, 590], to: [610, 230, 500] },
    { from: [700, 90, 480], to: [576, 90, 560] },
    { from: [590, 90, 600], to: [590, 96, 720] },
    { from: [800, 250, 420], to: [890, 240, 250] },
    { from: [400, 140, 900], to: [260, 140, 860] },
    { from: [590, 200, 230], to: [500, 176, 160] },
    { from: [330, 236, 330], to: [220, 226, 250] },
    { from: [940, 226, 830], to: [830, 196, 920] },
    { from: [620, 226, 880], to: [570, 206, 820] },
    { from: [900, 110, 580], to: [700, 110, 570] },
    { from: [200, 250, 560], to: [576, 230, 560] },
    { from: [1000, 330, 1000], to: [560, 200, 540] },
    { from: [590, 250, 140], to: [600, 215, 500] },
  ],
  flyers: [
    { type: 'bird', flocks: 8, minY: 230, maxY: 330 },
    { type: 'butterfly', flocks: 6, minY: 212, maxY: 250 },
    { type: 'fish', flocks: 22, minY: 70, maxY: 190 },
    { type: 'jelly', flocks: 12, minY: 56, maxY: 170 },
    { type: 'turtle', flocks: 7, minY: 150, maxY: 196 },
    { type: 'whale', flocks: 2, minY: 90, maxY: 170 },
  ],
  flora: { ferns: 0.05, lanterns: 0.03, strands: 0.03 },
  motes: { color: [0.8, 1.4, 1.5], size: 0.09 },
  palette: {
    STONE: { a: '#a89a8a', b: '#857a78' },
    STONE_LIGHT: { a: '#d2c4a8', b: '#b5a690' },
    STONE_DARK: { a: '#5f6f86', b: '#475672' },
    CLAY_RED: { a: '#ff6f8f', b: '#e0486e' },
    CLAY_ORANGE: { a: '#ffa64a', b: '#f07a34' },
    CLAY_CREAM: { a: '#b884f0', b: '#8a5ad8' },
    BONE: { a: '#fff2dc', b: '#f0c8c0' },
    GRASS: { a: '#78b045', b: '#388c52' },
    MOSS: { a: '#5f9a4a', b: '#2f7a62' },
    LEAF: { a: '#7fb53a', b: '#2f8a4c' },
    BLOOM: { a: '#ff9a4a', b: '#ff5f5a' },
    SAND: { a: '#f4dcae', b: '#e2c08c' },
    VINE: { a: '#7fb040', b: '#3f8a4c' },
    KELP: { a: '#8f8a34', b: '#4a7a42' },
    FERN: { a: '#7fd06a', b: '#38b094' },
    LANTERN: { a: '#ff9ad0', b: '#7df3ff' },
    BASALT: { a: '#3a4160', b: '#282c48' },
    CRYSTAL_CYAN: { glow: 1.3 },
    CRYSTAL_PINK: { glow: 1.3 },
    CRYSTAL_GREEN: { glow: 1.1 },
    CRYSTAL_GOLD: { glow: 1.4 },
    MARBLE: { a: '#b4bfae', b: '#8b9a90' },
    WOOD: { a: '#8a6a4c', b: '#6a4e38' },
    BARK: { a: '#5e4636', b: '#43322a' },
    WATERFALL: { a: '#ffffff', b: '#a6e2ea', glow: 0.12 },
  },
  liquids: [
    {
      type: 'water',
      y: SEA_Y,
      isDeep: true,
      rough: 0.35,
      swell: 8,
      whirlpool: WHIRLPOOL,
      murk: 0.0072,
      gloom: 0.013,
      shallow: [0.06, 0.62, 0.58],
      deep: [0.003, 0.055, 0.13],
      clarity: 0.03,
    },
  ],
  light: {
    sunDirection: SUN,
    sunColor: [5.2, 4.4, 3.2],
    skyColor: [0.42, 0.56, 0.76],
    shade: [0.94, 0.94, 1.12],
    bounce: 0.75,
    glow: 2.8,
    floor: [0.03, 0.055, 0.085],
    headlight: 0,
  },
  ambience: {
    echo: 0.3,
    air: 0.5,
    airPitch: 340,
    surf: 0.6,
    drips: 0.4,
    depths: 0.03,
    chimes: 0.1,
  },
  atmosphere: {
    zenith: [0.09, 0.27, 0.68],
    horizon: [0.62, 0.76, 0.86],
    nadir: [0.05, 0.16, 0.24],
    backdrop: {
      y: SEA_Y,
      near: [0.1, 0.17, 0.25],
      far: [0.34, 0.45, 0.56],
      light: 1.7,
      peaks: 0.3,
      gaps: 0.45,
      seed: 12,
    },
    sunGlow: [1.2, 0.7, 0.34],
    sunDisc: [44, 32, 18],
    clouds: {
      amount: 1,
      scale: 1.1,
      tall: 1,
      seed: 8.4,
      light: [2.2, 2.1, 1.9],
      shade: [0.6, 0.78, 1.0],
    },
    fog: {
      base: 0.0004,
      low: 0.0006,
      y: SEA_Y + 4,
      falloff: 30,
      banks: 0.028,
      tint: [0.94, 1.02, 1.08],
      ambient: 0.6,
      sun: 0.35,
      // The storm takes the view everywhere but in its eye.
      mist: {
        amount: 0.0055,
        clearing: { x: ABYSS.x, z: ABYSS.z, from: 220, to: 460 },
      },
    },
    exposure: 1,
    bloom: 0.18,
    grade: [1.08, 1.03],
  },
};
