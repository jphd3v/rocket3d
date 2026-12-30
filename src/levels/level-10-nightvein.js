import { createCaveFeatures, isVeinAt } from '../world/cave-features.js';
import { createCaves } from '../world/caves.js';
import { MAT } from '../world/materials.js';
import {
  createNoise,
  createRandom,
  hash1,
  hash3,
  hashSeed,
} from '../world/noise.js';
import { blob, creepers, crystalCluster, landingPad } from '../world/stamps.js';
import { giantTree, hollowOut } from '../world/trees.js';

const SIZE = { x: 1152, y: 320, z: 1152 };
const WATER_Y = 62;
const LAVA_Y = 50;
const TOP_Y = 306;
const PAD = { x: 170, y: 98, z: 948, radius: 13 };
// More pads, in places that take some looking for. They are stamped last, so that
// nothing else depends on them.
const NOOKS = [
  { x: 988, y: 70, z: 577, radius: 13 },
  { x: 560, y: 83, z: 126, radius: 13 },
  { x: 568, y: 58, z: 989, radius: 13 },
  { x: 912, y: 93, z: 192, radius: 13 },
];

// A ring of dark caves around a lake of crystals. Only two places on the ring have
// a light of their own: a garden around a hollow tree, and a cave of embers. Each
// cave has crystals of one color (`lamp`), which also mark every way into it. The
// ways out of a cave never have the same color twice.
const CAVERNS = [
  {
    kind: 'glow',
    lamp: MAT.CRYSTAL_CYAN,
    x: 575,
    y: 145,
    z: 570,
    rx: 215,
    ry: 122,
    rz: 190,
    floor: 38,
  },
  {
    kind: 'night',
    lamp: MAT.CRYSTAL_PINK,
    x: 175,
    y: 138,
    z: 950,
    rx: 100,
    ry: 76,
    rz: 98,
    floor: 86,
  },
  {
    kind: 'night',
    lamp: MAT.CRYSTAL_GREEN,
    x: 165,
    y: 142,
    z: 590,
    rx: 108,
    ry: 86,
    rz: 118,
    floor: 80,
  },
  {
    kind: 'night',
    lamp: MAT.CRYSTAL_WHITE,
    x: 205,
    y: 126,
    z: 205,
    rx: 140,
    ry: 90,
    rz: 128,
    floor: 44,
  },
  {
    kind: 'night',
    lamp: MAT.CRYSTAL_GOLD,
    x: 590,
    y: 142,
    z: 160,
    rx: 122,
    ry: 94,
    rz: 104,
    floor: 78,
  },
  {
    kind: 'night',
    lamp: MAT.CRYSTAL_PINK,
    x: 955,
    y: 152,
    z: 205,
    rx: 122,
    ry: 96,
    rz: 118,
    floor: 84,
  },
  {
    kind: 'moss',
    lamp: MAT.CRYSTAL_GREEN,
    x: 975,
    y: 146,
    z: 585,
    rx: 124,
    ry: 98,
    rz: 134,
    floor: 74,
  },
  {
    kind: 'night',
    lamp: MAT.CRYSTAL_WHITE,
    x: 945,
    y: 148,
    z: 945,
    rx: 128,
    ry: 96,
    rz: 122,
    floor: 82,
  },
  {
    kind: 'ember',
    lamp: MAT.CRYSTAL_GOLD,
    x: 570,
    y: 122,
    z: 975,
    rx: 138,
    ry: 88,
    rz: 108,
    floor: 38,
  },
];
const [LAKE, GATE, GROVE, STARS, COLUMNS, VAULT, GARDEN, CHOIR, EMBER] =
  CAVERNS;
const HEART = [560, 110, 560];
const TREE = { x: 984, z: 580, height: 128, radius: 30 };
const SHAFTS = [
  { x: 545, z: 540, r: 36, from: 200 },
  { x: 665, z: 620, r: 24, from: 200 },
  { x: 480, z: 650, r: 17, from: 200 },
  { x: 990, z: 560, r: 34, from: 180 },
  { x: 940, z: 670, r: 18, from: 180 },
];

// Cold air falls in with the light where a ship could climb out.
const DOWNDRAFTS = SHAFTS.filter(function ({ r }) {
  return r > 15;
}).map(function ({ x, z, r, from }) {
  return {
    path: [
      [x, TOP_Y, z, r],
      [x, from - 40, z, r],
    ],
  };
});

// The ring, from cave to cave.
const RING = [
  // gate -> grove
  [
    [150, 140, 870, 40],
    [100, 150, 780, 35],
    [150, 146, 690, 42],
  ],
  // grove -> stars
  [
    [150, 146, 490, 42],
    [96, 160, 400, 35],
    [165, 134, 310, 42],
  ],
  // stars -> columns
  [
    [310, 132, 170, 42],
    [400, 156, 112, 35],
    [490, 146, 145, 42],
  ],
  // columns -> vault
  [
    [690, 146, 160, 42],
    [775, 166, 112, 35],
    [860, 156, 180, 42],
  ],
  // vault -> garden
  [
    [980, 150, 300, 42],
    [1050, 138, 390, 35],
    [985, 142, 480, 42],
  ],
  // garden -> choir
  [
    [985, 142, 690, 42],
    [1046, 156, 775, 35],
    [960, 148, 850, 42],
  ],
  // choir -> ember
  [
    [840, 144, 970, 42],
    [755, 118, 1030, 35],
    [680, 122, 990, 42],
  ],
  // ember -> gate
  [
    [455, 122, 980, 42],
    [360, 112, 1036, 35],
    [265, 136, 965, 42],
  ],
];
// Ways to the lake. Each has a bend, so that its glow shows before the water.
const WAYS = [
  [
    [240, 140, 885, 38],
    [310, 124, 790, 35],
    [440, 126, 690, 46],
  ],
  [
    [250, 142, 590, 40],
    [320, 152, 540, 35],
    [400, 134, 570, 46],
  ],
  [
    [295, 128, 290, 40],
    [360, 142, 380, 35],
    [460, 130, 455, 46],
  ],
  [
    [600, 138, 245, 40],
    [650, 152, 320, 35],
    [610, 136, 410, 46],
  ],
  [
    [880, 142, 585, 40],
    [820, 154, 540, 35],
    [750, 134, 565, 46],
  ],
  [
    [865, 144, 875, 40],
    [800, 132, 770, 35],
    [695, 126, 680, 46],
  ],
  // The dive to the embers.
  [
    [590, 128, 725, 40],
    [545, 144, 800, 35],
    [570, 124, 890, 44],
  ],
];
const VEIN_WIDTH = 0.03;
// How far inside a tunnel its lamps stand.
const LAMP_DEPTH = 16;
// Where a cave's own rock gives way to the dark of the tunnels.
const CAVE_EDGE = 1.12;

function createGenerator() {
  const noise = createNoise('nightvein:rocket3d-review');
  const random = createRandom(hashSeed('nightvein-features:rocket3d-review'));
  const carves = [];
  const stamps = [];
  const caves = createCaves({
    noise: noise,
    caverns: CAVERNS,
    tunnels: RING.concat(WAYS),
    shafts: SHAFTS,
    top: TOP_Y,
    warp: 34,
    hills: 32,
    rough: 21,
    clearings: [PAD],
  });
  const { column, locate, castRock } = caves;

  let px = 0;
  let pz = 0;
  let strata = 0;
  let cave = LAKE;
  let kind = 'glow';
  function paintColumn(x, z) {
    column(x, z);
    px = x;
    pz = z;
    strata = noise.noise2(x * 0.012, z * 0.012) * 20;
    cave = caves.nearestCavern();
    const ragged = noise.fbm2(x * 0.03, z * 0.03, 2) * 0.3;
    kind = caves.cavernOff + ragged < CAVE_EDGE ? cave.kind : 'night';
  }

  function rock(y) {
    if (isVeinAt(noise, px, y, pz, VEIN_WIDTH)) return MAT.VEIN;
    const roll = hash1(Math.floor((y + strata) / 7));
    if (kind === 'ember' && y < LAVA_Y + 5 + caves.floorNoise * 0.4) {
      return MAT.MAGMA_ROCK;
    }
    if (kind === 'ember' || kind === 'night') {
      return roll < 0.4 ? MAT.STONE_DARK : MAT.BASALT;
    }
    return roll < 0.35 ? MAT.STONE_LIGHT : MAT.STONE;
  }

  // Glowworms gather like stars in the sky, and see themselves in the water.
  function paintStars(y) {
    const crowd = noise.noise2(px * 0.03, pz * 0.03);
    const isWorm = hash3(px, y, pz) < 0.008 + 0.03 * Math.max(0, crowd);
    return isWorm ? MAT.GLOWWORM : MAT.MOSS;
  }

  function paint(y, depth, steep, roof) {
    if (y < 3) return MAT.BEDROCK;
    if (cave === STARS && roof) return paintStars(y);
    if (kind === 'glow' && y < WATER_Y + 3 && steep <= 4) {
      return depth < 3 ? MAT.SAND : rock(y);
    }
    if (kind !== 'glow' && kind !== 'moss') return rock(y);
    if (depth === 0 && steep <= 3) return MAT.GRASS;
    if (depth === 0 && steep === 4) return MAT.MOSS;
    if (depth <= 2 && steep <= 3) return MAT.DIRT;
    if (roof && noise.noise3(px * 0.03, y * 0.03, pz * 0.03) > 0) {
      return MAT.MOSS;
    }
    return rock(y);
  }

  const features = createCaveFeatures({
    noise: noise,
    random: random,
    caves: caves,
    shafts: SHAFTS,
    pads: [PAD],
    carves: carves,
    stamps: stamps,
  });
  const { somewhereIn, crystals, roofFalls } = features;
  for (const place of [LAKE, GROVE, GARDEN]) features.dripstone(place, 24);
  features.dripstone(GATE, 14);
  features.dripstone(VAULT, 24);
  features.dripstone(CHOIR, 30);
  features.pillars(COLUMNS, 9, 7);

  features.basaltColumns(EMBER, 22, LAVA_Y);

  // The heart: a giant crystal on an islet under the widest beam.
  const [hx, , hz] = HEART;
  carves.push(
    blob([hx, WATER_Y - 6, hz], [46, 13, 42], {
      noise: noise,
      material: MAT.STONE,
      bump: 0.2,
    })
  );
  stamps.push(
    ...crystalCluster(
      [hx, WATER_Y, hz],
      [0.08, 1, 0.05],
      112,
      9,
      MAT.CRYSTAL_CYAN,
      random
    )
  );
  const giants = [
    [455, 500, 84, MAT.CRYSTAL_PINK],
    [690, 520, 92, MAT.CRYSTAL_GREEN],
    [650, 665, 78, MAT.CRYSTAL_CYAN],
    [455, 640, 66, MAT.CRYSTAL_GREEN],
    [570, 450, 58, MAT.CRYSTAL_PINK],
  ];
  for (const [x, z, size, material] of giants) {
    crystals(x, LAKE.y, z, true, size, 7, material);
  }

  // cave, count, share that stands on the ground, size
  const gardens = [
    [LAKE, 46, 0.8, 30],
    [GATE, 5, 0.6, 16],
    [GROVE, 5, 0.5, 16],
    [STARS, 7, 1, 16],
    [COLUMNS, 5, 0.6, 16],
    [VAULT, 6, 0.5, 16],
    [GARDEN, 32, 0.8, 30],
    [CHOIR, 7, 0.15, 24],
    [EMBER, 7, 0.2, 18],
  ];
  for (const [place, count, share, size] of gardens) {
    for (let i = 0; i < count; i++) {
      const [x, z] = somewhereIn(place, 0.95);
      if (Math.hypot(x - hx, z - hz) < 62) continue;
      const isUp = random() < share;
      const tall = 8 + random() * random() * size;
      crystals(x, place.y, z, isUp, tall, 5, place.lamp);
    }
  }
  crystals(955, VAULT.y, 205, true, 74, 9, MAT.CRYSTAL_PINK);

  // Sets lamps where `path` leaves the cave `from`, in the color of the cave that it
  // leads to.
  function lightMouth(path, from, to) {
    let depth = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const [ax, ay, az] = path[i];
      const [bx, by, bz] = path[i + 1];
      const length = Math.hypot(bx - ax, by - ay, bz - az);
      for (let walked = 0; walked < length; walked++) {
        const t = walked / length;
        const x = ax + (bx - ax) * t;
        const y = ay + (by - ay) * t;
        const z = az + (bz - az) * t;
        const isInside =
          Math.hypot(
            (x - from.x) / from.rx,
            (y - from.y) / from.ry,
            (z - from.z) / from.rz
          ) < 1;
        depth = isInside ? 0 : depth + 1;
        if (depth < LAMP_DEPTH) continue;
        for (const side of [-1, 1]) {
          const aside = (side * 17) / length;
          const [atX, atZ] = locate(
            x + (bz - az) * aside,
            z - (bx - ax) * aside
          );
          crystals(atX, y, atZ, true, 18, 5, to.lamp);
          crystals(atX, y, atZ, false, 18, 5, to.lamp);
        }
        return;
      }
    }
  }
  function lightWay(path, from, to) {
    lightMouth(path, from, to);
    lightMouth(path.toReversed(), to, from);
  }
  const ring = CAVERNS.slice(1);
  RING.forEach(function (path, i) {
    lightWay(path, ring[i], ring[(i + 1) % ring.length]);
  });
  const gates = [GATE, GROVE, STARS, COLUMNS, GARDEN, CHOIR];
  gates.forEach(function (gate, i) {
    lightWay(WAYS[i], gate, LAKE);
  });
  lightWay(WAYS.at(-1), LAKE, EMBER);

  const foot = castRock(TREE.x, GARDEN.y, TREE.z, -1);
  const tree = giantTree([TREE.x, foot, TREE.z], {
    noise: noise,
    random: random,
    height: TREE.height,
    radius: TREE.radius,
    sway: 0.16,
    branches: 7,
    levels: 2,
    roots: 11,
    rootLength: 90,
    leafSize: 19,
    leafy: 0.9,
    accent: 0.1,
    groundAt: function (x, z) {
      return castRock(x, GARDEN.y, z, -1);
    },
  });
  stamps.push(
    ...tree.features,
    ...hollowOut(tree.trunk, {
      noise: noise,
      random: random,
      doors: [
        { at: 1, angle: -1.6 },
        { at: 1, angle: 1.5 },
        { at: 4, angle: 3 },
      ],
      room: 0.78,
      doorSize: 16,
    })
  );
  roofFalls(LAKE, 3, 30, WATER_Y);
  roofFalls(EMBER, 3, 20, LAVA_Y, MAT.LAVAFALL);
  for (const green of [LAKE, GARDEN]) {
    const reach = Math.max(green.rx, green.rz) + 20;
    stamps.push(
      creepers([green.x, green.z], reach, green.y + 10, SIZE.y - 4, 0.045)
    );
  }
  stamps.push(landingPad(PAD.x, PAD.y, PAD.z, PAD.radius));
  for (const { x, y, z, radius } of NOOKS) {
    stamps.push(landingPad(x, y, z, radius));
  }

  return Object.assign({}, caves, {
    height: SIZE.y,
    paintColumn: paintColumn,
    paint: paint,
    carves: carves,
    stamps: stamps,
  });
}

export const level10Nightvein = {
  id: 'level10',
  name: 'Nightvein',
  created: '2026-12-24',
  size: SIZE,
  roof: TOP_Y,
  createGenerator: createGenerator,
  start: { x: 195, y: 134, z: 930, yaw: 2.45 },
  rivalStarts: [
    [690, 134, 560],
    [470, 134, 620],
    [204, 132, 668],
  ],
  pads: [PAD].concat(NOOKS),
  // The homes come first. Each has one of the others closer than the enemy.
  recommended: {
    mode: 'dogfight',
    ships: 4,
    weapons: ['shotgun', 'bouncer', 'mines'],
  },
  bases: [
    { name: 'Gate', pad: PAD },
    { name: 'Columns', pad: NOOKS[1] },
    { name: 'Embers', pad: NOOKS[2] },
    { name: 'Tree', pad: NOOKS[0] },
  ],
  veins: {
    heart: HEART,
    period: 45,
    reach: 900,
    tint: [1, 0.72, 0.36],
    tracks: { seconds: 7, glide: 0.12 },
  },
  winds: [{ path: RING[1] }, { path: RING[4] }].concat(DOWNDRAFTS),
  cover: 6,
  views: [
    { from: [195, 134, 930], to: [310, 124, 790] },
    { from: [440, 126, 690], to: [560, 100, 560] },
    { from: [720, 96, 600], to: [560, 120, 560] },
    { from: [180, 130, 680], to: [150, 120, 540] },
    { from: [225, 84, 235], to: [150, 150, 120] },
    { from: [500, 140, 150], to: [650, 125, 180] },
    { from: [870, 150, 180], to: [980, 130, 220] },
    { from: [980, 140, 480], to: [970, 115, 640] },
    { from: [860, 140, 960], to: [990, 150, 930] },
    { from: [680, 124, 990], to: [540, 80, 965] },
    { from: [100, 150, 780], to: [150, 146, 690] },
    { from: [985, 142, 470], to: [984, 130, 580] },
  ],
  flyers: [
    { type: 'firefly', flocks: 24, minY: 80, maxY: 150, overLava: false },
    { type: 'bat', flocks: 7, minY: 100, maxY: 210 },
  ],
  flora: { ferns: 0.04, lanterns: 0.018, strands: 0.09 },
  motes: { color: [1.0, 1.1, 0.8], size: 0.1 },
  palette: {
    STONE: { a: '#5f7480', b: '#4a5a6c' },
    // The dark.
    STONE_DARK: { a: '#2c2b40', b: '#1f1e30' },
    BASALT: { a: '#3a3a52', b: '#2a2a40' },
    STONE_LIGHT: { a: '#8396a0', b: '#6a7d8c' },
    GRASS: { a: '#4fc07c', b: '#1f8f7a' },
    MOSS: { a: '#2f8f74', b: '#1f6a70' },
    SAND: { a: '#b9b4a6', b: '#94958f' },
    VEIN: { a: '#34303f', b: '#28263a', glow: 0.0015 },
    BARK: { a: '#8a5f42', b: '#5f3f30' },
    LEAF: { a: '#3fae72', b: '#1f7a6a' },
    BLOOM: { a: '#8fe06a', b: '#4fbf78' },
    VINE: { a: '#3fa07a', b: '#246a6c' },
    FERN: { a: '#3fd08a', b: '#2a9aa8' },
    LANTERN: { a: '#6ff0ff', b: '#ff8ae6' },
    DIRT: { a: '#4c4a58', b: '#3a3a4a' },
    CRYSTAL_GREEN: { b: '#1a9c8a', glow: 0.5 },
    CRYSTAL_PINK: { glow: 0.62 },
    CRYSTAL_CYAN: { glow: 0.8 },
    CRYSTAL_GOLD: { glow: 1.1 },
    CRYSTAL_WHITE: { glow: 0.7 },
    WATERFALL: { glow: 0.14 },
  },
  liquids: [
    {
      type: 'water',
      y: WATER_Y,
      area: { x0: 320, z0: 340, x1: 830, z1: 800 },
      shallow: [0.05, 0.5, 0.52],
      deep: [0.008, 0.11, 0.24],
      clarity: 0.05,
    },
    {
      type: 'water',
      y: WATER_Y,
      area: { x0: 20, z0: 30, x1: 390, z1: 380 },
      shallow: [0.05, 0.5, 0.52],
      deep: [0.008, 0.11, 0.24],
      clarity: 0.05,
    },
    {
      type: 'lava',
      y: LAVA_Y,
      area: { x0: 390, z0: 830, x1: 760, z1: 1130 },
    },
  ],
  light: {
    sunDirection: [0.2, 0.95, 0.14],
    sunColor: [6.4, 5.5, 4],
    skyColor: [0.5, 0.72, 0.95],
    bounce: 0.85,
    glow: 3.2,
    floor: [0.02, 0.026, 0.046],
    headlight: 2.6,
  },
  ambience: {
    echo: 0.6,
    air: 0.16,
    airPitch: 240,
    drone: 0.22,
    dronePitch: 46,
    drips: 0.7,
    depths: 0.08,
    chimes: 0.3,
    bubbles: 0.2,
  },
  atmosphere: {
    zenith: [0.05, 0.24, 0.5],
    horizon: [0.4, 0.68, 0.85],
    nadir: [0.05, 0.1, 0.16],
    sunGlow: [1.0, 0.8, 0.5],
    sunDisc: [40, 34, 24],
    clouds: {
      amount: 0.6,
      scale: 1.1,
      tall: 1,
      seed: 7.7,
      light: [1.25, 1.2, 1.1],
      shade: [0.4, 0.55, 0.7],
    },
    fog: {
      isIndoors: true,
      base: 0.0006,
      low: 0.0011,
      y: 70,
      falloff: 50,
      tint: [0.8, 1, 1.15],
      ambient: 0.55,
      sun: 1.5,
    },
    exposure: 1.15,
    bloom: 0.2,
    grade: [1.1, 1.06],
  },
};
