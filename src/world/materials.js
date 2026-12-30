// Voxel material table. A voxel stores one byte: an index into MATERIALS.
// Colors are defaults; each level can override any of them through `palette`.
//
// a, b       the two sRGB tones the terrain shader mixes across the surface
// vary       per-voxel brightness variation
// glow       emissive strength (also feeds the baked light volume)
// light      color of the emitted light, defaults to `a`
// clear      transparent: drawn by the crystal shader, hides nothing behind it
// pattern    how terrain-material.js paints the surface: 0 plain, 1 bark,
//            2 magma, 3 metal panels, 4 leaves, 5 vines, 6 veins of light,
//            7 ice, 8 a dark sheet of ice that mirrors (only for `clear`).
//            Leaves and vines move in the air.
// tuft       grows blades (1 long, 2 short, 3 long and dry) and the plants of the
//            level's `flora`
// brittle    ice: cracks around a hit, and shatters where it is cracked
// sheds      what a ship that rushes past tears off: 'powder', 'leaves', 'glitter'
//            or 'embers', grit if left out
// burns      what a fire leaves of it: 'char' or 'nothing'

const MATERIALS = [
  { name: 'AIR', solid: false, visible: false, a: '#000000', b: '#000000' },
  { name: 'STONE', a: '#7d7a70', b: '#5f5d58', vary: 0.12 },
  { name: 'STONE_DARK', a: '#55534f', b: '#3f3e3d', vary: 0.12 },
  { name: 'STONE_LIGHT', a: '#a39c88', b: '#8b8474', vary: 0.1 },
  { name: 'DIRT', a: '#6b4a30', b: '#543823', vary: 0.14, sheds: 'powder' },
  {
    name: 'GRASS',
    a: '#6fae35',
    b: '#3f8a34',
    vary: 0.12,
    tuft: 1,
    burns: 'char',
    sheds: 'leaves',
  },
  {
    name: 'MOSS',
    a: '#4c7f34',
    b: '#2f6334',
    vary: 0.14,
    tuft: 2,
    burns: 'char',
    sheds: 'leaves',
  },
  { name: 'SAND', a: '#d9c08a', b: '#c4a56c', vary: 0.08, sheds: 'powder' },
  {
    name: 'BARK',
    a: '#9a6636',
    b: '#6e4424',
    vary: 0.1,
    pattern: 1,
    burns: 'char',
  },
  {
    name: 'WOOD',
    a: '#c99557',
    b: '#a87440',
    vary: 0.1,
    pattern: 1,
    burns: 'char',
  },
  {
    name: 'LEAF',
    a: '#5fa02f',
    b: '#2f7a35',
    vary: 0.2,
    pattern: 4,
    burns: 'nothing',
    sheds: 'leaves',
  },
  {
    name: 'BLOOM',
    a: '#e9a13b',
    b: '#d4622d',
    vary: 0.2,
    pattern: 4,
    burns: 'nothing',
    sheds: 'leaves',
  },
  { name: 'CLAY_RED', a: '#a8482a', b: '#8a3622', vary: 0.09, sheds: 'powder' },
  {
    name: 'CLAY_ORANGE',
    a: '#cc7236',
    b: '#b35c2b',
    vary: 0.09,
    sheds: 'powder',
  },
  {
    name: 'CLAY_CREAM',
    a: '#e3b67c',
    b: '#cf9b62',
    vary: 0.08,
    sheds: 'powder',
  },
  { name: 'BASALT', a: '#3b3338', b: '#29242a', vary: 0.14 },
  {
    name: 'CRYSTAL_CYAN',
    a: '#5fe9ff',
    b: '#1f9fe0',
    vary: 0.25,
    glow: 1.5,
    clear: true,
    sheds: 'glitter',
  },
  {
    name: 'CRYSTAL_PINK',
    a: '#ff7ae0',
    b: '#a03cf0',
    vary: 0.25,
    glow: 1.5,
    clear: true,
    sheds: 'glitter',
  },
  {
    name: 'CRYSTAL_GOLD',
    a: '#ffd36b',
    b: '#ff8a2a',
    vary: 0.25,
    glow: 1.5,
    clear: true,
    sheds: 'glitter',
  },
  {
    name: 'CRYSTAL_GREEN',
    a: '#9dffb8',
    b: '#12b884',
    vary: 0.25,
    glow: 1.5,
    clear: true,
    sheds: 'glitter',
  },
  {
    name: 'METAL',
    destructible: false,
    a: '#6b7280',
    b: '#4b5262',
    vary: 0.06,
    pattern: 3,
  },
  {
    name: 'PAD_LIGHT',
    destructible: false,
    a: '#ffb347',
    b: '#ff8a1f',
    vary: 0,
    glow: 3,
  },
  {
    name: 'WATERFALL',
    solid: false,
    visible: false,
    destructible: false,
    a: '#d9fbff',
    b: '#6fc7dc',
    vary: 0,
    glow: 0.35,
  },
  {
    name: 'VINE',
    solid: false,
    a: '#4f8f33',
    b: '#2f6a30',
    vary: 0.25,
    pattern: 5,
    burns: 'nothing',
  },
  {
    name: 'MAGMA_ROCK',
    a: '#4a2a26',
    b: '#2c1c20',
    vary: 0.1,
    glow: 1.6,
    light: '#ff5a1a',
    pattern: 2,
    sheds: 'embers',
  },
  {
    name: 'BEDROCK',
    destructible: false,
    a: '#2a2a2e',
    b: '#1d1d20',
    vary: 0.1,
  },
  {
    name: 'LAVAFALL',
    solid: false,
    visible: false,
    destructible: false,
    a: '#ffb03a',
    b: '#ff4a10',
    light: '#ff5a14',
    vary: 0,
    glow: 1.5,
  },
  { name: 'BONE', a: '#f6ecd2', b: '#dccaa6', vary: 0.05 },
  // Marks where a bunch of creepers hangs from the rock above. They are plants
  // in the colors of VINE.
  { name: 'CREEPER', solid: false, visible: false, a: '#4f8f33', b: '#2f6a30' },
  // Never voxels: the colors of plant-material.js.
  { name: 'FERN', a: '#6fc04a', b: '#3f9a58' },
  { name: 'LANTERN', a: '#7df3ff', b: '#ff9ae8' },
  // What fire and blasts leave behind: first hot, then black.
  {
    name: 'EMBER',
    a: '#5a2a22',
    b: '#331c1e',
    light: '#ff6a1c',
    vary: 0.2,
    glow: 2.4,
    sheds: 'embers',
  },
  { name: 'CHAR', a: '#3d3642', b: '#2a2530', vary: 0.16, sheds: 'powder' },
  { name: 'MARBLE', a: '#d3d2c8', b: '#b0afa3', vary: 0.05 },
  // Sleeps in the rock until a ship or a wave of light wakes it, see
  // elements/veins.js.
  {
    name: 'VEIN',
    a: '#8a6a44',
    b: '#6a5036',
    light: '#ffc060',
    vary: 0.2,
    glow: 0.018,
    pattern: 6,
  },
  { name: 'GLOWWORM', a: '#9fe8ff', b: '#6fb8ff', vary: 0.3, glow: 2 },
  { name: 'SNOW', a: '#f4f6ff', b: '#d3def6', vary: 0.03, sheds: 'powder' },
  // Lets some light through, so that caves in it are never black.
  {
    name: 'ICE',
    a: '#9fd4f4',
    b: '#6fb0e4',
    light: '#3f9cff',
    vary: 0.05,
    glow: 0.05,
    pattern: 7,
    brittle: true,
    sheds: 'glitter',
  },
  // Ice under the weight of a glacier.
  {
    name: 'DEEP_ICE',
    a: '#5fb6e2',
    b: '#3a86c4',
    light: '#4aa0e8',
    vary: 0.05,
    glow: 0.07,
    pattern: 7,
    brittle: true,
    sheds: 'glitter',
  },
  {
    name: 'CLEAR_ICE',
    a: '#d6f0ff',
    b: '#0c3350',
    vary: 0,
    clear: true,
    pattern: 8,
    brittle: true,
    sheds: 'glitter',
  },
  {
    name: 'CRACKED_ICE',
    a: '#f2fbff',
    b: '#cfe9fb',
    vary: 0.1,
    brittle: true,
    sheds: 'glitter',
  },
  // Marks the foot of a kelp plant, on the ground of a deep sea.
  { name: 'KELP', solid: false, visible: false, a: '#8a9a2c', b: '#4f7a34' },
  {
    name: 'BLOSSOM',
    a: '#ffc4dc',
    b: '#f58ab8',
    vary: 0.14,
    pattern: 4,
    burns: 'nothing',
    sheds: 'leaves',
  },
  {
    name: 'DRY_GRASS',
    a: '#e8b23c',
    b: '#c4702c',
    vary: 0.14,
    tuft: 3,
    burns: 'char',
    sheds: 'leaves',
  },
  // Comes out of the foam gun and sets hard.
  {
    name: 'FOAM',
    a: '#ffb3dc',
    b: '#ff7fc0',
    vary: 0.06,
    burns: 'nothing',
    sheds: 'powder',
  },
  {
    name: 'IVY',
    a: '#4f9440',
    b: '#24603c',
    vary: 0.22,
    pattern: 4,
    burns: 'nothing',
    sheds: 'leaves',
  },
  {
    name: 'CACTUS',
    a: '#6aa860',
    b: '#3f7f58',
    vary: 0.08,
    pattern: 1,
    burns: 'char',
  },
  {
    name: 'TAJINASTE',
    a: '#ff5a4e',
    b: '#d82a50',
    vary: 0.16,
    pattern: 4,
    burns: 'nothing',
    sheds: 'leaves',
  },
  // Mark the foot of a plant. Their colors are those of the petals and canes.
  {
    name: 'SUNFLOWER',
    solid: false,
    visible: false,
    a: '#ffd23c',
    b: '#ffb020',
  },
  { name: 'MEADOW', solid: false, visible: false, a: '#ff5a48', b: '#6a86ff' },
  { name: 'BAMBOO', solid: false, visible: false, a: '#86b04a', b: '#4f8a44' },
  {
    name: 'CRYSTAL_WHITE',
    a: '#f1f4ff',
    b: '#8fa4d8',
    vary: 0.25,
    glow: 1.5,
    clear: true,
    sheds: 'glitter',
  },
];

const MAT = {};
const SOLID = new Uint8Array(256);
// Solid and not transparent: hides the faces of its neighbors.
const OPAQUE = new Uint8Array(256);
const CLEAR = new Uint8Array(256);
const VISIBLE = new Uint8Array(256);
const DESTRUCTIBLE = new Uint8Array(256);
const BRITTLE = new Uint8Array(256);
const TUFT = new Uint8Array(256);
const FLAMMABLE = new Uint8Array(256);
const SHEDS = [];
// What is left of a voxel once it has burned.
const ASHES = new Uint8Array(256);

for (let i = 0; i < MATERIALS.length; i++) {
  const material = MATERIALS[i];
  MAT[material.name] = i;
  SOLID[i] = material.solid === false ? 0 : 1;
  CLEAR[i] = material.clear ? 1 : 0;
  OPAQUE[i] = SOLID[i] && !CLEAR[i] ? 1 : 0;
  VISIBLE[i] = material.visible === false ? 0 : 1;
  DESTRUCTIBLE[i] =
    i !== 0 && material.solid !== false && material.destructible !== false
      ? 1
      : 0;
  BRITTLE[i] = material.brittle ? 1 : 0;
  TUFT[i] = material.tuft || 0;
  FLAMMABLE[i] = material.burns ? 1 : 0;
  SHEDS[i] = material.sheds || 'grit';
}
for (let i = 0; i < MATERIALS.length; i++) {
  if (MATERIALS[i].burns === 'char') ASHES[i] = MAT.CHAR;
}

function hexToLinear(hex) {
  const value = parseInt(hex.slice(1), 16);
  const out = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  for (let i = 0; i < 3; i++) {
    const c = out[i] / 255;
    out[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  return out;
}

// Resolves the table plus a level's overrides into linear-space colors.
function resolvePalette(overrides) {
  return MATERIALS.map(function (material) {
    const merged = Object.assign(
      { vary: 0.1, glow: 0, pattern: 0 },
      material,
      overrides && overrides[material.name]
    );
    return {
      a: hexToLinear(merged.a),
      b: hexToLinear(merged.b),
      light: hexToLinear(merged.light || merged.a),
      vary: merged.vary,
      glow: merged.glow,
      pattern: merged.pattern,
    };
  });
}

export {
  MAT,
  SOLID,
  OPAQUE,
  CLEAR,
  VISIBLE,
  DESTRUCTIBLE,
  BRITTLE,
  TUFT,
  FLAMMABLE,
  SHEDS,
  ASHES,
  resolvePalette,
};
