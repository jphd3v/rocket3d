import * as THREE from 'three';
import { clamp01, nearestDistance } from '../math.js';
import { MOVEMENT_SCALE } from '../physics.js';
import { liquidAt, surfaceAt } from '../world/liquids.js';
import { LOOK } from '../render/particles.js';

const DROP = {
  look: LOOK.DROP,
  color: [0.75, 0.95, 1.0],
  alpha: 0.85,
  size: 0.26,
  growth: 0,
  gravity: 26,
  drag: 0.25,
  life: 1.3,
};
const MIST = {
  look: LOOK.MIST,
  color: [0.85, 0.96, 1.0],
  alpha: 0.9,
  size: 0.9,
  growth: 1.6,
  gravity: 9,
  drag: 1.8,
  life: 1.1,
};
const FALL_MIST = {
  look: LOOK.MIST,
  color: [0.85, 0.96, 1.0],
  alpha: 0.2,
  size: 3.2,
  growth: 1.6,
  gravity: 0.6,
  drag: 0.8,
  life: 2.2,
};
export const BUBBLE = {
  look: LOOK.DROP,
  color: [0.8, 1.1, 1.2],
  alpha: 0.5,
  size: 0.16,
  growth: 0.6,
  gravity: -7,
  drag: 1.4,
  life: 1.3,
};
const EMBER = {
  look: LOOK.SPARK,
  color: [3.2, 1.0, 0.2],
  alpha: 1,
  size: 0.16,
  growth: 0,
  gravity: 14,
  drag: 0.4,
  life: 1.4,
};
const FLOATING_EMBER = {
  look: LOOK.SPARK,
  color: [3.0, 0.9, 0.18],
  alpha: 1,
  size: 0.11,
  growth: 0,
  gravity: -1.2,
  drag: 0.3,
  life: 4.5,
};
const FIRE = {
  look: LOOK.GLOW,
  color: [2.2, 0.7, 0.12],
  alpha: 0.6,
  size: 1.8,
  growth: 1.6,
  gravity: -5,
  drag: 1.5,
  life: 0.7,
};

const NEAR_SURFACE = 9;
const FALL_RANGE = 190;
const EAR_SHOT = 110;
const LAVA_EAR_SHOT = 75;

// Everything that happens where something meets water or lava: splashes,
// wakes, bubbles, waterfall mist and lava bubbles.
export function createSplashes(stage, level, audioSystem) {
  const { particles, lights } = stage;
  const falls = stage.falls;
  // Where the ships of the players were at their last step.
  const swimmers = [];
  const surfacePoint = new THREE.Vector3();

  function spread(amount) {
    return (Math.random() - 0.5) * 2 * amount;
  }

  // A crown of drops, a column up the middle and a ring on the surface.
  function splash(x, z, liquid, strength, pushX, pushZ) {
    const s = Math.min(1.6, strength);
    const surface = surfaceAt(liquid, x, z);
    const isWater = liquid.type === 'water';
    const drop = isWater ? DROP : EMBER;
    const cloud = isWater ? MIST : FIRE;
    stage.ripple(x, z, 1.4 + s * 2.6, 0.5 + s * 1.5);
    const count = Math.round(8 + s * 90);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const out = (2 + Math.random() * 7) * (0.45 + s * 0.8);
      const up = (4 + Math.random() * 13) * (0.35 + s * 0.75);
      const r = 0.6 + s * 1.8;
      particles.emit(
        x + Math.cos(angle) * r,
        surface + 0.1,
        z + Math.sin(angle) * r,
        Math.cos(angle) * out + pushX,
        up,
        Math.sin(angle) * out + pushZ,
        drop,
        0.7 + s * 0.9
      );
    }
    const puffs = Math.round(3 + s * 9);
    for (let i = 0; i < puffs; i++) {
      const angle = ((i + Math.random() * 0.6) / puffs) * Math.PI * 2;
      const out = 5 + s * 9;
      particles.emit(
        x + Math.cos(angle) * (1 + s * 2),
        surface + 0.3,
        z + Math.sin(angle) * (1 + s * 2),
        Math.cos(angle) * out + pushX * 0.5,
        3 + Math.random() * 9 * (0.4 + s),
        Math.sin(angle) * out + pushZ * 0.5,
        cloud,
        0.5 + s * 0.5
      );
    }
    if (!isWater) {
      surfacePoint.set(x, surface + 2, z);
      lights.flash(surfacePoint, 0xff6a1a, 6 * s, 30, 0.5);
    }
  }
  // A fish breaking the surface.
  function leap(x, z) {
    const liquid = liquidAt(level, x, z);
    if (!liquid) return;
    splash(x, z, liquid, 0.16, 0, 0);
    surfacePoint.set(x, surfaceAt(liquid, x, z), z);
    if (nearestDistance(swimmers, surfacePoint) < 70) {
      audioSystem.splash(0.14, surfacePoint);
    }
  }

  // Projectiles call this for each step they take.
  function onProjectileStep(from, to) {
    const liquid = liquidAt(level, to.x, to.z, to.y);
    if (!liquid) return;
    const surface = surfaceAt(liquid, to.x, to.z);
    if (from.y > surface === to.y > surface) return;
    splash(to.x, to.z, liquid, 0.12, 0, 0);
    if (Math.random() < 0.4) audioSystem.splash(0.12, to);
  }

  // Once per step for the ships that no camera follows.
  function pass({ x, y, z }, { velocity }) {
    const liquid = liquidAt(level, x, z, y);
    if (!liquid) return;
    const before = surfaceAt(
      liquid,
      x - velocity.x * MOVEMENT_SCALE,
      z - velocity.z * MOVEMENT_SCALE
    );
    const wasAbove = y - velocity.y * MOVEMENT_SCALE > before;
    if (y > surfaceAt(liquid, x, z) === wasAbove) return;
    splash(x, z, liquid, 0.7, velocity.x * 20, velocity.z * 20);
  }

  function onExplosion(position, strength) {
    const liquid = liquidAt(level, position.x, position.z, position.y);
    if (!liquid) return;
    const height = Math.abs(
      position.y - surfaceAt(liquid, position.x, position.z)
    );
    if (height > 14 || !stage.isLiquidOpen(position.x, position.z, liquid)) {
      return;
    }
    splash(position.x, position.z, liquid, strength * (1 - height / 16), 0, 0);
    audioSystem.splash(strength * 0.8, position);
  }

  // The fall a ship is flying through, or null.
  function fallAt(position) {
    for (const fall of falls) {
      if (position.y > fall.top || position.y < fall.y) continue;
      const dx = position.x - fall.x;
      const dz = position.z - fall.z;
      if (Math.abs(dx * fall.dx + dz * fall.dz) > 4) continue;
      if (Math.abs(dz * fall.dx - dx * fall.dz) < fall.width / 2) return fall;
    }
    return null;
  }

  // Follows one ship through water, lava and falls.
  function createSwimmer() {
    const lastPosition = new THREE.Vector3();
    let hasLast = false;
    let isInFall = false;
    let tick = 0;
    swimmers.push(lastPosition);

    // The water a ship throws aside while it crosses a fall. Returns that fall,
    // or null.
    function crossFall(position) {
      const fall = fallAt(position);
      if (fall) {
        for (let i = 0; i < 5; i++) {
          particles.emit(
            position.x + spread(3),
            position.y + 1 + spread(2),
            position.z + spread(3),
            spread(12),
            2 + Math.random() * 9,
            spread(12),
            fall.hot ? EMBER : i === 0 ? MIST : DROP,
            0.9
          );
        }
        if (!isInFall) audioSystem.splash(0.6);
      }
      isInFall = fall !== null;
      return fall;
    }

    // Runs once per physics step. Returns the liquid the ship is in, or null.
    function follow(position, forward, power) {
      tick++;
      if (!hasLast || lastPosition.distanceToSquared(position) > 100) {
        lastPosition.copy(position);
        hasLast = true;
      }
      const liquid = liquidAt(level, position.x, position.z, position.y);
      const wasBelow =
        liquid &&
        lastPosition.y < surfaceAt(liquid, lastPosition.x, lastPosition.z);
      const vx = (position.x - lastPosition.x) * 60;
      const vy = (position.y - lastPosition.y) * 60;
      const vz = (position.z - lastPosition.z) * 60;
      lastPosition.copy(position);
      if (!liquid) return null;
      const surface = surfaceAt(liquid, position.x, position.z);
      const height = position.y - surface;
      const isBelow = height < 0;
      // Under a roof of rock, only a deep sea reaches.
      const isDiving = isBelow && liquid.isDeep;
      if (!isDiving && !stage.isLiquidOpen(position.x, position.z, liquid)) {
        return null;
      }
      const speed = Math.hypot(vx, vy, vz);

      if (isBelow !== wasBelow) {
        const strength = 0.3 + Math.abs(vy) * 0.045 + speed * 0.008;
        splash(position.x, position.z, liquid, strength, vx * 0.35, vz * 0.35);
        audioSystem.splash(strength);
      } else if (!isBelow && height < NEAR_SURFACE) {
        const close = 1 - height / NEAR_SURFACE;
        const wash = close * close * Math.min(1, speed / 26 + power * 0.5);
        // The exhaust digs a furrow that trails behind the wings.
        for (let side = -1; side <= 1; side += 2) {
          const wx = position.x - forward.x * 5 - forward.z * side * 3;
          const wz = position.z - forward.z * 5 + forward.x * side * 3;
          if (tick % 2 === 0) stage.ripple(wx, wz, 1.3, 0.3 * wash);
          if (liquid.type === 'water' && Math.random() < wash * 1.3) {
            particles.emit(
              wx,
              surfaceAt(liquid, wx, wz) + 0.2,
              wz,
              forward.z * side * -7 + spread(2) + vx * 0.25,
              (3 + Math.random() * 7) * close,
              forward.x * side * 7 + spread(2) + vz * 0.25,
              Math.random() < 0.55 ? DROP : MIST,
              0.6 + close * 0.6
            );
          }
        }
      } else if (isBelow && height > -5 && tick % 2 === 0) {
        stage.ripple(
          position.x,
          position.z,
          2.6,
          0.012 * speed * (1 + height / 5)
        );
      }
      if (isBelow && liquid.type === 'water' && Math.random() < 0.25 + power) {
        particles.emit(
          position.x - forward.x * 5 + spread(2),
          position.y - forward.y * 5 + spread(1),
          position.z - forward.z * 5 + spread(2),
          -forward.x * 6 + spread(2),
          spread(2),
          -forward.z * 6 + spread(2),
          BUBBLE,
          0.6 + Math.random()
        );
      }
      return isBelow ? liquid : null;
    }

    return { follow: follow, crossFall: crossFall };
  }

  // Spray where a fall lands: puffs that roll outwards and drops that jump.
  function sprayAt(fall, distance) {
    const side = spread(fall.width * 0.55);
    const x = fall.x - fall.dz * side;
    const z = fall.z + fall.dx * side;
    const out = 2 + Math.random() * 6;
    particles.emit(
      x + spread(2),
      fall.y + 1,
      z + spread(2),
      fall.dx * out + spread(4),
      1 + Math.random() * 5,
      fall.dz * out + spread(4),
      fall.hot ? FIRE : FALL_MIST,
      0.7 + Math.random() * 0.8
    );
    particles.emit(
      x + spread(2),
      fall.y + 0.5,
      z + spread(2),
      spread(7),
      4 + Math.random() * 9,
      spread(7),
      fall.hot ? EMBER : DROP,
      1
    );
    if (fall.wet && distance < 140) {
      stage.ripple(x + spread(2), z + spread(2), 2, 0.4);
    }
  }

  function distanceToFall(fall, viewers) {
    let nearest = Number.POSITIVE_INFINITY;
    for (const { x, z } of viewers) {
      nearest = Math.min(nearest, Math.hypot(fall.x - x, fall.z - z));
    }
    return nearest;
  }

  // Once per physics step: what falls and lava do near the viewers.
  function update(viewers) {
    for (const fall of falls) {
      const distance = distanceToFall(fall, viewers);
      if (distance < FALL_RANGE && Math.random() < fall.width * 0.035) {
        sprayAt(fall, distance);
      }
    }
    for (const viewer of viewers) lavaLife(viewer);
  }

  // How loud the falls are at a place, 0 to 1.
  function roarAt({ x, y, z }) {
    let roar = 0;
    for (const fall of falls) {
      const distance = Math.hypot(fall.x - x, fall.z - z);
      const height = Math.max(0, fall.y - y, y - fall.top);
      roar = Math.max(roar, 1 - Math.hypot(distance, height) / EAR_SHOT);
    }
    return roar * roar;
  }

  // Embers drift up from lava; now and then a bubble bursts.
  function lavaLife(viewer) {
    const x = viewer.x + spread(110);
    const z = viewer.z + spread(110);
    const liquid = liquidAt(level, x, z, viewer.y);
    if (!liquid || liquid.type !== 'lava') return;
    if (!stage.isLiquidOpen(x, z, liquid)) return;
    particles.emit(
      x,
      liquid.y + 0.5,
      z,
      spread(2),
      2 + Math.random() * 4,
      spread(2),
      FLOATING_EMBER,
      1
    );
    if (Math.random() < 0.035) splash(x, z, liquid, 0.25, 0, 0);
  }

  // How close open lava is under the viewer, 0 to 1.
  function heatAt(viewer) {
    const liquid = liquidAt(level, viewer.x, viewer.z, viewer.y);
    if (!liquid || liquid.type !== 'lava') return 0;
    return clamp01(1 - Math.abs(viewer.y - liquid.y) / LAVA_EAR_SHOT);
  }

  return {
    leap: leap,
    onProjectileStep: onProjectileStep,
    pass: pass,
    onExplosion: onExplosion,
    createSwimmer: createSwimmer,
    update: update,
    roarAt: roarAt,
    heatAt: heatAt,
  };
}
