import * as THREE from 'three';
import { LOOK } from '../render/particles.js';

const FIREBALL = {
  look: LOOK.GLOW,
  color: [3.2, 0.95, 0.12],
  alpha: 1,
  size: 2.2,
  growth: 1.1,
  gravity: -5,
  drag: 3.6,
  life: 0.6,
};
const SMOKE = {
  look: LOOK.MIST,
  color: [0.34, 0.3, 0.38],
  alpha: 1,
  size: 1.9,
  growth: 1.3,
  gravity: -3,
  drag: 2.6,
  life: 1.5,
};
const SPARK = {
  look: LOOK.SPARK,
  color: [3.6, 1.6, 0.4],
  alpha: 1,
  size: 0.2,
  growth: 0,
  gravity: 22,
  drag: 0.7,
  life: 1.1,
};

const FLASH = {
  look: LOOK.GLOW,
  color: [6, 5.4, 3.6],
  alpha: 1,
  size: 9,
  growth: 0.5,
  gravity: 0,
  drag: 0,
  life: 0.1,
};
const SHOCK = {
  look: LOOK.RING,
  color: [2.2, 2, 1.7],
  alpha: 0.95,
  size: 5,
  growth: 5,
  gravity: 0,
  drag: 0,
  life: 0.42,
};
// The spiky flash of a muzzle or a hit, tinted by the weapon.
const STAR = {
  look: LOOK.STAR,
  color: [1, 1, 1],
  alpha: 1,
  size: 1.5,
  growth: 0.5,
  gravity: 0,
  drag: 0,
  life: 0.085,
};
const TINTED_SPARK = {
  look: LOOK.SPARK,
  color: [1, 1, 1],
  alpha: 1,
  size: 0.17,
  growth: 0,
  gravity: 14,
  drag: 1.2,
  life: 0.45,
};
const TINTED_FIRE = {
  look: LOOK.FLAME,
  color: [1, 1, 1],
  alpha: 1,
  size: 1.5,
  growth: 0.6,
  gravity: -3,
  drag: 3.4,
  life: 0.24,
};
const TINTED_RING = {
  look: LOOK.RING,
  color: [1, 1, 1],
  alpha: 0.95,
  size: 2,
  growth: 3.4,
  gravity: 0,
  drag: 0,
  life: 0.3,
};
const GUN_SMOKE = {
  look: LOOK.MIST,
  color: [0.8, 0.76, 0.78],
  alpha: 0.9,
  size: 0.5,
  growth: 1.6,
  gravity: -2,
  drag: 4.5,
  life: 0.6,
};
// What rises from a bullet hole.
const WISP = {
  look: LOOK.MIST,
  color: [0.62, 0.58, 0.64],
  alpha: 0.85,
  size: 1.1,
  growth: 1.6,
  gravity: -5,
  drag: 2,
  life: 1.5,
};
const MUZZLE = {
  look: LOOK.GLOW,
  color: [4, 2.6, 0.7],
  alpha: 1,
  size: 0.75,
  growth: 0.6,
  gravity: 0,
  drag: 0,
  life: 0.06,
};
const DUST = {
  look: LOOK.MIST,
  color: [1, 1, 1],
  alpha: 1,
  size: 0.75,
  growth: 1.6,
  gravity: -1.5,
  drag: 4,
  life: 0.6,
};

export function createExplosions(stage) {
  const { particles, lights, world } = stage;

  function scatter(position, normal, count, speed, spread, scale) {
    for (let i = 0; i < count; i++) {
      const pace = speed * (0.4 + Math.random() * 0.8);
      particles.emit(
        position.x + normal.x,
        position.y + normal.y,
        position.z + normal.z,
        normal.x * pace + (Math.random() - 0.5) * spread,
        normal.y * pace + (Math.random() - 0.5) * spread,
        normal.z * pace + (Math.random() - 0.5) * spread,
        DUST,
        scale
      );
    }
  }

  const effects = {};
  const spot = new THREE.Vector3();
  const lightColor = new THREE.Color();

  // Lights the walls in the color of a particle style.
  function flashIn(position, color, strength, radius, seconds, isShy) {
    lightColor.fromArray(color).multiplyScalar(1 / Math.max(...color));
    lights.flash(position, lightColor, strength, radius, seconds, isShy);
  }

  // Flash, shock ring, fireball, flying sparks and rising smoke. `strength`
  // is about 1 for a missile and higher for a ship.
  effects.explode = function (position, strength) {
    lights.flash(position, 0xffa050, 26 * strength, 70 * strength, 0.6);
    particles.burst(
      position,
      SMOKE,
      16 * strength,
      2.5,
      20 * strength,
      strength
    );
    particles.burst(
      position,
      FIREBALL,
      22 * strength,
      1.5,
      36 * strength,
      strength
    );
    particles.burst(position, SPARK, 40 * strength, 1, 64 * strength, 1);
    particles.burst(position, SHOCK, 1, 0, 0, strength);
    particles.burst(position, FLASH, 1, 0, 0, strength);
  };

  // `color` is an array like in the particle styles.
  function tinted(style, color) {
    for (let c = 0; c < 3; c++) style.color[c] = color[c];
    return style;
  }

  function emitAt(position, style, scale) {
    particles.emit(position.x, position.y, position.z, 0, 0, 0, style, scale);
  }

  effects.muzzleGlow = function (position, forward) {
    particles.emit(
      position.x + forward.x,
      position.y + forward.y,
      position.z + forward.z,
      forward.x * 40,
      forward.y * 40,
      forward.z * 40,
      MUZZLE,
      1
    );
    lights.flash(position, 0xffc060, 3, 22, 0.07);
  };

  // A star on the muzzle and fire that shoots out ahead of it.
  effects.muzzle = function (position, forward, color, scale) {
    spot.copy(position).addScaledVector(forward, 0.6 * scale);
    emitAt(spot, tinted(STAR, color), scale);
    tinted(TINTED_FIRE, color);
    for (let i = 0; i < 2 + 3 * scale; i++) {
      const pace = (25 + Math.random() * 45) * scale;
      particles.emit(
        spot.x,
        spot.y,
        spot.z,
        forward.x * pace + (Math.random() - 0.5) * 12 * scale,
        forward.y * pace + (Math.random() - 0.5) * 12 * scale,
        forward.z * pace + (Math.random() - 0.5) * 12 * scale,
        TINTED_FIRE,
        0.3 * scale
      );
    }
    flashIn(position, color, 3 * scale, 14 + 10 * scale, 0.12, true);
  };

  // Smoke that rolls out sideways and hangs in the air.
  effects.gunSmoke = function (position, forward) {
    for (let i = 0; i < 6; i++) {
      const pace = 10 + Math.random() * 26;
      particles.emit(
        position.x + forward.x,
        position.y + forward.y,
        position.z + forward.z,
        forward.x * pace + (Math.random() - 0.5) * 22,
        forward.y * pace + (Math.random() - 0.5) * 22,
        forward.z * pace + (Math.random() - 0.5) * 22,
        GUN_SMOKE,
        1
      );
    }
  };

  // A shot that hits something other than rock.
  effects.spark = function (position, color, scale) {
    emitAt(position, tinted(STAR, color), 1.3 * scale);
    particles.burst(position, tinted(TINTED_SPARK, color), 7, 0.5, 30, scale);
  };

  effects.hit = function (position, normal, materialId, color, scale) {
    const tint = world.palette[materialId];
    for (let c = 0; c < 3; c++) DUST.color[c] = tint.a[c] * 0.6 + 0.3;
    scatter(position, normal, 3, 9 * scale, 9, scale);
    spot.copy(position).add(normal);
    effects.spark(spot, color, scale);
  };

  effects.wisp = function (position, normal) {
    for (let i = 0; i < 2; i++) {
      const pace = 3 + Math.random() * 6;
      particles.emit(
        position.x + normal.x,
        position.y + normal.y,
        position.z + normal.z,
        normal.x * pace + (Math.random() - 0.5) * 3,
        normal.y * pace + 2,
        normal.z * pace + (Math.random() - 0.5) * 3,
        WISP,
        0.7 + Math.random() * 0.6
      );
    }
  };

  // A small burst in the color of a weapon.
  effects.pop = function (position, color, light, scale) {
    particles.burst(
      position,
      tinted(TINTED_FIRE, color),
      9 * scale,
      0.8,
      22 * scale,
      scale
    );
    emitAt(position, tinted(TINTED_RING, color), scale);
    emitAt(position, tinted(STAR, color), 2.4 * scale);
    particles.burst(position, tinted(TINTED_SPARK, color), 14, 1, 38, 1);
    lights.flash(position, light, 8 * scale, 36 * scale, 0.35);
  };

  effects.crash = function (position, normal, strength) {
    DUST.color[0] = DUST.color[1] = DUST.color[2] = 0.75;
    scatter(position, normal, 8 + 16 * strength, 16, 26, 1.4 + 1.4 * strength);
    particles.burst(position, SPARK, 14 + 20 * strength, 1, 40, 1);
    particles.burst(position, SHOCK, 1, 0, 0, 0.35 + strength * 0.4);
  };

  // Sparks torn off the hull trail behind it.
  effects.scrape = function (position, normal, velocity) {
    for (let i = 0; i < 5; i++) {
      particles.emit(
        position.x + normal.x * 0.8,
        position.y + normal.y * 0.8,
        position.z + normal.z * 0.8,
        velocity.x * 7 + normal.x * 5 + (Math.random() - 0.5) * 9,
        velocity.y * 7 + normal.y * 5 + (Math.random() - 0.5) * 9,
        velocity.z * 7 + normal.z * 5 + (Math.random() - 0.5) * 9,
        SPARK,
        0.7
      );
    }
  };

  return effects;
}
