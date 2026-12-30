import { STEP_SECONDS } from '../time-step.js';

const MATCH_SECONDS = 300;
// Points count double at the end.
const FINALE_SECONDS = 60;
// Who hit a ship this shortly before it crashed has brought it down.
const CREDIT_SECONDS = 6;

export const PHASE = {
  // Nobody is there to fight.
  WAITING: 0,
  FIGHT: 1,
  OVER: 2,
};

// The rules of a dogfight: a point for each ship that is brought down, two for
// the one in the lead, and one less for a crash that was nobody's work. A team
// has the points of its ships together.
//
// With bases a team also gets points for those it holds, wins at once when it has
// held them all for a while, and no ship counts double for being in the lead.
//
// contestants: [{ ship, name, color }]; ships with the same `team` fight
// together
// Knows nothing of screen, sound or keys. Somebody else says when a phase ends.
export function createMatch(contestants, hasBases) {
  const players = contestants.map(function (contestant) {
    return Object.assign({}, contestant, {
      score: 0,
      downs: 0,
      rock: 0,
      troopers: 0,
      // How often it was hit, and has hit a wall.
      hits: 0,
      walls: 0,
      hitTime: 0,
      // What the ship had counted of both before the match.
      oldHits: 0,
      oldWalls: 0,
    });
  });
  const match = {
    players: players,
    // Who wins together: [{ name, team, players, score, basePoints }], where the
    // last is the share of its bases. In a match without teams each ship is a side
    // of its own.
    sides: [],
    hasTeams: false,
    hasBases: hasBases,
    // The side with the most points, unless two have as many, or the one that has
    // conquered everything.
    leadingSide: null,
    conqueror: null,
    phase: PHASE.WAITING,
    // Tells the matches in a room apart.
    round: 0,
    // Seconds until the phase ends.
    timeLeft: MATCH_SECONDS,
    // The player with the most points, unless two have as many.
    leader: null,
  };

  function playerOf(ship) {
    return players.find(function (player) {
      return player.ship === ship;
    });
  }

  for (const player of players) {
    const { team } = player.ship;
    let side = sideOf(team);
    if (!side) {
      side = { name: '', team: team, players: [], score: 0, basePoints: 0 };
      match.sides.push(side);
    }
    side.players.push(player);
  }
  match.hasTeams = match.sides.length < players.length;
  nameSides();

  function nameSides() {
    for (const side of match.sides) {
      const [first] = side.players;
      side.name = match.hasTeams ? first.ship.livery.name : first.name;
    }
  }

  function findBest(rivals) {
    let best = 0;
    let leader = null;
    for (const rival of rivals) {
      if (rival.score > best) {
        best = rival.score;
        leader = rival;
      } else if (rival.score === best) leader = null;
    }
    return leader;
  }

  function findLeader() {
    match.leader = hasBases ? null : findBest(players);
    for (const player of players) {
      player.ship.isLeader = player === match.leader;
    }
    for (const side of match.sides) {
      side.score = side.players.reduce(function (sum, player) {
        return sum + player.score;
      }, side.basePoints);
    }
    match.leadingSide = match.conqueror || findBest(match.sides);
  }

  function setCounts(player, hits, walls) {
    const { hitsTaken, crashes } = player.ship.physics.state;
    player.hits = hits;
    player.walls = walls;
    player.oldHits = hitsTaken - hits;
    player.oldWalls = crashes - walls;
  }

  function reset(player) {
    player.score = 0;
    player.downs = 0;
    player.rock = 0;
    player.troopers = 0;
    player.hitTime = Number.POSITIVE_INFINITY;
    setCounts(player, 0, 0);
  }

  function resetAll() {
    players.forEach(reset);
    for (const side of match.sides) side.basePoints = 0;
    match.conqueror = null;
    findLeader();
  }

  function sideOf(team) {
    return match.sides.find(function (side) {
      return side.team === team;
    });
  }

  function countBlows(player) {
    const { hitsTaken, crashes } = player.ship.physics.state;
    const hits = hitsTaken - player.oldHits;
    if (hits !== player.hits) player.hitTime = match.timeLeft;
    player.hits = hits;
    player.walls = crashes - player.oldWalls;
  }

  match.start = function () {
    match.phase = PHASE.FIGHT;
    match.round = (match.round + 1) % 256;
    match.timeLeft = MATCH_SECONDS;
    resetAll();
  };

  match.finish = function (breakSeconds) {
    match.phase = PHASE.OVER;
    match.timeLeft = breakSeconds;
  };

  match.wait = function () {
    match.phase = PHASE.WAITING;
    match.timeLeft = MATCH_SECONDS;
    resetAll();
  };

  match.setName = function (ship, name) {
    playerOf(ship).name = name;
    nameSides();
  };

  // Somebody else takes the seat of this ship.
  match.vacate = function (ship) {
    reset(playerOf(ship));
    findLeader();
  };

  // Takes over how the match stands at another computer, see
  // net/match-state.js.
  match.adopt = function ({ phase, round, timeLeft, numbers }) {
    Object.assign(match, { phase, round, timeLeft });
    players.forEach(function (player, i) {
      const { score, downs, rock, troopers, hits, walls } = numbers[i];
      Object.assign(player, { score, downs, rock, troopers });
      setCounts(player, hits, walls);
    });
    findLeader();
  };

  match.isFinale = function () {
    return match.timeLeft <= FINALE_SECONDS;
  };

  // Once per physics step.
  match.step = function () {
    if (match.phase === PHASE.WAITING) return;
    match.timeLeft = Math.max(0, match.timeLeft - STEP_SECONDS);
    if (match.phase === PHASE.FIGHT) players.forEach(countBlows);
  };

  // A ship was destroyed. Returns { victim, winner, points, post, cause }. What
  // the defenders of a base bring down counts for their team: `post` is their pad
  // then, and there is no winner. Without either the victim loses the points.
  match.bringDown = function (ship) {
    const victim = playerOf(ship);
    // The blow that brought it down may not be counted yet.
    countBlows(victim);
    const isCredited = victim.hitTime - match.timeLeft < CREDIT_SECONDS;
    const { attacker, weapon, cause } = ship.physics.state;
    const post = isCredited ? ship.physics.state.post : null;
    const winner = isCredited && !post ? playerOf(attacker) : null;
    let points = 1;
    if (winner) {
      if (victim === match.leader) points *= 2;
      if (match.isFinale()) points *= 2;
      winner.score += points;
      winner.downs++;
    } else if (post) {
      points = match.payForBase(attacker.team);
    } else {
      points = Math.min(points, victim.score);
      victim.score -= points;
    }
    victim.hitTime = Number.POSITIVE_INFINITY;
    findLeader();
    const reason = winner || post ? weapon : cause;
    return { victim, winner, points, post, cause: reason };
  };

  // A team has held a base for a while, or its base has brought down a ship.
  // Returns the points for it.
  match.payForBase = function (team) {
    const points = match.isFinale() ? 2 : 1;
    sideOf(team).basePoints += points;
    findLeader();
    return points;
  };

  // A team wins, whatever the points say.
  match.conquer = function (team) {
    match.conqueror = sideOf(team);
    findLeader();
  };

  match.addRock = function (ship, count) {
    const player = playerOf(ship);
    if (player) player.rock += count;
  };

  match.addTrooper = function (ship) {
    playerOf(ship).troopers++;
  };

  // Who did most of something, for the end of a match: [{ title, player,
  // count }].
  match.getTitles = function () {
    const contests = [
      [
        'Most rock blasted',
        function (player) {
          return player.rock;
        },
      ],
      [
        'Most troopers squashed',
        function (player) {
          return player.troopers;
        },
      ],
      [
        'Most walls hit',
        function (player) {
          return player.walls;
        },
      ],
      [
        'Favorite target',
        function (player) {
          return player.hits;
        },
      ],
    ];
    const titles = [];
    for (const [title, measure] of contests) {
      const player = players.reduce(function (best, candidate) {
        return measure(candidate) > measure(best) ? candidate : best;
      });
      const count = measure(player);
      if (count > 0)
        titles.push({ title: title, player: player, count: count });
    }
    return titles;
  };

  return match;
}
