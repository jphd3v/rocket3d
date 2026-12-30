import { cleanName } from './net/protocol.js';
import { storage } from './storage.js';

// By player.
const STORAGE_KEYS = ['rocket3d.playerName1', 'rocket3d.playerName2'];

// What a player is called who has typed no name.
export function getSpareName(player) {
  return 'Player ' + (player + 1);
}

// The name that one of two players at this computer has typed, or ''.
export function getTypedName(player) {
  return storage.read(STORAGE_KEYS[player]) || '';
}

export function setTypedName(player, name) {
  storage.write(STORAGE_KEYS[player], cleanName(name));
}

export function getPlayerName(player) {
  return getTypedName(player) || getSpareName(player);
}
