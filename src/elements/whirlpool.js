import { Vector3 } from 'three';
import { clamp01, nearestDistance, smoothstep } from '../math.js';
import { LOOK } from '../render/particles.js';
import { surfaceAt } from '../world/liquids.js';

// How hard it takes ships along around its middle, further down and in the
// water. Winds are as strong at a `strength` of 2.
const STRENGTH = 0.013;
// Shares of that: towards the middle, and down.
const INWARD = 0.5;
const DOWNWARD = 0.35;
// What is left of it in the air of the funnel.
const IN_AIR = 0.75;
const SPRAY_RANGE = 170;

const SPRAY = {
  look: LOOK.MIST,
  color: [0.85, 0.97, 1.0],
  alpha: 0.24,
  size: 2.4,
  growth: 1.5,
  gravity: 1.2,
  drag: 0.7,
  life: 1.8,
};

// The pull and the spray of the whirlpool in a sea, see surfaceAt in
// world/liquids.js for its shape. It is gentle at the rim and strong further
// down, and rests on the ground below, where ships can look around.
export function createWhirlpool({ particles }, sea) {
  const { x, z, radius, throat, depth } = sea.whirlpool;
  const push = new Vector3();
  const spot = new Vector3();

  function spray(viewers) {
    const down = Math.random();
    const r = throat * (0.95 + 1.6 * down * down);
    const angle = Math.random() * Math.PI * 2;
    const px = x + Math.cos(angle) * r;
    const pz = z + Math.sin(angle) * r;
    const py = surfaceAt(sea, px, pz) + 1;
    if (nearestDistance(viewers, spot.set(px, py, pz)) > SPRAY_RANGE) return;
    const speed = 22 + Math.random() * 16;
    particles.emit(
      px,
      py,
      pz,
      -Math.sin(angle) * speed - Math.cos(angle) * 5,
      2 + Math.random() * 8,
      Math.cos(angle) * speed - Math.sin(angle) * 5,
      SPRAY,
      0.6 + Math.random()
    );
  }

  return {
    // Takes a ship along. Returns how much of the whirl is around it, 0 to 1.
    act: function (ship) {
      const { position } = ship.rocket;
      const dx = position.x - x;
      const dz = position.z - z;
      const away = Math.hypot(dx, dz);
      if (away > radius * 1.05 || away < 1 || position.y > sea.y + 12) return 0;
      const down = clamp01((sea.y - position.y) / depth);
      const isWet = position.y < surfaceAt(sea, position.x, position.z);
      const force =
        smoothstep(radius * 1.05, radius * 0.7, away) *
        (0.35 + 0.65 * down) *
        smoothstep(1, 0.85, down) *
        (isWet ? 1 : IN_AIR);
      push.set(
        (-dz - dx * INWARD) / away,
        -DOWNWARD * down,
        (dx - dz * INWARD) / away
      );
      ship.physics.applyImpulse(push.multiplyScalar(STRENGTH * force));
      return force;
    },
    // `ticks` see elements/index.js.
    update: function (viewers, ticks) {
      for (let i = 0; i < 3 * ticks; i++) spray(viewers);
    },
    // How loud it is at a place, 0 to 1.
    roarAt: function (position) {
      const away = Math.hypot(position.x - x, position.z - z);
      return smoothstep(radius * 1.3, throat, away);
    },
  };
}
