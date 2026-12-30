import { lerp } from '../math.js';

const SECONDS = [25, 40];
// Nobody bears a grudge against the same ship again for so long, and nobody
// against anybody for a shorter while.
const GRACE_SECONDS = 60;
const PAUSE_SECONDS = 15;
// Who is this hurt, or this far behind for so long, gives up.
const WEAK_HULL = 35;
const FAR = 420;
const FAR_SECONDS = 8;

// A computer-flown ship may bear a grudge and come back to the same ship again
// and again, but never more than one of them at a time in the whole match.
export function createGrudges() {
  let holder = null;
  let victim = null;
  let end = 0;
  let farSince = 0;
  let pauseEnd = 0;
  const graceEnds = new Map();

  function clear() {
    holder = null;
    victim = null;
  }

  function isWornOut(now) {
    if (!holder.physics.state.active || !victim.physics.state.active) {
      return true;
    }
    const { position } = victim.rocket;
    if (holder.rocket.position.distanceTo(position) < FAR) farSince = now;
    return (
      now > end ||
      now - farSince > FAR_SECONDS * 1000 ||
      holder.physics.state.health < WEAK_HULL
    );
  }

  return {
    // The ship that `ship` is after, or null.
    getVictim: function (ship) {
      return ship === holder ? victim : null;
    },
    isVictim: function (ship) {
      return ship === victim;
    },
    // `ship` has a reason. `chance` 0..1 says how good it is.
    offer: function (ship, enemy, now, chance) {
      if (holder || now < pauseEnd || now < (graceEnds.get(enemy) || 0)) return;
      if (!enemy.physics.state.active || Math.random() > chance) return;
      holder = ship;
      victim = enemy;
      end = now + lerp(SECONDS[0], SECONDS[1], Math.random()) * 1000;
      farSince = now;
    },
    // Once per physics step.
    update: function (now) {
      if (!holder || !isWornOut(now)) return;
      graceEnds.set(victim, now + GRACE_SECONDS * 1000);
      pauseEnd = now + PAUSE_SECONDS * 1000;
      clear();
    },
    clear: clear,
  };
}
