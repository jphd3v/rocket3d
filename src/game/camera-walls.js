import { Vector3 } from 'three';
import { lerp } from '../math.js';
import { isSolidAt } from '../world/voxel-world.js';

// The ball around the camera that stays free of rock. It holds the corners of
// the near plane, also on a wide screen at full speed.
const BALL_RADIUS = 0.6;
const STRIDE = 0.25;
// The camera goes out again gently.
const RELEASE = 0.04;
// Rock that comes between the ship and the camera turns see-through. Only after
// this many steps the camera moves in front of it.
const PATIENCE = 45;
const PULL = 0.16;
// Closer to the middle of the ship than this the hull fills the picture. The
// camera would rather stay behind the rock.
const LEAST = 6;
// A longer way than this in one step is a cut past an obstacle.
const CUT = 1;
// With less room than this behind the ship the camera looks for more of it
// further down, and stays there until there is enough above.
const TIGHT = 10;
const ROOMY = 14;
const DUCK = 0.06;

function isBallFree(world, { x, y, z }) {
  const x1 = Math.floor(x + BALL_RADIUS);
  const y1 = Math.floor(y + BALL_RADIUS);
  const z1 = Math.floor(z + BALL_RADIUS);
  for (let vy = Math.floor(y - BALL_RADIUS); vy <= y1; vy++) {
    for (let vz = Math.floor(z - BALL_RADIUS); vz <= z1; vz++) {
      for (let vx = Math.floor(x - BALL_RADIUS); vx <= x1; vx++) {
        if (!isSolidAt(world, vx, vy, vz)) continue;
        const dx = x - Math.max(vx, Math.min(x, vx + 1));
        const dy = y - Math.max(vy, Math.min(y, vy + 1));
        const dz = z - Math.max(vz, Math.min(z, vz + 1));
        if (dx * dx + dy * dy + dz * dz < BALL_RADIUS * BALL_RADIUS) {
          return false;
        }
      }
    }
  }
  return true;
}

// Keeps a camera out of rock that looks at a ship.
export function createCameraWalls(world) {
  const spot = new Vector3();
  // The share of the way from the ship to its place that the camera is out.
  let reach = 1;
  // The share that is free of rock.
  let free = 1;
  let hiddenSteps = 0;
  // How low the camera is, 0 to 1.
  let duck = 0;
  let isDucking = false;
  const low = new Vector3();

  // How far the camera gets on its way from `from`, which has to be free, to
  // `to`: 1 for all of it.
  function measure(from, to) {
    const count = Math.ceil(from.distanceTo(to) / STRIDE);
    for (let i = 1; i <= count; i++) {
      if (!isBallFree(world, spot.lerpVectors(from, to, i / count))) {
        return (i - 1) / count;
      }
    }
    return 1;
  }

  // The first place inwards from `share` of the way that has room.
  function retreat(from, to, share) {
    const stride = STRIDE / from.distanceTo(to);
    for (let at = share; at > free; at -= stride) {
      if (isBallFree(world, spot.lerpVectors(from, to, at))) return at;
    }
    return free;
  }

  const walls = {
    // Whether the camera has jumped in the last step.
    hasCut: false,
    // Whether there is rock between the ship and the camera.
    isHidden: false,
    measure: measure,
    // Moves `position` down along `down` where the ceiling is low. Before
    // `limit`.
    duck: function (from, position, down) {
      const distance = from.distanceTo(position);
      if (isDucking) {
        isDucking = measure(from, position) * distance < ROOMY;
      } else if (Math.min(reach, free) * distance < TIGHT) {
        low.copy(position).add(down);
        isDucking = measure(from, low) > free * 1.25;
      }
      duck += ((isDucking ? 1 : 0) - duck) * DUCK;
      position.addScaledVector(down, duck);
    },
    // Moves `position` towards `from`, the middle of the ship, where rock is in
    // the way. Once per physics step.
    limit: function (from, position) {
      const distance = from.distanceTo(position);
      free = measure(from, position);
      walls.hasCut = false;
      if (free >= reach) {
        hiddenSteps = 0;
        reach += (free - reach) * RELEASE;
      } else {
        hiddenSteps++;
        const mustMove = hiddenSteps > PATIENCE && free * distance > LEAST;
        const eased = mustMove ? lerp(reach, free, PULL) : reach;
        reach = retreat(from, position, eased);
        walls.hasCut = (eased - reach) * distance > CUT;
      }
      walls.isHidden = free < reach;
      position.lerpVectors(from, position, reach);
    },
    reset: function () {
      reach = 1;
      free = 1;
      hiddenSteps = 0;
      duck = 0;
      isDucking = false;
    },
  };
  return walls;
}
