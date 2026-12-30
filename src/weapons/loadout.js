import { SPECIALS } from './index.js';
import { storage } from '../storage.js';

// By player.
const STORAGE_KEYS = ['rocket3d.specials.v1', 'rocket3d.specials2.v1'];
const DEFAULT_LOADOUT = ['shotgun', 'missile', 'fireblaster'];

function isSpecial(id) {
  return SPECIALS.some(function (weapon) {
    return weapon.id === id;
  });
}

// The ids of the three specials that a player takes along, by the player's
// index.
export function getLoadout(player) {
  const ids = (storage.read(STORAGE_KEYS[player]) || '').split(',');
  const isValid =
    ids.length === DEFAULT_LOADOUT.length &&
    new Set(ids).size === ids.length &&
    ids.every(isSpecial);
  return isValid ? ids : DEFAULT_LOADOUT;
}

export function setLoadout(player, ids) {
  storage.write(STORAGE_KEYS[player], ids.join(','));
}

// Takes a special along in place of the one that was picked first.
export function pickSpecial(player, id) {
  const ids = getLoadout(player);
  if (ids.includes(id)) return;
  setLoadout(player, ids.slice(1).concat(id));
}
