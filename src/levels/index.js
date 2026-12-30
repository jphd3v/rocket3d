import { filmCave } from '../film/cave.js';
import { level09Highfall } from './level-09-highfall.js';
import { level10Nightvein } from './level-10-nightvein.js';
import { level11Maelstrom } from './level-11-maelstrom.js';
import { level12Borealis } from './level-12-borealis.js';
import { level13Solstice } from './level-13-solstice.js';

// In the order of the menu, the best ones first. The numbers in the ids and
// `created` tell in which order they were made.
export const LEVELS = [
  level09Highfall,
  level10Nightvein,
  level11Maelstrom,
  level12Borealis,
  level13Solstice,
];

export function hasLevelId(id) {
  return LEVELS.some(function (level) {
    return level.id === id;
  });
}

// The picture that stands for a level, see scripts/capture-covers.js.
export function getCoverUrl(level) {
  return 'assets/levels/' + level.id + '.jpg';
}

export function getLevelById(id) {
  // Not in LEVELS, because nobody can fly there. The workers ask for it.
  if (id === filmCave.id) return filmCave;
  return (
    LEVELS.find(function (level) {
      return level.id === id;
    }) || LEVELS[0]
  );
}
