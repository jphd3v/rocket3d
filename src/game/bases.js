import { STEP_SECONDS } from '../time-step.js';
import { isOverPad } from './repair-pads.js';

const TAKE_SECONDS = 4;
// The guards of a home, of a base that was just taken, and how it gets more.
const HOME_GUARDS = 6;
const FIRST_GUARDS = 3;
const MOST_GUARDS = 10;
const GUARD_SECONDS = 20;
// They come down from here. While foam closes the way, they try again.
const DROP_HEIGHT = 64;
const RETRY_SECONDS = 1;
// Each base brings a point this often, and who holds all of them for so long has
// won.
const POINT_SECONDS = 15;
const SWEEP_SECONDS = 45;
// How long a base counts as attacked after it has lost a guard.
const ALARM_SECONDS = 12;

function ignore() {}

// Pads that belong to the team whose troopers guard them. When the last guard is
// gone and no ship of the team is over the pad, a base is free, and the team takes
// it that is alone there for a while, with a ship that hovers over the pad or a
// trooper who stands on it.
//
// places: the `bases` of the level. ships: see game-loop.js, with the `pad` that
// each hovers at. hasHomes: whether the teams begin with the first places, or all
// are free.
export function createBases(places, ships, troopers, hasHomes) {
  const list = places.map(function ({ name, pad }) {
    return {
      name: name,
      pad: pad,
      // The team that begins near it, or null.
      starter: null,
      // Teams, or null, and how far the second one has come, 0 to 1.
      owner: null,
      taker: null,
      progress: 0,
      // The ship of the owner that its guards work for.
      keeper: null,
      // See base-cannons.js.
      cannon: null,
      guards: 0,
      guardTime: 0,
      // Seconds since its last point, and for which it still counts as attacked.
      pointTime: 0,
      alarm: 0,
    };
  });
  const bases = {
    list: list,
    // Called with the base, when it has changed hands, is free, or is attacked.
    onTake: ignore,
    onLose: ignore,
    onAlarm: ignore,
    // It has brought a point.
    onPoint: ignore,
    // The team that holds all of them, or null, and the seconds until it wins.
    sweeper: null,
    sweepLeft: SWEEP_SECONDS,
  };
  // Who is at the pad that is looked at: the first ship, or the ship of the first
  // trooper, and whether there are others against it.
  let guest = null;
  let isContested = false;
  // The base that troopers are joining.
  let gathering = null;

  function meet(ship) {
    if (!guest) guest = ship;
    else if (ship.team !== guest.team) isContested = true;
  }

  function meetTrooper({ owner }) {
    meet(owner);
  }

  function lookAround({ pad }) {
    guest = null;
    isContested = false;
    for (const ship of ships) if (ship.pad === pad) meet(ship);
    troopers.visitOn(pad, meetTrooper);
  }

  function hold(base, keeper) {
    base.owner = keeper.team;
    base.keeper = keeper;
    base.taker = null;
    base.progress = 0;
    base.guardTime = 0;
    base.pointTime = 0;
    base.alarm = 0;
  }

  function enlist(trooper) {
    if (trooper.post || trooper.owner.team !== gathering.owner) return;
    if (gathering.guards === MOST_GUARDS) return;
    troopers.joinGuards(trooper, gathering.pad);
    gathering.guards++;
  }

  // Troopers of the team who stand on the pad become its guards, as long as there
  // is room.
  function gather(base) {
    gathering = base;
    troopers.visitOn(base.pad, enlist);
  }

  function send({ keeper, pad }, count, height) {
    for (let i = 0; i < count; i++) troopers.sendGuard(keeper, pad, height);
  }

  function take(base, keeper) {
    hold(base, keeper);
    base.guards = 0;
    gather(base);
    const missing = FIRST_GUARDS - base.guards;
    if (keeper.pad === base.pad && missing > 0) {
      troopers.leaveGuards(keeper, base.pad, missing);
    } else send(base, missing, DROP_HEIGHT);
    base.guards = troopers.countGuards(base.pad);
    bases.onTake(base);
  }

  function lose(base) {
    bases.onLose(base);
    base.owner = null;
    base.keeper = null;
    base.alarm = 0;
  }

  function reinforce(base) {
    if (base.guards === MOST_GUARDS) {
      base.guardTime = 0;
      return;
    }
    base.guardTime += STEP_SECONDS;
    if (base.guardTime < GUARD_SECONDS) return;
    const { keeper, pad } = base;
    const hasCome = troopers.sendGuard(keeper, pad, DROP_HEIGHT);
    base.guardTime = hasCome ? 0 : GUARD_SECONDS - RETRY_SECONDS;
  }

  // A ship keeps a base at any speed, or a hit that throws it about would lose it.
  function hasShip({ owner, pad }) {
    return ships.some(function ({ team, physics, rocket }) {
      if (team !== owner || !physics.state.active) return false;
      return isOverPad(pad, rocket.position);
    });
  }

  function defend(base) {
    const guards = troopers.countGuards(base.pad);
    base.alarm = Math.max(0, base.alarm - STEP_SECONDS);
    if (guards < base.guards) {
      if (base.alarm === 0) bases.onAlarm(base);
      base.alarm = ALARM_SECONDS;
    }
    base.guards = guards;
    if (guards === 0 && !hasShip(base)) {
      lose(base);
      return;
    }
    gather(base);
    // Nobody jumps into a fight.
    if (base.alarm === 0) reinforce(base);
    base.pointTime += STEP_SECONDS;
    if (base.pointTime < POINT_SECONDS) return;
    base.pointTime = 0;
    bases.onPoint(base);
  }

  // The team that holds all bases, or null.
  function findSweeper() {
    const { owner } = list[0];
    for (const base of list) if (base.owner !== owner) return null;
    return owner;
  }

  function sweep() {
    bases.sweeper = findSweeper();
    bases.sweepLeft = bases.sweeper
      ? Math.max(0, bases.sweepLeft - STEP_SECONDS)
      : SWEEP_SECONDS;
  }

  function wait(base) {
    lookAround(base);
    // Several stop the clock, nobody turns it back.
    if (isContested) return;
    if (!guest) {
      base.progress = Math.max(0, base.progress - STEP_SECONDS / TAKE_SECONDS);
      return;
    }
    if (base.taker !== guest.team) {
      base.taker = guest.team;
      base.progress = 0;
    }
    base.progress += STEP_SECONDS / TAKE_SECONDS;
    if (base.progress >= 1) take(base, guest);
  }

  // Which base a pad belongs to, if any.
  bases.find = function (pad) {
    return list.find(function (base) {
      return base.pad === pad;
    });
  };

  bases.reset = function () {
    const teams = Array.from(
      new Set(
        ships.map(function ({ team }) {
          return team;
        })
      )
    );
    list.forEach(function (base, i) {
      const keeper = ships.find(function ({ team }) {
        return team === teams[i];
      });
      base.starter = teams[i] || null;
      base.owner = null;
      base.taker = null;
      base.progress = 0;
      base.guards = 0;
      base.alarm = 0;
      if (!keeper || !hasHomes) return;
      hold(base, keeper);
      send(base, HOME_GUARDS, 0);
      base.guards = troopers.countGuards(base.pad);
    });
  };

  // Once per physics step.
  bases.step = function () {
    for (const base of list) {
      if (base.owner) defend(base);
      else wait(base);
    }
    sweep();
  };

  return bases;
}
