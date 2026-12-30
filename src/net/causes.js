import { DRILL_BEAM } from '../weapons/drill-beam.js';
import { GUN, SPECIALS } from '../weapons/index.js';

// What can bring a ship down, as the match shows it. A wall has no name. Between
// computers goes the place in this list.
const CAUSES = ['']
  .concat(
    [GUN, DRILL_BEAM, ...SPECIALS].map(function (weapon) {
      return weapon.label;
    })
  )
  .concat(
    'KAMIKAZE',
    'CANNON',
    'LAVA',
    'ERUPTION',
    'FIRE',
    'LIGHTNING',
    'FALLING ROCK'
  );

export function encodeCause(cause) {
  return Math.max(0, CAUSES.indexOf(cause));
}

export function decodeCause(code) {
  return CAUSES[code] || '';
}
