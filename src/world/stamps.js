import { FLAMMABLE, MAT, OPAQUE, SOLID, TUFT } from './materials.js';
import { clamp, lerp } from '../math.js';
import { hash3 } from './noise.js';

// Voxel shapes that are rasterized into tiles after the base terrain. Each
// factory returns a feature: a world-space x/z footprint plus stamp(tile). A
// feature is stamped into every tile it touches, so its result may only depend
// on world position.

const FILL = 0; // only replaces air
const CARVE = 1; // removes

function put(tile, index, material, mode) {
  if (mode === CARVE) tile.vox[index] = 0;
  else if (tile.vox[index] === 0) {
    tile.vox[index] = material;
  }
}

// Calls visit(x, y, z, index) for every voxel of the box inside the tile.
function forBox(tile, x0, y0, z0, x1, y1, z1, visit) {
  const ax = Math.max(tile.ox, Math.floor(x0));
  const bx = Math.min(tile.ox + tile.W - 1, Math.ceil(x1));
  const ay = Math.max(0, Math.floor(y0));
  const by = Math.min(tile.H - 1, Math.ceil(y1));
  const az = Math.max(tile.oz, Math.floor(z0));
  const bz = Math.min(tile.oz + tile.W - 1, Math.ceil(z1));
  for (let z = az; z <= bz; z++) {
    for (let x = ax; x <= bx; x++) {
      let index = ay + tile.H * (x - tile.ox + tile.W * (z - tile.oz));
      for (let y = ay; y <= by; y++, index++) visit(x, y, z, index);
    }
  }
}

function footprint(points, margin) {
  const box = {
    minX: Infinity,
    maxX: -Infinity,
    minZ: Infinity,
    maxZ: -Infinity,
  };
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const r = (p[3] || 0) + margin;
    box.minX = Math.min(box.minX, p[0] - r);
    box.maxX = Math.max(box.maxX, p[0] + r);
    box.minZ = Math.min(box.minZ, p[2] - r);
    box.maxZ = Math.max(box.maxZ, p[2] + r);
  }
  return box;
}

// A limb: a chain of [x, y, z, radius] points with a bumpy surface.
// options: material, mode, noise (generator noise), bump, skin (function
// choosing a material from (x, y, z, normalizedRadius))
function limb(points, options) {
  const bump = options.bump || 0;
  const noise = options.noise;
  const mode = options.mode || FILL;
  const box = footprint(points, bump + 2);
  box.stamp = function (tile) {
    for (let i = 0; i < points.length - 1; i++) {
      stampSegment(tile, points[i], points[i + 1]);
    }
  };

  function stampSegment(tile, a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const lengthSq = dx * dx + dy * dy + dz * dz || 1;
    const reach = Math.max(a[3], b[3]) + bump + 1;
    const x0 = Math.max(tile.ox, Math.floor(Math.min(a[0], b[0]) - reach));
    const x1 = Math.min(
      tile.ox + tile.W - 1,
      Math.ceil(Math.max(a[0], b[0]) + reach)
    );
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - reach));
    const y1 = Math.min(tile.H - 1, Math.ceil(Math.max(a[1], b[1]) + reach));
    const z0 = Math.max(tile.oz, Math.floor(Math.min(a[2], b[2]) - reach));
    const z1 = Math.min(
      tile.oz + tile.W - 1,
      Math.ceil(Math.max(a[2], b[2]) + reach)
    );
    for (let z = z0; z <= z1; z++) {
      const pz = z + 0.5 - a[2];
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5 - a[0];
        const base = tile.H * (x - tile.ox + tile.W * (z - tile.oz));
        for (let y = y0; y <= y1;) {
          const py = y + 0.5 - a[1];
          const t = clamp((px * dx + py * dy + pz * dz) / lengthSq, 0, 1);
          const ex = px - dx * t;
          const ey = py - dy * t;
          const ez = pz - dz * t;
          const d = Math.sqrt(ex * ex + ey * ey + ez * ez);
          let r = lerp(a[3], b[3], t);
          // The distance changes by at most one per voxel, so anything this
          // far outside can be skipped in one go.
          const outside = d - reach;
          if (outside > 1) {
            y += Math.floor(outside);
            continue;
          }
          if (d <= r + bump) {
            if (bump > 0 && d > r - bump) {
              r += noise.noise3(x * 0.14, y * 0.05, z * 0.14) * bump * 1.6;
            }
            if (d <= r) {
              put(
                tile,
                base + y,
                options.skin
                  ? options.skin(x, y, z, d / Math.max(r, 0.5))
                  : options.material,
                mode
              );
            }
          }
          y++;
        }
      }
    }
  }
  return box;
}

// A lumpy ellipsoid, used for foliage, boulders and carved caverns.
function blob(center, radius, options) {
  const noise = options.noise;
  const mode = options.mode || FILL;
  const bump = options.bump == null ? 0.35 : options.bump;
  const scale = options.scale || 0.09;
  const grow = 1 + bump;
  const [rx, ry, rz] = radius;
  return {
    minX: center[0] - rx * grow,
    maxX: center[0] + rx * grow,
    minZ: center[2] - rz * grow,
    maxZ: center[2] + rz * grow,
    stamp: function (tile) {
      forBox(
        tile,
        center[0] - rx * grow,
        center[1] - ry * grow,
        center[2] - rz * grow,
        center[0] + rx * grow,
        center[1] + ry * grow,
        center[2] + rz * grow,
        function (x, y, z, index) {
          const dx = (x + 0.5 - center[0]) / rx;
          const dy = (y + 0.5 - center[1]) / ry;
          const dz = (z + 0.5 - center[2]) / rz;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d > grow) return;
          if (d > 1 - bump * 1.5) {
            const n = noise.noise3(x * scale, y * scale, z * scale);
            if (d + n * bump * 1.5 > 1) return;
          }
          if (options.ragged && d > 0.8 && hash3(x, y, z) < options.ragged) {
            return;
          }
          put(
            tile,
            index,
            options.pick ? options.pick(x, y, z, dy) : options.material,
            mode
          );
        }
      );
    },
  };
}

// A leaning six-sided crystal with a pointed tip.
function crystal(base, direction, length, radius, material) {
  const size = Math.hypot(direction[0], direction[1], direction[2]);
  const ax = direction[0] / size;
  const ay = direction[1] / size;
  const az = direction[2] / size;
  let ux = -az;
  let uz = ax;
  const flat = Math.hypot(ux, uz);
  if (flat < 0.01) {
    ux = 1;
    uz = 0;
  } else {
    ux /= flat;
    uz /= flat;
  }
  const vx = ay * uz;
  const vy = az * ux - ax * uz;
  const vz = -ay * ux;
  const tip = [
    base[0] + ax * length,
    base[1] + ay * length,
    base[2] + az * length,
  ];
  const box = footprint(
    [
      [base[0], base[1], base[2], radius],
      [tip[0], tip[1], tip[2], radius],
    ],
    2
  );
  box.stamp = function (tile) {
    forBox(
      tile,
      box.minX,
      Math.min(base[1], tip[1]) - radius,
      box.minZ,
      box.maxX,
      Math.max(base[1], tip[1]) + radius,
      box.maxZ,
      function (x, y, z, index) {
        const px = x + 0.5 - base[0];
        const py = y + 0.5 - base[1];
        const pz = z + 0.5 - base[2];
        const along = px * ax + py * ay + pz * az;
        if (along < -radius || along > length) return;
        const u = Math.abs(px * ux + pz * uz);
        const v = Math.abs(px * vx + py * vy + pz * vz);
        const hex = Math.max(u, u * 0.5 + v * 0.866);
        const taper =
          along > length - radius * 2.2
            ? (length - along) / (radius * 2.2)
            : 0.86 + (0.14 * along) / length;
        if (hex > radius * taper) return;
        put(tile, index, material, FILL);
      }
    );
  };
  return box;
}

// An upright six-sided column with a flat top.
function prism(base, height, radius, material) {
  return {
    minX: base[0] - radius,
    maxX: base[0] + radius,
    minZ: base[2] - radius,
    maxZ: base[2] + radius,
    stamp: function (tile) {
      forBox(
        tile,
        base[0] - radius,
        base[1],
        base[2] - radius,
        base[0] + radius,
        base[1] + height,
        base[2] + radius,
        function (x, y, z, index) {
          const dx = Math.abs(x + 0.5 - base[0]);
          const dz = Math.abs(z + 0.5 - base[2]);
          if (dx * 0.866 + dz * 0.5 > radius * 0.866) return;
          if (dz > radius * 0.866) return;
          put(tile, index, material, FILL);
        }
      );
    },
  };
}

// `stout` is how thick its crystals are against their length.
function crystalCluster(base, up, size, count, material, random, stout = 0.13) {
  const features = [];
  for (let i = 0; i < count; i++) {
    const lean = i === 0 ? 0.15 : 0.75;
    const direction = [
      up[0] + (random() - 0.5) * 2 * lean,
      up[1] + (random() - 0.5) * 2 * lean * (up[1] === 0 ? 1 : 0.3),
      up[2] + (random() - 0.5) * 2 * lean,
    ];
    const scale = i === 0 ? 1 : lerp(0.35, 0.75, random());
    const spread = i === 0 ? 0 : size * 0.22;
    features.push(
      crystal(
        [
          base[0] + (random() - 0.5) * spread,
          base[1],
          base[2] + (random() - 0.5) * spread,
        ],
        direction,
        size * scale,
        Math.max(1.4, size * scale * stout),
        material
      )
    );
  }
  return features;
}

// Cone hanging from (or, with a negative length, rising out of) rock.
function spike(base, length, radius, options) {
  const y0 = Math.min(base[1], base[1] - length);
  const y1 = Math.max(base[1], base[1] - length);
  const reach = radius + 2;
  return {
    minX: base[0] - reach,
    maxX: base[0] + reach,
    minZ: base[2] - reach,
    maxZ: base[2] + reach,
    stamp: function (tile) {
      forBox(
        tile,
        base[0] - reach,
        y0,
        base[2] - reach,
        base[0] + reach,
        y1,
        base[2] + reach,
        function (x, y, z, index) {
          const t = (base[1] - y) / length;
          if (t < 0 || t > 1) return;
          const wobble = options.noise.noise3(x * 0.2, y * 0.09, z * 0.2);
          const r = radius * Math.pow(1 - t, 1.35) * (1 + wobble * 0.7) + 0.3;
          const dx = x + 0.5 - base[0];
          const dz = z + 0.5 - base[2];
          if (dx * dx + dz * dz > r * r) return;
          put(tile, index, options.pick(y, t), FILL);
        }
      );
    },
  };
}

// Falling water or lava. render/waterfalls.js draws it; the voxels stamped
// here are invisible and only light up what is around.
function waterfall(lip, direction, width, dropTo, material = MAT.WATERFALL) {
  const length = Math.hypot(direction[0], direction[1]);
  const dx = direction[0] / length;
  const dz = direction[1] / length;
  const reach = width / 2 + 10;
  return {
    fall: {
      lip: lip,
      dx: dx,
      dz: dz,
      width: width,
      material: material,
      hot: material === MAT.LAVAFALL,
    },
    minX: lip[0] - reach,
    maxX: lip[0] + reach,
    minZ: lip[2] - reach,
    maxZ: lip[2] + reach,
    stamp: function (tile) {
      forBox(
        tile,
        lip[0] - reach,
        0,
        lip[2] - reach,
        lip[0] + reach,
        0,
        lip[2] + reach,
        function (x, _y, z, column) {
          const px = x + 0.5 - lip[0];
          const pz = z + 0.5 - lip[2];
          const across = px * -dz + pz * dx;
          const along = px * dx + pz * dz;
          const ragged = hash3(Math.floor(across), 3, Math.floor(lip[1]));
          if (Math.abs(across) > (width / 2) * (0.8 + ragged * 0.25)) return;
          if (along < -8 || along > 8) return;
          for (let y = Math.floor(lip[1]) + 1; y >= dropTo; y--) {
            const fall = lip[1] - y;
            const arc = Math.min(6, Math.sqrt(Math.max(0, fall)) * 0.9);
            if (Math.abs(along - arc) > 1.1 && !(fall < 1.5 && along < arc)) {
              continue;
            }
            const found = tile.vox[column + y];
            // Rock below the brink ends the fall instead of leaving pieces
            // of water hanging underneath it.
            if (found !== 0 && SOLID[found] && fall > 4) return;
            if (found === 0) tile.vox[column + y] = material;
          }
        }
      );
    },
  };
}

// Bunches of creepers under the solid voxels of a box. `density` is the share
// of the rock they take where they gather.
function creepers(center, radius, y0, y1, density) {
  const height = Math.floor(y1 - y0);
  return {
    minX: center[0] - radius,
    maxX: center[0] + radius,
    minZ: center[1] - radius,
    maxZ: center[1] + radius,
    stamp: function (tile) {
      forBox(
        tile,
        center[0] - radius,
        y0,
        center[1] - radius,
        center[0] + radius,
        y0,
        center[1] + radius,
        function (x, _y, z, index) {
          // They gather in groups with bare rock between them.
          const group = hash3(x >> 3, 17, z >> 3);
          if (group > 0.45 || hash3(x, 91, z) > density) return;
          for (let at = index + height; at > index; at--) {
            if (SOLID[tile.vox[at]] && tile.vox[at - 1] === 0) {
              tile.vox[at - 1] = MAT.CREEPER;
              return;
            }
          }
        }
      );
    },
  };
}

// Plants on the ground of a round place between two heights, `material` says
// which: kelp, or one that needs ground where grass grows. `density` is the
// share of the ground that they take, `groves` how much of the place has any.
function sprouts(center, radius, y0, y1, options) {
  const { material, density, groves = 1 } = options;
  const ground = material === MAT.KELP ? SOLID : TUFT;
  return {
    minX: center[0] - radius,
    maxX: center[0] + radius,
    minZ: center[1] - radius,
    maxZ: center[1] + radius,
    stamp: function (tile) {
      forBox(
        tile,
        center[0] - radius,
        y0,
        center[1] - radius,
        center[0] + radius,
        y1,
        center[1] + radius,
        function (x, y, z, index) {
          if (tile.vox[index] !== 0 || !ground[tile.vox[index - 1]]) return;
          if (Math.hypot(x - center[0], z - center[1]) > radius) return;
          const grove = hash3(x >> 4, 23, z >> 4);
          if (grove > groves || hash3(x, y, z) > density) return;
          tile.vox[index] = material;
        }
      );
    },
  };
}

// A skin of ivy on the walls of a round place between two heights. `amount`
// 0..1 is how much of them it covers.
function ivy(center, radius, y0, y1, { noise, amount }) {
  return {
    minX: center[0] - radius,
    maxX: center[0] + radius,
    minZ: center[1] - radius,
    maxZ: center[1] + radius,
    stamp: function (tile) {
      const { vox, ox, oz, W, H } = tile;
      const beside = [H, -H, H * W, -H * W];
      // Bare rock that goes on above, so that no step in the ground counts.
      function isWall(index) {
        return (
          OPAQUE[vox[index]] === 1 &&
          FLAMMABLE[vox[index]] === 0 &&
          SOLID[vox[index + 3]] === 1
        );
      }
      forBox(
        tile,
        center[0] - radius,
        y0,
        center[1] - radius,
        center[0] + radius,
        y1,
        center[1] + radius,
        function (x, y, z, index) {
          if (vox[index] !== 0) return;
          // The walls beside the edge of the tile are out of reach.
          if (x === ox || z === oz || x === ox + W - 1 || z === oz + W - 1) {
            return;
          }
          if (Math.hypot(x - center[0], z - center[1]) > radius) return;
          const isAtWall = beside.some(function (step) {
            return isWall(index + step);
          });
          if (!isAtWall) return;
          // It hangs down in long tongues.
          const cover = noise.noise3(x * 0.05, y * 0.016, z * 0.05);
          const ragged = hash3(x, y >> 3, z) * 0.16 - 0.08;
          if (cover + ragged > 2 * amount - 1) return;
          vox[index] = MAT.IVY;
        }
      );
    },
  };
}

// Round landing pad on a rock plinth. `y` is the deck height.
function landingPad(x, y, z, radius) {
  const reach = radius + 3;
  return {
    minX: x - reach,
    maxX: x + reach,
    minZ: z - reach,
    maxZ: z + reach,
    stamp: function (tile) {
      forBox(
        tile,
        x - reach,
        y - 30,
        z - reach,
        x + reach,
        y + 34,
        z + reach,
        function (px, py, pz, index) {
          const dx = px + 0.5 - x;
          const dz = pz + 0.5 - z;
          const r = Math.sqrt(dx * dx + dz * dz);
          if (py > y) {
            // Keep the airspace above the deck open.
            if (r < radius + (py - y) * 0.35) tile.vox[index] = 0;
            return;
          }
          const below = y - py;
          if (below < 3) {
            if (r > radius) return;
            const ring = r > radius - 1.6 || (r > 3.4 && r < 4.6);
            const arm =
              r > 5.5 &&
              r < radius - 3 &&
              (Math.abs(dx) < 0.9 || Math.abs(dz) < 0.9);
            tile.vox[index] =
              below === 0 && (ring || arm) ? MAT.PAD_LIGHT : MAT.METAL;
          } else if (r < radius * (0.62 - below * 0.008) + 0.5) {
            put(tile, index, MAT.METAL, FILL);
          }
        }
      );
    },
  };
}

export {
  forBox,
  CARVE,
  limb,
  blob,
  prism,
  crystalCluster,
  spike,
  waterfall,
  creepers,
  ivy,
  sprouts,
  landingPad,
};
