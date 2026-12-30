import { clamp01 } from '../math.js';

const RUSH_MIN_SPEED = 2;
const RUSH_SPEED_RANGE = 3.6;
const RUSH_FOV = 12;
const TURBO_FOV = 8;
const LOW_HEALTH = 30;
const HURT_PER_DAMAGE = 0.08;

// Speed widens the view and streaks the edges of the picture; damage tints
// them red. `picture` is that of render/view.js.
export function createScreenFeel(camera, picture) {
  const baseFov = camera.fov;
  let rush = 0;
  let fovKick = 0;
  let hurt = 0;
  let lastHealth = 100;

  return {
    // Widens the view for a moment, by some degrees.
    kick: function (degrees) {
      fovKick = Math.max(fovKick, degrees);
    },
    // Once per frame. `impactFrame` is 1 while the picture is inverted.
    update: function (shipState, turboPower, impactFrame, deltaSeconds) {
      const { velocity, health } = shipState;
      const target = clamp01(
        (velocity.length() - RUSH_MIN_SPEED) / RUSH_SPEED_RANGE
      );
      rush += (target - rush) * Math.min(1, deltaSeconds * 5);
      fovKick *= Math.exp(-deltaSeconds * 5);
      const fov = baseFov + rush * RUSH_FOV + turboPower * TURBO_FOV + fovKick;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }

      if (health < lastHealth) {
        hurt = Math.min(1, hurt + (lastHealth - health) * HURT_PER_DAMAGE);
      }
      lastHealth = health;
      hurt = Math.max(0, hurt - deltaSeconds * 1.8);
      picture.rush = rush * 0.5 + turboPower * 0.5;
      picture.impactFrame = impactFrame;
      picture.hurt = Math.max(
        hurt,
        clamp01((LOW_HEALTH - health) / LOW_HEALTH) * 0.45
      );
    },
  };
}
