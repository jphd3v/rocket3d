// From how far a missile falls for a flare.
const LURE_REACH = 75;

// The closest one to a position of those that have `ship` as their `key`.
function findClosest(things, key, ship, position) {
  let closest = null;
  let least = Number.POSITIVE_INFINITY;
  for (const thing of things) {
    if (thing[key] !== ship) continue;
    const distance = thing.position.distanceTo(position);
    if (distance >= least) continue;
    least = distance;
    closest = thing;
  }
  return closest;
}

// What missiles and flares know of each other. All ships share it, also those
// that are flown at other computers.
export function createPursuit() {
  // In the air: { position, shooter, target } with the ship that it follows, or
  // null.
  const missiles = [];
  // Burning: { position, ship } with the ship that has dropped it.
  const flares = [];

  return {
    missiles: missiles,
    flares: flares,
    // The closest missile that follows a ship, or null.
    findMissile: function (ship) {
      return findClosest(missiles, 'target', ship, ship.rocket.position);
    },
    // The flare that leads a missile away from its target, or null.
    findLure: function ({ position, target }) {
      const flare = findClosest(flares, 'ship', target, position);
      const isNear =
        flare !== null && flare.position.distanceTo(position) < LURE_REACH;
      return isNear ? flare : null;
    },
    // Nobody can lock on a ship while its flares burn.
    isCovered: function (ship) {
      for (const flare of flares) if (flare.ship === ship) return true;
      return false;
    },
  };
}
