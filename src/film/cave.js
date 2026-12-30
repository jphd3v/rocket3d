import { createCaveFeatures } from '../world/cave-features.js';
import { createCaves } from '../world/caves.js';
import { MAT } from '../world/materials.js';
import { createNoise, createRandom, hash1, hashSeed } from '../world/noise.js';
import { broadTree } from '../world/open-land.js';
import { blob, creepers, spike, waterfall } from '../world/stamps.js';
import { seen, SPIRE } from './script.js';

const SIZE = { x: 512, y: 320, z: 512 };
const TOP_Y = 232;
const WATER_Y = 66;
const CAVERN = { x: 256, y: 100, z: 268, rx: 128, ry: 68, rz: 176, floor: 52 };
const SHAFTS = [
  { x: 272, z: 262, r: 40, from: 130 },
  // Lights the ship that looks at the player.
  { x: 288, z: 424, r: 15, from: 110 },
  // Lights the way back.
  { x: 206, z: 408, r: 27, from: 120 },
];

function createGenerator() {
  const noise = createNoise('film:film');
  const random = createRandom(hashSeed('film-features:film'));
  const carves = [];
  const stamps = [];
  const caves = createCaves({
    noise: noise,
    caverns: [CAVERN],
    tunnels: [],
    shafts: SHAFTS,
    top: TOP_Y,
    warp: 26,
    hills: 30,
    rough: 22,
    clearings: [],
  });
  const { column, castRock } = caves;
  let px = 0;
  let pz = 0;
  let strata = 0;

  function paintColumn(x, z) {
    column(x, z);
    px = x;
    pz = z;
    strata = noise.noise2(x * 0.012, z * 0.012) * 18;
  }

  function paint(y, depth, steep, roof) {
    if (y < 3) return MAT.BEDROCK;
    if (y < WATER_Y + 2 && steep <= 4 && depth < 3) return MAT.SAND;
    if (depth === 0 && steep <= 3) return MAT.GRASS;
    if (depth === 0 && steep <= 5) return MAT.MOSS;
    if (depth <= 2 && steep <= 3) return MAT.DIRT;
    const cover = noise.noise3(px * 0.03, y * 0.03, pz * 0.03);
    if (cover > (roof ? 0 : 0.25) && depth <= 1) return MAT.MOSS;
    const roll = hash1(Math.floor((y + strata) / 7));
    if (roll < 0.3) return MAT.STONE_DARK;
    return roll < 0.55 ? MAT.STONE_LIGHT : MAT.STONE;
  }

  const features = createCaveFeatures({
    noise: noise,
    random: random,
    caves: caves,
    shafts: SHAFTS,
    pads: [],
    carves: carves,
    stamps: stamps,
  });
  features.dripstone(CAVERN, 26);

  // Banks in the pond, and two in front of the camera.
  for (const [x, y, z, wide, high] of [
    [196, 58, 276, 34, 22],
    [318, 56, 268, 32, 22],
    [244, 52, 214, 30, 19],
    [222, 62, 366, 24, 19],
    [294, 60, 362, 22, 17],
  ]) {
    carves.push(
      blob([x, y, z], [wide, high, wide], {
        noise: noise,
        material: MAT.STONE,
        bump: 0.2,
        scale: 0.03,
      })
    );
  }

  const giants = [
    [198, 284, 50, MAT.CRYSTAL_CYAN],
    [214, 262, 28, MAT.CRYSTAL_CYAN],
    [314, 276, 56, MAT.CRYSTAL_PINK],
    [298, 250, 30, MAT.CRYSTAL_PINK],
    [288, 206, 30, MAT.CRYSTAL_GREEN],
    [212, 352, 14, MAT.CRYSTAL_CYAN],
    [303, 350, 13, MAT.CRYSTAL_PINK],
    [164, 366, 40, MAT.CRYSTAL_CYAN],
    [186, 428, 34, MAT.CRYSTAL_PINK],
    [290, 436, 38, MAT.CRYSTAL_PINK],
    [222, 436, 24, MAT.CRYSTAL_GREEN],
  ];
  for (const [x, z, size, material] of giants) {
    features.crystals(x, CAVERN.y, z, true, size, 7, material);
  }
  for (let i = 0; i < 18; i++) {
    const [x, z] = features.somewhereIn(CAVERN, 0.92);
    const material = random() < 0.5 ? MAT.CRYSTAL_CYAN : MAT.CRYSTAL_GREEN;
    features.crystals(x, CAVERN.y, z, random() < 0.5, 10, 5, material);
  }

  // The crystal that the missile hits.
  const [spireX, tipY, spireZ] = seen([SPIRE.right, SPIRE.up, SPIRE.away]);
  const roofY = castRock(spireX, CAVERN.y, spireZ, 1) + 6;
  stamps.push(
    spike([spireX, roofY, spireZ], roofY - tipY, 13, {
      noise: noise,
      pick: function () {
        return MAT.CRYSTAL_CYAN;
      },
    })
  );

  for (const [x, z, width, forward] of [
    [214, 168, 26, 1],
    [330, 196, 18, 1],
    [252, 432, 24, -1],
  ]) {
    const top = castRock(x, CAVERN.y, z, 1);
    stamps.push(waterfall([x, top + 2, z], [0, forward], width, WATER_Y - 2));
  }
  // Where the light falls.
  stamps.push.apply(
    stamps,
    broadTree([242, castRock(242, CAVERN.y, 214, -1), 214], 54, {
      noise: noise,
      random: random,
      accent: -0.15,
    })
  );
  stamps.push(
    creepers([CAVERN.x, CAVERN.z], CAVERN.rz, CAVERN.y, TOP_Y, 0.018)
  );

  return Object.assign({}, caves, {
    height: SIZE.y,
    paintColumn: paintColumn,
    paint: paint,
    carves: carves,
    stamps: stamps,
  });
}

// The set of the film in the start menu, a level that nobody can fly in: a cave
// with a pond, crystals, plants and light that falls in from above.
export const filmCave = {
  id: 'film',
  size: SIZE,
  roof: TOP_Y,
  createGenerator: createGenerator,
  start: { x: 256, y: 100, z: 380 },
  flora: { ferns: 0.05, lanterns: 0.022, strands: 0.07 },
  palette: {
    STONE: { a: '#6f8088', b: '#566672' },
    STONE_DARK: { a: '#4b5a68', b: '#3b4858' },
    STONE_LIGHT: { a: '#93a4a4', b: '#788b90' },
    GRASS: { a: '#7ade5c', b: '#2fae70' },
    MOSS: { a: '#46a862', b: '#227d66' },
    SAND: { a: '#c9c09c', b: '#a29c84' },
    DIRT: { a: '#7a5a44', b: '#5c4438' },
    VINE: { a: '#5cc068', b: '#2a8c66' },
    FERN: { a: '#7fe66a', b: '#2cb890' },
    LANTERN: { a: '#7af2ff', b: '#ff8ad8' },
    CRYSTAL_CYAN: { glow: 1.1 },
    CRYSTAL_PINK: { glow: 1 },
    CRYSTAL_GREEN: { glow: 0.8 },
    WATERFALL: { a: '#ffffff', b: '#8ce0ea', glow: 0.2 },
  },
  liquids: [
    {
      type: 'water',
      y: WATER_Y,
      area: { x0: 90, z0: 60, x1: 430, z1: 460 },
      shallow: [0.06, 0.6, 0.56],
      deep: [0.01, 0.17, 0.3],
      clarity: 0.05,
    },
  ],
  light: {
    sunDirection: [0.2, 0.92, 0.3],
    sunColor: [6.4, 5.4, 3.6],
    skyColor: [0.6, 0.86, 1.05],
    bounce: 0.95,
    glow: 2.6,
    floor: [0.08, 0.12, 0.16],
    headlight: 0,
  },
  atmosphere: {
    zenith: [0.06, 0.3, 0.7],
    horizon: [0.5, 0.78, 0.94],
    nadir: [0.08, 0.18, 0.2],
    sunGlow: [1, 0.8, 0.45],
    sunDisc: [40, 34, 22],
    clouds: {
      amount: 0.8,
      scale: 1.1,
      tall: 1.2,
      seed: 3.3,
      light: [2.2, 2.1, 1.9],
      shade: [0.45, 0.68, 1],
    },
    backdrop: {
      y: 110,
      near: [0.04, 0.19, 0.11],
      far: [0.2, 0.46, 0.6],
      light: 2.1,
      glow: [1.6, 2.4, 2.4],
      peaks: 0.28,
      seed: 11,
    },
    fog: {
      isIndoors: true,
      base: 0.0005,
      low: 0.0009,
      y: WATER_Y + 4,
      falloff: 36,
      tint: [0.92, 1.05, 1.05],
      ambient: 0.6,
      sun: 1.1,
    },
    exposure: 1.05,
    bloom: 0.24,
    grade: [1.14, 1.08],
  },
};
