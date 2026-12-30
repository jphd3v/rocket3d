import { lerp, smoothstep } from '../math.js';
import { createCaveFeatures } from '../world/cave-features.js';
import { createCaves } from '../world/caves.js';
import { MAT } from '../world/materials.js';
import {
  createNoise,
  createRandom,
  hash1,
  hash3,
  hashSeed,
  smax,
  smin,
} from '../world/noise.js';
import {
  broadTree,
  createOpenLand,
  nearPath,
  pine,
} from '../world/open-land.js';
import {
  blob,
  creepers,
  crystalCluster,
  forBox,
  landingPad,
  limb,
} from '../world/stamps.js';
import { giantTree, hollowOut } from '../world/trees.js';

const SIZE = { x: 1152, y: 384, z: 1152 };
const LAKE_Y = 92;
const LAVA_Y = 116;

// A frozen lake under the northern lights. Around it lie valleys between walls of
// ice, and a glacier full of fast chutes that sheets of ice close. Hot springs
// keep one small place green.
const LAKE = { x: 560, z: 600, r: 186 };
const SPIRES = { x: 604, z: 578 };
// The fire below the lava cave reaches out under the lake: a ridge along a path
// of [x, z] that glows through the ice, and holes that it has melted, each with a
// geyser in it.
const RIFT = [
  [690, 700],
  [646, 668],
  [612, 694],
  [560, 676],
  [512, 700],
  [470, 668],
];
const RIFT_TOP = 85;
const MELTED = [
  { x: 630, y: LAKE_Y, z: 684, radius: 12, height: 70, period: 14, offset: 7 },
  { x: 536, y: LAKE_Y, z: 690, radius: 10, height: 60, period: 12, offset: 4 },
];
// Deep cracks in the glacier: [x, z, height of the ground, half width there].
const CREVASSES = [
  [
    [862, 214, 196, 20],
    [936, 306, 150, 24],
    [916, 404, 126, 27],
    [968, 496, 128, 24],
    [930, 584, 152, 22],
    [846, 604, 186, 20],
  ],
  [
    [936, 306, 150, 22],
    [1010, 286, 158, 24],
    [1052, 214, 188, 20],
  ],
];
// A hollow behind a wall of clear ice, where something has slept for long.
const DEN = {
  x: 1034,
  y: 150,
  z: 400,
  rx: 66,
  ry: 36,
  rz: 56,
  floor: 128,
};
const DEN_WINDOW = 966;
// Paths of [x, z] with their half width, and the height of their ground at the
// start and at the end.
const SPRINGS = {
  path: [
    [410, 640],
    [250, 650],
    [180, 480],
    [226, 300],
  ],
  half: 74,
  from: 112,
  to: 172,
};
const GLACIER = {
  path: [
    [850, 176],
    [960, 330],
    [950, 540],
    [770, 616],
  ],
  half: 88,
  from: 232,
  to: 196,
};
const VALLEYS = [
  SPRINGS,
  GLACIER,
  {
    path: [
      [560, 440],
      [476, 280],
      [630, 156],
      [850, 176],
    ],
    half: 64,
    from: 100,
    to: 214,
  },
  {
    path: [
      [226, 300],
      [340, 216],
      [476, 280],
    ],
    half: 42,
    from: 186,
    to: 178,
  },
];
// Hot water: x, z, radius, height.
const POOLS = [
  { x: 262, z: 640, r: 44, y: 134 },
  { x: 188, z: 474, r: 46, y: 154 },
];
// The green place, around both pools.
const REFUGE = { x: 222, z: 556, r: 150 };
const CHERRY = { x: 214, z: 556, height: 118, radius: 23 };

const ICE_HALL = {
  x: 410,
  y: 160,
  z: 920,
  rx: 134,
  ry: 76,
  rz: 112,
  floor: 106,
};
const FORGE = {
  x: 806,
  y: 168,
  z: 900,
  rx: 116,
  ry: 70,
  rz: 102,
  floor: 104,
};
const CAVERNS = [ICE_HALL, FORGE, DEN];
const SHAFTS = [
  { x: 420, z: 926, r: 30, from: 205 },
  { x: 822, z: 892, r: 18, from: 215 },
];
// Down through the glacier, from its top to the shore of the lake.
const CHUTES = [
  [
    [926, 262, 270, 44],
    [908, 206, 372, 32],
    [846, 172, 446, 30],
    [774, 142, 498, 32],
    [690, 120, 536, 40],
  ],
  [
    [990, 236, 440, 42],
    [952, 188, 566, 32],
    [866, 160, 640, 30],
    [790, 134, 680, 32],
    [690, 116, 664, 40],
  ],
  [
    [962, 226, 520, 42],
    [1024, 188, 640, 32],
    [1000, 168, 764, 32],
    [900, 160, 850, 40],
  ],
];
const TUNNELS = CHUTES.concat([
  [
    [530, 120, 746, 40],
    [470, 132, 840, 38],
    [430, 146, 890, 44],
  ],
  [
    [352, 138, 712, 34],
    [336, 152, 800, 34],
    [370, 156, 880, 42],
  ],
  // The way to the den, closed by a window of ice.
  [
    [926, 150, 402, 26],
    [1000, 152, 400, 36],
  ],
  // Where the ice hall ends in fire.
  [
    [500, 150, 926, 40],
    [610, 160, 962, 34],
    [720, 164, 920, 42],
  ],
  [
    [790, 160, 820, 38],
    [724, 138, 756, 34],
    [670, 122, 700, 40],
  ],
]);

// Sheets of ice that ships have to ram or shoot: points of the tunnels they close,
// each with a second one to face.
const CURTAINS = [
  [CHUTES[0][2], CHUTES[0][3]],
  [CHUTES[1][2], CHUTES[1][3]],
  [CHUTES[2][2], CHUTES[2][3]],
  [TUNNELS[4][1], TUNNELS[4][2]],
  [TUNNELS[6][1], TUNNELS[6][2]],
];

const STAR_RAYS = 10;

const PADS = [
  { x: 362, y: 122, z: 604, radius: 13 },
  { x: 560, y: 184, z: 196, radius: 13 },
];
// More pads, in places that take some looking for. They are stamped last, so that
// nothing else depends on them.
const NOOKS = [
  { x: 374, y: 108, z: 928, radius: 13 },
  { x: 790, y: 122, z: 896, radius: 13 },
  { x: 888, y: 206, z: 540, radius: 13 },
];
const GEYSERS = [
  { x: 262, y: 134, z: 640, radius: 17, height: 120, period: 9, offset: 0 },
  { x: 188, y: 154, z: 474, radius: 17, height: 120, period: 11, offset: 5 },
].concat(MELTED);

// A dragon curled up around itself, its head on its tail and facing west.
function sleepingDragon([x, y, z], noise) {
  function scales(_x, ly, _z, out) {
    return out > 0.5 && ly < y + 1 ? MAT.BONE : MAT.MARBLE;
  }
  const features = [];
  function add(points, skin, bump = 0.5) {
    features.push(
      limb(
        points.map(function ([dx, dy, dz, r]) {
          return [x + dx, y + dy, z + dz, r];
        }),
        { noise: noise, bump: bump, skin: skin }
      )
    );
  }
  function horn() {
    return MAT.BONE;
  }
  function wing() {
    return MAT.WOOD;
  }

  const body = [];
  for (let i = 0; i <= 26; i++) {
    const t = i / 26;
    const angle = 3.5 - t * 7.6;
    const r = lerp(17, 30, smoothstep(0, 0.45, t)) - smoothstep(0.8, 1, t) * 4;
    const thick = 1 + 9.5 * Math.sin(Math.PI * Math.pow(t, 0.72)) ** 0.9;
    body.push([
      Math.cos(angle) * r,
      thick * 0.55 + (1 - t) * 5,
      Math.sin(angle) * r * 0.86,
      thick,
    ]);
  }
  body.reverse();
  add(body, scales);
  for (let i = 2; i < body.length - 3; i++) {
    const [bx, by, bz, r] = body[i];
    add(
      [
        [bx, by + r * 0.8, bz, r * 0.3],
        [bx * 0.94, by + r * 1.5 + 1, bz * 0.94, 0.6],
      ],
      horn,
      0
    );
  }

  // Neck and head.
  const head = [-31, 7, 3];
  add(
    [
      [-12, 9, 22, 7],
      [-24, 13, 17, 5.6],
      [-30, 11, 10, 5],
      [...head, 5.4],
      [-35, 5.4, -6, 4.2],
      [-37, 4.6, -13, 2.8],
    ],
    scales
  );
  for (const side of [-1, 1]) {
    add(
      [
        [head[0] + side * 3, 11, 3, 1.8],
        [head[0] + side * 6, 16, 9, 1.3],
        [head[0] + side * 7, 22, 12, 0.5],
      ],
      horn,
      0
    );
    add(
      [
        [head[0] + side * 4.6, 8.6, -2, 1.3],
        [head[0] + side * 4.6, 8.6, -3, 1.3],
      ],
      function () {
        return MAT.CRYSTAL_GOLD;
      },
      0
    );
  }

  // A wing folded over the back.
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const tip = [lerp(6, 34, t), lerp(26, 6, t * t), lerp(-30, 6, t)];
    add(
      [
        [16, 16, 16, 2.2],
        [lerp(12, 24, t), lerp(31, 20, t), lerp(-2, 10, t), 1.7],
        [...tip, 0.9],
      ],
      wing,
      0
    );
  }
  return features;
}

// A star of white cracks tells pilots that a sheet gives way. Every other ray
// begins further out, so that the middle stays clear.
function isCrack(across, up) {
  const far = Math.hypot(across, up);
  const turn = (Math.atan2(up, across) / (Math.PI * 2) + 0.53) * STAR_RAYS;
  const ray = Math.round(turn);
  if (far < (ray % 2 === 0 ? 1 : 9)) return false;
  const zigzag = Math.abs(((far / 9 + ray * 0.37) % 1) - 0.5) * 4 - 1;
  const off = ((turn - ray) / STAR_RAYS) * Math.PI * 2 * far;
  return Math.abs(off - zigzag * 1.3) < 0.55;
}

function createGenerator() {
  const noise = createNoise('borealis:rocket3d-review');
  const random = createRandom(hashSeed('borealis-features:rocket3d-review'));
  const carves = [];
  const stamps = [];

  // Of the current column: distance over the edge of the open land, the height
  // of its ground and of the rock beside it, and how warm and icy it is, 0..1.
  let px = 0;
  let pz = 0;
  let over = 0;
  let ground = 0;
  let summit = 0;
  let step = 0;
  let warmth = 0;
  let ice = 0;
  // The same for the glacier alone.
  let glacier = 0;
  let calm = 0;
  // How far the rift under the lake is.
  let rift = 0;
  // How far the nearest crevasse is, its half width and its ground.
  let slit = 0;
  let slitWidth = 0;
  let slitGround = 0;

  const caves = createCaves({
    noise: noise,
    caverns: CAVERNS,
    tunnels: TUNNELS,
    shafts: SHAFTS,
    top: function () {
      return summit;
    },
    warp: 13,
    hills: 22,
    rough: 15,
    clearings: [],
  });

  function findLand(x, z) {
    const away = Math.hypot(x - LAKE.x, z - LAKE.z);
    over = away - LAKE.r;
    ground = lerp(46, LAKE_Y + 3, smoothstep(0.5, 1.02, away / LAKE.r));
    ice = 0;
    for (const valley of VALLEYS) {
      const [off, along] = nearPath(valley.path, x, z);
      const edge = off - valley.half;
      const bed = lerp(valley.from, valley.to, along);
      if (valley === SPRINGS) warmth = smoothstep(70, 14, edge);
      if (valley === GLACIER) glacier = smoothstep(56, 10, edge);
      ice = Math.max(ice, smoothstep(56, 10, edge));
      // Where two of them meet, one ground turns into the other.
      const share = smoothstep(-24, 24, over - edge);
      ground = lerp(ground, bed, share);
      over = Math.min(over, edge);
    }
    const off = Math.hypot(x - REFUGE.x, z - REFUGE.z);
    warmth *= smoothstep(REFUGE.r, REFUGE.r * 0.7, off);
  }

  function findCrevasse(x, z) {
    slit = Number.POSITIVE_INFINITY;
    for (const path of CREVASSES) {
      const [off, along] = nearPath(path, x, z);
      if (off >= slit) continue;
      const at = Math.min(
        path.length - 2,
        Math.floor(along * (path.length - 1))
      );
      const t = along * (path.length - 1) - at;
      slit = off;
      slitGround = lerp(path[at][2], path[at + 1][2], t);
      slitWidth = lerp(path[at][3], path[at + 1][3], t);
    }
    // Thin at its ends.
    if (slit < 140) glacier = Math.max(glacier, smoothstep(110, 60, slit));
    ice = Math.max(ice, glacier);
  }

  function column(x, z) {
    px = x;
    pz = z;
    const wide = noise.fbm2(x * 0.008 + 20, z * 0.008, 3) * 44;
    const bent = noise.fbm2(x * 0.008, z * 0.008 + 60, 3) * 44;
    findLand(x + wide, z + bent);
    findCrevasse(x + wide * 0.4, z + bent * 0.4);
    over += noise.fbm2(x * 0.02, z * 0.02, 3) * 20;
    ground += noise.fbm2(x * 0.021, z * 0.021, 3) * 16;
    step = noise.fbm2(x * 0.009 + 31, z * 0.009, 2) * 40;
    rift = nearPath(RIFT, x + wide * 0.3, z + bent * 0.3)[0];
    ground = Math.max(ground, lerp(RIFT_TOP, 40, smoothstep(10, 44, rift)));

    const wave = 1 - Math.abs(noise.fbm2(x * 0.007, z * 0.007, 4)) * 2;
    const crag = 1 - Math.abs(noise.fbm2(x * 0.016 + 3, z * 0.016, 3)) * 2;
    const inland = Math.min(x, z, SIZE.x - x, SIZE.z - z) + wide * 0.5;
    const high = 236 + wave * wave * 74;
    const rim = 334 + crag * crag * 60;
    summit = Math.min(SIZE.y - 5, lerp(high, rim, smoothstep(120, 40, inland)));

    // No rough ground at the pools, or the water would hang over its hollows.
    calm = 0;
    for (const pool of POOLS) {
      const off = Math.hypot(x - pool.x, z - pool.z) + wide * 0.15;
      const near = smoothstep(pool.r + 62, pool.r + 34, off);
      ground = lerp(ground, Math.max(ground, pool.y + 4), near);
      calm = Math.max(calm, near);
      ground = lerp(
        ground,
        pool.y - 12,
        smoothstep(pool.r + 6, pool.r - 12, off)
      );
    }
    for (const pad of PADS) {
      const flat = smoothstep(46, 22, Math.hypot(x - pad.x, z - pad.z));
      ground = lerp(ground, pad.y - 5, flat);
    }
    caves.column(x, z);
  }

  function land(y) {
    const rise = Math.max(0, y - ground + step) / 52;
    const terrace = Math.floor(rise) + smoothstep(0.85, 1, rise % 1);
    let d = smax(over - terrace * 10, ground - y, 18);
    if (d > 45 || d < -70) return d;
    const rough = lerp(1, 0.6, glacier) * (1 - 0.85 * calm);
    d += noise.fbm3(px * 0.015, y * 0.02, pz * 0.015, 2) * 19 * rough;
    d += noise.noise3(px * 0.009, y * 0.055, pz * 0.009) * 7 * rough;
    return d;
  }

  // Walls that lean towards each other in long smooth waves.
  function crevasse(y) {
    if (slit > 90) return 1e3;
    const up = y - slitGround;
    const wave = noise.noise3(px * 0.016, y * 0.034, pz * 0.016);
    const wall = slit - slitWidth - up * 0.07 - wave * 11;
    return smax(wall, -up, 16);
  }

  function density(y) {
    const open = smin(land(y), crevasse(y), 14);
    const d = smin(caves.density(y), open, 12);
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
  let iceTop = 0;
  let cave = ICE_HALL;
  let isInside = false;
  function paintColumn(x, z) {
    column(x, z);
    strata = noise.noise2(x * 0.011, z * 0.011) * 18;
    warmth += noise.fbm2(x * 0.03, z * 0.03, 3) * 0.7 * Math.sign(warmth);
    const ragged = noise.fbm2(x * 0.02 + 9, z * 0.02, 3);
    ice += ragged * 0.5;
    glacier += ragged * 0.5;
    iceTop = ground + 46 + ragged * 50;
    cave = caves.nearestCavern();
    isInside = caves.cavernOff < 1.15;
  }

  function paintWarm(y, depth, steep, roof) {
    // Steps of lime where the hot water runs.
    for (const pool of POOLS) {
      const off = Math.hypot(px - pool.x, pz - pool.z);
      if (off < pool.r + 14 && y < pool.y + 5 && depth < 4) {
        return y < pool.y ? MAT.SAND : MAT.CLAY_CREAM;
      }
    }
    if (depth === 0 && steep <= 3) return MAT.GRASS;
    if (depth <= 2 && steep <= 3) return MAT.DIRT;
    const cover = noise.noise3(px * 0.022, y * 0.028, pz * 0.022);
    if (roof && cover > -0.05) return MAT.MOSS;
    if (depth <= 1 && cover > (steep <= 5 ? -0.1 : 0.12)) return MAT.MOSS;
    return y % 2 === 0 && cover < -0.4 ? MAT.STONE_LIGHT : MAT.STONE;
  }

  function paint(y, depth, steep, roof) {
    if (y < 3) return MAT.BEDROCK;
    if (isInside && cave === FORGE) {
      const crack = noise.noise3(px * 0.04, y * 0.05, pz * 0.04);
      if (depth <= 1 && y < 150 && crack > 0.36) return MAT.MAGMA_ROCK;
      return MAT.BASALT;
    }
    if (isInside && cave !== FORGE) {
      if (!roof && depth <= 1 && steep <= 1) return MAT.SNOW;
      return iceAt(y);
    }
    if (warmth > 0.5 && y < 236) return paintWarm(y, depth, steep, roof);
    if (y < LAKE_Y - 2) {
      const melt = rift + noise.noise3(px * 0.07, y * 0.07, pz * 0.07) * 13;
      if (melt < 17) return MAT.MAGMA_ROCK;
      if (melt < 32) return MAT.BASALT;
      return depth < 3 ? MAT.STONE_DARK : MAT.STONE;
    }
    // Snow lies on what is flat, and steep walls stay clean.
    if (!roof && steep <= 1 && depth < 4) return MAT.SNOW;
    return rockAt(y);
  }

  // Outside of the glacier dark rock stands over the ice, and around the lake,
  // where the spires need it behind them.
  function rockAt(y) {
    const isIcy = glacier > 0.45 || (ice > 0.45 && y < iceTop);
    if (isIcy && y > 100) return iceAt(y);
    const roll = hash1(Math.floor((y + strata) / 17));
    return roll < 0.45 ? MAT.STONE_DARK : MAT.STONE;
  }

  // The deeper, the bluer.
  function iceAt(y) {
    const deep = 196 + noise.noise3(px * 0.012, y * 0.05, pz * 0.012) * 40;
    return y < deep ? MAT.DEEP_ICE : MAT.ICE;
  }

  const features = createCaveFeatures({
    noise: noise,
    random: random,
    caves: { castRock: castRock, density: density, column: column },
    shafts: SHAFTS,
    pads: [],
    carves: carves,
    stamps: stamps,
  });
  features.dripstone(ICE_HALL, 46);
  features.dripstone(FORGE, 16);
  features.pillars(ICE_HALL, 4, 7);
  features.basaltColumns(FORGE, 12, LAVA_Y);

  // One dark sheet of ice covers the lake. It is broken around the spires and
  // open in a few places, so that nobody has to break through.
  const reach = LAKE.r + 60;
  const cells = 58;
  stamps.push({
    minX: LAKE.x - reach,
    maxX: LAKE.x + reach,
    minZ: LAKE.z - reach,
    maxZ: LAKE.z + reach,
    stamp: function (tile) {
      forBox(
        tile,
        LAKE.x - reach,
        LAKE_Y - 2,
        LAKE.z - reach,
        LAKE.x + reach,
        LAKE_Y - 2,
        LAKE.z + reach,
        function (x, _y, z, index) {
          const [border, plate] = findPlate(x, z);
          const spire = Math.hypot(x - SPIRES.x, z - SPIRES.z);
          const isBroken = plate > 0.88 || spire < 40 + plate * 34;
          if (isBroken && (border < 7 || plate > 0.45)) return;
          const isMelted = MELTED.some(function (hole) {
            const edge =
              hole.radius * 1.7 + noise.noise2(x * 0.09, z * 0.09) * 4;
            return Math.hypot(x - hole.x, z - hole.z) < edge;
          });
          if (isMelted) return;
          const drift =
            noise.fbm2(x * 0.011 + z * 0.006, z * 0.028 - x * 0.012, 3) * 1.4;
          const snow = Math.min(4, Math.floor((drift - 0.3) * 14));
          for (let up = 0; up < 3 + Math.max(0, snow); up++) {
            if (tile.vox[index + up] !== 0) continue;
            tile.vox[index + up] = up >= 3 ? MAT.SNOW : MAT.CLEAR_ICE;
          }
        }
      );
    },
  });
  // Distance to the border of the plate of ice at a place, and a random number
  // for that plate.
  function findPlate(x, z) {
    let nearest = Number.POSITIVE_INFINITY;
    let second = nearest;
    let plate = 0;
    const cx = Math.floor(x / cells);
    const cz = Math.floor(z / cells);
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let k = cz - 1; k <= cz + 1; k++) {
        const off = Math.hypot(
          x - (i + hash3(i, 1, k)) * cells,
          z - (k + hash3(i, 2, k)) * cells
        );
        if (off < nearest) {
          second = nearest;
          nearest = off;
          plate = hash3(i, 3, k);
        } else second = Math.min(second, off);
      }
    }
    return [second - nearest, plate];
  }

  // Spires of clear ice break out of the lake and catch the lights.
  for (const [dx, dz, size, count] of [
    [0, 0, 204, 13],
    [-66, 46, 108, 9],
    [58, 66, 92, 8],
    [-150, -60, 84, 7],
    [40, -96, 76, 7],
  ]) {
    stamps.push(
      ...crystalCluster(
        [SPIRES.x + dx, 40, SPIRES.z + dz],
        [0, 1, 0],
        size,
        count,
        MAT.CRYSTAL_CYAN,
        random,
        0.07
      )
    );
  }

  // Colored lights on the dark ground of the lake.
  const lights = [MAT.CRYSTAL_PINK, MAT.CRYSTAL_GREEN, MAT.CRYSTAL_GOLD];
  for (let i = 0; i < 34; i++) {
    const angle = random() * Math.PI * 2;
    const away = LAKE.r * (0.2 + 0.68 * random());
    const x = LAKE.x + Math.cos(angle) * away;
    const z = LAKE.z + Math.sin(angle) * away;
    const y = groundAt(x, z, LAKE_Y - 8);
    if (rift < 24) continue;
    const size = 7 + random() * random() * (LAKE_Y - 14 - y);
    stamps.push(
      ...crystalCluster([x, y, z], [0, 1, 0], size, 6, lights[i % 3], random)
    );
  }

  // Clear ice wherever a box is empty, or what `pick` makes of a place in it.
  function pane(x0, y0, z0, x1, y1, z1, pick) {
    stamps.push({
      minX: x0,
      maxX: x1,
      minZ: z0,
      maxZ: z1,
      stamp: function (tile) {
        forBox(tile, x0, y0, z0, x1, y1, z1, function (x, y, z, index) {
          if (tile.vox[index] !== 0) return;
          tile.vox[index] = pick ? pick(x, y, z) : MAT.CLEAR_ICE;
        });
      },
    });
  }
  // In front of the den, across the tunnels, and in the skylight of the ice hall.
  pane(
    DEN_WINDOW,
    DEN.floor - 14,
    DEN.z - 70,
    DEN_WINDOW + 3,
    DEN.y + 40,
    DEN.z + 70
  );
  for (const [[x, y, z, r], [ax, ay, az]] of CURTAINS) {
    const long = Math.hypot(ax - x, ay - y, az - z);
    const [dx, dy, dz] = [(ax - x) / long, (ay - y) / long, (az - z) / long];
    const wide = r + 20;
    pane(
      x - wide,
      y - wide,
      z - wide,
      x + wide,
      y + wide,
      z + wide,
      function (vx, vy, vz) {
        const off = (vx - x) * dx + (vy - y) * dy + (vz - z) * dz;
        if (Math.abs(off) > 2) return 0;
        const across = ((vx - x) * dz - (vz - z) * dx) / Math.hypot(dx, dz);
        return isCrack(across, vy - y) ? MAT.CRACKED_ICE : MAT.CLEAR_ICE;
      }
    );
  }
  const [light] = SHAFTS;
  pane(light.x - 50, 226, light.z - 50, light.x + 50, 228, light.z + 50);
  stamps.push(...sleepingDragon([DEN.x + 4, DEN.floor + 6, DEN.z], noise));

  // Falls that froze where they fell.
  for (let i = 0; i < 90; i++) {
    const valley = VALLEYS[1 + (i % 3)].path;
    const at = Math.floor(random() * (valley.length - 1));
    const t = random();
    const x = lerp(valley[at][0], valley[at + 1][0], t);
    const z = lerp(valley[at][1], valley[at + 1][1], t);
    const angle = random() * Math.PI * 2;
    const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
    const start = [x + dx * 170, z + dz * 170];
    const fall = cliffFall(start, [-dx, -dz], 150, 10, LAKE_Y);
    if (!fall) continue;
    const [lx, ly, lz] = fall.fall.lip;
    if (ly > 330 || ly < 150) continue;
    if (Math.hypot(lx - DEN_WINDOW, lz - DEN.z) < 70) continue;
    const wide = 10 + random() * 16;
    for (let k = -wide; k <= wide; k += 3.4) {
      const sx = lx - dz * k - dx * 3;
      const sz = lz + dx * k - dz * 3;
      const long = 26 + random() * 60 * (1 - Math.abs(k / wide) * 0.6);
      const r = 2.4 + random() * 2.2;
      stamps.push(
        limb(
          [
            [sx + dx * 6, ly, sz + dz * 6, r],
            [sx, ly - 4, sz, r * 1.2],
            [sx - dx * 2, ly - long, sz - dz * 2, 0.8],
          ],
          { material: random() < 0.3 ? MAT.CRYSTAL_CYAN : MAT.ICE }
        )
      );
    }
  }

  // The great cherry tree of the warm valley, hollow and lit from inside.
  const root = groundAt(CHERRY.x, CHERRY.z, 230);
  const cherry = giantTree([CHERRY.x, root, CHERRY.z], {
    noise: noise,
    random: random,
    height: CHERRY.height,
    radius: CHERRY.radius,
    sway: 0.2,
    branches: 8,
    levels: 2,
    roots: 11,
    rootLength: 62,
    leafSize: 20,
    leafy: 0.95,
    accent: -0.7,
    groundAt: function (x, z) {
      return groundAt(x, z, 230);
    },
  });
  stamps.push(
    ...cherry.features,
    ...hollowOut(cherry.trunk, {
      noise: noise,
      random: random,
      doors: [
        { at: 1, angle: 0.2 },
        { at: 1, angle: 3.2 },
        { at: 3, angle: 1.8 },
      ],
      room: 0.74,
      doorSize: 12,
    })
  );

  function isFlat(x, y, z) {
    return (
      Math.abs(groundAt(x + 4, z, y + 8) - y) <= 4 &&
      Math.abs(groundAt(x, z + 4, y + 8) - y) <= 4
    );
  }
  for (let i = 0; i < 2300; i++) {
    const x = 60 + random() * (SIZE.x - 120);
    const z = 60 + random() * (SIZE.z - 120);
    const size = random();
    if (noise.fbm2(x * 0.014 + 70, z * 0.014, 2) < -0.05) continue;
    if (
      PADS.concat(POOLS).some(function (place) {
        const room = (place.r || 14) + 14;
        return Math.hypot(x - place.x, z - place.z) < room;
      }) ||
      Math.hypot(x - CHERRY.x, z - CHERRY.z) < 46
    ) {
      continue;
    }
    const y = groundAt(x, z, 344);
    const isWarm = warmth > 0.6 && y < 226;
    if (y < LAKE_Y + 6 || y > 330 || (glacier > 0.4 && !isWarm)) continue;
    if (!isFlat(x, y, z)) continue;
    if (isWarm) {
      if (size > 0.45) continue;
      const look = { noise: noise, random: random, accent: -0.12 };
      stamps.push(...broadTree([x, y, z], 12 + size * 32, look));
    } else {
      stamps.push(...pine([x, y, z], 15 + size * size * 30, noise, true));
    }
  }

  // Lamps in the green valley, and boulders of ice on the glacier.
  for (let i = 0; i < 46; i++) {
    const [ax, az] = SPRINGS.path[i % 4];
    const [bx, bz] = SPRINGS.path[Math.min(3, (i % 4) + 1)];
    const t = random();
    const x = lerp(ax, bx, t) + (random() - 0.5) * 130;
    const z = lerp(az, bz, t) + (random() - 0.5) * 130;
    const y = groundAt(x, z, 230);
    if (warmth < 0.7 || y < 108) continue;
    const material = i % 3 === 0 ? MAT.CRYSTAL_PINK : MAT.CRYSTAL_GOLD;
    const size = 6 + random() * random() * 20;
    stamps.push(
      ...crystalCluster([x, y - 2, z], [0, 1, 0], size, 5, material, random)
    );
  }
  for (let i = 0; i < 60; i++) {
    const [ax, az] = GLACIER.path[i % 3];
    const [bx, bz] = GLACIER.path[(i % 3) + 1];
    const t = random();
    const x = lerp(ax, bx, t) + (random() - 0.5) * 170;
    const z = lerp(az, bz, t) + (random() - 0.5) * 170;
    const y = groundAt(x, z, 344);
    if (y < 180 || y > 300) continue;
    const r = 4 + random() * random() * 17;
    const look = {
      noise: noise,
      bump: 0.35,
      pick: function (_x, ly) {
        return ly > y + r * 0.45 ? MAT.SNOW : MAT.ICE;
      },
    };
    stamps.push(blob([x, y + r * 0.2, z], [r, r * 1.3, r], look));
  }

  const gardens = [
    [DEN, 8, 24, MAT.CRYSTAL_CYAN],
    [DEN, 8, 14, MAT.CRYSTAL_GOLD],
    [ICE_HALL, 30, 44, MAT.CRYSTAL_CYAN],
    [ICE_HALL, 10, 30, MAT.CRYSTAL_PINK],
    [FORGE, 12, 22, MAT.CRYSTAL_GOLD],
  ];
  for (const [place, count, tall, material] of gardens) {
    for (let i = 0; i < count; i++) {
      const [x, z] = features.somewhereIn(place, 0.92);
      const size = 10 + random() * random() * tall;
      features.crystals(x, place.y, z, random() < 0.6, size, 5, material);
    }
  }
  for (const path of TUNNELS) {
    for (let i = 0; i < path.length - 1; i++) {
      const [a, b] = [path[i], path[i + 1]];
      for (let k = 0; k < 2; k++) {
        const t = (k + random()) / 2;
        const x = lerp(a[0], b[0], t) + (random() - 0.5) * 30;
        const z = lerp(a[2], b[2], t) + (random() - 0.5) * 30;
        const y = lerp(a[1], b[1], t);
        const up = random() < 0.5;
        features.crystals(x, y, z, up, 9 + random() * 9, 5, MAT.CRYSTAL_CYAN);
      }
    }
  }
  stamps.push(creepers([CHERRY.x, CHERRY.z], 100, 110, 260, 0.03));
  for (const { x, y, z, radius } of PADS.concat(NOOKS)) {
    stamps.push(landingPad(x, y, z, radius));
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

export const level12Borealis = {
  id: 'level12',
  name: 'Borealis',
  created: '2026-12-25',
  size: SIZE,
  roof: 372,
  createGenerator: createGenerator,
  start: { x: 566, y: 128, z: 738, yaw: Math.PI },
  rivalStarts: [
    [420, 130, 560],
    [690, 130, 520],
    [308, 156, 708],
  ],
  pads: PADS.concat(NOOKS),
  // The homes come first. Each has one of the others closer than the enemy.
  recommended: {
    mode: 'teams',
    ships: 6,
    weapons: ['fireblaster', 'missile', 'bouncer'],
  },
  bases: [
    { name: 'Pines', pad: PADS[1] },
    { name: 'Forge', pad: NOOKS[1] },
    { name: 'Shore', pad: PADS[0] },
    { name: 'Ice Hall', pad: NOOKS[0] },
  ],
  portals: [
    {
      ends: [
        { position: [350, 150, 950], yaw: 1.2 },
        { position: [900, 262, 236], yaw: 2.6 },
      ],
      radius: 12,
      tint: [0.6, 2.2, 1.5],
    },
  ],
  winds: CHUTES.map(function (path) {
    return { path: path, tint: [0.7, 1.2, 1.5], strength: 2.6, streaks: 0.45 };
  }).concat([
    {
      path: [
        [600, 214, 170, 50],
        [850, 252, 176, 60],
        [960, 262, 330, 60],
        [950, 250, 540, 60],
        [800, 220, 610, 50],
      ],
      strength: 1.4,
      streaks: 0.45,
    },
  ]),
  vents: GEYSERS.map(function (geyser) {
    return Object.assign({ isGeyser: true }, geyser);
  }),
  cover: 1,
  views: [
    { from: [566, 128, 738], to: [600, 150, 560] },
    { from: [400, 170, 700], to: [640, 200, 500] },
    { from: [350, 176, 640], to: [200, 150, 540] },
    { from: [150, 190, 420], to: [240, 150, 580] },
    { from: [500, 170, 330], to: [580, 190, 160] },
    { from: [860, 268, 200], to: [960, 236, 420] },
    { from: [908, 206, 372], to: [820, 160, 470] },
    { from: [470, 140, 850], to: [380, 150, 950] },
    { from: [720, 164, 900], to: [830, 140, 900] },
    { from: [640, 62, 660], to: [560, 80, 560] },
    { from: [900, 236, 240], to: [930, 160, 360] },
    { from: [922, 150, 330], to: [922, 150, 440] },
    { from: [918, 158, 404], to: [1030, 140, 400] },
    { from: [990, 168, 360], to: [1034, 132, 404] },
    { from: [566, 104, 720], to: [600, 112, 560] },
    { from: [590, 128, 760], to: [590, 84, 670] },
    { from: [470, 70, 620], to: [600, 74, 690] },
    { from: [690, 316, 800], to: [500, 130, 540] },
    { from: [560, 160, 962], to: [700, 160, 930] },
    { from: [888, 197, 398], to: [840, 169, 452] },
    { from: [420, 130, 640], to: [250, 140, 600] },
  ],
  flyers: [
    { type: 'bird', flocks: 5, minY: 150, maxY: 280 },
    { type: 'firefly', flocks: 16, minY: 116, maxY: 200 },
    { type: 'butterfly', flocks: 5, minY: 120, maxY: 190 },
  ],
  flora: { ferns: 0.05, lanterns: 0.03, strands: 0.04 },
  weather: 'snow',
  motes: { color: [1, 1.3, 1.6], size: 0.08 },
  palette: {
    STONE: { a: '#6e5c62', b: '#54464f' },
    STONE_LIGHT: { a: '#a6a8b4', b: '#8b8ea0' },
    STONE_DARK: { a: '#4e424b', b: '#3c323c' },
    CLAY_CREAM: { a: '#efe4d2', b: '#d8c8b8' },
    SAND: { a: '#dff0ea', b: '#b6dcd6' },
    GRASS: { a: '#6cc05a', b: '#349a62' },
    MOSS: { a: '#4a9a58', b: '#2b7a62' },
    LEAF: { a: '#3f8a6a', b: '#2a6660' },
    BLOOM: { a: '#ffc2dc', b: '#ff8cc0' },
    BARK: { a: '#8a6458', b: '#5e4250' },
    VINE: { a: '#5fb060', b: '#338a68' },
    FERN: { a: '#74d078', b: '#34a884' },
    LANTERN: { a: '#ffc870', b: '#ff9ad0' },
    // The scales, horns and wings of the dragon.
    MARBLE: { a: '#5fd8b4', b: '#2592a0', glow: 0.09 },
    WOOD: { a: '#e0708c', b: '#a83e74' },
    BASALT: { a: '#443a4a', b: '#302838' },
    CRYSTAL_CYAN: { a: '#c4f0ff', b: '#58b4f4', glow: 0.24 },
    ICE: { a: '#93bed2', b: '#7dabc6', glow: 0.02 },
    DEEP_ICE: { a: '#4f8fae', b: '#417d9e', glow: 0.04 },
    // Shows in the dark of the tunnels where the ice gives way.
    CRACKED_ICE: { light: '#bfe8ff', glow: 0.18 },
    CRYSTAL_PINK: { glow: 1 },
    MAGMA_ROCK: { glow: 3.4 },
    CRYSTAL_GOLD: { glow: 1.5 },
  },
  liquids: POOLS.map(function (pool) {
    return {
      type: 'water',
      y: pool.y,
      bed: pool.y - 24,
      area: square(pool, pool.r + 9),
      shallow: [0.12, 0.7, 0.66],
      deep: [0.02, 0.36, 0.46],
      clarity: 0.06,
    };
  }).concat([
    {
      type: 'lava',
      y: LAVA_Y,
      bed: LAKE_Y + 2,
      area: { x0: 684, z0: 806, x1: 928, z1: 1010 },
    },
    {
      type: 'water',
      y: LAKE_Y,
      isDeep: true,
      murk: 0.013,
      gloom: 0.012,
      shallow: [0.03, 0.3, 0.4],
      deep: [0.004, 0.07, 0.16],
      clarity: 0.045,
      area: { x0: 0, z0: 0, x1: SIZE.x, z1: SIZE.z },
    },
  ]),
  light: {
    sunDirection: [-0.36, 0.82, 0.44],
    sunColor: [0.46, 0.62, 1.02],
    skyColor: [0.032, 0.056, 0.14],
    shade: [0.95, 0.98, 1.1],
    bounce: 0.5,
    glow: 3.4,
    floor: [0.022, 0.034, 0.07],
    headlight: 0,
  },
  ambience: {
    echo: 0.5,
    air: 0.8,
    airPitch: 420,
    drips: 0.2,
    depths: 0.03,
    chimes: 0.25,
  },
  atmosphere: {
    zenith: [0.006, 0.016, 0.07],
    horizon: [0.03, 0.1, 0.21],
    nadir: [0.02, 0.05, 0.1],
    aurora: { low: [0.06, 1.15, 0.5], high: [0.75, 0.14, 1.3] },
    stars: 1,
    planet: {
      place: [0.44, 0.47, -0.82, 0.18],
      light: [1.25, 0.72, 0.62],
      shade: [0.5, 0.2, 0.52],
    },
    backdrop: {
      y: LAKE_Y,
      near: [0.014, 0.03, 0.08],
      far: [0.035, 0.09, 0.18],
      light: 1.5,
      peaks: 0.42,
      gaps: 0.1,
      seed: 21,
    },
    sunGlow: [0.08, 0.14, 0.26],
    sunDisc: [9, 10, 12],
    fog: {
      base: 0.0003,
      low: 0.0007,
      y: LAKE_Y + 8,
      falloff: 40,
      tint: [0.92, 1.0, 1.12],
      ambient: 0.6,
      sun: 0.35,
    },
    exposure: 0.62,
    bloom: 0.24,
    grade: [1.14, 1.16],
  },
};
