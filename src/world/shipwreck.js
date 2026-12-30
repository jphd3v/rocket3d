import { clamp } from '../math.js';
import { MAT } from './materials.js';
import { forBox, limb } from './stamps.js';

const LENGTH = 124;
const BEAM = 21;
const HEIGHT = 26;
// The last part of the hull is higher, and flat at its end.
const CASTLE = -0.62;
const CASTLE_HEIGHT = 13;
const PLANK = 1.9;
const RIB = 3.6;
const RIB_SPACING = 9;
const DECK = 18;
// The hull has broken here, wide enough to fly through.
const BREAK = [-8, 15];
const MASTS = [
  { u: 30, height: 74, sail: 0.62 },
  { u: -32, height: 50, sail: 0.7 },
];

// A wooden sailing ship that has broken in two. Around `at`, the middle of its
// keel, u goes to the bow, v up and w to the side.
//
// options: yaw, pitch (above 0 lifts the bow), roll, noise
export function shipwreck(at, { yaw, pitch = 0, roll = 0, noise }) {
  const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
  const [cp, sp] = [Math.cos(pitch), Math.sin(pitch)];
  const [cr, sr] = [Math.cos(roll), Math.sin(roll)];
  // The axes of the ship in the world.
  const bow = [cy * cp, sp, sy * cp];
  const flat = [-sy, 0, cy];
  const mast = [-cy * sp, cp, -sy * sp];
  const side = [0, 1, 2].map(function (i) {
    return flat[i] * cr + mast[i] * sr;
  });
  const up = [0, 1, 2].map(function (i) {
    return mast[i] * cr - flat[i] * sr;
  });

  function toWorld(u, v, w, radius) {
    const [x, y, z] = [0, 1, 2].map(function (i) {
      return at[i] + bow[i] * u + up[i] * v + side[i] * w;
    });
    return [x, y, z, radius];
  }

  function woodAt(u, v, w) {
    const t = u / (LENGTH / 2);
    if (t < -1 || t > 1) return 0;
    const keel = 15 * Math.max(0, t - 0.45) ** 2 * 3;
    const isCastle = t < CASTLE;
    const rail = HEIGHT + 7 * t * t + (isCastle ? CASTLE_HEIGHT : 0);
    if (v < keel || v > rail) return 0;
    const taper = 1 - Math.max(0, t) ** 3 - 0.3 * Math.max(0, -t) ** 2;
    const wide =
      BEAM * taper * Math.pow(clamp((v - keel) / HEIGHT, 0, 1), 0.42);
    const inside = wide - Math.abs(w);
    if (inside < 0) return 0;
    const wear = noise.noise3(u * 0.09, v * 0.13, w * 0.09);
    const jag = wear * 9;
    if (u > BREAK[0] + jag && u < BREAK[1] + jag) return 0;

    const isRib = Math.abs(u) % RIB_SPACING < 2.4;
    if (isRib && inside < RIB) return MAT.BARK;
    if (v - keel < 3 && Math.abs(w) < 3) return MAT.BARK;
    const isShell = inside < PLANK || v - keel < 1.5 || t < -0.97;
    if (isShell && wear < 0.3) return v > rail - 3 ? MAT.BARK : MAT.WOOD;
    const deck = isCastle ? DECK + CASTLE_HEIGHT : DECK;
    if (Math.abs(v - deck) < 1 && wear < 0.05) return MAT.WOOD;
    return 0;
  }

  const reach = LENGTH / 2 + 12;
  const height = HEIGHT + CASTLE_HEIGHT + 10;
  const tall = height + Math.abs(sp) * reach + Math.abs(sr) * BEAM;
  const features = [
    {
      minX: at[0] - reach,
      maxX: at[0] + reach,
      minZ: at[2] - reach,
      maxZ: at[2] + reach,
      stamp: function (tile) {
        forBox(
          tile,
          at[0] - reach,
          at[1] - tall,
          at[2] - reach,
          at[0] + reach,
          at[1] + tall,
          at[2] + reach,
          function (x, y, z, index) {
            if (tile.vox[index] !== 0) return;
            const [dx, dy, dz] = [x - at[0], y - at[1], z - at[2]];
            const wood = woodAt(
              dx * bow[0] + dy * bow[1] + dz * bow[2],
              dx * up[0] + dy * up[1] + dz * up[2],
              dx * side[0] + dy * side[1] + dz * side[2]
            );
            if (wood) tile.vox[index] = wood;
          }
        );
      },
    },
    limb([toWorld(54, 26, 0, 1.8), toWorld(84, 40, 0, 0.9)], {
      material: MAT.BARK,
    }),
  ];
  for (const { u, height: top, sail } of MASTS) {
    const yard = 17;
    features.push(
      limb([toWorld(u, 4, 0, 2), toWorld(u, top, 0, 1.1)], {
        material: MAT.BARK,
      }),
      limb(
        [toWorld(u, top * sail, -yard, 0.8), toWorld(u, top * sail, yard, 0.8)],
        { material: MAT.BARK }
      )
    );
  }
  return features;
}
