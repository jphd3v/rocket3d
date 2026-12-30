import { clamp01 } from '../math.js';

// A hit of this much hull damage counts in full.
const HEAVY_DAMAGE = 45;
// What remains after each step: half of it is gone in ten seconds.
const FADE = 0.99885;
const STEPS_BETWEEN_LOOKS = 20;
const CLOSE = 170;
const COMPANY = 0.4;

// How much of a fight a player is in, 0..1: hits given and taken count, and to
// a degree opponents close by. The music follows it.
//
// player: from player-ship.js
export function createHeat(player) {
  let heat = 0;
  let steps = 0;
  let health = player.physics.state.health;

  function isClose(ship) {
    return (
      ship.physics.state.active &&
      ship.rocket.position.distanceTo(player.rocket.position) < CLOSE
    );
  }

  function add(amount) {
    heat = clamp01(heat + amount);
  }

  return {
    add: add,
    // Once per physics step.
    update: function () {
      const { state } = player.physics;
      if (state.health < health) add((health - state.health) / HEAVY_DAMAGE);
      health = state.health;
      heat *= FADE;
      steps++;
      if (steps >= STEPS_BETWEEN_LOOKS) {
        steps = 0;
        if (heat < COMPANY && player.opponents.some(isClose)) add(0.04);
      }
      return heat;
    },
  };
}
