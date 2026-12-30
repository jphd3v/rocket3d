import { decodeCause, encodeCause } from './causes.js';
import { KIND, KIND_BYTE, MATCH_BYTES } from './protocol.js';

// How a match stands: single bytes first, then the seconds that are left and the
// numbers of each player by seat.
const PHASE_BYTE = 2;
const ROUND_BYTE = 3;
const VICTIM_BYTE = 4;
const WINNER_BYTE = 5;
const POINTS_BYTE = 6;
const CAUSE_BYTE = 7;
const SECONDS_AT = 2;
const NUMBERS_AT = 3;
const NUMBERS = ['score', 'downs', 'rock', 'troopers', 'walls', 'hits'];

const buffer = new ArrayBuffer(MATCH_BYTES);
const bytes = new Uint8Array(buffer);
const whole = new Uint32Array(buffer);
const floats = new Float32Array(buffer);

// `result` is what bringDown in game/match.js has returned, or null. The message
// is valid until the next call.
export function packMatch(match, result) {
  const { players } = match;
  bytes[KIND_BYTE] = KIND.MATCH;
  bytes[PHASE_BYTE] = match.phase;
  bytes[ROUND_BYTE] = match.round;
  // Seats plus one, or 0.
  bytes[VICTIM_BYTE] = result ? players.indexOf(result.victim) + 1 : 0;
  bytes[WINNER_BYTE] = result ? players.indexOf(result.winner) + 1 : 0;
  bytes[POINTS_BYTE] = result ? result.points : 0;
  bytes[CAUSE_BYTE] = result ? encodeCause(result.cause) : 0;
  floats[SECONDS_AT] = match.timeLeft;
  let index = NUMBERS_AT;
  for (const player of players) {
    for (const name of NUMBERS) whole[index++] = player[name];
  }
  return bytes;
}

// Returns null for a message that makes no sense, otherwise { phase, round,
// timeLeft, numbers } with { score, downs, rock, troopers, walls, hits } by seat,
// and victim and winner (seats, or -1), points and cause of a ship that was
// brought down.
export function unpackMatch(message) {
  if (message.length !== MATCH_BYTES) return null;
  bytes.set(message);
  if (!Number.isFinite(floats[SECONDS_AT])) return null;
  const numbers = [];
  for (let i = NUMBERS_AT; i < whole.length; i += NUMBERS.length) {
    numbers.push(
      Object.fromEntries(
        NUMBERS.map(function (name, k) {
          return [name, whole[i + k]];
        })
      )
    );
  }
  return {
    phase: bytes[PHASE_BYTE],
    round: bytes[ROUND_BYTE],
    timeLeft: floats[SECONDS_AT],
    numbers: numbers,
    victim: bytes[VICTIM_BYTE] - 1,
    winner: bytes[WINNER_BYTE] - 1,
    points: bytes[POINTS_BYTE],
    cause: decodeCause(bytes[CAUSE_BYTE]),
  };
}
