import { Vector3 } from 'three';
import { initFlameSystem } from '../flames.js';
import { createHullPose } from '../hull-pose.js';
import { clamp01 } from '../math.js';
import { clearHit, createHit, packHit, unpackHit } from '../net/hits.js';
import { SEAT_BYTE } from '../net/protocol.js';
import { createShipState, unpackShip, visitShips } from '../net/ship-state.js';
import { unpackShot } from '../net/shots.js';
import { MOVEMENT_SCALE } from '../physics.js';
import { STEP_SECONDS } from '../time-step.js';
import { createWeapons } from '../weapons/index.js';
import { createSpawnFade } from './spawn-fade.js';

// Ships are shown as they were this long ago, so that the next state is mostly
// there before it is needed.
const DELAY_MS = 100;
// How long a ship flies straight on when none has come.
const LONGEST_GUESS_MS = 250;
// How long it is seen after the last one.
const LONGEST_SILENCE_MS = 5000;
const STATES_KEPT = 16;
// Two states farther apart than this are the two sides of a portal, or a crash
// and the place where the ship comes back.
const LONGEST_FLIGHT = 30;
// How the estimate of the way between two clocks follows slower messages, and
// from when on the other clock has rather stood still.
const LATENESS_DRIFT = 0.02;
const LATENESS_RESET_MS = 500;
const UNITS_PER_MS = MOVEMENT_SCALE / (STEP_SECONDS * 1000);
// How often the hull flashes and shakes under fire.
const HIT_FEEDBACK_STEPS = 13;
// The counts in a state begin again from 0 after this.
const COUNT_MASK = 255;

function ignore() {}

// A ship that is flown at another computer, by a player or by the computer
// itself. That computer decides where it is, what its shots hit and what is left
// of it; here it only follows. What the ships at this computer do to it is
// collected and sent there. When this computer is the one to fly it, `board`
// exchanges the parts of the ship for others, see rivals.js.
function createRemoteShip(rocket, seat, options) {
  const { stage, sounds, room } = options;
  const states = Array.from({ length: STATES_KEPT }, createShipState);
  const pose = createHullPose(rocket);
  const updateFlames = initFlameSystem(rocket, stage, MOVEMENT_SCALE);
  const state = {
    velocity: new Vector3(),
    health: 100,
    crashes: 0,
    attacker: null,
    hitsTaken: 0,
    weapon: '',
    cause: '',
    burnSeconds: 0,
    active: false,
    hitStopActive: false,
  };
  const hit = createHit();
  hit.victim = seat;
  // The ship whose shots are in `hit`, or null.
  let hitBy = null;
  let hitPause = 0;

  // A message tells about the shots of one ship.
  function blame(attacker) {
    if (hitBy !== attacker) ship.sendHit();
    hitBy = attacker;
  }

  // Whatever has no attacker, such as fire and falling rock, that other computer
  // knows by itself.
  const physics = {
    state: state,
    movementScale: MOVEMENT_SCALE,
    applyImpulse: function (impulse, attacker = null) {
      if (!attacker) return;
      blame(attacker);
      hit.push.add(impulse);
    },
    hurt: function (amount, strength, cause, attacker = null) {
      if (!attacker || !state.active || fade.active) return false;
      blame(attacker);
      hit.damage += amount;
      hit.strength = Math.max(hit.strength, strength);
      hit.cause = cause;
      if (hitPause === 0) {
        hitPause = HIT_FEEDBACK_STEPS;
        pose.shake(0.14 + strength * 0.22);
        pose.flash(0.12 + strength * 0.28);
      }
      return true;
    },
    ignite: function (seconds, attacker = null) {
      if (!attacker) return;
      blame(attacker);
      hit.burnSeconds = Math.max(hit.burnSeconds, seconds);
    },
    heal: ignore,
    setInvulnerable: ignore,
  };
  const fade = createSpawnFade(rocket, {
    setInvulnerable: function (value) {
      ship.physics.setInvulnerable(value);
    },
  });
  // The seat of the computer that the states come from, or -1.
  let source = -1;
  // How many states have come, the latest in `states[(count - 1) % length]`.
  let count = 0;
  // When the latest has come.
  let heardTime = 0;
  // This computer's time minus the flight clock of the other one, for a message
  // that took the usual way.
  let lateness = 0;

  const ship = {
    rocket: rocket,
    physics: physics,
    livery: rocket.userData.livery,
    opponents: [],
    lock: null,
    seat: seat,
    fade: fade,
    updateFlames: updateFlames,
    // Whether nobody flies it, whether a player does, and what that one is
    // called, which may be ''.
    isAbsent: true,
    hasPlayer: false,
    pilotName: '',
    // Whether this computer flies it.
    isHere: false,
    pilot: null,
    actions: {
      thrust: 0,
      turboPower: 0,
      pitchDown: 0,
      pitchUp: 0,
      rollRight: 0,
      rollLeft: 0,
    },
  };
  ship.weapons = createWeapons({
    ship: ship,
    targets: ship.opponents,
    bystanders: options.bystanders,
    pursuit: options.pursuit,
    stage: stage,
    effects: options.effects,
    sounds: sounds,
    isShow: true,
  });
  const { weapons, actions } = ship;
  const follower = { physics, weapons, actions, pilot: null };
  // What has become of its shots, but is not shown yet.
  const news = [];
  // The last state that is shown, and whether it is from an earlier source.
  let shown = states[0];
  let isOutdated = true;
  rocket.visible = false;

  // `age` 0 is the latest.
  function stateOf(age) {
    return states[(count - 1 - age) % STATES_KEPT];
  }

  function forgetSource() {
    source = -1;
    count = 0;
    news.length = 0;
    isOutdated = true;
  }

  // `sender` is the seat of the other computer.
  ship.receive = function (part, sender, now) {
    if (ship.isHere) return;
    if (sender !== source) {
      if (ship.hasPlayer !== (sender === seat)) ship.leave();
      forgetSource();
      source = sender;
    }
    const next = states[count % STATES_KEPT];
    if (!unpackShip(part, next)) return;
    const late = now - next.time;
    if (count === 0 || Math.abs(late - lateness) > LATENESS_RESET_MS) {
      lateness = late;
    } else if (late < lateness) lateness = late;
    else lateness += (late - lateness) * LATENESS_DRIFT;
    heardTime = now;
    count++;
  };

  ship.receiveShot = function (shot, sender) {
    if (sender === source && count > 0) news.push(shot);
  };

  function showNews(time) {
    while (news.length > 0 && news[0].time <= time) {
      const shot = news.shift();
      const struck = options.ships[shot.struckSeat];
      if (struck) shot.position.add(struck.rocket.position);
      shot.target = options.ships[shot.targetSeat] || null;
      weapons.follow(shot.special, shot.news, shot);
    }
  }

  function moveTo(time) {
    const known = Math.min(count, STATES_KEPT);
    let age = 0;
    while (age < known - 1 && stateOf(age).time > time) age++;
    const from = stateOf(age);
    const { position, quaternion } = rocket;
    position.copy(from.position);
    quaternion.copy(from.turn);
    if (age === 0) {
      const ahead = Math.min(Math.max(time - from.time, 0), LONGEST_GUESS_MS);
      position.addScaledVector(from.velocity, ahead * UNITS_PER_MS);
      return from;
    }
    const to = stateOf(age - 1);
    const progress = clamp01((time - from.time) / (to.time - from.time));
    if (from.position.distanceTo(to.position) < LONGEST_FLIGHT) {
      position.lerp(to.position, progress);
      quaternion.slerp(to.turn, progress);
    }
    return from;
  }

  function disappear() {
    state.active = false;
    rocket.visible = false;
    pose.clear();
  }

  function follow(from, currentTime) {
    state.velocity.copy(from.velocity);
    state.health = from.health;
    state.burnSeconds = from.isBurning ? 1 : 0;
    state.attacker = options.ships[from.attacker] || null;
    state.weapon = from.weapon;
    state.cause = from.cause;
    state.hitsTaken += (from.hits - shown.hits) & COUNT_MASK;
    state.crashes += (from.crashes - shown.crashes) & COUNT_MASK;
    shown = from;
    actions.thrust = from.thrust;
    actions.turboPower = from.turbo;
    actions.pitchDown = from.pitch;
    actions.rollRight = from.roll;
    if (from.isActive === state.active) return;
    if (from.isActive) {
      state.active = true;
      fade.start(currentTime);
      return;
    }
    disappear();
    if (from.health > 0) return;
    weapons.explode();
    options.onDestroyed(ship, currentTime);
  }

  function arrive() {
    ship.isAbsent = false;
    ship.hasPlayer = source === seat;
    ship.pilotName = ship.hasPlayer ? room.names[seat] : '';
    options.onArrive(ship);
  }

  function exchangeParts(parts) {
    const { hitsTaken, crashes } = ship.physics.state;
    Object.assign(ship, parts);
    // The match goes by what is added to these.
    Object.assign(ship.physics.state, { hitsTaken, crashes });
  }

  // From here on this computer flies the ship, with its own `parts`: { physics,
  // weapons, actions, pilot }.
  ship.board = function (parts) {
    forgetSource();
    weapons.clear();
    clearHit(hit);
    hitBy = null;
    disappear();
    exchangeParts(parts);
    ship.isHere = true;
    if (ship.isAbsent) arrive();
  };

  // Another computer goes on with it.
  ship.handOver = function () {
    exchangeParts(follower);
    ship.isHere = false;
    disappear();
  };

  // Once per frame, before the physics steps.
  ship.update = function (now, currentTime) {
    if (count === 0) return;
    if (isOutdated) shown = stateOf(0);
    isOutdated = false;
    if (ship.isAbsent) arrive();
    if (now - heardTime > LONGEST_SILENCE_MS) {
      if (state.active) disappear();
      return;
    }
    const time = now - lateness - DELAY_MS;
    follow(moveTo(time), currentTime);
    showNews(time);
  };

  // Once per physics step.
  ship.step = function () {
    if (hitPause > 0) hitPause--;
    // Shots that are still in the air fly on.
    weapons.mimic(shown.shots);
    if (ship.isHere) return;
    pose.apply();
    updateFlames(actions, state);
    if (!state.active) return;
    const { thrust, turboPower, pitchDown, rollRight } = actions;
    pose.follow(
      thrust,
      turboPower,
      pitchDown,
      rollRight,
      state.velocity.length()
    );
    stage.elements.trace(ship);
  };

  // Before drawing.
  ship.draw = function (progress, currentTime) {
    fade.update(currentTime);
    weapons.draw(progress);
  };

  // Tells the other computer what has hit the ship since the last call.
  ship.sendHit = function () {
    if (!hitBy) return;
    hit.attacker = options.ships.indexOf(hitBy);
    room.send(packHit(hit, room.isTaken(seat) ? seat : room.host));
    clearHit(hit);
    hitBy = null;
  };

  ship.leave = function () {
    forgetSource();
    weapons.clear();
    disappear();
    if (ship.isAbsent) return;
    ship.isAbsent = true;
    options.onDepart(ship);
    ship.hasPlayer = false;
  };

  return ship;
}

// The ships of a room, one for each seat but our own.
//
// options: stage, rockets (by seat), room, sounds, effects,
// ships (all of the room, by seat), bystanders and pursuit (see createWeapons),
// onArrive(ship), onDepart(ship), onDestroyed(ship, currentTime),
// onHit(hit, attacker, victim) (a ship at another computer has hit one that is
// flown at this one, see net/hits.js), onOver() (the connection is gone for good)
export function createRemoteShips(options) {
  const { room, rockets } = options;
  const bySeat = rockets.map(function (rocket, seat) {
    return seat === room.seat ? null : createRemoteShip(rocket, seat, options);
  });

  // The ship in a seat, if it is one that the sender's computer flies.
  function findFrom(sender, seat) {
    const isTheirs =
      seat === sender || (sender === room.host && !room.isTaken(seat));
    return isTheirs ? bySeat[seat] : null;
  }

  room.onState = function (message) {
    const sender = message[SEAT_BYTE];
    const now = performance.now();
    visitShips(message, function (seat, part) {
      const ship = findFrom(sender, seat);
      if (ship) ship.receive(part, sender, now);
    });
  };
  room.onShot = function (message) {
    const sender = message[SEAT_BYTE];
    const shot = unpackShot(message);
    const ship = shot && findFrom(sender, shot.seat);
    if (ship) ship.receiveShot(shot, sender);
  };
  const received = createHit();
  room.onHit = function (message) {
    if (!unpackHit(message, received)) return;
    const attacker = options.ships[received.attacker];
    const victim = options.ships[received.victim];
    if (attacker && victim) options.onHit(received, attacker, victim);
  };
  room.onLeave = function (seat) {
    if (bySeat[seat]) bySeat[seat].leave();
  };
  room.onOver = function () {
    // Those that this computer flies stay.
    for (const ship of bySeat) if (ship && !ship.isHere) ship.leave();
    options.onOver();
  };
  return bySeat;
}
