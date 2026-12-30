// Turbo reserve: a full tank lasts TANK_SECONDS and refills after a pause.
const TANK_SECONDS = 1.6;
const REFILL_SECONDS = 4.5;
const REFILL_DELAY = 0.7;
const MIN_START = 0.12;

export function createTurbo() {
  const turbo = {
    reserve: 1,
    power: 0,
    active: false,
    started: false,
    // Held without effect, because the tank is empty.
    isRefused: false,
    // In the one step in which it is pressed without effect.
    coughed: false,
  };
  let wait = 0;
  let wasHeld = false;
  let locked = false;

  // Call once per physics step. `power` eases in and out so the kick reads as
  // an engine catching rather than a velocity jump.
  turbo.update = function (held, alive, deltaSeconds) {
    if (!held) locked = false;
    const canStart = turbo.active || turbo.reserve > MIN_START;
    const wasActive = turbo.active;
    turbo.active = held && alive && !locked && canStart;
    turbo.started = turbo.active && !wasActive;
    turbo.isRefused = held && alive && !turbo.active;
    turbo.coughed = turbo.isRefused && !wasHeld;
    wasHeld = held;
    if (turbo.active) {
      turbo.reserve -= deltaSeconds / TANK_SECONDS;
      wait = REFILL_DELAY;
      if (turbo.reserve <= 0) {
        turbo.reserve = 0;
        turbo.active = false;
        locked = true;
      }
    } else if (wait > 0) {
      wait -= deltaSeconds;
    } else {
      turbo.reserve = Math.min(
        1,
        turbo.reserve + deltaSeconds / REFILL_SECONDS
      );
    }
    const target = turbo.active ? 1 : 0;
    turbo.power += (target - turbo.power) * (turbo.active ? 0.16 : 0.06);
    if (turbo.power < 0.002) turbo.power = 0;
    return turbo.power;
  };

  return turbo;
}
