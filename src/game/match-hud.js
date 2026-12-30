import { pop } from '../pop.js';
import { addElement } from '../ui.js';
import { TEAM_LIVERIES } from './liveries.js';
import { PHASE } from './match.js';

const MESSAGE_MS = 2800;

// How long it takes until something happens.
export function describeTime(match) {
  if (match.phase === PHASE.WAITING) return 'Waiting for others';
  const second = Math.ceil(match.timeLeft);
  const rest = String(second % 60).padStart(2, '0');
  const time = Math.floor(second / 60) + ':' + rest;
  const isBreak = match.phase === PHASE.OVER && second > 0;
  return isBreak ? 'Next match ' + time : time;
}

function addBaseSigns(board, bases) {
  const row = addElement(board, 'match-bases');
  return bases.list.map(function (base) {
    return { base: base, sign: addElement(row, 'match-base'), shown: '' };
  });
}

// The color of its owner, or as much of that of who takes it as is done, and
// blinking while it is attacked.
function updateBaseSign(item) {
  const { base, sign } = item;
  const { owner, taker, progress, alarm } = base;
  const share = owner ? 1 : Math.round(progress * 10) / 10;
  const state = [owner, taker, share, alarm > 0].join();
  if (state === item.shown) return;
  item.shown = state;
  const livery = TEAM_LIVERIES[owner || taker];
  sign.style.setProperty('--team-color', livery ? livery.ink : '');
  sign.style.setProperty('--share', share);
  sign.classList.toggle('is-attacked', alarm > 0);
  sign.classList.toggle('is-free', share === 0);
}

// The clock, the scores and what has just happened, at the top of the screen.
// `bases` see bases.js, or null.
export function createMatchHud(match, bases) {
  const hud = document.getElementById('match-hud');
  const board = addElement(hud, 'match-board');
  const clock = addElement(board, 'match-clock');
  const message = addElement(hud, 'match-message');
  const speaker = addElement(message, 'match-speaker');
  const saying = addElement(message, 'match-saying');
  const reason = addElement(message, 'match-reason');
  const countdown = addElement(hud, 'match-countdown');
  const chips = match.sides.map(function (side) {
    const chip = addElement(board, 'match-chip');
    chip.style.setProperty('--ship-color', side.players[0].color);
    return {
      chip: chip,
      name: addElement(chip, 'match-name'),
      score: addElement(chip, 'match-score'),
      points: 0,
    };
  });
  const baseSigns = bases ? addBaseSigns(board, bases) : [];
  let shownTime = '';
  let messageEnd = 0;

  function updateScores() {
    match.sides.forEach(function (side, i) {
      const { chip, name, score, points } = chips[i];
      chip.hidden = side.players.every(function (player) {
        return player.ship.isAbsent;
      });
      name.textContent = side.name;
      score.textContent = side.score;
      if (side.score > points) pop(score);
      chips[i].points = side.score;
      chip.classList.toggle('is-leader', side === match.leadingSide);
    });
  }

  // Shows large what nobody may miss, or nothing, in the usual color if there is
  // no other.
  function strike(text, color = '') {
    countdown.textContent = text;
    countdown.style.color = color;
    countdown.classList.remove('is-struck');
    // The browser has to notice that, or the animation doesn't start again.
    void countdown.offsetWidth;
    countdown.classList.add('is-struck');
  }

  updateScores();

  return {
    updateScores: updateScores,
    strike: strike,
    // `who`, { name, color } or null, stands in front of the text, and small
    // behind it what the `cause` was.
    say: function (who, text, currentTime, cause = '') {
      speaker.textContent = who ? who.name : '';
      speaker.style.color = who ? who.color : '';
      saying.textContent = text;
      reason.textContent = cause;
      message.classList.add('visible');
      messageEnd = currentTime + MESSAGE_MS;
    },
    // Once per frame.
    update: function (currentTime, isVisible) {
      hud.hidden = !isVisible;
      if (currentTime > messageEnd) message.classList.remove('visible');
      baseSigns.forEach(updateBaseSign);
      const time = describeTime(match);
      if (time === shownTime) return;
      shownTime = time;
      clock.textContent = time;
      hud.classList.toggle('is-finale', match.isFinale());
    },
  };
}
