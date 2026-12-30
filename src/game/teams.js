import { MAX_SHIPS, SEAT_LIVERIES, TEAM_LIVERIES } from './liveries.js';

// One letter for each, as in the URL.
export const TEAMS = Object.keys(TEAM_LIVERIES);
const [HOME, AWAY] = TEAMS;

function countOf(teams, team) {
  return teams.filter(function (other) {
    return other === team;
  }).length;
}

// A match needs somebody to fight.
export function hasOpponents(teams) {
  return countOf(teams, teams[0]) < teams.length;
}

// Finds a team for each ship that has none in `teams`: players fly together,
// the others go where fewer are. Players come first.
export function completeTeams(teams, playerCount) {
  const complete = Array.from(teams);
  for (let i = 0; i < complete.length; i++) {
    if (complete[i]) continue;
    const isFull = countOf(complete, AWAY) > countOf(complete, HOME);
    complete[i] = i < playerCount || isFull ? HOME : AWAY;
  }
  if (!hasOpponents(complete)) {
    complete[complete.length - 1] = complete[0] === AWAY ? HOME : AWAY;
  }
  return complete;
}

export function hasTeams({ mode }) {
  return mode === 'teams' || mode === 'coop' || mode === 'bases';
}

// The teams to choose from. Bases are for two.
export function getTeamChoice({ mode }) {
  return mode === 'bases' ? [HOME, AWAY] : TEAMS;
}

// How many players a room has a seat for: the first ones. The computer's ships
// have the last ones, and leave them to players who come, unless these are all in
// one team against the computer.
export function countPlayerSeats({ mode, rivals }) {
  return mode === 'coop' ? MAX_SHIPS - rivals : MAX_SHIPS;
}

// In a room every seat has its team, the same on every computer. Players and the
// computer's ships are mixed alike when the teams take turns.
export function getSeatTeams(game) {
  const playerSeats = countPlayerSeats(game);
  return Array.from({ length: MAX_SHIPS }, function (_, seat) {
    const isHome = game.mode === 'coop' ? seat < playerSeats : seat % 2 === 0;
    return isHome ? HOME : AWAY;
  });
}

// The colors of the ships in a room, by seat.
export function getSeatLiveries(game) {
  if (!hasTeams(game)) return SEAT_LIVERIES;
  return getSeatTeams(game).map(function (team) {
    return TEAM_LIVERIES[team];
  });
}
