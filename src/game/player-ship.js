import * as THREE from 'three';
import { initFlameSystem } from '../flames.js';
import { clamp01 } from '../math.js';
import { createPhysics } from '../physics.js';
import {
  getRocketBackwardVector,
  getRocketForwardVector,
  transformRocketLocalPoint,
} from '../rocket-orientation.js';
import { STEP_SECONDS } from '../time-step.js';
import { createWeapons } from '../weapons/index.js';
import { createPoseBlend } from './pose-blend.js';
import { createSlipstream, createTrails } from './slipstream.js';
import { createSpawnFade } from './spawn-fade.js';
import { createTurbo } from './turbo.js';

const RESPAWN_DELAY_MS = 3200;
const LAVA_BURN = 18;
const FALL_BURN = 8;
const LAVA_BURN_MS = 400;
// What falling water adds to the speed of a ship under it, per step.
const FALL_PUSH = 0.05;
const ROCKET_ENGINE = new THREE.Vector3(0, 0, -6);

function ignore() {}

// A ship that a person flies, with everything that it does to the world. It
// takes its inputs from anywhere and knows nothing of cameras and screens: what
// its pilot sees and feels is in player-view.js, which sets the `on` functions.
//
// options: rocket, pilotName (shown to others, may be ''), pilot (see
// pilot-settings.js), stage, terrain (see terrain.js), splashes, effects, troopers,
// bystanders and pursuit (see createWeapons), sounds,
// pickSpawn(ship) (returns the { position, yaw } where it enters the level),
// onDestroyed(ship, currentTime)
export function createPlayerShip(options) {
  const { rocket, stage, splashes, sounds } = options;
  const { world, elements } = stage;
  const physics = createPhysics(rocket, world, sounds, options.pilot);
  const { state } = physics;
  const turbo = createTurbo();
  const fade = createSpawnFade(rocket, physics);
  const blend = createPoseBlend(rocket, 4);
  const updateFlames = initFlameSystem(rocket, stage, physics.movementScale);
  const slipstream = createSlipstream(stage, world.level);
  const trails = createTrails(stage.scene, rocket.userData.visualMesh);
  const swimmer = splashes.createSwimmer();
  const glow = stage.lights.addSteady(0xff7a2a, 15, true);
  const forward = new THREE.Vector3();
  const backward = new THREE.Vector3();
  let respawnTime = 0;
  let lavaBurnTime = 0;
  let wasBurning = false;

  const ship = {
    rocket: rocket,
    physics: physics,
    livery: rocket.userData.livery,
    pilotName: options.pilotName,
    // The ships that it can hit.
    opponents: [],
    // What the ship does with its inputs: nothing while it is destroyed or
    // stunned.
    actions: { thrust: 0 },
    turbo: turbo,
    // The opponent that missiles follow, or null.
    lock: null,
    // The opponents around the crosshair, closest to it first, which the swarm
    // can mark.
    aimedAt: [],
    // How hard air and black holes hold the ship, and how close rock rushes
    // past, 0 to 1.
    air: 0,
    pull: 0,
    brush: 0,
    // The pad in whose light it flies slowly, or null, and whether that works for
    // it, see repair-pads.js.
    pad: null,
    isAtPad: false,
    // Called with a passage, see elements/index.js.
    onPortal: ignore,
    onSurge: ignore,
    // The ship has flown into something, `strength` 0 to 1.
    onBump: ignore,
    // It was caught in its own explosion: (position, strength).
    onBlast: ignore,
    // Its shot has hit a ship or, with null, a trooper.
    onHit: ignore,
    // It fired a weapon.
    onFire: ignore,
    // Something has become of one of its shots, see createWeapons.
    onNews: ignore,
    onRespawn: ignore,
  };

  ship.weapons = createWeapons({
    ship: ship,
    targets: ship.opponents,
    bystanders: options.bystanders,
    pursuit: options.pursuit,
    troopers: options.troopers,
    stage: stage,
    terrain: options.terrain,
    effects: options.effects,
    sounds: sounds,
    getLockedTarget: function () {
      return ship.lock;
    },
    getAimedAt: function () {
      return ship.aimedAt;
    },
    onBlast: function (position, strength) {
      ship.onBlast(position, strength);
    },
    onHit: function (target) {
      ship.onHit(target);
    },
    onFire: function (weapon) {
      ship.onFire(weapon);
    },
    onNews: function (special, news, shot) {
      ship.onNews(special, news, shot);
    },
    onReady: sounds.weaponReady,
    onDenied: sounds.weaponDenied,
  });

  function destroy(currentTime) {
    respawnTime = currentTime + RESPAWN_DELAY_MS;
    physics.deactivate();
    ship.weapons.explode();
    rocket.visible = false;
    options.onDestroyed(ship, currentTime);
  }

  ship.respawn = function (currentTime) {
    const { position, yaw } = options.pickSpawn(ship);
    physics.respawn(position, yaw);
    fade.start(currentTime);
    ship.onRespawn();
  };

  function updateTurbo(inputs) {
    inputs.turboPower = turbo.update(
      inputs.turbo > 0,
      state.active,
      STEP_SECONDS
    );
    if (turbo.coughed) sounds.turboEmpty();
    if (!turbo.started) return;
    sounds.turbo();
    getRocketBackwardVector(rocket, backward);
    slipstream.boom(rocket.position, backward);
    ship.onSurge();
  }

  // Shallow water slows the rocket down; lava burns it and throws it back out.
  function touchLiquid(currentTime) {
    const { velocity } = state;
    const liquid = swimmer.follow(
      rocket.position,
      getRocketForwardVector(rocket, forward),
      ship.actions.thrust
    );
    const fall = swimmer.crossFall(rocket.position);
    if (fall) velocity.y -= FALL_PUSH;
    const isInWater = liquid !== null && liquid.type === 'water';
    if (isInWater && !liquid.isDeep) velocity.multiplyScalar(0.994);
    const isWet = isInWater || (fall && !fall.hot);
    if (isWet) state.burnSeconds = 0;
    if (liquid && liquid.type === 'lava') {
      velocity.multiplyScalar(0.97);
      velocity.y = Math.max(velocity.y, 1.7);
    } else if (!fall || !fall.hot) return;
    if (currentTime - lavaBurnTime > LAVA_BURN_MS) {
      lavaBurnTime = currentTime;
      physics.hurt(fall ? FALL_BURN : LAVA_BURN, 0.7, 'LAVA');
      sounds.sizzle();
    }
  }

  function updateActions(inputs) {
    const { actions } = ship;
    Object.assign(actions, inputs);
    if (!state.active || state.hitStopActive) {
      actions.thrust = 0;
      actions.fire = 0;
      actions.fireSpecial = 0;
      actions.flares = 0;
      actions.drill = 0;
      actions.foam = 0;
      actions.turboPower = 0;
    }
    actions.thrust = Math.max(actions.thrust, actions.turboPower);
  }

  // Once per physics step: moves the ship.
  ship.fly = function (inputs, currentTime) {
    blend.remember();
    updateTurbo(inputs);
    const hold = elements.push(ship);
    ship.air = hold.air;
    ship.pull = hold.pull;
    physics.step(inputs);
    const passage = elements.carry(ship);
    if (passage) {
      blend.carryOver(passage);
      sounds.warp();
      ship.onPortal(passage);
    }
    const blow = physics.takeImpact();
    if (blow > 0.05) ship.onBump(blow);
    if (state.active && state.health <= 0) destroy(currentTime);
    else if (!state.active && currentTime >= respawnTime) {
      ship.respawn(currentTime);
    }
    updateActions(inputs);
  };

  // Once per physics step, after all ships have moved: spray, dust, flames and
  // shots.
  ship.act = function (currentTime) {
    const { velocity } = state;
    ship.brush = 0;
    if (rocket.visible) {
      touchLiquid(currentTime);
      ship.brush = slipstream.update(rocket, velocity);
    }
    const isBurning = state.burnSeconds > 0;
    if (isBurning && !wasBurning) sounds.sizzle();
    wasBurning = isBurning;
    trails.record(
      rocket.visible ? clamp01((velocity.length() - 2.2) / 2.6) : 0
    );
    updateFlames(ship.actions, state);
    world.shooter = ship;
    ship.weapons.update(ship.actions, currentTime);
    world.shooter = null;
  };

  // Before drawing. `progress` 0..1 leads from the previous step to the last.
  ship.draw = function (progress, currentTime) {
    fade.update(currentTime);
    blend.apply(progress);
    ship.weapons.draw(progress);
    trails.draw();
    transformRocketLocalPoint(rocket, ROCKET_ENGINE, glow.position);
    glow.strength = rocket.visible
      ? 1.6 * ship.actions.thrust + 2 * turbo.power
      : 0;
    rocket.updateMatrixWorld(true);
  };

  // After drawing.
  ship.restore = blend.restore;

  return ship;
}
