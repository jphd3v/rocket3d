import { packMatch, unpackMatch } from '../net/match-state.js';
import { showToast } from '../ui.js';
import { TEAM_LIVERIES } from './liveries.js';
import { createMatchHud } from './match-hud.js';
import { createMatch, PHASE } from './match.js';

// What a player who has the screen alone is called.
const YOU = 'You';
// How long the last moment of a match stands before the results come up.
const AFTERMATH_MS = 2600;
const COUNTDOWN_SECONDS = 10;
const REMINDER_SECONDS = 30;
// How long the results stand in a room before the next match begins.
const BREAK_SECONDS = 25;
// How often the host of a room tells how the match stands.
const STEPS_PER_MESSAGE = 60;

// A team or, with the `name` of one, its base, as the match shows it.
function present(team, name = TEAM_LIVERIES[team].name) {
  return { name: name, color: TEAM_LIVERIES[team].ink };
}

// Named after its pilot or its color. Where several have the same color, those
// without a pilot's name get numbers.
function nameShip(ship, ships, players) {
  if (players.length === 1 && ship === players[0]) return YOU;
  if (ship.pilotName) return ship.pilotName;
  const { livery } = ship;
  const alike = ships.filter(function (other) {
    return other.livery === livery;
  });
  if (alike.length === 1) return livery.name;
  const flown = alike.filter(function (other) {
    return !players.includes(other);
  });
  return livery.name + ' ' + (flown.indexOf(ship) + 1);
}

// Runs a match between the ships and shows and sounds what happens in it:
// scores, messages and the last seconds. In a room the host's computer decides
// about it, and the others follow. There a match begins by itself as soon as two
// are there, and another one after a break.
//
// options: ships, players (those of them that people fly at this computer),
// room (see net/room.js, or null), bases (see bases.js, or null), audioSystem,
// onStart() (only in a room), onEnd()
export function createDogfight(options) {
  const { ships, players, room, bases, audioSystem } = options;
  const match = createMatch(
    ships.map(function (ship) {
      return {
        ship: ship,
        name: nameShip(ship, ships, players),
        color: ship.livery.ink,
      };
    }),
    bases !== null
  );
  const hud = createMatchHud(match, bases);
  let hasAnnouncedFinale = false;
  let endTime = 0;
  let areResultsOpen = false;
  let shownSecond = 0;
  let shownSweep = 0;
  let stepCount = 0;
  // Whether the host has told how the match stands.
  let hasHeard = false;
  let now = 0;

  function decides() {
    return !room || room.decides();
  }

  function share(result) {
    if (!room) return;
    const message = packMatch(match, result);
    if (result) room.send(message);
    else room.sendNews(message);
  }

  function showStart() {
    hasAnnouncedFinale = false;
    areResultsOpen = false;
    hud.strike('');
    hud.updateScores();
  }

  function showEnd(currentTime) {
    endTime = currentTime;
    areResultsOpen = true;
    if (match.conqueror) {
      const team = present(match.conqueror.team);
      hud.strike('All bases!', team.color);
      hud.say(team, 'holds all bases', currentTime);
    } else hud.strike('Time!');
    options.onEnd();
    audioSystem.kill();
  }

  function showResult(result, oldLeader, currentTime) {
    const { victim, winner, points, post, cause } = result;
    const killer = post
      ? present(victim.ship.physics.state.attacker.team, bases.find(post).name)
      : winner;
    if (killer) {
      const name = victim.name === YOU ? 'you' : victim.name;
      hud.say(killer, 'got ' + name + ' +' + points, currentTime, cause);
    } else {
      const loss = points > 0 ? ' −' + points : '';
      hud.say(victim, 'crashed' + loss, currentTime, cause);
    }
    hud.updateScores();
    const { leader } = match;
    if (leader && leader !== oldLeader && leader.name === YOU) {
      showToast('You lead', 'and are worth double');
    }
  }

  function isOurs({ owner }) {
    return players.some(function ({ team }) {
      return team === owner;
    });
  }

  if (bases) {
    bases.onTake = function (base) {
      hud.say(present(base.owner), 'holds ' + base.name, now);
      if (isOurs(base)) audioSystem.repair();
    };
    bases.onLose = function (base) {
      hud.say(null, base.name + ' is free', now);
    };
    bases.onAlarm = function (base) {
      if (!isOurs(base)) return;
      hud.say(present(base.owner, base.name), 'is under attack', now);
      audioSystem.lockAcquired();
    };
    bases.onPoint = function ({ owner }) {
      match.payForBase(owner);
      hud.updateScores();
    };
  }

  function stepBases() {
    bases.step();
    const { sweeper, sweepLeft } = bases;
    if (!sweeper) return;
    if (sweepLeft === 0) match.conquer(sweeper);
    const second = Math.ceil(sweepLeft);
    if (second === shownSweep || second === 0) return;
    shownSweep = second;
    hud.say(present(sweeper), 'has all bases and wins in ' + second, now);
    audioSystem.tick(second);
  }

  function isDecided() {
    return match.timeLeft === 0 || match.conqueror !== null;
  }

  function countDown(currentTime) {
    if (match.isFinale() && !hasAnnouncedFinale) {
      hasAnnouncedFinale = true;
      hud.say(null, 'Last minute: double points', currentTime);
      audioSystem.lockAcquired();
    }
    const second = Math.ceil(match.timeLeft);
    if (second === shownSecond || second === 0) return;
    shownSecond = second;
    if (second === REMINDER_SECONDS) {
      hud.say(null, '30 seconds left', currentTime);
    }
    if (second > COUNTDOWN_SECONDS) return;
    hud.strike(second);
    audioSystem.tick(second);
  }

  function start() {
    match.start();
    showStart();
  }

  // For the host of a room.
  function direct(currentTime) {
    const { phase } = match;
    const isAlone =
      ships.filter(function (ship) {
        return !ship.isAbsent;
      }).length < 2;
    if (isAlone && phase !== PHASE.WAITING) {
      match.wait();
      hud.updateScores();
    } else if (
      !isAlone &&
      (phase === PHASE.WAITING || (phase === PHASE.OVER && !match.timeLeft))
    ) {
      start(currentTime);
      options.onStart();
    } else if (stepCount++ % STEPS_PER_MESSAGE !== 0) return;
    share(null);
  }

  return {
    match: match,
    start: start,
    // Once per physics step.
    step: function (currentTime) {
      now = currentTime;
      match.step();
      if (bases && match.phase === PHASE.FIGHT) stepBases();
      if (match.phase === PHASE.FIGHT) countDown(currentTime);
      if (!decides()) return;
      if (match.phase === PHASE.FIGHT && isDecided()) {
        match.finish(room ? BREAK_SECONDS : 0);
        showEnd(currentTime);
        share(null);
      }
      if (room) direct(currentTime);
    },
    // Once per frame.
    draw: hud.update,
    // A ship was destroyed.
    bringDown: function (ship, currentTime) {
      if (match.phase !== PHASE.FIGHT || !decides()) return;
      const oldLeader = match.leader;
      const result = match.bringDown(ship);
      showResult(result, oldLeader, currentTime);
      share(result);
    },
    // What the host says about the match, see net/match-state.js.
    follow: function (message, currentTime) {
      const told = unpackMatch(message);
      if (!told) return;
      const { phase, round, leader } = match;
      match.adopt(told);
      const isNew = phase !== match.phase || round !== match.round;
      if (isNew && match.phase === PHASE.FIGHT) {
        showStart();
        if (hasHeard) options.onStart();
      } else if (isNew && match.phase === PHASE.OVER && hasHeard) {
        showEnd(currentTime);
      }
      hasHeard = true;
      const victim = match.players[told.victim];
      if (!victim) {
        hud.updateScores();
        return;
      }
      const winner = match.players[told.winner] || null;
      const { points, cause } = told;
      showResult({ victim, winner, points, cause }, leader, currentTime);
    },
    // Somebody has come into the room or left it.
    welcome: function (ship) {
      match.setName(ship, nameShip(ship, ships, players));
      hud.updateScores();
    },
    dismiss: function (ship) {
      match.vacate(ship);
      hud.updateScores();
    },
    // Whether to show the results of a match, once for each.
    takeResults: function (currentTime) {
      if (!areResultsOpen || currentTime < endTime + AFTERMATH_MS) return false;
      areResultsOpen = false;
      return true;
    },
  };
}
