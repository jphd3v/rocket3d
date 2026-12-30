import { clamp, lerp, smoothstep } from '../math.js';
import { createCaveFeatures } from '../world/cave-features.js';
import { createCaves } from '../world/caves.js';
import { MAT } from '../world/materials.js';
import {
  createNoise,
  createRandom,
  hash1,
  hashSeed,
  smax,
  smin,
} from '../world/noise.js';
import { broadTree, createOpenLand, pine } from '../world/open-land.js';
import {
  blob,
  CARVE,
  creepers,
  crystalCluster,
  landingPad,
  limb,
  waterfall,
} from '../world/stamps.js';
import { temple } from '../world/temple.js';
import { giantTree, hollowOut } from '../world/trees.js';

const SIZE = { x: 1152, y: 512, z: 1152 };
const SEA_Y = 52;
const LAKE_Y = 274;
const LAVA_Y = 84;
const POND_Y = 108;
const SNOW_Y = 376;
const TREE_LINE = 380;
// One by the lake, one in the river on the far side of the Horn.
const PADS = [
  { x: 184, y: 292, z: 168, radius: 13 },
  { x: 390, y: 64, z: 834, radius: 13 },
];
// More pads, in places that take some looking for. They are stamped last, so that
// nothing else depends on them.
const NOOKS = [
  { x: 520, y: 84, z: 976, radius: 13 },
  { x: 812, y: 99, z: 238, radius: 13 },
  { x: 302, y: 81, z: 325, radius: 13 },
  { x: 811, y: 281, z: 607, radius: 13 },
  { x: 856, y: 111, z: 834, radius: 13 },
];

// Valleys are paths of x, z, half the width at the bottom, height of the banks.
// A gorge goes all the way around the Horn.
const RING = [
  [424, 396, 90, 60],
  [606, 430, 60, 60],
  [742, 474, 52, 62],
  [830, 586, 66, 60],
  [796, 712, 50, 62],
  [690, 812, 64, 60],
  [540, 856, 50, 62],
  [390, 834, 58, 60],
  [250, 750, 96, 60],
  [212, 630, 52, 62],
  [296, 530, 46, 62],
  [372, 474, 62, 60],
  [424, 396, 90, 60],
];
// Two arms lead out to the sea.
const EAST_ARM = [
  [830, 586, 66, 60],
  [930, 560, 62, 58],
  [1050, 566, 58, 50],
  [1210, 590, 80, 40],
];
// A gorge that climbs from there to the window of the garden.
const SIDE_GORGE = [
  [960, 560, 44, 62],
  [1024, 470, 38, 84],
  [1040, 350, 38, 124],
  [1040, 230, 50, 160],
];
const WEST_ARM = [
  [250, 750, 96, 60],
  [130, 850, 60, 58],
  [-40, 930, 100, 40],
];
// The bowl of the lake, open to the west, with its outlet over the fall.
const HIGH_VALLEY = [
  [-50, 60, 90, 308],
  [90, 140, 62, 300],
  [256, 216, 132, 280],
  [358, 246, 58, 280],
  [404, 284, 40, 278],
  [408, 312, 38, 278],
];
const VALLEYS = [RING, EAST_ARM, SIDE_GORGE, WEST_ARM, HIGH_VALLEY];
// It drops along z, so that the lake can end in a straight line behind it.
const FALL = { x: 408, z: 306 };
// Walls step back this far at each terrace.
const TERRACE = 62;
const LEDGE = 12;

const HORN = { x: 524, z: 640, height: 492 };
// Natural bridges over the gorge: place on the ring, height and thickness.
const BRIDGES = [
  { at: 1.6, y: 176, r: 15 },
  { at: 3.2, y: 268, r: 17 },
  { at: 4.4, y: 214, r: 18 },
  { at: 7.3, y: 150, r: 14 },
  { at: 9.4, y: 196, r: 16 },
];
const TOWERS = [
  { x: 262, z: 742, r: 24, top: 290 },
  { x: 208, z: 790, r: 15, top: 200 },
  { x: 846, z: 580, r: 23, top: 316 },
  { x: 700, z: 806, r: 17, top: 150 },
];
// Rows of rock needles stand where the valleys leave the level: middle, the
// way across, and the place on it, thickness and top of each needle.
const GATES = [
  {
    x: 1112,
    z: 575,
    across: [-0.15, 0.99],
    needles: [
      [-62, 12, 300],
      [-22, 10, 226],
      [14, 12, 340],
      [56, 11, 262],
    ],
  },
  {
    x: 36,
    z: 894,
    across: [0.43, 0.9],
    needles: [
      [-70, 12, 280],
      [-30, 10, 210],
      [14, 13, 330],
      [58, 11, 250],
    ],
  },
  {
    x: 34,
    z: 108,
    across: [-0.5, 0.87],
    needles: [
      [-58, 12, 410],
      [-20, 9, 364],
      [14, 11, 392],
      [56, 10, 424],
    ],
  },
];
for (const { x, z, across, needles } of GATES) {
  for (const [away, r, top] of needles) {
    const at = { x: x + across[0] * away, z: z + across[1] * away };
    TOWERS.push(Object.assign(at, { r: r, top: top }));
  }
}

const CAVERNS = [
  { x: 524, y: 140, z: 640, rx: 134, ry: 80, rz: 106, floor: 66 },
  { x: 310, y: 122, z: 330, rx: 122, ry: 56, rz: 92, floor: 80 },
  { x: 812, y: 214, z: 240, rx: 172, ry: 114, rz: 138, floor: 134 },
  { x: 868, y: 176, z: 892, rx: 142, ry: 98, rz: 126, floor: 114 },
];
const [FORGE, HIDEOUT, GARDEN, GROTTO] = CAVERNS;
// Old trees in blossom, in the light of the sky holes and on two shores.
const TREES = [
  { x: 968, z: 958, from: 170, height: 70, radius: 8 },
  { x: 268, z: 306, from: 330, height: 66, radius: 8 },
  { x: 872, z: 640, from: 120, height: 78, radius: 9 },
];
// Cut into the south wall of the gorge, across from a door of the forge.
const TEMPLE = { x: 520, y: 84, z: 920, depth: 120 };
// The hollow tree of the garden stands in a hole that is open to the sky.
const GIANT = { x: 812, z: 238, height: 238, radius: 60 };
// Its surface stays inside the mountain, clear of the gorge.
const POND = { x: 880, z: 908, rx: 78, rz: 70 };
const SHAFTS = [
  // The Horn is hollow up to its summit.
  { x: 524, z: 640, r: 42, from: 190 },
  { x: 812, z: 236, r: 146, from: 270 },
  { x: 214, z: 356, r: 24, from: 140 },
];
const TUNNELS = [
  // From the ring into the forge.
  [
    [496, 118, 440, 40],
    [510, 124, 560, 36],
  ],
  [
    [820, 124, 610, 38],
    [690, 130, 650, 34],
    [600, 130, 650, 40],
  ],
  [
    [540, 122, 850, 38],
    [530, 126, 720, 38],
  ],
  [
    [240, 128, 700, 40],
    [350, 132, 672, 34],
    [450, 130, 650, 38],
  ],
  // Behind the fall.
  [
    [470, 112, 400, 44],
    [400, 116, 350, 38],
    [330, 120, 330, 40],
  ],
  [
    [270, 122, 380, 36],
    [200, 128, 480, 32],
    [214, 122, 620, 38],
  ],
  // The garden: down to the ring, over to the lake and out to the hills.
  [
    [780, 180, 300, 42],
    [752, 150, 390, 36],
    [742, 128, 474, 42],
  ],
  [
    [340, 308, 200, 40],
    [480, 300, 168, 34],
    [600, 262, 180, 34],
    [720, 206, 220, 42],
  ],
  [
    [920, 200, 220, 46],
    [1040, 204, 226, 44],
  ],
  // The grotto.
  [
    [700, 134, 806, 42],
    [770, 166, 850, 42],
  ],
  [
    [800, 134, 700, 40],
    [850, 168, 780, 40],
  ],
  // From the back door of the temple.
  [
    [520, 112, 1082, 32],
    [620, 132, 1078, 34],
    [740, 162, 1000, 38],
    [790, 168, 950, 40],
  ],
  // Its hole in the sky leans towards the sun, whose light falls on the pond.
  [
    [POND.x, POND_Y + 60, POND.z, 62],
    [POND.x + 247, POND_Y + 436, POND.z - 212, 76],
  ],
];

// From the lava up to a niche over the lake.
const PORTAL = {
  ends: [
    { position: [446, 136, 696], yaw: 2.12 },
    { position: [352, 322, 138], yaw: -0.78 },
  ],
  radius: 12,
  tint: [2.2, 1.3, 0.5],
};

// A point on the ring at a fractional index, and the way across the gorge.
function onRing(at) {
  const i = Math.floor(at);
  const [ax, az, aw] = RING[i];
  const [bx, bz, bw] = RING[i + 1];
  const t = at - i;
  const length = Math.hypot(bx - ax, bz - az);
  return {
    x: lerp(ax, bx, t),
    z: lerp(az, bz, t),
    width: lerp(aw, bw, t),
    acrossX: -(bz - az) / length,
    acrossZ: (bx - ax) / length,
  };
}

function distanceToBorder(x, z) {
  return Math.min(x, z, SIZE.x - x, SIZE.z - z);
}

function isNearPad(x, z) {
  return PADS.some(function (pad) {
    return Math.hypot(x - pad.x, z - pad.z) < 40;
  });
}

function createGenerator() {
  const noise = createNoise('highfall:rocket3d-review');
  const random = createRandom(hashSeed('highfall-features:rocket3d-review'));
  const carves = [];
  const stamps = [];

  const spans = BRIDGES.map(function ({ at, y, r }) {
    const { x, z, width, acrossX, acrossZ } = onRing(at);
    const half = width + 70;
    return { x: x, z: z, half: half, dx: acrossX, dz: acrossZ, y: y, r: r };
  });

  // Of the current column: distance over the edge of the nearest valley and
  // the height of its ground.
  let px = 0;
  let pz = 0;
  let over = 0;
  let ground = 0;
  let step = 0;
  let retreat = 1;
  let ledge = LEDGE;
  let summit = 0;

  function findValley(x, z) {
    over = Number.POSITIVE_INFINITY;
    for (const path of VALLEYS) {
      for (let i = 0; i < path.length - 1; i++) {
        const [ax, az, aw, ah] = path[i];
        const [bx, bz, bw, bh] = path[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const along = (x - ax) * dx + (z - az) * dz;
        const t = clamp(along / (dx * dx + dz * dz), 0, 1);
        const away = Math.hypot(x - ax - dx * t, z - az - dz * t);
        const width = lerp(aw, bw, t);
        if (away - width >= over) continue;
        over = away - width;
        const channel = smoothstep(0.85, 0.3, away / width);
        ground = lerp(ah, bh, t) - channel * 24;
      }
    }
  }

  function mountains(x, z) {
    const wide = 1 - Math.abs(noise.fbm2(x * 0.0052, z * 0.0052, 4)) * 2;
    const high = 312 + wide * wide * 126 + smoothstep(40, 190, over) * 44;
    const away = Math.hypot(x - HORN.x, z - HORN.z);
    const horn =
      HORN.height - away * 1.05 + noise.noise2(x * 0.03, z * 0.03) * 9;
    // A rim of high peaks closes the level. Its far side drops to the sea.
    const inland = distanceToBorder(x, z);
    const coast = noise.fbm2(x * 0.012 + 9, z * 0.012, 3) * 60;
    const crag = 1 - Math.abs(noise.fbm2(x * 0.017 + 3, z * 0.017, 3)) * 2;
    const massif = noise.noise2(x * 0.0085 + 60, z * 0.0085);
    const rim = 372 + massif * 62 + crag * crag * 92;
    const near = smoothstep(150, 40, inland + coast);
    const land = smax(lerp(high, Math.max(high, rim), near), horn, 14);
    return lerp(16, land, smoothstep(0, 20, inland + coast * 0.1));
  }

  const caves = createCaves({
    noise: noise,
    caverns: CAVERNS,
    tunnels: TUNNELS,
    shafts: SHAFTS,
    top: function () {
      return summit;
    },
    warp: 16,
    hills: 24,
    rough: 19,
    clearings: [],
  });

  function column(x, z) {
    px = x;
    pz = z;
    findValley(x, z);
    summit = mountains(x, z);
    over += noise.fbm2(x * 0.017, z * 0.017, 3) * 26;
    ground += noise.fbm2(x * 0.02, z * 0.02, 3) * 9;
    step = noise.fbm2(x * 0.008 + 31, z * 0.008, 2) * 46;
    // The wall behind the fall goes straight up, so that the water drops free.
    retreat = smoothstep(50, 130, Math.hypot(x - FALL.x, z - FALL.z));
    const inland = distanceToBorder(x, z);
    ledge = LEDGE * retreat * lerp(0.3, 1, smoothstep(60, 200, inland));
    for (const pad of PADS) {
      const flat = smoothstep(44, 22, Math.hypot(x - pad.x, z - pad.z));
      ground = lerp(ground, pad.y - 5, flat);
    }
    caves.column(x, z);
  }

  function valley(y) {
    const rise = Math.max(0, y - ground + step) / TERRACE;
    const terrace = Math.floor(rise) + smoothstep(0.88, 1, rise % 1);
    let d = smax(over - terrace * ledge, ground - y, 18);
    if (d > 45 || d < -70) return d;
    d += noise.fbm3(px * 0.02, y * 0.026, pz * 0.02, 3) * 15 * retreat;
    d += noise.noise3(px * 0.012, y * 0.09, pz * 0.012) * 7;
    return d;
  }

  function density(y) {
    let d = smin(caves.density(y), valley(y), 12);
    for (let i = 0; i < spans.length; i++) {
      const { x, z, half, dx, dz, r } = spans[i];
      const along = (px - x) * dx + (pz - z) * dz;
      if (Math.abs(along) > half) continue;
      const side = (px - x) * -dz + (pz - z) * dx;
      // They sag in the middle and are thick where they leave the wall.
      const bow = along / half;
      const thick = r * (0.72 + bow * bow * 1.5);
      const lift = y - spans[i].y - bow * bow * 22;
      const away = Math.hypot(side - bow * 16, lift * 1.2);
      if (away > thick + 30) continue;
      const lump = noise.fbm3(px * 0.04, y * 0.05, pz * 0.04, 3) * r * 0.9;
      d = smax(d, thick - away + lump, 10);
    }
    for (let i = 0; i < TOWERS.length; i++) {
      const { x, z, r, top } = TOWERS[i];
      const away = Math.hypot(px - x, pz - z);
      if (away > r * 2.6) continue;
      const waist = 1 + 0.35 * noise.noise2(y * 0.03, x) + (y < 80 ? 0.2 : 0);
      const lump = noise.fbm3(px * 0.045, y * 0.03, pz * 0.045, 3) * r * 0.8;
      d = Math.max(d, smin(top - y, r * waist - away + lump, 7));
    }
    return Math.max(Math.min(d, (summit - y) * 6), 8 - y);
  }

  // Like those of the caves, but they know what the valleys took away.
  const { castRock, groundAt, cliffFall } = createOpenLand({
    column: column,
    density: density,
    top: function () {
      return summit;
    },
    height: SIZE.y,
  });

  let strata = 0;
  let snowLine = 0;
  let isForge = false;
  function paintColumn(x, z) {
    px = x;
    pz = z;
    strata = noise.noise2(x * 0.01, z * 0.01) * 20;
    snowLine = SNOW_Y + noise.fbm2(x * 0.02, z * 0.02, 3) * 40;
    isForge =
      Math.hypot((x - FORGE.x) / FORGE.rx, (z - FORGE.z) / FORGE.rz) < 1.15;
  }

  function rock(y) {
    const roll = hash1(Math.floor((y + strata) / 11));
    if (roll < 0.14) return MAT.CLAY_CREAM;
    return roll < 0.5 ? MAT.STONE_LIGHT : MAT.STONE;
  }

  function paint(y, depth, steep, roof) {
    if (y < 3) return MAT.BEDROCK;
    if (isForge && y < 224) {
      if (y < LAVA_Y + 5) return MAT.MAGMA_ROCK;
      return hash1(Math.floor((y + strata) / 8)) < 0.4
        ? MAT.CLAY_RED
        : MAT.BASALT;
    }
    if (y > snowLine && steep <= 5 && depth < 4) return MAT.SNOW;
    if (y < SEA_Y + 3 && depth < 4) return MAT.SAND;
    const isShore =
      y > LAKE_Y - 26 && y < LAKE_Y + 2 && steep <= 4 && depth < 4;
    if (isShore && px < 420 && pz < 360) return MAT.SAND;
    if (depth === 0 && steep <= 2) return MAT.GRASS;
    if (depth <= 2 && steep <= 2) return MAT.DIRT;
    // Moss hangs on the walls in large patches, more of it further down.
    const cover = noise.noise3(px * 0.018, y * 0.026, pz * 0.018);
    if (roof && cover > 0) return MAT.MOSS;
    const least = steep <= 5 ? -0.05 : 0.24 + y * 0.0005;
    if (depth <= 1 && cover > least) return MAT.MOSS;
    return rock(y);
  }

  const features = createCaveFeatures({
    noise: noise,
    random: random,
    caves: { castRock: castRock, density: density },
    shafts: SHAFTS,
    pads: PADS,
    carves: carves,
    stamps: stamps,
  });
  for (const cave of CAVERNS) features.dripstone(cave, 16);

  for (const { position, yaw } of PORTAL.ends) {
    const [x, y, z] = position;
    carves.push(
      limb(
        [
          [x, y, z, 24],
          [x + Math.sin(yaw) * 62, y, z + Math.cos(yaw) * 62, 28],
        ],
        { mode: CARVE, noise: noise, bump: 3 }
      )
    );
  }

  carves.push(
    blob([POND.x, POND_Y + 4, POND.z], [POND.rx, 22, POND.rz], {
      mode: CARVE,
      noise: noise,
      bump: 0.2,
    })
  );

  // The great fall is a row of streams along the brink. The rock in front of
  // it is hollowed out, so that nothing breaks them on the way down.
  carves.push(
    limb(
      [
        [FALL.x, LAKE_Y + 14, FALL.z + 28, 36],
        [FALL.x, SEA_Y + 20, FALL.z + 34, 44],
      ],
      { mode: CARVE, noise: noise, bump: 4 }
    )
  );
  for (let i = -2; i <= 2; i++) {
    const lip = [FALL.x + i * 9.5, LAKE_Y, FALL.z + 1 + (i & 1) * 2.5];
    stamps.push(waterfall(lip, [0, 1], 13, SEA_Y - 2));
  }

  // Thin streams come down from the terraces: each falls over the first cliff
  // on the way from the mountains to the middle of the gorge.
  function thinStream(at, side) {
    const { x, z, acrossX, acrossZ, width } = onRing(at);
    const reach = width + 90;
    const way = [-acrossX * side, -acrossZ * side];
    const from = [x - way[0] * reach, z - way[1] * reach];
    const fall = cliffFall(from, way, reach, 11 + random() * 9, SEA_Y - 2);
    if (fall) stamps.push(fall);
  }
  thinStream(2.5, 1);
  thinStream(5.5, -1);
  thinStream(7.6, 1);
  thinStream(8.3, -1);
  thinStream(10.4, 1);
  features.roofFalls(FORGE, 3, 26, LAVA_Y, MAT.LAVAFALL);
  const spring = [POND.x - 30, POND.z + 18];
  const roof = castRock(spring[0], 176, spring[1], 1);
  stamps.push(
    waterfall([spring[0], roof + 2, spring[1]], [1, 0], 16, POND_Y - 2)
  );

  for (const { x, z, from, height, radius } of TREES) {
    const tree = giantTree([x, groundAt(x, z, from), z], {
      noise: noise,
      random: random,
      height: height,
      radius: radius,
      sway: 0.3,
      branches: 6,
      levels: 2,
      roots: 8,
      rootLength: height * 0.5,
      leafSize: height * 0.18,
      leafy: 0.9,
      accent: 0.05,
      groundAt: function (rx, rz) {
        return groundAt(rx, rz, from);
      },
    });
    stamps.push.apply(stamps, tree.features);
  }

  stamps.push(
    temple([TEMPLE.x, TEMPLE.y, TEMPLE.z], TEMPLE.depth, noise),
    // A hole in the vault lets the sun in.
    limb(
      [
        [TEMPLE.x + 3, 150, TEMPLE.z + 63, 15],
        [TEMPLE.x + 83, 290, TEMPLE.z - 5, 18],
      ],
      { mode: CARVE, noise: noise, bump: 3 }
    ),
    creepers([TEMPLE.x, TEMPLE.z], 90, TEMPLE.y + 40, TEMPLE.y + 140, 0.02)
  );
  // The eternal fire at the end of the hall.
  stamps.push.apply(
    stamps,
    crystalCluster(
      [TEMPLE.x, TEMPLE.y - 2, TEMPLE.z + 122],
      [0, 1, 0],
      22,
      6,
      MAT.CRYSTAL_GOLD,
      random
    )
  );

  const giant = giantTree([GIANT.x, groundAt(GIANT.x, GIANT.z, 190), GIANT.z], {
    noise: noise,
    random: random,
    height: GIANT.height,
    radius: GIANT.radius,
    sway: 0.12,
    branches: 8,
    levels: 2,
    roots: 12,
    rootLength: 120,
    leafSize: 22,
    leafy: 0.7,
    accent: 0.05,
    groundAt: function (rx, rz) {
      return groundAt(rx, rz, 190);
    },
  });
  stamps.push.apply(stamps, giant.features);
  stamps.push.apply(
    stamps,
    hollowOut(giant.trunk, {
      noise: noise,
      random: random,
      doors: [
        { at: 1, angle: 2.4 },
        { at: 1, angle: -0.3 },
        { at: 3, angle: 0.9 },
        { at: 4, angle: 3.6 },
        { at: 6, angle: -1.2 },
      ],
      room: 0.8,
      doorSize: 25,
    })
  );
  // The trunk is open at the top.
  const [neck, crown] = [giant.trunk[7], giant.trunk[9]];
  stamps.push(
    limb(
      [
        [neck[0], neck[1], neck[2], neck[3] * 0.8],
        [crown[0], crown[1], crown[2], 24],
        [crown[0], crown[1] + 50, crown[2], 28],
      ],
      { mode: CARVE, noise: noise, bump: 2 }
    )
  );

  // Woods gather on the banks and terraces. Those in blossom stand apart.
  for (let i = 0; i < 1500; i++) {
    const x = 60 + random() * (SIZE.x - 120);
    const z = 60 + random() * (SIZE.z - 120);
    const size = random();
    if (noise.fbm2(x * 0.013 + 70, z * 0.013, 2) < -0.02) continue;
    if (isNearPad(x, z)) continue;
    if (Math.hypot(x - GIANT.x, z - GIANT.z) < 128) continue;
    if (Math.abs(x - TEMPLE.x) < 100 && Math.abs(z - TEMPLE.z) < 70) continue;
    if (Math.hypot(x - FORGE.x, z - FORGE.z) < 60) continue;
    const y = groundAt(x, z);
    const isInLake = y < LAKE_Y + 2 && over < 0 && y > LAKE_Y - 34;
    if (y < SEA_Y + 3 || y > TREE_LINE || isInLake) continue;
    if (Math.abs(groundAt(x + 5, z) - y) > 4) continue;
    if (Math.abs(groundAt(x, z + 5) - y) > 4) continue;
    const gold = noise.noise2(x * 0.008, z * 0.008 + 40) + random() * 0.5;
    const isBroad = gold > 0.3 && y < SNOW_Y - 40;
    stamps.push(
      ...(isBroad
        ? broadTree([x, y, z], 18 + size * 16, { noise: noise, random: random })
        : pine([x, y, z], 20 + size * size * 30, noise))
    );
  }

  const gardens = [
    [HIDEOUT, 20, 0.6, MAT.CRYSTAL_CYAN],
    [HIDEOUT, 8, 0.7, MAT.CRYSTAL_PINK],
    [GARDEN, 18, 0.8, MAT.CRYSTAL_GREEN],
    [GARDEN, 6, 0.8, MAT.CRYSTAL_GOLD],
    [GROTTO, 16, 0.6, MAT.CRYSTAL_CYAN],
    [FORGE, 24, 0.4, MAT.CRYSTAL_PINK],
  ];
  for (const [cave, count, share, material] of gardens) {
    for (let i = 0; i < count; i++) {
      const [x, z] = features.somewhereIn(cave, 0.94);
      const size = 8 + random() * random() * 26;
      features.crystals(x, cave.y, z, random() < share, size, 5, material);
    }
  }
  for (const path of TUNNELS) {
    for (const [x, y, z] of path) {
      features.crystals(x + 9, y, z - 7, true, 12, 4, MAT.CRYSTAL_CYAN);
    }
  }

  for (const cave of [HIDEOUT, GARDEN, GROTTO]) {
    const reach = Math.max(cave.rx, cave.rz) + 16;
    stamps.push(creepers([cave.x, cave.z], reach, cave.y, SIZE.y - 4, 0.03));
  }
  for (const { x, z, half, y, r } of spans) {
    stamps.push(creepers([x, z], half, y - r * 2, y, 0.025));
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
    // Winds blow through the valleys, which are not bent like the caves.
    locate: function (x, z) {
      return [x, z];
    },
    paintColumn: paintColumn,
    paint: paint,
    carves: carves,
    stamps: stamps,
  };
}

export const level09Highfall = {
  id: 'level9',
  name: 'Highfall',
  created: '2026-12-24',
  size: SIZE,
  createGenerator: createGenerator,
  start: { x: 204, y: 322, z: 184, yaw: 0.96 },
  rivalStarts: [
    [606, 150, 430],
    [250, 160, 690],
    [412, 324, 340],
  ],
  pads: PADS.concat(NOOKS),
  // A ring around the Horn, with the homes on opposite sides.
  recommended: {
    mode: 'teams',
    ships: 8,
    weapons: ['missile', 'swarm', 'fireblaster'],
  },
  bases: [
    { name: 'Hideout', pad: NOOKS[2] },
    { name: 'Grotto', pad: NOOKS[4] },
    { name: 'River', pad: PADS[1] },
    { name: 'Tree', pad: NOOKS[1] },
  ],
  portals: [PORTAL],
  vents: [
    { x: 524, y: LAVA_Y, z: 640, radius: 26, height: 230, period: 15 },
    {
      x: 596,
      y: LAVA_Y,
      z: 600,
      radius: 18,
      height: 80,
      period: 19,
      offset: 8,
    },
  ],
  winds: [
    // The sea wind blows in through the gates.
    {
      path: [
        [1120, 150, 576, 40],
        [1040, 146, 564, 36],
        [930, 146, 560, 36],
      ],
    },
    {
      path: [
        [24, 150, 902, 44],
        [130, 146, 850, 36],
        [230, 146, 764, 36],
      ],
    },
    {
      path: RING.slice(1, 7).map(function ([x, z]) {
        return [x, 150, z, 34];
      }),
    },
    {
      path: RING.slice(7, 11).map(function ([x, z]) {
        return [x, 150, z, 32];
      }),
    },
  ],
  // A storm rolls in from the sea in every round.
  squall: {
    period: 300,
    snowLine: SNOW_Y - 30,
    clouds: 560,
    strikes: 5.5,
    rods: TOWERS.filter(function ({ top }) {
      return top > 200;
    }).map(function ({ x, z, top }) {
      return [x, top + 6, z];
    }),
  },
  views: [
    { from: [204, 322, 184], to: [404, 284, 300] },
    { from: [406, 302, 276], to: [500, 150, 560] },
    { from: [490, 112, 470], to: [408, 146, 306] },
    { from: [640, 140, 430], to: [830, 130, 560] },
    { from: [780, 210, 740], to: [640, 120, 830] },
    { from: [330, 140, 500], to: [230, 130, 620] },
    { from: [560, 130, 720], to: [510, 130, 600] },
    { from: [664, 200, 270], to: [812, 230, 238] },
    { from: [812, 200, 238], to: [820, 380, 240] },
    { from: [380, 120, 345], to: [270, 112, 320] },
    { from: [500, 130, 800], to: [522, 130, 930] },
    { from: [520, 112, 962], to: [515, 116, 1070] },
    { from: [800, 170, 850], to: [895, 126, 925] },
    { from: [1040, 210, 300], to: [900, 200, 220] },
    { from: [960, 150, 562], to: [1112, 170, 575] },
    { from: [900, 500, 960], to: [500, 150, 560] },
    { from: [204, 322, 184], to: [404, 330, 300], time: 142 },
    { from: [406, 302, 276], to: [500, 300, 560], time: 245 },
  ],
  flyers: [
    { type: 'bird', flocks: 9, minY: 110, maxY: 400, overLava: false },
    { type: 'butterfly', flocks: 10, minY: 60, maxY: 320, overLava: false },
    { type: 'bat', flocks: 4, minY: 100, maxY: 190, overLava: true },
  ],
  flora: { ferns: 0.045, lanterns: 0.012, strands: 0.05 },
  // Pollen in the sun.
  motes: { color: [1.2, 1.3, 0.7], size: 0.12 },
  palette: {
    STONE: { a: '#8f9186', b: '#74786f' },
    STONE_LIGHT: { a: '#aba896', b: '#929183' },
    CLAY_CREAM: { a: '#c4b795', b: '#aba082' },
    GRASS: { a: '#6fa04a', b: '#3b8450' },
    MOSS: { a: '#4e7d4c', b: '#336a52' },
    LEAF: { a: '#5d9c4a', b: '#2f7c50' },
    BLOOM: { a: '#ffd45e', b: '#ff935a' },
    SAND: { a: '#ecd9a8', b: '#d6bd88' },
    VINE: { a: '#5a9a4a', b: '#347c4c' },
    FERN: { a: '#78bc50', b: '#329866' },
    LANTERN: { a: '#ffd86a', b: '#ff8fc8' },
    // The forge.
    BASALT: { a: '#5a4ea6', b: '#3d347c' },
    CLAY_RED: { a: '#7d4a8c', b: '#5c3570' },
    CRYSTAL_PINK: { a: '#d79aff', b: '#7a3cf0', glow: 2.2 },
    CRYSTAL_CYAN: { glow: 1.2 },
    CRYSTAL_GREEN: { glow: 0.9 },
    WATERFALL: { a: '#ffffff', b: '#8fdcee', glow: 0.12 },
    LAVAFALL: { glow: 1 },
    MAGMA_ROCK: { glow: 1.2 },
  },
  liquids: [
    {
      type: 'lava',
      y: LAVA_Y,
      area: { x0: 400, z0: 552, x1: 650, z1: 728 },
    },
    {
      type: 'water',
      y: LAKE_Y,
      // The hideout lies below.
      bed: LAKE_Y - 40,
      area: { x0: 100, z0: 80, x1: 450, z1: FALL.z },
      shallow: [0.05, 0.56, 0.6],
      deep: [0.005, 0.15, 0.4],
      clarity: 0.06,
    },
    {
      type: 'water',
      y: POND_Y,
      bed: POND_Y - 34,
      area: { x0: 792, z0: 826, x1: 976, z1: 996 },
      shallow: [0.06, 0.6, 0.58],
      deep: [0.005, 0.2, 0.36],
      clarity: 0.05,
    },
    {
      type: 'water',
      y: SEA_Y,
      shallow: [0.04, 0.54, 0.56],
      deep: [0.004, 0.14, 0.38],
      clarity: 0.065,
    },
  ],
  light: {
    sunDirection: [0.42, 0.74, -0.36],
    sunColor: [3.7, 3.1, 2.15],
    skyColor: [0.52, 0.72, 0.9],
    shade: [0.98, 0.98, 1.06],
    bounce: 0.85,
    glow: 2.1,
    floor: [0.09, 0.115, 0.14],
    headlight: 0,
  },
  ambience: {
    echo: 0.25,
    air: 0.6,
    airPitch: 380,
    surf: 0.35,
    drips: 0.15,
    depths: 0.02,
    bubbles: 0.15,
  },
  atmosphere: {
    zenith: [0.05, 0.22, 0.66],
    horizon: [0.46, 0.74, 0.95],
    nadir: [0.07, 0.2, 0.28],
    backdrop: {
      y: SEA_Y,
      near: [0.07, 0.22, 0.17],
      far: [0.27, 0.46, 0.6],
      light: 2,
      glow: [1.8, 2.1, 2.4],
      peaks: 0.62,
      gaps: 0.2,
      glows: 0.15,
      seed: 21,
    },
    sunGlow: [1.1, 0.75, 0.4],
    sunDisc: [40, 32, 20],
    clouds: {
      amount: 0.62,
      scale: 1.2,
      tall: 0.9,
      seed: 6.1,
      shadow: 1,
      light: [2.2, 2.1, 1.9],
      shade: [0.45, 0.68, 1.0],
    },
    fog: {
      base: 0.0004,
      low: 0.0009,
      y: 70,
      falloff: 60,
      tint: [1.0, 1.02, 0.96],
      ambient: 0.6,
      sun: 0.8,
      // Fills the gorges, so that height decides how far one sees.
      mist: { amount: 0.024, top: 112 },
    },
    exposure: 0.92,
    bloom: 0.16,
    grade: [1.05, 1.04],
  },
};
