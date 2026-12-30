import { addElement } from './ui.js';

function addRow(page, className, color, texts) {
  const row = addElement(page, className);
  row.style.setProperty('--ship-color', color);
  for (const [name, text] of texts) addElement(row, name, text);
}

function isHere({ ship }) {
  return !ship.isAbsent;
}

function sortByScore(list) {
  return list.slice().sort(function (a, b) {
    return b.score - a.score;
  });
}

// Fills the results page of the menu and returns its headline.
//
// match: see game/match.js
export function drawMatchResults(match) {
  const page = document.getElementById('match-results');
  page.replaceChildren();
  const sides = sortByScore(match.sides);
  // Who has conquered all bases wins with fewer points as well.
  const { conqueror } = match;
  if (conqueror) {
    sides.splice(sides.indexOf(conqueror), 1);
    sides.unshift(conqueror);
  }
  for (const side of sides) {
    const players = sortByScore(side.players).filter(isHere);
    if (players.length === 0) continue;
    if (match.hasTeams) {
      addRow(page, 'result-row', players[0].color, [
        ['result-name', side.name],
        ['result-downs', match.hasBases ? side.basePoints + ' by bases' : ''],
        ['result-score', side.score],
      ]);
    }
    for (const player of players) {
      addRow(
        page,
        match.hasTeams ? 'result-row is-member' : 'result-row',
        player.color,
        [
          ['result-name', player.name],
          ['result-downs', player.downs + ' down'],
          ['result-score', player.score],
        ]
      );
    }
  }
  for (const { title, player, count } of match.getTitles()) {
    addRow(page, 'result-title', player.color, [
      ['result-label', title],
      ['result-name', player.name],
      ['result-count', count.toLocaleString('en')],
    ]);
  }
  const winner = match.leadingSide;
  if (!winner) return 'A DRAW';
  const isYou = winner.players.some(function (player) {
    return player.name === 'You';
  });
  if (!isYou) return winner.name + ' WINS';
  return match.hasTeams ? 'YOUR TEAM WINS' : 'YOU WIN';
}
