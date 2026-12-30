import { Vector3 } from 'three';
import { clamp } from '../math.js';
import { decodeCause, encodeCause } from './causes.js';
import { HIT_BYTES, KIND, KIND_BYTE, TARGET_BYTE } from './protocol.js';

// What the shots of one ship have done to another since the last message: single
// bytes first, then numbers. The seats of both ships are not always those of
// the computers that the message goes from and to: one computer may fly several.
const STRENGTH_BYTE = 3;
const ATTACKER_BYTE = 4;
const VICTIM_BYTE = 5;
const CAUSE_BYTE = 6;
const DAMAGE_AT = 2;
const BURN_AT = 3;
const PUSH_AT = 4;

const MOST_DAMAGE = 100;
const MOST_BURN_SECONDS = 5;
const MOST_PUSH = 8;

const buffer = new ArrayBuffer(HIT_BYTES);
const bytes = new Uint8Array(buffer);
const floats = new Float32Array(buffer);

export function createHit() {
  return {
    // Seats.
    attacker: 0,
    victim: 0,
    damage: 0,
    // How hard it feels, 0 to 1.
    strength: 0,
    // What has hit it last, see causes.js.
    cause: '',
    burnSeconds: 0,
    push: new Vector3(),
  };
}

export function clearHit(hit) {
  hit.damage = 0;
  hit.strength = 0;
  hit.burnSeconds = 0;
  hit.push.set(0, 0, 0);
}

// For the computer of the player in the seat `target`. The result is valid until
// the next call.
export function packHit(hit, target) {
  const { attacker, victim, damage, strength, cause, burnSeconds, push } = hit;
  bytes[KIND_BYTE] = KIND.HIT;
  bytes[TARGET_BYTE] = target;
  bytes[ATTACKER_BYTE] = attacker;
  bytes[VICTIM_BYTE] = victim;
  bytes[STRENGTH_BYTE] = clamp(strength, 0, 1) * 255;
  bytes[CAUSE_BYTE] = encodeCause(cause);
  floats[DAMAGE_AT] = damage;
  floats[BURN_AT] = burnSeconds;
  push.toArray(floats, PUSH_AT);
  return bytes;
}

// Reads a message into `out`. Returns false when it makes no sense.
export function unpackHit(message, out) {
  if (message.length !== HIT_BYTES) return false;
  bytes.set(message);
  for (let i = DAMAGE_AT; i < floats.length; i++) {
    if (!Number.isFinite(floats[i])) return false;
  }
  out.attacker = bytes[ATTACKER_BYTE];
  out.victim = bytes[VICTIM_BYTE];
  out.strength = bytes[STRENGTH_BYTE] / 255;
  out.cause = decodeCause(bytes[CAUSE_BYTE]);
  out.damage = clamp(floats[DAMAGE_AT], 0, MOST_DAMAGE);
  out.burnSeconds = clamp(floats[BURN_AT], 0, MOST_BURN_SECONDS);
  out.push.fromArray(floats, PUSH_AT).clampLength(0, MOST_PUSH);
  return true;
}
