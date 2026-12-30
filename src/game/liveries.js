// The colors of the ships: `hull` for the model, `ink` for the name and the
// score, `mark` for the signs around it on the screen of another pilot.
const RED = {
  name: 'Red',
  hull: 0xff0000,
  ink: '#ff4a3c',
  mark: { base: '#ff7766', fill: '#ee4433' },
};
const GREEN = {
  name: 'Green',
  hull: 0x18c83c,
  ink: '#4be06a',
  mark: { base: '#66ee88', fill: '#33bb55' },
};
const YELLOW = {
  name: 'Yellow',
  hull: 0xffd400,
  ink: '#ffd400',
  mark: { base: '#ffdd44', fill: '#ffbb00' },
};
const BLUE = {
  name: 'Blue',
  hull: 0x1458ff,
  ink: '#5a96ff',
  mark: { base: '#6699ff', fill: '#5588ee' },
};
const PINK = {
  name: 'Pink',
  hull: 0xff4fd0,
  ink: '#ff7ade',
  mark: { base: '#ff8ae2', fill: '#e84fc0' },
};
const CYAN = {
  name: 'Cyan',
  hull: 0x10e0e0,
  ink: '#3fe8e8',
  mark: { base: '#66f0f0', fill: '#22c4c4' },
};
const ORANGE = {
  name: 'Orange',
  hull: 0xff7a00,
  ink: '#ff9430',
  mark: { base: '#ffa04a', fill: '#ee7711' },
};
const WHITE = {
  name: 'White',
  hull: 0xf2f2f2,
  ink: '#ffffff',
  mark: { base: '#ffffff', fill: '#c8d0dc' },
};

const PLAYER_LIVERIES = [RED, GREEN];
// In the order in which computer-flown ships take what the players leave.
const LIVERIES = [YELLOW, BLUE, GREEN, PINK, CYAN, ORANGE, WHITE];

// Of the seats in a room.
export const SEAT_LIVERIES = [...new Set(PLAYER_LIVERIES.concat(LIVERIES))];

// All ships of a team look the same, see teams.js.
export const TEAM_LIVERIES = { R: RED, B: BLUE, Y: YELLOW, G: GREEN };

export const MAX_SHIPS = 8;

// The colors of all ships, players first: those of their teams, or one for each
// ship.
export function pickLiveries({ mode, players, rivals, teams }) {
  if (mode === 'teams' || mode === 'bases') {
    return teams.map(function (team) {
      return TEAM_LIVERIES[team];
    });
  }
  const taken = PLAYER_LIVERIES.slice(0, players);
  const free = LIVERIES.filter(function (livery) {
    return !taken.includes(livery);
  });
  return taken.concat(free.slice(0, rivals));
}
