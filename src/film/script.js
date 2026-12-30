// The script of the film in the start menu. It is one shot without a cut. Three
// ships hunt each other in what looks like an old 2D game, until the first one
// turns to the player, bumps into the screen and cracks it, takes a run-up and
// breaks through. What was a flat picture is a deep cave now. The ship has a
// curious look at the player, is shot at and flees, and the camera goes after it:
// a hunt through the cave, round and round for ever.
//
// Two clocks run through it: `t`, the seconds of the film, and `s`, those of the
// story, which slows down while the screen breaks.

import { createRound } from './track.js';

const TURN = Math.PI * 2;

// The film from here on, for LOOP seconds, can be repeated without a seam.
export const LOOP_FROM = 8.2;
export const LOOP = 10;
// The end of the loop fades into what comes before it for so long.
export const FADE = 0.6;

export const BUMP_S = 2.5;
export const BREAKOUT_S = 3.35;
// [t, seconds of the story per second of the film]
export const PACE = [
  [BREAKOUT_S, 1],
  [3.42, 0.18],
  [4, 0.18],
  [4.4, 1],
];
export const TRAILS_FROM = 5.3;

// Where the camera stands in the cave at first. All places of the story are
// seen from there: to the right, up, and away from it.
export const EYE = [256, 98, 398];
export function seen([right, up, away]) {
  return [EYE[0] + right, EYE[1] + up, EYE[2] - away];
}

// How far away the ships fly at first, the picture behind them and the screen.
// Ink lines are only drawn around what stands out from what is behind it.
export const FLAT_AWAY = 70.5;
export const PICTURE_AWAY = 79;
// How large ships are in the picture. They grow on their way to the screen.
export const PICTURE_SCALE = 0.55;
export const SCREEN_AWAY = 24;

function at(rows) {
  return rows.map(function ([time, ...place]) {
    return [time, ...seen(place)];
  });
}

function sample(path, from, to, step) {
  const rows = [];
  for (let s = from; s < to; s += step) rows.push([s, ...path(s)]);
  return rows;
}

// Round and round in the picture. The first ship leaves it at LEAVE.
const LEAVE = 2;
const LAP = 2.7;
function circle(delay) {
  return function (s) {
    const angle = TURN * (0.15 + (s - LEAVE - delay) / LAP);
    return seen([
      -13 * Math.cos(angle),
      6.8 * Math.sin(angle) + 0.8,
      FLAT_AWAY,
    ]);
  };
}

// The way of the hunt, once around per LOOP at an even speed: low over the pond,
// through the right waterfall, behind the tree and out through the left one,
// high over the bank and around in front of the light.
const ROUND = [
  [8, -24, 80],
  [18, -26, 120],
  [30, -18, 152],
  [56, -6, 178],
  [73, 0, 204],
  [60, 6, 232],
  [28, 8, 248],
  [-10, 6, 250],
  [-38, 2, 238],
  [-58, 6, 206],
  [-70, 22, 164],
  [-68, 32, 122],
  [-60, 28, 82],
  [-50, 20, 40],
  [-28, 12, 4],
  [4, 6, -12],
  [32, 0, 8],
  [32, -10, 42],
];
export const roundAt = createRound(ROUND.map(seen), LOOP);
// When the hunt gets to the first of these places.
export const JOIN_S = 6.1;

// Where each ship flies on this way: [seconds since JOIN_S, how many seconds
// ahead, how far to the right, how far up]. The camera is CAMERA_BEHIND.
export const CAMERA_BEHIND = 0.36;
const FORMATION = {
  R: [
    [0, 0, 0, 0],
    [1.5, 0.02, 3, 0],
    [3, 0, -4, 1],
    [4.5, 0.03, 2, -1],
    [6, 0, 4, 0],
    [7.2, 0.04, 1, -1],
    [8.6, 0, -3, 0],
  ],
  Y: [
    [0, -0.75, -7, 5],
    [2.8, -0.75, -8, 5],
    [4, -0.2, -9, 4],
    [5.4, -0.12, -8, 5],
    [6.3, -0.16, -8, 6],
    [7.7, -0.7, 8, 7],
    [9, -0.8, -7, 6],
  ],
  B: [
    [0, 0.9, 4, 5],
    [2.5, 0.8, -4, 6],
    [5, 1.1, 8, 3],
    [7.5, 1.2, 4, 3],
  ],
};

function follow(ship) {
  const rows = FORMATION[ship];
  const placeAt = createRound(
    rows.map(function ([, ...values]) {
      return values;
    }),
    LOOP,
    rows.map(function ([time]) {
      return time;
    })
  );
  const place = [];
  const here = [];
  const next = [];
  return function (s) {
    const time = s - JOIN_S;
    placeAt(time, place);
    const [ahead, right, up] = place;
    roundAt(time + ahead, here);
    roundAt(time + ahead + 0.05, next);
    const dx = next[0] - here[0];
    const dz = next[2] - here[2];
    const length = Math.hypot(dx, dz);
    return [
      here[0] - (dz / length) * right,
      here[1] + up,
      here[2] + (dx / length) * right,
    ];
  };
}

function hunt(ship, from) {
  return sample(follow(ship), from, LOOP_FROM + LOOP + 1, 0.1);
}

// Against the screen and back, through it, almost into the camera and to where
// the ship can have a look, until it has to flee.
const OUT = at([
  [2.3, -3, 5, 50],
  [BUMP_S - 0.001, 1.5, 0.5, 26.5],
  [BUMP_S, 1.5, 0.5, 26.5],
  [2.62, 1.6, 0.7, 29],
  [2.95, 1, 1.4, 43],
  [3.12, 0.9, 1.4, 45],
  [BREAKOUT_S, 1.5, 0.5, SCREEN_AWAY],
  [3.46, 2.4, -0.4, 16.5],
  [3.65, 2.8, -0.6, 14.5],
  [4, 3, -0.2, 17],
  [4.4, 2.8, 0.3, 17.5],
  [4.8, 3, 0, 17],
  [5, 3.4, 0.6, 18],
  [5.25, 6, 2, 25],
  [5.6, 10, -5, 45],
]);

// `flat` is a ship's way in the picture, `deep` the one in the cave.
const LEADER = sample(circle(0), -0.4, LEAVE + 0.05, 0.1).concat(
  OUT,
  hunt('R', JOIN_S)
);
export const ROUTES = {
  R: { flat: LEADER, deep: LEADER },
  Y: {
    flat: sample(circle(0.42), -0.4, 3.8, 0.1),
    deep: at([
      [3, -34, 24, 175],
      [4, -14, 24, 125],
      [4.7, -10, 14, 74],
      [5.2, -14, 9, 30],
      [5.7, -18, 9, -8],
    ]).concat(hunt('Y', 6.8)),
  },
  B: {
    flat: sample(circle(1.3), -0.4, 3.8, 0.1),
    deep: at([
      [3, 34, 12, 60],
      [4, 26, 26, 112],
      [5, -8, 14, 130],
      [5.7, -6, -14, 108],
    ]).concat(hunt('B', 6.6)),
  },
};

// [s, how much the first ship looks at the player, how far it tilts its head]
export const LOOK = [
  [2.1, 0, 0],
  [2.42, 0.9, 0],
  [2.56, 1, 0],
  [2.68, 1, 0.4],
  [2.82, 1, -0.4],
  [2.96, 1, 0.2],
  [3.1, 1, 0],
  [3.7, 1, 0],
  [3.95, 1, 0.5],
  [4.25, 1, 0.5],
  [4.4, 1, -0.5],
  [4.65, 1, -0.5],
  [4.8, 1, 0],
  [4.9, 1, 0],
  [5.2, 0, 0],
];
// The first ship rolls over once, from and to these seconds.
export const ROLLS = [
  [5.2, 5.9],
  [12.05, 12.85],
];

// When the second ship shoots in the picture, straight ahead.
export const PICTURE_SHOTS = [
  0.12, 0.24, 0.36, 1.08, 1.2, 1.32, 1.9, 2.02, 2.14,
];
// Its shots in the cave: [s, how far beside the first ship it goes, to the right
// and up], but not while the end of the loop fades into its beginning.
export const SHOTS = [
  [4.62, -5, 3],
  [4.72, 6, 3],
  [4.82, -4, -3],
  [7.7, -6, -2],
  [7.8, -5, -3],
  [7.9, -6, -5],
  [8.6, 7, 0],
  [8.7, 6, 3],
  [8.8, 7, 5],
  [10.5, 5, -4],
  [10.6, 6, -1],
  [10.7, 6, 3],
];
// And this is its missile: from when to when it flies, and what it hits, a
// crystal that hangs beside the way.
export const SPIRE = { right: -40, away: 32, up: 10 };
export const MISSILE = { from: 12, to: 12.75 };

// [t, x, y, z of the camera, x, y, z of what it looks at, degrees of view],
// before it goes after the ship.
function look(t, from, to, view) {
  return [t, ...seen(from), ...seen(to), view];
}
export const CAMERA = [
  look(0, [0, 0, 0], [0, 0, 100], 27),
  look(BREAKOUT_S, [0, 0, 0], [0, 0, 100], 27),
  look(4.6, [0, 0.5, -1], [0, -1, 100], 50),
  look(5.8, [0, 1, -1], [0, -2, 100], 58),
  look(6.8, [2, 0, 20], [4, -10, 100], 66),
  look(7.6, [4, -10, 60], [4, -20, 120], 68),
];
// The seconds in which it joins the hunt.
export const CAMERA_JOINS = [5.3, 6.8];
// The eye opens in the dark part of the cave, by so much, and closes again.
export const DARK = { by: 0.45, from: [11.4, 12.4], to: [13.6, 14.6] };
