import { clamp, lerp, smoothstep } from '../math.js';
import { smin, smax } from './noise.js';

// How far beds of harder rock stand out of the walls.
const LEDGES = 9;

// Hollows out solid ground: caverns with a floor, tunnels between them and
// shafts that open them to the sky. The result is the first half
// of a level generator: everything but height, paint, carves and stamps.
//
// options:
//   noise
//   caverns   [{ x, y, z, rx, ry, rz, floor }], `floor` is the ground height
//   tunnels   paths of [x, y, z, radius] points
//   shafts    [{ x, z, r, from }], open upwards from height `from`
//   top       height of the land above, or a function of (x, z)
//   warp      how far the plan is bent out of its round shapes
//   hills     height of the bumps on cavern floors
//   rough     how deep the walls are worn
//   clearings [{ x, z }], flat ground for landing pads
export function createCaves(options) {
  const { noise, caverns, tunnels, shafts, warp, hills, rough } = options;
  const { top, clearings } = options;
  let px = 0;
  let pz = 0;
  let wx = 0;
  let wz = 0;
  let clear = 0;
  let topHere = top;

  const caves = {
    // Of the current column. `cavernOff` is how far `nearestCavern` is: 0 in
    // its middle, 1 at its walls.
    floorNoise: 0,
    cavernOff: 0,
    column: column,
    density: density,
    detailAmp: 1.8,
    detail: detail,
    castRock: castRock,
    nearestCavern: nearestCavern,
    locate: locate,
  };

  // Signed distance to the open space: negative inside the caves.
  function cavity(y) {
    let c = 1e3;
    for (let i = 0; i < caverns.length; i++) {
      const cave = caverns[i];
      const dx = (wx - cave.x) / cave.rx;
      const dy = (y - cave.y) / cave.ry;
      const dz = (wz - cave.z) / cave.rz;
      const k0 = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (k0 > 1.7) continue;
      const gx = dx / cave.rx;
      const gy = dy / cave.ry;
      const gz = dz / cave.rz;
      const k1 = Math.sqrt(gx * gx + gy * gy + gz * gz) + 1e-6;
      const shell = (k0 * (k0 - 1)) / k1;
      c = smin(c, smax(shell, cave.floor + caves.floorNoise - y, 16), 18);
    }
    for (let t = 0; t < tunnels.length; t++) {
      const path = tunnels[t];
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i];
        const b = path[i + 1];
        const bx = b[0] - a[0];
        const by = b[1] - a[1];
        const bz = b[2] - a[2];
        const ax = wx - a[0];
        const ay = y - a[1];
        const az = wz - a[2];
        const h = clamp(
          (ax * bx + ay * by + az * bz) / (bx * bx + by * by + bz * bz),
          0,
          1
        );
        const ex = ax - bx * h;
        const ey = ay - by * h;
        const ez = az - bz * h;
        const r = lerp(a[3], b[3], h);
        const d = Math.sqrt(ex * ex + ey * ey + ez * ez) - r;
        if (d < 60) c = smin(c, d, 14);
      }
    }
    for (let i = 0; i < shafts.length; i++) {
      const shaft = shafts[i];
      const d = Math.hypot(wx - shaft.x, wz - shaft.z) - shaft.r;
      if (d < 60) c = smin(c, smax(d, shaft.from - y, 10), 12);
    }
    return c;
  }

  function bendX(x, z) {
    return noise.fbm2(x * 0.009, z * 0.009, 3) * warp;
  }

  function bendZ(x, z) {
    return noise.fbm2(x * 0.009 + 50, z * 0.009 + 13, 3) * warp;
  }

  // Where a place of the plan (a tunnel point, say) ended up in the world.
  function locate(planX, planZ) {
    let x = planX;
    let z = planZ;
    for (let i = 0; i < 12; i++) {
      const nextX = planX - bendX(x, z);
      z = planZ - bendZ(x, z);
      x = nextX;
    }
    return [x, z];
  }

  function column(x, z) {
    px = x;
    pz = z;
    wx = x + bendX(x, z);
    wz = z + bendZ(x, z);
    clear = 0;
    for (let i = 0; i < clearings.length; i++) {
      const away = Math.hypot(x - clearings[i].x, z - clearings[i].z);
      clear = Math.max(clear, smoothstep(46, 24, away));
    }
    caves.floorNoise = lerp(
      noise.fbm2(x * 0.014, z * 0.014, 3) * hills,
      2,
      clear
    );
    if (typeof top === 'function') topHere = top(x, z);
  }

  function density(y) {
    const cover = (topHere - y) * 6;
    let d = cavity(y);
    if (d > 45 || d < -45) return Math.min(d, cover);
    const soft = 1 - clear * 0.8;
    d += noise.fbm3(px * 0.021, y * 0.03, pz * 0.021, 3) * rough * soft;
    // Beds of harder rock stand out as ledges.
    d += noise.noise3(px * 0.011, y * 0.085, pz * 0.011) * LEDGES * soft;
    return Math.min(d * 0.8, cover);
  }

  function detail(x, y, z) {
    return noise.noise3(x * 0.21, y * 0.21, z * 0.21) * 2.6;
  }

  // First solid voxel below (step -1) or above (step 1) an open point, or -1.
  function castRock(x, y, z, step) {
    column(x, z);
    while (y > 1 && y < topHere - 6) {
      if (density(y) > 0) return y;
      y += step;
    }
    return -1;
  }

  // The cavern whose middle is closest to the current column.
  function nearestCavern() {
    let nearest = caverns[0];
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < caverns.length; i++) {
      const cave = caverns[i];
      const d = Math.hypot((wx - cave.x) / cave.rx, (wz - cave.z) / cave.rz);
      if (d < best) {
        best = d;
        nearest = cave;
      }
    }
    caves.cavernOff = best;
    return nearest;
  }

  return caves;
}
