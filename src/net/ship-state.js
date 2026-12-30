import { Quaternion, Vector3 } from 'three';
import { clamp } from '../math.js';
import { MAX_SHIPS } from '../game/liveries.js';
import { decodeCause, encodeCause } from './causes.js';
import { areSane, KIND, KIND_BYTE, STATE_BYTES } from './protocol.js';

// How a ship flies, packed into STATE_BYTES: single bytes first, then the time
// and the numbers of the pose. A message has one such part for each ship.
const FLAGS_BYTE = 2;
const HEALTH_BYTE = 3;
const THRUST_BYTE = 4;
const TURBO_BYTE = 5;
const PITCH_BYTE = 6;
const ROLL_BYTE = 7;
const SPECIAL_BYTE = 8;
const CHARGE_BYTE = 9;
const GUN_SHOTS_BYTE = 10;
const SPECIAL_SHOTS_BYTE = 11;
const HITS_BYTE = 12;
const CRASHES_BYTE = 13;
// The ship's own seat. The first byte only tells who has sent the message.
const SHIP_BYTE = 14;
const WEAPON_BYTE = 15;
const CAUSE_BYTE = 16;
const DRILL_SHOTS_BYTE = 17;
const FOAM_SHOTS_BYTE = 18;
const TIME_AT = 5;
const POSITION_AT = 6;
const TURN_AT = 9;
const VELOCITY_AT = 13;

const IS_ACTIVE = 1;
const IS_BURNING = 2;
// The seat of the last attacker plus one is in the flags from this bit on.
const ATTACKER_SHIFT = 4;

function createPart(buffer, start) {
  const count = STATE_BYTES / 4;
  return {
    bytes: new Uint8Array(buffer, start, STATE_BYTES),
    signed: new Int8Array(buffer, start, STATE_BYTES),
    whole: new Uint32Array(buffer, start, count),
    floats: new Float32Array(buffer, start, count),
  };
}

const outgoing = new Uint8Array(STATE_BYTES * MAX_SHIPS);
const parts = Array.from({ length: MAX_SHIPS }, function (_, i) {
  return createPart(outgoing.buffer, i * STATE_BYTES);
});
const incoming = createPart(new ArrayBuffer(STATE_BYTES), 0);
const numbers = incoming.floats.subarray(POSITION_AT);

export function createShipState() {
  return {
    // The flight clock of the sender, in milliseconds.
    time: 0,
    isActive: false,
    isBurning: false,
    health: 0,
    // The seat of the ship whose shot hit this one last, or -1.
    attacker: -1,
    // What that shot came from, and what has done the last damage, see causes.js.
    weapon: '',
    cause: '',
    // How often it was hit and has crashed so far, from 0 again after 255.
    hits: 0,
    crashes: 0,
    // What the ship fires, see `report` in weapons/index.js.
    shots: {
      gunShots: 0,
      drillShots: 0,
      foamShots: 0,
      specialShots: 0,
      special: 0,
      charge: 0,
    },
    thrust: 0,
    turbo: 0,
    // How the stick is held, -1 to 1.
    pitch: 0,
    roll: 0,
    position: new Vector3(),
    turn: new Quaternion(),
    velocity: new Vector3(),
  };
}

function packShip(part, { rocket, physics, actions, weapons }, ships, time) {
  const { bytes, signed, whole, floats } = part;
  const { state } = physics;
  const { report } = weapons;
  bytes[FLAGS_BYTE] =
    (state.active ? IS_ACTIVE : 0) |
    (state.burnSeconds > 0 ? IS_BURNING : 0) |
    ((ships.indexOf(state.attacker) + 1) << ATTACKER_SHIFT);
  bytes[SPECIAL_BYTE] = report.special;
  bytes[CHARGE_BYTE] = clamp(report.charge, 0, 1) * 255;
  bytes[GUN_SHOTS_BYTE] = report.gunShots;
  bytes[SPECIAL_SHOTS_BYTE] = report.specialShots;
  bytes[DRILL_SHOTS_BYTE] = report.drillShots;
  bytes[FOAM_SHOTS_BYTE] = report.foamShots;
  bytes[HITS_BYTE] = state.hitsTaken;
  bytes[CRASHES_BYTE] = state.crashes;
  bytes[WEAPON_BYTE] = encodeCause(state.weapon);
  bytes[CAUSE_BYTE] = encodeCause(state.cause);
  // Only a destroyed ship has no health left.
  bytes[HEALTH_BYTE] = Math.ceil(state.health);
  bytes[THRUST_BYTE] = actions.thrust * 255;
  bytes[TURBO_BYTE] = actions.turboPower * 255;
  signed[PITCH_BYTE] = clamp(actions.pitchDown - actions.pitchUp, -1, 1) * 127;
  signed[ROLL_BYTE] = clamp(actions.rollRight - actions.rollLeft, -1, 1) * 127;
  whole[TIME_AT] = time;
  rocket.position.toArray(floats, POSITION_AT);
  rocket.quaternion.toArray(floats, TURN_AT);
  state.velocity.toArray(floats, VELOCITY_AT);
}

// Packs those of the `ships`, which go by seat, for which isOurs(ship). The
// result is valid until the next call.
export function packShips(ships, isOurs, time) {
  let count = 0;
  ships.forEach(function (ship, seat) {
    if (!isOurs(ship)) return;
    const part = parts[count++];
    packShip(part, ship, ships, time);
    part.bytes[KIND_BYTE] = KIND.STATE;
    part.bytes[SHIP_BYTE] = seat;
  });
  return outgoing.subarray(0, count * STATE_BYTES);
}

// Calls visit(seat, part) for each ship in a message.
export function visitShips(message, visit) {
  for (let end = STATE_BYTES; end <= message.length; end += STATE_BYTES) {
    const part = message.subarray(end - STATE_BYTES, end);
    visit(part[SHIP_BYTE], part);
  }
}

// Reads the part of one ship into `out`. Returns false when it makes no sense.
export function unpackShip(part, out) {
  const { bytes, signed, whole, floats } = incoming;
  bytes.set(part);
  if (!areSane(numbers)) return false;
  out.time = whole[TIME_AT];
  out.isActive = (bytes[FLAGS_BYTE] & IS_ACTIVE) !== 0;
  out.isBurning = (bytes[FLAGS_BYTE] & IS_BURNING) !== 0;
  out.health = Math.min(100, bytes[HEALTH_BYTE]);
  out.attacker = (bytes[FLAGS_BYTE] >> ATTACKER_SHIFT) - 1;
  out.hits = bytes[HITS_BYTE];
  out.crashes = bytes[CRASHES_BYTE];
  out.weapon = decodeCause(bytes[WEAPON_BYTE]);
  out.cause = decodeCause(bytes[CAUSE_BYTE]);
  out.shots.special = bytes[SPECIAL_BYTE];
  out.shots.charge = bytes[CHARGE_BYTE] / 255;
  out.shots.gunShots = bytes[GUN_SHOTS_BYTE];
  out.shots.specialShots = bytes[SPECIAL_SHOTS_BYTE];
  out.shots.drillShots = bytes[DRILL_SHOTS_BYTE];
  out.shots.foamShots = bytes[FOAM_SHOTS_BYTE];
  out.thrust = bytes[THRUST_BYTE] / 255;
  out.turbo = bytes[TURBO_BYTE] / 255;
  out.pitch = signed[PITCH_BYTE] / 127;
  out.roll = signed[ROLL_BYTE] / 127;
  out.position.fromArray(floats, POSITION_AT);
  out.turn.fromArray(floats, TURN_AT).normalize();
  out.velocity.fromArray(floats, VELOCITY_AT);
  return true;
}
