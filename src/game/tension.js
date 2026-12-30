import { clamp01, lerp, smoothstep } from '../math.js';

const STEPS_BETWEEN_LOOKS = 15;
const NEAR = 90;
const FAR = 400;
const WEAK_HULL = 45;
// Shares per step: it builds up within a second or two and fades slowly.
const RISE = 0.012;
const FALL = 0.006;

// How threatening things are for a player, 0..1: an opponent nearby counts, more
// when it is on the hunt for the player, and most when rock hides it. One in
// plain sight is a fight, which has sounds enough of its own.
//
// player: from player-ship.js, isBlocked: from hearing.js
export function createTension(player, isBlocked) {
  let steps = 0;
  let danger = 0;
  let tension = 0;

  function dangerOf(ship) {
    if (!ship.physics.state.active) return 0;
    const { position } = ship.rocket;
    const near = smoothstep(
      FAR,
      NEAR,
      position.distanceTo(player.rocket.position)
    );
    if (near === 0) return 0;
    const isHunting = ship.pilot?.target === player;
    const isHidden = isBlocked(player.rocket.position, position);
    return near * ((isHunting ? 0.35 : 0.1) + (isHidden ? 0.5 : 0));
  }

  // Once per physics step.
  return function () {
    steps++;
    if (steps >= STEPS_BETWEEN_LOOKS) {
      steps = 0;
      danger = 0;
      for (const ship of player.opponents) {
        danger = Math.max(danger, dangerOf(ship));
      }
      const { active, health } = player.physics.state;
      danger = active
        ? clamp01(danger + 0.35 * clamp01(1 - health / WEAK_HULL))
        : 0;
    }
    tension = lerp(tension, danger, danger > tension ? RISE : FALL);
    return tension;
  };
}
