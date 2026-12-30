import { getRivalLimits } from './game-config.js';
import { MAX_SHIPS, pickLiveries, TEAM_LIVERIES } from './game/liveries.js';
import {
  completeTeams,
  getTeamChoice,
  hasOpponents,
  hasTeams,
  TEAMS,
} from './game/teams.js';
import { drawLoadout, getTemper } from './game/tempers.js';
import { createLevelCover } from './level-cover.js';
import { getLevelById, LEVELS } from './levels/index.js';
import { clamp } from './math.js';
import { MAX_NAME_LENGTH } from './net/protocol.js';
import {
  getPlayerName,
  getSpareName,
  getTypedName,
  setTypedName,
} from './player-names.js';
import { ROCKET_VOXELS } from './rocket-voxels.js';
import { addElement } from './ui.js';
import { WEAPON_ICONS } from './weapons/icons.js';
import { setLoadout } from './weapons/loadout.js';

const MODES = [
  { id: 'dogfight', label: 'ALL AGAINST ALL' },
  { id: 'teams', label: 'TEAMS' },
  { id: 'bases', label: 'BASES' },
  { id: 'free', label: 'FREE FLIGHT' },
];

// The two ways to make teams online, where nobody knows who will come.
const TOGETHER = 'coop';
const MIXED = 'teams';

// The ship from above.
const SHIP_ICON =
  '<svg viewBox="-3.4 -1.4 7.8 8.8" fill="currentColor" stroke="currentColor" stroke-width="0.8">' +
  ROCKET_VOXELS.map(function ({ x, z }) {
    return `<rect x="${x}" y="${-z}" width="1" height="1"/>`;
  }).join('') +
  '</svg>';

function addShip(parent, { ink }) {
  const icon = addElement(parent, 'ship-icon');
  icon.style.color = ink;
  icon.innerHTML = SHIP_ICON;
  return icon;
}

function wrap(value, step, least, most) {
  const count = most - least + 1;
  return least + ((value - least + step + count) % count);
}

// The menu page of a game: its level, the mode, how many ships the computer flies,
// the names of two players and the teams. It calls onLoadout() when it has changed
// what the players carry.
export function createMatchPage(onLoadout) {
  const roster = document.getElementById('menu-roster');
  const levelRow = document.getElementById('menu-level');
  const recommendedRow = document.getElementById('menu-recommended');
  const modeRow = document.getElementById('menu-mode');
  const teamsRow = document.getElementById('menu-teams');
  const homesRow = document.getElementById('menu-homes');
  const rivalsRow = document.getElementById('menu-rivals');
  const rows = [];
  const showCover = createLevelCover();
  // See game-config.js.
  const setup = { players: 1, rivals: 0, teams: [] };
  // The { levelId, mode, rivals } of others whom the player is about to join.
  // They count instead of the player's own, which come back when nobody is left.
  let joinedGame = null;
  let isOnline = false;
  // The teams that somebody has picked. The others follow from these.
  let playerTeams = [];
  let rivalTeams = [];

  const head = roster.querySelector('.roster-head');
  const teamHeads = TEAMS.map(function (team) {
    const { name, ink } = TEAM_LIVERIES[team];
    const title = addElement(head, 'roster-team', name);
    title.style.color = ink;
    title.dataset.team = team;
    return title;
  });
  while (rows.length < MAX_SHIPS) rows.push(createRow(rows.length));

  function createRow(index) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'menu-list-item roster-row';
    row.dataset.sound = 'menuChange';
    const ship = addElement(row, 'roster-ship');
    const pilot = addElement(row, 'roster-pilot');
    const name = addElement(pilot, 'roster-name');
    const temper = addElement(pilot, 'roster-temper');
    const weapons = addElement(row, 'roster-weapons');
    const seats = TEAMS.map(function (team) {
      const seat = addElement(row, 'roster-seat');
      seat.dataset.team = team;
      return seat;
    });
    row.addEventListener('click', function (event) {
      const seat = event.target.closest('.roster-seat');
      if (seat) pickTeam(index, seat.dataset.team);
      else changeTeam(index, 1);
    });
    roster.appendChild(row);
    return { row, ship, name, temper, weapons, seats };
  }

  function setValue(row, text) {
    row.querySelector('.setting-value').textContent = text;
  }

  // The levels to choose from.
  function getLevels() {
    return LEVELS.filter(function (level) {
      return setup.mode !== 'bases' || level.bases;
    });
  }

  // The level that the player has chosen, unless the mode can't be played there.
  function findLevel() {
    const levels = getLevels();
    const chosen = getLevelById(setup.levelId);
    return levels.includes(chosen) ? chosen : levels[0];
  }

  // What the player has chosen, or the game of those who are there already.
  function getSetup() {
    return Object.assign({}, setup, { levelId: findLevel().id }, joinedGame);
  }

  // What suits the level, as far as it can be played by those who are there.
  function getRecommended() {
    const { recommended } = findLevel();
    const isPossible = getModes().some(function ({ id }) {
      return id === recommended.mode;
    });
    const mode = isPossible ? recommended.mode : MIXED;
    const { least, most } = getRivalLimits(mode, setup.players, isOnline);
    const rivals = clamp(recommended.ships - MAX_SHIPS + most, least, most);
    return { mode, rivals };
  }

  function show() {
    const { levelId, mode, players, rivals, teams, luck } = getSetup();
    const level = getLevelById(levelId);
    const liveries = pickLiveries(setup);
    showCover(level);
    setValue(levelRow, level.name);
    const { label } = getModes()[findMode(getRecommended().mode)];
    setValue(recommendedRow, `${label}, ${level.recommended.ships} SHIPS`);
    setValue(modeRow, getModes()[findMode(mode)].label);
    setValue(teamsRow, mode === TOGETHER ? 'ALL VS COMPUTER' : 'MIXED');
    teamsRow.hidden = !isOnline || ![TOGETHER, MIXED].includes(mode);
    setValue(homesRow, setup.hasHomes ? 'ONE EACH' : 'ALL FREE');
    homesRow.hidden = mode !== 'bases';
    levelRow.disabled = joinedGame !== null || getLevels().length === 1;
    recommendedRow.disabled = joinedGame !== null;
    modeRow.disabled = joinedGame !== null;
    teamsRow.disabled = joinedGame !== null;
    rivalsRow.disabled = joinedGame !== null;
    setValue(rivalsRow, rivals === 0 ? 'NONE' : rivals);
    const isTeamGame = hasTeams(setup);
    const teamChoice = getTeamChoice(setup);
    roster.classList.toggle('has-teams', isTeamGame);
    for (const title of teamHeads) {
      title.hidden = !teamChoice.includes(title.dataset.team);
    }
    rows.forEach(function ({ row, ship, name, temper, weapons, seats }, i) {
      const livery = liveries[i];
      row.hidden = !livery;
      if (!livery) return;
      const isPlayer = i < players;
      const rival = i - players;
      row.disabled = !isTeamGame;
      row.style.setProperty('--ship-color', livery.ink);
      ship.replaceChildren();
      addShip(ship, livery);
      // As in the match.
      if (isPlayer) name.textContent = players === 1 ? 'You' : getPlayerName(i);
      else
        name.textContent = isTeamGame ? 'Computer ' + (rival + 1) : livery.name;
      temper.textContent = isPlayer ? '' : getTemper(rival).name;
      weapons.replaceChildren();
      // Those of the players have rows of their own.
      for (const id of isPlayer ? [] : drawLoadout(rival, luck)) {
        addElement(weapons, 'loadout-icon').innerHTML = WEAPON_ICONS[id].svg;
      }
      for (const seat of seats) {
        seat.replaceChildren();
        seat.hidden = !teamChoice.includes(seat.dataset.team);
        if (seat.dataset.team === teams[i]) addShip(seat, livery);
      }
    });
  }

  function getLimits() {
    return getRivalLimits(setup.mode, setup.players, isOnline);
  }

  function getModes() {
    return MODES.filter(function ({ id }) {
      return !isOnline || id !== 'bases';
    });
  }

  function findMode(mode) {
    return getModes().findIndex(function ({ id }) {
      return id === (mode === TOGETHER ? MIXED : mode);
    });
  }

  function update() {
    if (setup.mode === (isOnline ? 'bases' : TOGETHER)) setup.mode = MIXED;
    const choice = getTeamChoice(setup);
    const { least, most } = getLimits();
    setup.rivals = Math.min(Math.max(setup.rivals, least), most);
    const known = [];
    for (let i = 0; i < setup.players; i++) known.push(playerTeams[i]);
    for (let i = 0; i < setup.rivals; i++) known.push(rivalTeams[i]);
    const teams = known.map(function (team) {
      return choice.includes(team) ? team : null;
    });
    setup.teams = completeTeams(teams, setup.players);
    show();
  }

  function keepTeams(teams) {
    playerTeams = teams.slice(0, setup.players);
    rivalTeams = teams.slice(setup.players);
  }

  // Returns false when that would leave nobody to fight.
  function pickTeam(index, team) {
    const teams = setup.teams.slice();
    teams[index] = team;
    if (!hasOpponents(teams)) return false;
    keepTeams(teams);
    update();
    return true;
  }

  function changeTeam(index, step) {
    const choice = getTeamChoice(setup);
    let next = choice.indexOf(setup.teams[index]);
    do {
      next = wrap(next, step, 0, choice.length - 1);
    } while (!pickTeam(index, choice[next]));
  }

  function changeMode(step) {
    const modes = getModes();
    const index = wrap(findMode(setup.mode), step, 0, modes.length - 1);
    setup.mode = modes[index].id;
    update();
  }

  function recommend() {
    Object.assign(setup, getRecommended(), { hasHomes: true });
    keepTeams([]);
    for (let i = 0; i < setup.players; i++) {
      setLoadout(i, findLevel().recommended.weapons);
    }
    onLoadout();
    update();
  }
  recommendedRow.addEventListener('click', recommend);

  function toggleTeams() {
    setup.mode = setup.mode === TOGETHER ? MIXED : TOGETHER;
    update();
  }

  function toggleHomes() {
    setup.hasHomes = !setup.hasHomes;
    show();
  }

  function changeLevel(step) {
    const levels = getLevels();
    const index = levels.indexOf(findLevel());
    setup.levelId = levels[wrap(index, step, 0, levels.length - 1)].id;
    show();
  }

  function changeRivals(step) {
    const { least, most } = getLimits();
    setup.rivals = wrap(setup.rivals, step, least, most);
    update();
  }

  function connectName(row, player) {
    const input = row.querySelector('input');
    input.maxLength = MAX_NAME_LENGTH;
    input.placeholder = getSpareName(player);
    input.value = getTypedName(player);
    row.addEventListener('click', function (event) {
      // Otherwise a label sends a second click to its input.
      event.preventDefault();
      input.focus();
    });
    input.addEventListener('input', function () {
      setTypedName(player, input.value);
      show();
    });
    input.addEventListener('blur', function () {
      input.value = getTypedName(player);
    });
  }
  document.querySelectorAll('.name-row').forEach(connectName);

  const settings = new Map([
    [levelRow, changeLevel],
    [modeRow, changeMode],
    [teamsRow, toggleTeams],
    [homesRow, toggleHomes],
    [rivalsRow, changeRivals],
  ]);
  for (const [row, change] of settings) {
    row.addEventListener('click', function (event) {
      change(event.target.closest('.setting-previous') ? -1 : 1);
    });
  }

  return {
    set: function (config) {
      const { levelId, mode, hasHomes, players, rivals, teams, luck } = config;
      Object.assign(setup, { levelId, mode, hasHomes, players, rivals, luck });
      joinedGame = null;
      isOnline = config.room !== null;
      keepTeams(teams);
      update();
    },
    setCrew: function (playerCount, isOnlineGame) {
      setup.players = playerCount;
      isOnline = isOnlineGame;
      update();
    },
    // Takes over the game of others, or with null goes back to the player's own.
    join: function (game) {
      joinedGame = game;
      show();
    },
    getSetup: getSetup,
    // One step to the left or right in a row of this page. Returns whether the
    // row has anything to change.
    adjust: function (item, step) {
      const change = settings.get(item);
      if (change) change(step);
      const index = rows.findIndex(function ({ row }) {
        return row === item;
      });
      if (index >= 0) changeTeam(index, step);
      return change !== undefined || index >= 0;
    },
  };
}
