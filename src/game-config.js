import { MAX_SHIPS } from './game/liveries.js';
import { completeTeams, getSeatTeams, getTeamChoice } from './game/teams.js';
import { getLevelById, hasLevelId, LEVELS } from './levels/index.js';
import { MODES, ROOM_NAME } from './net/protocol.js';
import { storage } from './storage.js';

// The public demo has no server for them.
export const HAS_ROOMS = import.meta.env.MODE !== 'demo';

const DEFAULT_GAME_CONFIG = {
  // 'dogfight' for a match of everybody for themselves, 'teams' for one between
  // teams, 'bases' for two teams that hold places in the level, not in a room,
  // 'coop' for all players of a room in one team against the computer's ships, or
  // 'free' for flying around without a match.
  mode: 'dogfight',
  // With bases, whether each team begins with one or all of them are free.
  hasHomes: true,
  // Two share the screen.
  players: 1,
  // How many ships the computer flies. In a room it leaves the seats of these to
  // players who come.
  rivals: 3,
  // The name of the room to fly in with others, or null.
  room: null,
  levelId: LEVELS[0].id,
};
const MOST_LUCK = 9999;
const LAST_GAME_KEY = 'rocket3d.lastGame.v1';
// Where everybody meets who has no link to another one.
export const FAMILY_ROOM = 'family';

// Decides which weapons the computer-flown ships carry, see game/tempers.js.
export function drawLuck() {
  return Math.floor(Math.random() * MOST_LUCK);
}

// The fewest and the most ships that the computer can fly. A room has at least two
// seats for players, who may also wait there for each other.
export function getRivalLimits(mode, playerCount, isOnline) {
  const seats = isOnline ? 2 : playerCount;
  const leastOfMode = { free: 0, coop: 1 };
  return {
    least: leastOfMode[mode] ?? Math.max(0, 2 - seats),
    most: MAX_SHIPS - seats,
  };
}

function readRivalCount(params, { mode, players, room }) {
  const { least, most } = getRivalLimits(mode, players, room !== null);
  const count = Number.parseInt(params.get('rivals'), 10);
  if (Number.isNaN(count)) return Math.min(DEFAULT_GAME_CONFIG.rivals, most);
  return Math.min(Math.max(count, least), most);
}

// One letter for each ship, players first.
function readTeams(params, { mode, players, rivals }) {
  const choice = getTeamChoice({ mode });
  const letters = params.get('teams') || '';
  const teams = Array.from({ length: players + rivals }, function (_, i) {
    return choice.includes(letters[i]) ? letters[i] : null;
  });
  return completeTeams(teams, players);
}

function readMode(params, { mode, room, levelId }) {
  const wanted = params.get('mode');
  if (wanted === 'bases') {
    return !room && getLevelById(levelId).bases ? 'bases' : 'teams';
  }
  // At one computer the players pick their teams.
  if (wanted === 'coop' && !room) return 'teams';
  return MODES.includes(wanted) ? wanted : mode;
}

// Reads from the URL who flies and where. When it names neither level nor room,
// `isChosen` is false, and the rest is what the player chose the last time.
export function readGameConfig() {
  let params = new URLSearchParams(window.location.search);
  if (!HAS_ROOMS) params.delete('room');
  const isChosen = params.has('level') || params.has('room');
  if (!isChosen) {
    params = new URLSearchParams(storage.read(LAST_GAME_KEY) || '');
  }
  const config = { ...DEFAULT_GAME_CONFIG, isChosen, warnings: [] };

  if (params.get('players') === '2') config.players = 2;
  if (params.has('room')) {
    const room = params.get('room').trim().toLowerCase();
    if (ROOM_NAME.test(room)) Object.assign(config, { room, players: 1 });
    else {
      config.warnings.push('The name of a room has only letters and digits.');
    }
  }
  if (params.has('level')) {
    const levelId = params.get('level').trim();
    if (hasLevelId(levelId)) {
      config.levelId = levelId;
    } else if (isChosen) {
      config.warnings.push(
        `There is no level "${levelId}". Using ${config.levelId}.`
      );
    }
  }
  config.mode = readMode(params, config);
  config.hasHomes = params.get('homes') !== 'no';
  config.rivals = readRivalCount(params, config);
  config.teams = config.room ? getSeatTeams(config) : readTeams(params, config);
  config.luck = params.get('luck') || drawLuck();
  return config;
}

// The address for others who want to join a room. All but the room is for the one
// who comes first.
export function getInviteLink(config) {
  const { room, mode, rivals, levelId } = config;
  const params = new URLSearchParams({ room, mode, rivals, level: levelId });
  return new URL('.?' + params, window.location.href).href;
}

export function leaveGame() {
  window.location.href = '?';
}

function setCrew(params, { mode, hasHomes, rivals, teams }) {
  params.set('mode', mode);
  params.set('homes', hasHomes ? 'yes' : 'no');
  params.set('rivals', rivals);
  params.set('teams', teams.join(''));
}

// Has the start menu begin with this game the next time.
export function rememberGame(config) {
  const params = new URLSearchParams({ level: config.levelId });
  setCrew(params, config);
  storage.write(LAST_GAME_KEY, params);
}

// Reloads the page with another level, or others who fly.
export function startGame(config) {
  const params = new URLSearchParams(window.location.search);
  if (config.room) params.set('room', config.room);
  else params.delete('room');
  params.set('players', config.players);
  setCrew(params, config);
  params.set('luck', config.luck);
  params.set('level', config.levelId);
  window.location.href = '?' + params;
}
