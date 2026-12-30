import { createRandom, hashSeed } from '../world/noise.js';

const LOADOUT_SIZE = 3;

// The characters of the computer-flown ships: one comes close, the other keeps
// its distance.
//
// musts        one of these specials is always on board
// extras       the others are drawn from these
// runs, rests  shortest and longest attack, and pause after it, in seconds
// closest      distance at which an attack breaks off
// error        how far shots go astray, in radians
// missiles     seconds between two missiles
// troopers     seconds between two drops of troopers
// holes        seconds between two black holes
// mines        seconds between two mines
// nerve        damage in one attack that makes the pilot break off
const TEMPERS = [
  {
    name: 'Brawler',
    musts: ['shotgun', 'fireblaster'],
    extras: [
      'shotgun',
      'fireblaster',
      'missile',
      'bouncer',
      'mines',
      'black-hole',
      'troopers',
    ],
    runs: [4, 7],
    rests: [3, 6],
    closest: 13,
    error: 0.055,
    missiles: 26,
    troopers: 45,
    holes: 110,
    mines: 16,
    nerve: 35,
  },
  {
    name: 'Marksman',
    musts: ['bouncer'],
    extras: ['missile', 'mines', 'black-hole', 'troopers'],
    runs: [3, 5],
    rests: [4, 7],
    closest: 45,
    error: 0.045,
    missiles: 18,
    troopers: 34,
    holes: 80,
    mines: 26,
    nerve: 28,
  },
];

export function getTemper(index) {
  return TEMPERS[index % TEMPERS.length];
}

// The specials of a computer-flown ship, by its index: as many as players take
// along. Another `luck` draws others that suit its temper.
export function drawLoadout(index, luck) {
  const { musts, extras } = getTemper(index);
  const random = createRandom(hashSeed(luck + '/' + index));
  function draw(ids) {
    return ids[Math.floor(random() * ids.length)];
  }

  const loadout = [draw(musts)];
  while (loadout.length < LOADOUT_SIZE) {
    const id = draw(extras);
    if (!loadout.includes(id)) loadout.push(id);
  }
  return loadout;
}
