import { MAT } from './materials.js';
import { blob, CARVE, limb } from './stamps.js';
import { lerp } from '../math.js';

function bark(x, y, z, r) {
  return r > 0.62 ? MAT.BARK : MAT.WOOD;
}

// Walks a crooked path: each step keeps most of the previous heading, bends it
// randomly and pulls it towards `lift` (up for branches, down for roots).
function crookedPath(start, heading, length, radius, options) {
  const { random, steps, twist, lift, tip } = options;
  const points = [[start[0], start[1], start[2], radius]];
  let [x, y, z] = start;
  let [dx, dy, dz] = heading;
  const step = length / steps;
  for (let i = 1; i <= steps; i++) {
    dx += (random() - 0.5) * twist;
    dy += (random() - 0.5) * twist * 0.7 + lift;
    dz += (random() - 0.5) * twist;
    const size = Math.hypot(dx, dy, dz) || 1;
    dx /= size;
    dy /= size;
    dz /= size;
    x += dx * step;
    y += dy * step;
    z += dz * step;
    points.push([x, y, z, lerp(radius, tip, i / steps)]);
  }
  return { points: points, heading: [dx, dy, dz] };
}

function leafPick({ accent, noise, blossom = MAT.BLOOM }) {
  return function (x, y, z) {
    return noise.noise3(x * 0.035, y * 0.035, z * 0.035) > accent
      ? blossom
      : MAT.LEAF;
  };
}

function foliage(at, size, options, out) {
  const { random, noise } = options;
  const pick = leafPick(options);
  const count = 1 + Math.floor(random() * 2.4);
  for (let i = 0; i < count; i++) {
    const r = size * lerp(0.65, 1.1, random());
    out.push(
      blob(
        [
          at[0] + (random() - 0.5) * size * 1.3,
          at[1] + (random() - 0.2) * size * 0.5,
          at[2] + (random() - 0.5) * size * 1.3,
        ],
        [r, r * 0.55, r],
        { noise: noise, pick: pick, bump: 0.4, ragged: 0.1 }
      )
    );
  }
}

function growBranch(start, heading, length, radius, level, options, out) {
  const { random, noise } = options;
  const path = crookedPath(start, heading, length, radius, {
    random: random,
    steps: 5,
    twist: 0.85,
    lift: 0.05,
    tip: Math.max(0.9, radius * 0.45),
  });
  out.push(
    limb(path.points, {
      noise: noise,
      bump: Math.min(2, radius * 0.25),
      skin: bark,
    })
  );
  const end = path.points[path.points.length - 1];
  if (level <= 0) {
    if (random() < options.leafy) foliage(end, options.leafSize, options, out);
    return;
  }
  const children = level > 1 ? 3 : 2 + Math.floor(random() * 2);
  for (let i = 0; i < children; i++) {
    const along = i === 0 ? path.points.length - 1 : 2 + (i % 3);
    const from = path.points[Math.min(along, path.points.length - 1)];
    const angle = random() * Math.PI * 2;
    const spread = i === 0 ? 0.35 : 0.95;
    const next = [
      path.heading[0] + Math.cos(angle) * spread,
      path.heading[1] + (random() - 0.35) * spread,
      path.heading[2] + Math.sin(angle) * spread,
    ];
    growBranch(
      from,
      next,
      length * lerp(0.5, 0.75, random()),
      Math.max(1.1, from[3] * lerp(0.55, 0.8, random())),
      level - 1,
      options,
      out
    );
  }
}

// A root arches out of the trunk, then follows the ground and dives into it.
function rootPath(base, angle, options) {
  const { random, radius } = options;
  const steps = 9;
  const stride = (options.rootLength * lerp(0.7, 1.2, random())) / steps;
  const thick = radius * lerp(0.2, 0.3, random());
  const arch = radius * lerp(0.5, 1.1, random());
  const points = [];
  let x = base[0] + Math.cos(angle) * radius * 0.6;
  let z = base[2] + Math.sin(angle) * radius * 0.6;
  let heading = angle;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = lerp(thick, Math.max(1.4, radius * 0.07), t);
    const lift = arch * Math.pow(Math.max(0, 1 - t * 1.7), 1.4);
    const sink = t > 0.8 ? r * 2 : 0;
    points.push([x, options.groundAt(x, z) + lift + r * 0.2 - sink, z, r]);
    heading += (random() - 0.5) * 0.7;
    x += Math.cos(heading) * stride;
    z += Math.sin(heading) * stride;
  }
  return points;
}

// A gnarled tree in the spirit of the old 2D levels.
//
// options: height, radius (trunk), branches, levels (branch recursion), roots,
// rootLength, leafSize, leafy (0..1 chance of foliage per tip), accent (noise
// threshold above which leaves are in bloom), blossom (their material, BLOOM if
// left out), random, noise, groundAt(x, z)
// Returns { features, trunk } where trunk is the path of trunk points.
function giantTree(base, options) {
  const { random, noise, height, radius } = options;
  const features = [];
  const trunk = [];
  const segments = 9;
  let x = base[0];
  let z = base[2];
  let driftX = (random() - 0.5) * 0.4;
  let driftZ = (random() - 0.5) * 0.4;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const flare = i === 0 ? 1.55 : i === 1 ? 1.12 : 1;
    trunk.push([
      x,
      base[1] - 8 + t * height,
      z,
      radius * lerp(1, 0.46, t) * flare,
    ]);
    driftX += (random() - 0.5) * 0.35;
    driftZ += (random() - 0.5) * 0.35;
    x += (driftX * height * options.sway) / segments;
    z += (driftZ * height * options.sway) / segments;
  }
  features.push(limb(trunk, { noise: noise, bump: radius * 0.16, skin: bark }));

  for (let i = 0; i < options.roots; i++) {
    const angle = ((i + random() * 0.5) / options.roots) * Math.PI * 2;
    features.push(
      limb(rootPath(base, angle, options), {
        noise: noise,
        bump: 1.4,
        skin: bark,
      })
    );
  }

  for (let i = 0; i < options.branches; i++) {
    const t = lerp(0.42, 1, (i + 0.6) / options.branches);
    const at = Math.min(segments, Math.round(t * segments));
    const from = trunk[at];
    const angle = i * 2.4 + random() * 0.9;
    growBranch(
      from,
      [Math.cos(angle), lerp(0.25, 0.85, t * random()), Math.sin(angle)],
      height * lerp(0.42, 0.24, t),
      from[3] * lerp(0.42, 0.62, random()),
      options.levels,
      options,
      features
    );
  }
  return { features: features, trunk: trunk };
}

// Room to fly inside a trunk of `giantTree`, lit by drops of amber.
//
// options: noise, random, doors ([{ at, angle }], `at` counts trunk points),
// room (share of the trunk that is hollow), doorSize (radius)
function hollowOut(trunk, options) {
  const { noise, random, doors, room, doorSize } = options;
  const features = [
    limb(
      trunk.slice(1, 8).map(function ([x, y, z, r]) {
        return [x, y, z, r * room];
      }),
      { mode: CARVE, noise: noise, bump: 2 }
    ),
  ];
  for (const { at, angle } of doors) {
    const [x, y, z, r] = trunk[at];
    const reach = r * 1.7;
    const end = [x + Math.cos(angle) * reach, z + Math.sin(angle) * reach];
    features.push(
      limb(
        [
          [x, y + 6, z, doorSize],
          [end[0], y + 10, end[1], doorSize + 2],
        ],
        { mode: CARVE, noise: noise, bump: 3 }
      )
    );
  }
  for (let i = 0; i < 26; i++) {
    const [x, y, z, r] = trunk[1 + (i % 6)];
    const angle = random() * Math.PI * 2;
    const out = r * (room - 0.04);
    features.push(
      blob(
        [
          x + Math.cos(angle) * out,
          y + random() * 20,
          z + Math.sin(angle) * out,
        ],
        [3.2, 1.8, 3.2],
        { noise: noise, material: MAT.CRYSTAL_GOLD, bump: 0.2 }
      )
    );
  }
  return features;
}

export { giantTree, hollowOut };
