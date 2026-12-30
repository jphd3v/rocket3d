import { initFlameSystem } from '../flames.js';
import { createPhysics } from '../physics.js';
import { createWeapons } from '../weapons/index.js';
import { createGrudges } from './grudges.js';
import { createRivalPilot } from './rival-pilot.js';
import { createSpawnFade } from './spawn-fade.js';
import { drawLoadout, getTemper } from './tempers.js';

const RESPAWN_DELAY_MS = 5200;
const NO_INPUTS = {};
// Rivals hit softer than the player.
const RIVAL_POWER = 0.4;

function isActive(ship) {
  return ship.physics.state.active;
}

// The computer-flown rockets. In a room they have the last seats, as far as no
// players sit there, and the host's computer flies them.
//
// options: stage, terrain (see terrain.js), rockets (by which it makes ships),
// room (or null), seats (the ships in a room that it may fly instead, see
// remote-ships.js), people (the ships of all players), everybody (all ships),
// bases (see bases.js, or null), audioSystem, effects, troopers, bystanders and
// pursuit (see createWeapons), onNews(ship, special, news, shot) (see
// createWeapons),
// pickSpawn(ship) (returns the { position, yaw } where it enters the level),
// onDestroyed(ship)
export function createRivals(options) {
  const { stage, room, people, audioSystem } = options;
  const { world } = stage;
  const ships = [];
  const grudges = createGrudges();

  // Makes the parts by which the computer flies a ship. Pilot and weapons take
  // hold of the ship's physics.
  function createParts(ship, index) {
    const follower = ship.physics;
    // Rivals crash silently, otherwise their scrapes would sound like ours.
    const physics = createPhysics(ship.rocket, world);
    ship.physics = physics;
    const pilot = createRivalPilot(ship, {
      world: world,
      temper: getTemper(index),
      others: ships,
      everybody: options.everybody,
      bases: options.bases,
      troopers: options.troopers,
      getCompany: function () {
        return people[index % people.length];
      },
      grudges: grudges,
      pursuit: options.pursuit,
    });
    const weapons = createWeapons({
      ship: ship,
      targets: ship.opponents,
      bystanders: options.bystanders,
      pursuit: options.pursuit,
      troopers: options.troopers,
      stage: stage,
      terrain: options.terrain,
      effects: options.effects,
      sounds: audioSystem,
      power: RIVAL_POWER,
      getLockedTarget: function () {
        return pilot.lock === 1 ? pilot.target : null;
      },
      onNews: function (special, news, shot) {
        options.onNews(ship, special, news, shot);
      },
    });
    physics.deactivate();
    ship.physics = follower;
    return { physics, pilot, weapons, actions: pilot.inputs };
  }

  function createRival(rocket) {
    const ship = {
      rocket: rocket,
      livery: rocket.userData.livery,
      opponents: [],
      isHere: true,
    };
    Object.assign(ship, createParts(ship, ships.length));
    rocket.visible = false;
    ship.fade = createSpawnFade(rocket, ship.physics);
    const { movementScale } = ship.physics;
    ship.updateFlames = initFlameSystem(rocket, stage, movementScale);
    return ship;
  }

  for (const rocket of options.rockets) ships.push(createRival(rocket));
  // In a room: the parts by which this computer flies each ship when it is its
  // turn.
  const crews = options.seats.map(function (ship) {
    ships.push(ship);
    return createParts(ship, ships.length - 1);
  });
  const rivals = { ships: ships };
  let isRunning = false;

  function respawn(ship, currentTime) {
    const { position, yaw } = options.pickSpawn(ship);
    ship.physics.respawn(position, yaw);
    ship.pilot.reset(currentTime);
    ship.fade.start(currentTime);
  }

  // A ship may change hands whenever a player comes or goes.
  function shareOut(currentTime) {
    crews.forEach(function (crew, i) {
      const ship = ships[i];
      const isOurs = room.decides() && !room.isTaken(ship.seat);
      if (isOurs === ship.isHere) return;
      if (isOurs) {
        ship.board(crew);
        ship.respawnTime = currentTime;
        return;
      }
      leaveField(ship);
      crew.weapons.clear();
      options.troopers.dismiss(ship);
      ship.handOver();
    });
  }

  function leaveField(ship) {
    ship.physics.deactivate();
    ship.rocket.visible = false;
  }

  function destroy(ship, currentTime) {
    ship.respawnTime = currentTime + RESPAWN_DELAY_MS;
    leaveField(ship);
    ship.weapons.explode();
    options.onDestroyed(ship);
  }

  function steer(ship, currentTime) {
    if (!ship.isHere) return;
    const { physics, pilot } = ship;
    pilot.update(currentTime);
    if (!physics.state.hitStopActive) return;
    pilot.inputs.thrust = 0;
    pilot.inputs.fire = 0;
    pilot.inputs.fireSpecial = 0;
    pilot.inputs.flares = 0;
  }

  function fly(ship, currentTime) {
    if (!ship.isHere) return;
    const { physics, weapons } = ship;
    const { inputs } = ship.pilot;
    if (inputs.special) weapons.setSpecial(inputs.special);
    stage.elements.push(ship);
    physics.step(inputs);
    stage.elements.carry(ship);
    if (physics.state.active && physics.state.health <= 0) {
      destroy(ship, currentTime);
    }
    ship.updateFlames(inputs, physics.state);
    world.shooter = ship;
    weapons.update(inputs, currentTime);
    world.shooter = null;
  }

  // Once per physics step.
  rivals.step = function (currentTime) {
    if (!isRunning) {
      // Shots that are still in the air fly on.
      for (const ship of ships) ship.weapons.update(NO_INPUTS, currentTime);
      return;
    }

    if (room) shareOut(currentTime);
    const isAnybodyThere = people.some(isActive);
    for (const ship of ships) {
      if (
        ship.isHere &&
        !isActive(ship) &&
        isAnybodyThere &&
        currentTime >= ship.respawnTime
      ) {
        respawn(ship, currentTime);
      }
    }
    grudges.update(currentTime);
    for (const ship of ships) steer(ship, currentTime);
    for (const ship of ships) fly(ship, currentTime);
  };

  // Once per frame.
  rivals.update = function (currentTime) {
    for (const ship of ships) ship.fade.update(currentTime);
  };

  // Once per frame, see createWeapons.
  rivals.draw = function (progress) {
    for (const ship of ships) if (ship.isHere) ship.weapons.draw(progress);
  };

  // Gives all the specials that `luck` draws for them, see tempers.js.
  rivals.arm = function (luck) {
    ships.forEach(function (ship, i) {
      const { pilot, weapons } = crews[i] || ship;
      const specials = drawLoadout(i, luck);
      pilot.arm(specials);
      weapons.setSpecials(specials);
    });
  };

  // Has all of them enter the level anew.
  rivals.restart = function (currentTime) {
    grudges.clear();
    for (const ship of ships) {
      if (!ship.isHere) continue;
      leaveField(ship);
      ship.respawnTime = currentTime;
    }
  };

  rivals.start = function (currentTime) {
    isRunning = true;
    rivals.restart(currentTime);
  };

  // Clears the field until the next start.
  rivals.stop = function (currentTime) {
    isRunning = false;
    rivals.restart(currentTime);
  };

  return rivals;
}
