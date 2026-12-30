import { Vector3 } from 'three';
import { clamp } from '../math.js';
import { HEADER_BYTES, KIND, KIND_BYTE } from './protocol.js';

// The troopers of one computer: the place of each as three numbers, then single
// bytes.
const TROOPER_BYTES = 20;
const OWNER_BYTE = 12;
const ID_BYTE = 13;
const MODE_BYTE = 14;
const FLAGS_BYTE = 15;
// The seat of the ship that has killed it plus one, or 0.
const KILLER_BYTE = 16;
const YAW_BYTE = 17;
const AIM_BYTE = 18;
const SHOTS_BYTE = 19;

const HAS_CHUTE = 1;
const IS_BURNING = 2;
const TURN = Math.PI * 2;
const AIM_SCALE = 127 / (Math.PI / 2);

// Calls visit(state) for each trooper in a message; `state` is valid during the
// call. Those that make no sense are left out.
export function visitTroopers(message, visit) {
  const { buffer, byteOffset, length } = message;
  const view = new DataView(buffer, byteOffset, length);
  const position = new Vector3();
  for (let at = HEADER_BYTES; at + TROOPER_BYTES <= length;) {
    position.set(
      view.getFloat32(at),
      view.getFloat32(at + 4),
      view.getFloat32(at + 8)
    );
    const flags = message[at + FLAGS_BYTE];
    if (Number.isFinite(position.x + position.y + position.z)) {
      visit({
        position: position,
        // Seats, the second one may be -1.
        owner: message[at + OWNER_BYTE],
        killer: message[at + KILLER_BYTE] - 1,
        id: message[at + ID_BYTE],
        mode: message[at + MODE_BYTE],
        hasChute: (flags & HAS_CHUTE) !== 0,
        isBurning: (flags & IS_BURNING) !== 0,
        yaw: (message[at + YAW_BYTE] / 256) * TURN,
        aim: view.getInt8(at + AIM_BYTE) / AIM_SCALE,
        // How many it has fired, from 0 again after 255.
        shots: message[at + SHOTS_BYTE],
      });
    }
    at += TROOPER_BYTES;
  }
}

// Packs those of game/troopers.js for which isOurs(trooper). `ships` go by seat.
export function packTroopers(troopers, isOurs, ships) {
  const ours = troopers.filter(isOurs);
  const bytes = new Uint8Array(HEADER_BYTES + ours.length * TROOPER_BYTES);
  const view = new DataView(bytes.buffer);
  bytes[KIND_BYTE] = KIND.TROOPERS;
  ours.forEach(function (trooper, i) {
    const { position, owner, killer, id, mode, hasChute, burn } = trooper;
    const at = HEADER_BYTES + i * TROOPER_BYTES;
    view.setFloat32(at, position.x);
    view.setFloat32(at + 4, position.y);
    view.setFloat32(at + 8, position.z);
    bytes[at + OWNER_BYTE] = ships.indexOf(owner);
    bytes[at + ID_BYTE] = id;
    bytes[at + MODE_BYTE] = mode;
    bytes[at + FLAGS_BYTE] =
      (hasChute ? HAS_CHUTE : 0) | (burn > 0 ? IS_BURNING : 0);
    bytes[at + KILLER_BYTE] = ships.indexOf(killer) + 1;
    bytes[at + YAW_BYTE] = Math.floor((trooper.yaw / TURN) * 256);
    view.setInt8(at + AIM_BYTE, clamp(trooper.aim * AIM_SCALE, -127, 127));
    bytes[at + SHOTS_BYTE] = trooper.shots;
  });
  return bytes;
}
