import * as THREE from 'three';
import { createRestingInputs } from './controls.js';
import { createBaseCannons } from './game/base-cannons.js';
import { createBases } from './game/bases.js';
import { createCollapse } from './game/collapse.js';
import { createCreatures } from './game/creatures.js';
import { createDebris } from './game/debris.js';
import { createDogfight } from './game/dogfight.js';
import { createExplosions } from './game/explosions.js';
import { createFires } from './game/fires.js';
import { describeTime } from './game/match-hud.js';
import { MODE_TEXTS } from './game/mode-texts.js';
import { createNearestEngine } from './game/nearest-engine.js';
import { createPause } from './game/pause.js';
import { createPlayerShip } from './game/player-ship.js';
import { createPlayerView } from './game/player-view.js';
import { createRepairPads } from './game/repair-pads.js';
import { createRemoteShips } from './game/remote-ships.js';
import { createRivals } from './game/rivals.js';
import { createSpawnPlaces, getStarts } from './game/spawn-places.js';
import { createSplashes } from './game/splashes.js';
import { hasTeams } from './game/teams.js';
import { createTerrain } from './game/terrain.js';
import { createTroopers } from './game/troopers.js';
import { SEAT_BYTE, STATES_PER_SECOND } from './net/protocol.js';
import { packShips } from './net/ship-state.js';
import { packShot } from './net/shots.js';
import { createPanels } from './panels.js';
import { getPilotSettings } from './pilot-settings.js';
import { getPlayerName } from './player-names.js';
import { createAdaptiveResolution } from './render/adaptive-resolution.js';
import { STEP_SECONDS } from './time-step.js';
import { announce, showToast } from './ui.js';
import { getLoadout } from './weapons/loadout.js';
import { createPursuit } from './weapons/pursuit.js';

const STEPS_PER_STATE = Math.round(1 / STEP_SECONDS / STATES_PER_SECOND);
// Troopers are slow.
const STEPS_PER_TROOPERS = 2 * STEPS_PER_STATE;
const MAX_FRAME_SECONDS = 0.05;
// Returning from a hidden tab must not replay the whole absence.
const MAX_BACKLOG_SECONDS = 0.1;
// So many frames in a row have to fail before the game gives up.
const MOST_FAILURES = 30;
const CRASH_RUBBLE = { count: 14, jet: 0, burst: 0, spray: 0.5, big: 0.1 };
// What flies when a ship breaks through ice, and how wide the hole gets.
const RAM_RUBBLE = { count: 70, jet: 0.5, burst: 0.12, spray: 0.35, big: 0.1 };
const RAM_REACH = 7;
// How often a burnt leaf leads to a search for loose ones around it.
const BURNT_CHECK_SHARE = 0.1;
// Lightning hurts ships this close to the rod that it strikes.
const STRIKE_REACH = 26;
const STRIKE_DAMAGE = 45;
// How much more black holes do to a shot in one step than to loose rock.
const SHOT_BEND = 9;

function onOff(isOn) {
  return isOn ? 'On' : 'Off';
}

function getPosition(ship) {
  return ship.rocket.position;
}

// Puts the game together. Returns `start` and `stop`, which are for good, and
// `join`, which brings the terrain up to date with a room before the start.
//
// options: stage, cameras (one for each player), playerRockets, rivalRockets,
// room (see net/room.js, null when nobody else flies along), seatRockets (all
// rockets of a room, by seat), pollInputs, audioSystem, level, gameConfig,
// onFail(error) (called when the game can't go on)
export function createGameLoop(options) {
  const { stage, cameras, pollInputs, level, gameConfig, room } = options;
  const { audioSystem } = options;
  const { renderer, world } = stage;
  const isMatch = gameConfig.mode !== 'free';
  const starts = getStarts(level, room ? 2 : gameConfig.players, isMatch);

  // Those of the players come first, in a room all go by their seats. All that
  // follow share this list.
  const ships = [];
  // The ships of all players, in a room also those at other computers.
  const people = [];
  const terrain = createTerrain(world, ships, room);
  const effects = createExplosions(stage);
  const splashes = createSplashes(stage, level, audioSystem);
  const updateCreatures = createCreatures(stage, level, splashes.leap);
  const adaptResolution = createAdaptiveResolution(renderer);
  const troopers = createTroopers({
    stage: stage,
    ships: ships,
    sounds: audioSystem,
    isBurningNear: function (position, reach) {
      return fires.isBurningNear(position, reach);
    },
    onHit: markHit,
    onKill: function (killer) {
      markHit(killer, null);
      if (dogfight) dogfight.match.addTrooper(killer);
    },
    onSink: function (position) {
      splashes.onExplosion(position, 0.4);
    },
  });
  const bystanders = [troopers];
  const pursuit = createPursuit();

  const players = options.playerRockets.map(function (rocket, i) {
    const { position, yaw } = starts[i];
    rocket.position.copy(position);
    rocket.rotation.set(0, yaw, 0);
    return createPlayerShip({
      rocket: rocket,
      pilotName: gameConfig.players > 1 ? getPlayerName(i) : '',
      pilot: getPilotSettings(i),
      stage: stage,
      terrain: terrain,
      splashes: splashes,
      effects: effects,
      troopers: troopers,
      bystanders: bystanders,
      pursuit: pursuit,
      sounds: audioSystem,
      pickSpawn: pickSpawn,
      onDestroyed: bringDown,
    });
  });
  const seats = room
    ? createRemoteShips({
        stage: stage,
        rockets: options.seatRockets,
        room: room,
        sounds: audioSystem,
        effects: effects,
        ships: ships,
        bystanders: bystanders,
        pursuit: pursuit,
        onArrive: function (ship) {
          if (ship.hasPlayer) {
            people.push(ship);
            showToast(ship.pilotName || ship.livery.name, 'is here');
          }
          if (dogfight) dogfight.welcome(ship);
        },
        onDepart: function (ship) {
          if (ship.hasPlayer) {
            people.splice(people.indexOf(ship), 1);
            showToast(ship.pilotName || ship.livery.name, 'has left');
          }
          if (dogfight) dogfight.dismiss(ship);
        },
        onDestroyed: bringDown,
        onHit: takeHit,
        onOver: tellConnection,
      })
    : [];
  const remotes = seats.filter(Boolean);
  const bases =
    gameConfig.mode === 'bases'
      ? createBases(level.bases, ships, troopers, gameConfig.hasHomes)
      : null;
  const rivals = createRivals({
    stage: stage,
    terrain: terrain,
    rockets: options.rivalRockets,
    room: room,
    // The players take the first seats.
    seats: remotes.filter(function ({ seat }) {
      return seat >= seats.length - gameConfig.rivals;
    }),
    people: people,
    everybody: ships,
    bases: bases,
    audioSystem: audioSystem,
    effects: effects,
    troopers: troopers,
    bystanders: bystanders,
    pursuit: pursuit,
    pickSpawn: pickSpawn,
    onNews: tellShot,
    onDestroyed: function (ship) {
      bringDown(ship, clock);
    },
  });
  people.push(...players);
  if (room) {
    ships.push(...seats);
    ships[room.seat] = players[0];
  } else ships.push(...players, ...rivals.ships);
  // All but those of the players at this computer.
  const others = room ? remotes : rivals.ships;
  const nearestEngine = createNearestEngine(players, others);
  ships.forEach(function (ship, i) {
    ship.team = hasTeams(gameConfig) ? gameConfig.teams[i] : i;
  });
  for (const ship of ships) {
    for (const other of ships) {
      if (other.team !== ship.team) ship.opponents.push(other);
    }
  }
  for (const player of players) {
    player.onHit = function (target) {
      markHit(player, target);
    };
  }
  players[0].onNews = function (special, news, shot) {
    tellShot(players[0], special, news, shot);
  };
  const cannons = bases
    ? createBaseCannons({
        bases: bases.list,
        stage: stage,
        ships: ships,
        sounds: audioSystem,
      })
    : null;
  if (cannons) bystanders.push(cannons);
  const viewers = players.map(getPosition);
  const views = players.map(function (player, i) {
    return createPlayerView({
      ship: player,
      camera: cameras[i],
      index: i,
      count: players.length,
      others: ships.filter(function (ship) {
        return ship !== player;
      }),
      bases: bases,
      stage: stage,
      splashes: splashes,
      pursuit: pursuit,
      sounds: audioSystem,
    });
  });

  // Null when flying around freely.
  const dogfight = isMatch
    ? createDogfight({
        ships: ships,
        players: players,
        room: room,
        bases: bases,
        audioSystem: audioSystem,
        onStart: function () {
          pause.leaveResults();
          rivals.restart(clock);
          troopers.clear();
          enterMatch();
          announceMode();
        },
        onEnd: function () {
          for (const { impact } of views) impact.finish();
        },
      })
    : null;
  const spawnPlaces = createSpawnPlaces(ships, starts, world, bases);
  audioSystem.hearRockWith(views[0].isBlocked);
  audioSystem.listenWith(
    views.map(function (view) {
      return view.heard;
    })
  );
  const updateRepairPads = createRepairPads({
    pads: level.pads,
    bases: bases,
    stage: stage,
    ships: ships,
    players: players,
    sounds: audioSystem,
  });
  const debris = createDebris(stage, ships, terrain);
  const collapse = createCollapse({
    world: world,
    terrain: terrain,
    particles: stage.particles,
    ships: ships,
    onRubble: function (...rubble) {
      if (!terrain.isJoining) debris.spawn(...rubble);
    },
    onCrack: function (position, amount) {
      audioSystem.crack(position, amount);
    },
    onLand: function (position, force) {
      if (terrain.isJoining) return;
      audioSystem.thud(position, force);
      shake(position, 0.8 * force);
    },
    onSink: splashes.onExplosion,
  });
  const fires = createFires({
    stage: stage,
    terrain: terrain,
    ships: ships,
    viewers: viewers,
    sounds: audioSystem,
    onBurnt: function (x, y, z) {
      if (Math.random() < BURNT_CHECK_SHARE) collapse.check(x, y, z, 4);
    },
  });
  // The specials that each player has picked in the menu, as text. What they take
  // at a pad counts until they pick others or the next match begins.
  const picks = [];
  equip();
  const pause = createPause({
    gameConfig: gameConfig,
    audioSystem: audioSystem,
    room: room,
    onPlayAgain: playAgain,
    onResume: equip,
  });
  const panels = createPanels({
    player: players[0],
    rivals: rivals,
    level: level,
    gameConfig: gameConfig,
    world: world,
    renderer: renderer,
    angle: views[0].angle,
    room: room,
    audioSystem: audioSystem,
  });
  const restingInputs = players.map(createRestingInputs);
  let hudEnabled = true;
  let crosshairEnabled = true;

  const timer = new THREE.Timer();
  let backlog = 0;
  // What comes and goes by itself follows these seconds.
  let gameTime = 0;
  // Milliseconds of flight, which all rules of the game go by. It stands still
  // in a pause and in freeze frames.
  let clock = 0;
  let rubble = 0;
  const rubbleSpot = new THREE.Vector3();
  const iceSpot = new THREE.Vector3();
  const bend = new THREE.Vector3();
  let hasBriefed = false;
  let stepCount = 0;
  // Of the last frames in a row.
  let failures = 0;
  let isStopped = false;

  function tellConnection() {
    let text = 'Connection lost. Trying to come back';
    if (room.isOver) text = 'Connection lost. You fly alone';
    else if (room.isOpen) text = 'You are back';
    showToast('Room', text);
  }

  function viewOf(ship) {
    return views[players.indexOf(ship)];
  }

  // Something at `position` shakes the ground. Returns whether anybody feels
  // it.
  function shake(position, amount) {
    let closest = 0;
    for (const view of views) {
      closest = Math.max(closest, view.shake(position, amount));
    }
    return closest > 0;
  }

  // Black holes bend the way of a shot.
  world.onProjectileStep = function (from, to) {
    bend.set(0, 0, 0);
    stage.elements.attract(to, bend);
    to.addScaledVector(bend, SHOT_BEND);
    splashes.onProjectileStep(from, to);
  };
  world.onRubble = debris.spawn;
  world.onScorch = fires.scorch;
  world.onCrater = function (x, y, z, reach, count) {
    if (dogfight && world.shooter) dogfight.match.addRock(world.shooter, count);
    rubble += count;
    rubbleSpot.set(x, y, z);
    collapse.check(x, y, z, reach);
  };
  world.onExplosion = function (position, strength) {
    effects.explode(position, strength);
    stage.elements.blast(position, strength);
    splashes.onExplosion(position, strength);
    shake(position, 0.75 * strength);
  };
  // A hard crash bites a piece out of the wall.
  world.onCrash = function (point, normal, strength) {
    terrain.blast(
      Math.floor(point.x),
      Math.floor(point.y),
      Math.floor(point.z),
      Math.round(1 + strength * 5),
      { rubble: CRASH_RUBBLE }
    );
    effects.crash(point, normal, strength);
  };
  world.onRam = function (point, direction) {
    terrain.blast(
      Math.floor(point.x),
      Math.floor(point.y),
      Math.floor(point.z),
      RAM_REACH,
      { normal: direction, rubble: RAM_RUBBLE }
    );
  };
  world.onIceCrack = function (x, y, z, count) {
    iceSpot.set(x, y, z);
    audioSystem.shatter(iceSpot, count);
  };
  world.onScrape = effects.scrape;

  stage.elements.onErupt = function (position) {
    if (shake(position, 0.6)) audioSystem.erupt(position);
  };

  stage.elements.onBeat = audioSystem.heartbeat;

  stage.elements.onStrike = function (position) {
    audioSystem.thunder(position);
    shake(position, 0.8);
    for (const ship of ships) {
      const distance = ship.rocket.position.distanceTo(position);
      if (distance > STRIKE_REACH) continue;
      const damage = STRIKE_DAMAGE * (1 - distance / STRIKE_REACH);
      ship.physics.hurt(damage, 1, 'LIGHTNING');
    }
    // Lightning burns what grows on the rod.
    if (!terrain.decides()) return;
    for (let i = 0; i < 14; i++) {
      terrain.scorch(
        Math.floor(position.x + (Math.random() - 0.5) * 9),
        Math.floor(position.y - Math.random() * 7),
        Math.floor(position.z + (Math.random() - 0.5) * 9)
      );
    }
  };

  // In a room nobody comes back right in front of the others.
  function pickSpawn(ship) {
    return dogfight || room
      ? spawnPlaces.pick(ship)
      : spawnPlaces.getStart(ship);
  }

  function isOurs(ship) {
    return ship.isHere || ship === players[0];
  }

  // A ship at another computer has hit one of this one. Players can't defend
  // themselves in a pause.
  function takeHit(hit, attacker, victim) {
    const { damage, strength, cause, burnSeconds, push } = hit;
    const { physics } = victim;
    if (!isOurs(victim)) return;
    if (victim === players[0] && (pause.isPaused() || document.hidden)) return;
    if (!physics.hurt(damage, strength, cause, attacker)) return;
    physics.applyImpulse(push, attacker);
    if (burnSeconds > 0) physics.ignite(burnSeconds);
  }

  // Tells the others in a room what has become of a shot.
  function tellShot(ship, special, news, shot) {
    if (room) room.send(packShot(ship, special, news, shot, ships, clock));
  }

  // Tells them about the ships and troopers of this computer.
  function tellNews() {
    if (stepCount % STEPS_PER_STATE === 0) {
      room.sendNews(packShips(ships, isOurs, clock));
      for (const ship of remotes) ship.sendHit();
    }
    if (stepCount % STEPS_PER_TROOPERS === 0) {
      const message = troopers.pack();
      if (message) room.sendNews(message);
    }
    stepCount++;
  }

  function markHit(owner, target) {
    const view = viewOf(owner);
    if (view) view.markHit(target, clock);
  }

  function bringDown(ship, currentTime) {
    for (const view of views) view.witness(ship, currentTime);
    if (dogfight) dogfight.bringDown(ship, currentTime);
  }

  function equip() {
    players.forEach(function (player, i) {
      const ids = getLoadout(i);
      if (picks[i] === ids.join()) return;
      picks[i] = ids.join();
      player.weapons.setSpecials(ids);
    });
    rivals.arm(gameConfig.luck);
  }

  // One after the other, so that each finds a place away from those before.
  function enterMatch() {
    picks.length = 0;
    equip();
    for (const { physics } of players) physics.deactivate();
    for (const player of players) player.respawn(clock);
  }

  function announceMode() {
    if (hudEnabled) announce(MODE_TEXTS[gameConfig.mode].opening);
  }

  function startDogfight() {
    if (bases) {
      bases.reset();
      cannons.reset();
    }
    enterMatch();
    dogfight.start();
    rivals.start(clock);
    announceMode();
  }

  // The same level goes on, with all the holes in it. In a room the next match
  // begins by itself.
  function playAgain() {
    if (room) return;
    rivals.stop(clock);
    troopers.clear();
    startDogfight();
  }

  // Advances the game by STEP_SECONDS.
  function step(inputs) {
    for (const view of views) view.remember();
    stage.bolts.clear();
    players.forEach(function (player, i) {
      player.fly(inputs[i], clock);
    });

    debris.update();
    collapse.update();
    fires.update();
    if (rubble > 200) audioSystem.crumble(rubbleSpot, rubble);
    rubble = 0;
    splashes.update(viewers);

    for (const player of players) player.act(clock);
    for (const ship of remotes) ship.step();
    for (const { rocket, physics } of others) {
      if (physics.state.active) splashes.pass(rocket.position, physics.state);
    }
    nearestEngine.update();
    rivals.step(clock);
    troopers.update();
    if (cannons) cannons.step();
    updateRepairPads();
    if (dogfight) dogfight.step(clock);
    if (dogfight || room) spawnPlaces.remember();
    for (const view of views) view.step(clock);
    terrain.send();
    if (room) tellNews();
  }

  function handleToggles(inputs, player) {
    if (inputs.toggleMusic) {
      audioSystem.toggleMusic();
      showToast('Music', onOff(audioSystem.isMusicOn()));
    }
    if (inputs.toggleHud) {
      hudEnabled = !hudEnabled;
      if (pause.isPaused()) {
        for (const view of views) view.setHudVisible(hudEnabled);
      }
      showToast('HUD', onOff(hudEnabled));
    }
    if (inputs.toggleCrosshair && !hudEnabled) {
      crosshairEnabled = !crosshairEnabled;
      showToast('Crosshair', onOff(crosshairEnabled));
    }
    if (inputs.toggleDevMode) {
      showToast('Dev Mode', onOff(panels.toggleDevMode()));
    }
    if (pause.isPaused()) return;

    if (inputs.toggleSfx) {
      audioSystem.toggle();
      showToast('SFX', onOff(audioSystem.isEnabled()));
    }
    if (inputs.nextSpecial || inputs.previousSpecial) {
      const direction = inputs.nextSpecial ? 1 : -1;
      player.weapons.cycleSpecial(direction);
      audioSystem.weaponSwitch();
    }
    if (inputs.swapSpecial && player.isAtPad) {
      player.weapons.swapSpecial(clock);
      audioSystem.weaponSwitch();
    } else if (inputs.swapSpecial) audioSystem.weaponDenied();
  }

  // Turns real seconds into game seconds. Freeze frames and slow motion are for
  // one who plays alone: nobody else's time may stop with theirs.
  function advanceTime(seconds) {
    let elapsed = seconds;
    for (const { impact } of views) {
      const slowed = impact.advance(seconds);
      if (views.length === 1 && !room) elapsed = slowed;
    }
    return elapsed;
  }

  function warnOfMissiles() {
    let lock = 0;
    let missile = 0;
    for (const { threat } of views) {
      lock = Math.max(lock, threat.lock);
      missile = Math.max(missile, threat.missile);
    }
    audioSystem.updateMissileWarning(lock, missile);
  }

  function draw() {
    renderer.info.reset();
    stage.render();
    panels.stats.end();
  }

  function begin() {
    hasBriefed = true;
    // The first frame flies a step, which brings the cameras to their ships.
    backlog = STEP_SECONDS;
    if (dogfight && !room) startDogfight();
    else {
      enterMatch();
      rivals.start(clock);
      announceMode();
    }
    if (room) room.setAway(document.hidden);
    if (room && !room.isOpen) tellConnection();
  }

  function playFrame() {
    panels.stats.begin();
    const now = performance.now();
    const inputs = pollInputs(pause.isPaused());
    inputs.forEach(function (playerInputs, i) {
      pause.handleInputs(playerInputs);
      handleToggles(playerInputs, players[i]);
    });
    timer.update();
    panels.update(now, hudEnabled, crosshairEnabled);
    if (!room && pause.isPaused()) {
      backlog = 0;
      draw();
      return;
    }

    if (dogfight && dogfight.takeResults(clock)) {
      pause.showResults(dogfight.match);
      if (!room) {
        draw();
        return;
      }
    }
    if (!hasBriefed) begin();
    // Nobody can stop a room. The ship of a player who looks at the menu there
    // is left to itself.
    const isResting = pause.isPaused();
    if (isResting && dogfight) pause.showBreak(describeTime(dogfight.match));
    const flown = isResting ? restingInputs : inputs;
    adaptResolution(now);
    const seconds = timer.getDelta();
    const elapsed = advanceTime(seconds);
    const steps = Math.min(seconds, MAX_FRAME_SECONDS) / STEP_SECONDS;
    const deltaSeconds = Math.min(elapsed, MAX_FRAME_SECONDS);
    gameTime = room ? room.readAge() : gameTime + deltaSeconds;
    backlog = Math.min(backlog + elapsed, MAX_BACKLOG_SECONDS);

    views.forEach(function (view, i) {
      view.update(flown[i], steps);
    });
    for (const ship of remotes) ship.update(now, clock);
    while (backlog >= STEP_SECONDS) {
      clock += STEP_SECONDS * 1000;
      step(flown);
      backlog -= STEP_SECONDS;
    }
    const currentTime = clock + backlog * 1000;
    const progress = backlog / STEP_SECONDS;
    rivals.update(currentTime);

    for (const player of players) player.draw(progress, currentTime);
    for (const view of views) view.draw(progress, deltaSeconds);
    for (const ship of remotes) ship.draw(progress, currentTime);
    rivals.draw(progress);
    troopers.draw(progress);
    if (cannons) cannons.draw();
    collapse.draw(progress);
    stage.bolts.upload(progress);
    updateCreatures(viewers, gameTime, deltaSeconds);
    if (dogfight) dogfight.draw(currentTime, hudEnabled);
    stage.update(gameTime, deltaSeconds, now);
    for (const view of views) {
      view.drawHud(currentTime, deltaSeconds, hudEnabled, crosshairEnabled);
    }
    warnOfMissiles();
    if (!isResting) {
      const match = dogfight ? dogfight.match : null;
      audioSystem.update(nearestEngine.voice, match);
    }
    draw();
    for (const player of players) player.restore();
    for (const view of views) view.restore();
  }

  if (room) {
    room.onTroopers = function (message) {
      troopers.follow(message, message[SEAT_BYTE]);
    };
    room.onMatch = function (message) {
      if (dogfight && message[SEAT_BYTE] === room.host) {
        dogfight.follow(message, clock);
      }
    };
    room.onLost = tellConnection;
    room.onReturn = tellConnection;
    document.addEventListener('visibilitychange', function () {
      if (hasBriefed) room.setAway(document.hidden);
    });
  }

  // One frame that fails must not end the game.
  function runFrame() {
    if (isStopped) return;
    requestAnimationFrame(runFrame);
    try {
      playFrame();
      failures = 0;
    } catch (error) {
      if (failures === 0) console.error('A frame failed:', error);
      failures++;
      if (failures === MOST_FAILURES) options.onFail(error);
    }
  }

  return {
    join: terrain.join,
    start: runFrame,
    stop: function () {
      isStopped = true;
      audioSystem.hush();
      audioSystem.suspend();
    },
  };
}
