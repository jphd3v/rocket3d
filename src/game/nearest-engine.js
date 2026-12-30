import { Vector3 } from 'three';

function distanceToNearest(players, { rocket }) {
  let nearest = Number.POSITIVE_INFINITY;
  for (const player of players) {
    nearest = Math.min(
      nearest,
      player.rocket.position.distanceTo(rocket.position)
    );
  }
  return nearest;
}

// Finds what the nearest of the `others` sounds like to the `players`, see
// audio/index.js.
export function createNearestEngine(players, others) {
  const voice = { position: new Vector3(), throttle: 0, speed: 0, fire: 0 };

  return {
    voice: voice,
    // Once per physics step.
    update: function () {
      let nearest = null;
      let nearestDistance = Number.POSITIVE_INFINITY;
      for (const ship of others) {
        if (!ship.physics.state.active) continue;
        const distance = distanceToNearest(players, ship);
        if (distance >= nearestDistance) continue;
        nearest = ship;
        nearestDistance = distance;
      }
      voice.throttle = nearest ? nearest.actions.thrust : 0;
      voice.fire = 0;
      if (!nearest) return;
      voice.fire = nearest.weapons.uiState.isStreaming ? 1 : 0;
      voice.speed = nearest.physics.state.velocity.length();
      voice.position.copy(nearest.rocket.position);
    },
  };
}
