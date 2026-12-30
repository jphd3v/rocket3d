import { Vector3 } from 'three';
import { areSane, KIND, KIND_BYTE, SHOT_BYTES } from './protocol.js';

// What becomes of a shot that lives on after it was fired, for the weapons that
// show it at other computers, see `follow` in weapons/index.js.
const SPECIAL_BYTE = 2;
const NEWS_BYTE = 3;
const ID_BYTE = 4;
// The seat of the ship that the shot has struck plus one, or 0.
const STRUCK_BYTE = 5;
// The seat of the ship that has fired it.
const SHIP_BYTE = 6;
// The seat plus one of the ship that the shot follows, or that has set off a mine,
// or 0.
const TARGET_BYTE = 7;
const TIME_AT = 2;
const POSITION_AT = 3;
const VELOCITY_AT = 6;

const buffer = new ArrayBuffer(SHOT_BYTES);
const bytes = new Uint8Array(buffer);
const whole = new Uint32Array(buffer);
const floats = new Float32Array(buffer);
const numbers = floats.subarray(POSITION_AT);
const offset = new Vector3();

// The result is valid until the next call. `ships` go by seat. Where a ship was
// struck, the place of the shot goes by that ship: others see it elsewhere at
// that moment.
export function packShot(ship, special, news, shot, ships, time) {
  const seat = ships.indexOf(shot.struck);
  bytes[KIND_BYTE] = KIND.SHOT;
  bytes[SPECIAL_BYTE] = special;
  bytes[NEWS_BYTE] = news;
  bytes[ID_BYTE] = shot.id;
  bytes[STRUCK_BYTE] = seat + 1;
  bytes[SHIP_BYTE] = ships.indexOf(ship);
  bytes[TARGET_BYTE] = ships.indexOf(shot.target) + 1;
  whole[TIME_AT] = time;
  offset.copy(shot.position);
  if (seat >= 0) offset.sub(shot.struck.rocket.position);
  offset.toArray(floats, POSITION_AT);
  shot.velocity.toArray(floats, VELOCITY_AT);
  return bytes;
}

// Returns null for a message that makes no sense.
export function unpackShot(message) {
  if (message.length !== SHOT_BYTES) return null;
  bytes.set(message);
  if (!areSane(numbers)) return null;
  return {
    seat: bytes[SHIP_BYTE],
    special: bytes[SPECIAL_BYTE],
    news: bytes[NEWS_BYTE],
    id: bytes[ID_BYTE],
    struckSeat: bytes[STRUCK_BYTE] - 1,
    targetSeat: bytes[TARGET_BYTE] - 1,
    // The flight clock of the sender, in milliseconds.
    time: whole[TIME_AT],
    position: new Vector3().fromArray(floats, POSITION_AT),
    velocity: new Vector3().fromArray(floats, VELOCITY_AT),
  };
}
