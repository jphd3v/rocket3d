import { FLIGHTS } from './flights.js';
import { storage } from './storage.js';

// By player.
const FLIGHT_KEYS = ['rocket3d.flight1', 'rocket3d.flight2'];
const NOSE_KEYS = ['rocket3d.nose1', 'rocket3d.nose2'];
const PUSH = 'push';

function readSettings(player) {
  return {
    // One of FLIGHTS.
    flight: FLIGHTS[storage.read(FLIGHT_KEYS[player])] || FLIGHTS.nimble,
    // Whether pushing the stick forward, and the arrow up, raises the nose.
    pushesUp: storage.read(NOSE_KEYS[player]) === PUSH,
  };
}

const settings = FLIGHT_KEYS.map(function (_, player) {
  return readSettings(player);
});

// How one of the players at this computer likes to fly. It is the same object each
// time and changes at once.
export function getPilotSettings(player) {
  return settings[player];
}

export function changeFlight(player, step) {
  const ids = Object.keys(FLIGHTS);
  const index = Object.values(FLIGHTS).indexOf(settings[player].flight);
  const id = ids[(index + step + ids.length) % ids.length];
  settings[player].flight = FLIGHTS[id];
  storage.write(FLIGHT_KEYS[player], id);
}

export function toggleNose(player) {
  const pushesUp = !settings[player].pushesUp;
  settings[player].pushesUp = pushesUp;
  storage.write(NOSE_KEYS[player], pushesUp ? PUSH : 'pull');
}
