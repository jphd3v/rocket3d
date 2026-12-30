// What the players' computers and the room between them agree on. Runs in the
// browser and on the server.
export const ROOM_PATH = '/rooms/';
export const ROOM_NAME = /^[a-z0-9-]{1,32}$/;
export const MAX_NAME_LENGTH = 16;

// Every binary message begins with the seat of its sender, which the room
// writes, and what it is.
export const SEAT_BYTE = 0;
export const KIND_BYTE = 1;
export const KIND = {
  // How the ships fly that the sender's computer moves, see ship-state.js. For
  // all others.
  STATE: 0,
  // The sender has hit somebody, see hits.js. For the one in TARGET_BYTE.
  HIT: 1,
  // Changes of the terrain, see terrain-code.js. The room sends them to all,
  // the sender too: whoever makes them in the order in which they come back has
  // the same level as everybody else.
  TERRAIN: 2,
  // A part of the changes that were made before somebody came. For the one in
  // TARGET_BYTE; after the last part IS_LAST_BYTE is 1.
  HISTORY: 3,
  // What becomes of a missile, a mine and the like, see shots.js. For all others.
  SHOT: 4,
  // How the match stands, see match-state.js. From the host, for all others.
  MATCH: 5,
  // Whether the sender can't be the host for now, in AWAY_BYTE: its level is not
  // there yet, or its window is hidden, where browsers let the game stand still.
  // For the room itself.
  AWAY: 6,
  // The troopers of the ships that the sender's computer moves, see
  // trooper-state.js. For all others.
  TROOPERS: 7,
};
export const TARGET_BYTE = 2;
export const IS_LAST_BYTE = 3;
export const AWAY_BYTE = 2;
// Of KIND.TERRAIN: the seat of the ship that has shot plus one, or 0.
export const SHOOTER_BYTE = 2;
export const HEADER_BYTES = 4;

// Every computer sends its state this often.
export const STATES_PER_SECOND = 20;
// For each ship in the message.
export const STATE_BYTES = 64;
export const HIT_BYTES = 28;
export const SHOT_BYTES = 36;
export const MATCH_BYTES = 204;
export const MAX_MESSAGE_BYTES = 65536;
// No place in a level and no speed comes near this.
const LARGEST_NUMBER = 4096;

// The room answers PING by itself, which tells how long messages take.
export const PING = 'ping';
export const PONG = 'pong';

// The kinds of games, see game-config.js.
export const MODES = ['dogfight', 'teams', 'coop', 'free'];

// Reasons to close a connection.
export const CLOSED = {
  REJECTED: 1008,
  MOVED: 4000,
  // By a player's computer that hears nothing any more, and by the room when that
  // player is back on another connection.
  LOST: 4002,
  FULL: 4001,
  WRONG_CODE: 4003,
  TOO_MANY_TRIES: 4004,
  // Those in the room have loaded another version of the game.
  OUTDATED: 4005,
};

// A browser can send no more than names of protocols along when it opens a
// WebSocket, and unlike the address they don't end up in logs. The first is the
// one in use, the second the family code, the third the player's name. The fourth
// is a key by which the room knows this player again after the connection was
// lost. Whoever comes back also sends a fifth, see packReturn.
export const PROTOCOL = 'rocket3d';
const NAME_PREFIX = 'name-';

// Carries the family code when a menu only asks who is in a room.
export const CODE_HEADER = 'X-Family-Code';

function toHex(bytes) {
  const digits = Array.from(bytes, function (byte) {
    return byte.toString(16).padStart(2, '0');
  });
  return digits.join('');
}

function textToHex(text) {
  return toHex(new TextEncoder().encode(text));
}

// Capital letters and extra spaces make no difference.
export function packCode(code) {
  const text = code.normalize().trim().toLowerCase().replace(/\s+/g, ' ');
  return 'code-' + textToHex(text);
}

export function cleanName(name) {
  const text = name.normalize().replace(/[\s\p{C}]+/gu, ' ');
  return Array.from(text.trim()).slice(0, MAX_NAME_LENGTH).join('').trim();
}

export function packName(name) {
  return NAME_PREFIX + textToHex(cleanName(name));
}

// Returns '' for something that is not a name.
export function unpackName(text) {
  const [, digits] = text.match(/^name-((?:[0-9a-f]{2}){1,128})$/) || [];
  if (!digits) return '';
  const bytes = digits.match(/../g).map(function (pair) {
    return Number.parseInt(pair, 16);
  });
  return cleanName(new TextDecoder().decode(new Uint8Array(bytes)));
}

export function createKey() {
  return 'key-' + toHex(crypto.getRandomValues(new Uint8Array(16)));
}

// Returns null for something that is not a key.
export function readKey(text) {
  return /^key-[0-9a-f]{32}$/.test(text) ? text : null;
}

// For a player who comes back: the seat, the age of the room in milliseconds, in
// case that nobody is there any more who knows it, and whether the player has all
// changes of the terrain up to then.
export function packReturn(seat, age, hasHistory) {
  return ['back', seat, Math.round(age), hasHistory ? 1 : 0].join('-');
}

// Returns null for anything else.
export function unpackReturn(text) {
  const [, seat, age, has] = text.match(/^back-(\d)-(\d{1,12})-([01])$/) || [];
  if (!seat) return null;
  return { seat: Number(seat), age: Number(age), hasHistory: has === '1' };
}

// Whether these can be places and speeds. Whoever looks along a line to a place
// that is too far away would never come to an end.
export function areSane(numbers) {
  return numbers.every(function (number) {
    return Math.abs(number) <= LARGEST_NUMBER;
  });
}
