import { HEADER_BYTES, KIND, KIND_BYTE, SHOOTER_BYTE } from './protocol.js';

// Changes of the terrain as bytes: which change it is, followed by its numbers.
// What they mean is in game/terrain.js.
export const CHANGE = {
  BLAST: 0,
  DESTROY: 1,
  SCORCH: 2,
  CRATER: 3,
  REPLACE: 4,
  FALL: 5,
  LAND: 6,
  FOAM: 7,
};

// The numbers of each change: h is a whole number of two bytes, b one of a
// single byte, and B one without a sign.
const LAYOUTS = [
  'hhhBbbbBBBBBB',
  'hhh',
  'hhh',
  'hhhBh',
  'hhhBB',
  'hhhhhhB',
  'hhB',
  'hhhB',
];
const SIZES = LAYOUTS.map(function (layout) {
  let size = 1;
  for (const type of layout) size += type === 'h' ? 2 : 1;
  return size;
});
const LONGEST = Math.max(...SIZES);
const MOST_BYTES = 16384;

// Collects changes for one message, all by the same shooter: a seat, or -1.
export function createChangeWriter() {
  const buffer = new ArrayBuffer(MOST_BYTES);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  bytes[KIND_BYTE] = KIND.TERRAIN;
  let end = HEADER_BYTES;
  let shooter = -1;

  return {
    isEmpty: function () {
      return end === HEADER_BYTES;
    },
    // Whether the next change goes into another message.
    isDone: function (seat) {
      const isFull = end + LONGEST > MOST_BYTES;
      return isFull || (end > HEADER_BYTES && seat !== shooter);
    },
    add: function (seat, change, ...numbers) {
      shooter = seat;
      bytes[SHOOTER_BYTE] = shooter + 1;
      view.setUint8(end++, change);
      for (let i = 0; i < numbers.length; i++) {
        const type = LAYOUTS[change][i];
        if (type === 'h') {
          view.setInt16(end, numbers[i]);
          end += 2;
        } else if (type === 'b') view.setInt8(end++, numbers[i]);
        else view.setUint8(end++, numbers[i]);
      }
    },
    // The message, valid until the next change is added.
    take: function () {
      const message = bytes.subarray(0, end);
      end = HEADER_BYTES;
      return message;
    },
  };
}

// Cuts `bytes`, which have no header, into pieces of up to `count` changes.
export function cutChanges(bytes, count) {
  const pieces = [];
  let start = 0;
  let at = 0;
  for (let i = 1; at < bytes.length; i++) {
    at += SIZES[bytes[at]] || bytes.length;
    if (i % count !== 0 && at < bytes.length) continue;
    pieces.push(bytes.subarray(start, at));
    start = at;
  }
  return pieces;
}

// Calls visit(change, numbers) for each change in `bytes`, which have no header.
// `numbers` is valid during the call. Stops at the first that makes no sense.
export function readChanges(bytes, visit) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numbers = [];
  let at = 0;
  while (at < bytes.length) {
    const change = bytes[at];
    if (!LAYOUTS[change] || at + SIZES[change] > bytes.length) return;
    at++;
    numbers.length = 0;
    for (const type of LAYOUTS[change]) {
      if (type === 'h') {
        numbers.push(view.getInt16(at));
        at += 2;
      } else
        numbers.push(type === 'b' ? view.getInt8(at++) : view.getUint8(at++));
    }
    visit(change, numbers);
  }
}
