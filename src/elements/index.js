import { Vector3 } from 'three';
import { STEP_SECONDS } from '../time-step.js';
import { deepWaterOf } from '../world/liquids.js';
import { createBlackHole } from './black-holes.js';
import { createPortal } from './portals.js';
import { createSquall } from './squall.js';
import { createStorm } from './storm.js';
import { createVeins } from './veins.js';
import { createVent } from './vents.js';
import { createWhirlpool } from './whirlpool.js';
import { createWind } from './winds.js';

const MOST_TICKS = 3;

// The parts of a level that do something to ships: wind, hot vents and portals
// move them, veins of light show where they are, and a storm throws lightning. A
// level has them in the optional fields `winds`, `vents`, `portals`, `veins`, and
// `storm` (one that stays around its eye) or `squall` (one that passes). The black
// holes come from the ships.
// `locate(x, z)` tells where a place in the plan of the caves is in the world.
export function createElements(stage, level, locate) {
  function build(create, configs) {
    return (configs || []).map(function (config) {
      return create(stage, config, locate);
    });
  }
  const winds = build(createWind, level.winds);
  const vents = build(createVent, level.vents);
  // Those that ships have thrown.
  const blackHoles = [];
  const portals = build(createPortal, level.portals);
  const veins = level.veins ? createVeins(stage, level.veins) : null;
  let storm = null;
  if (level.storm) storm = createStorm(stage, level.storm);
  if (level.squall) storm = createSquall(stage, level.squall);
  const sea = deepWaterOf(level);
  const whirlpool = sea?.whirlpool ? createWhirlpool(stage, sea) : null;
  const streams = [].concat(winds, vents, whirlpool || []);
  if (level.storm) streams.push(storm);
  // How strongly the air and the black holes hold the ship of the last `push`,
  // 0 to 1.
  const hold = { air: 0, pull: 0 };
  // Where the ship of the last `push` was.
  const before = new Vector3();
  let lastTick = 0;

  const elements = {
    // Called when a vent erupts at `position`.
    onErupt: null,
    // Called when the heart of the level beats at `position`.
    onBeat: null,
    // Called when lightning strikes at `position`.
    onStrike: null,
    // Once per physics step and ship. The result is valid until the next call.
    push: function (ship) {
      before.copy(ship.rocket.position);
      hold.air = 0;
      hold.pull = 0;
      for (const stream of streams) {
        hold.air = Math.max(hold.air, stream.act(ship));
      }
      for (const hole of blackHoles) {
        hold.pull = Math.max(hold.pull, hole.act(ship));
      }
      return hold;
    },
    // Marks the way of a ship, for one that nothing here moves.
    trace: function (ship) {
      if (veins) veins.follow(ship);
    },
    // After the ship of the last `push` has moved. Returns the passage through
    // a portal that it took, or null.
    carry: function (ship) {
      elements.trace(ship);
      for (const portal of portals) {
        const passage = portal.carry(ship, before);
        if (passage) return passage;
      }
      return null;
    },
    // A camera follows a ship through a passage.
    follow: function (passage, ship, camera) {
      for (const portal of portals) portal.follow(passage, ship, camera);
    },
    // Something has blown up.
    blast: function (position, strength) {
      if (veins) veins.blast(position, strength);
    },
    // For the holes that ships throw.
    addBlackHole: function (hole) {
      const blackHole = createBlackHole(stage, hole);
      blackHoles.push(blackHole);
      return blackHole;
    },
    hasOpenHoles: function () {
      for (const hole of blackHoles) if (hole.isOpen()) return true;
      return false;
    },
    // Adds to `motion`, in units per step, what the black holes do to a loose
    // thing. Returns false when one has swallowed it.
    attract: function (position, motion) {
      for (const hole of blackHoles) {
        if (!hole.attract(position, motion)) return false;
      }
      return true;
    },
    // Once per frame. `viewers` are the places that players look at.
    update: function (viewers) {
      // Sparks and spray fly at the same rate on every screen: `ticks` is how
      // many times this frame has to throw some.
      const tick = Math.floor(stage.uniforms.uTime.value / STEP_SECONDS);
      const ticks = Math.min(MOST_TICKS, tick - lastTick);
      lastTick = tick;
      for (const vent of vents) vent.update(viewers, ticks, elements.onErupt);
      for (const hole of blackHoles) hole.update(viewers, ticks);
      for (const portal of portals) portal.update(viewers);
      if (whirlpool) whirlpool.update(viewers, ticks);
      if (veins) veins.update(elements.onBeat);
      if (storm) storm.update(elements.onStrike, ticks);
    },
    // Before each picture.
    show: function (camera) {
      for (const portal of portals) portal.show(camera);
    },
    // How hard it rains at a place under the open sky, 0..1.
    rainAt: function (position) {
      return storm ? storm.rainAt(position) : 0;
    },
    // The clouds around an eye at `position`, see storm.js. `mist` stays as it is
    // in a level without them.
    mistAt: function (position, mist) {
      if (level.storm) storm.mistAt(position, mist);
    },
    // How loud the whirlpool is at a place, 0..1.
    roarAt: function (position) {
      return whirlpool ? whirlpool.roarAt(position) : 0;
    },
    // Once, when the level is ready to be drawn.
    open: function () {
      for (const portal of portals) portal.open();
    },
  };
  return elements;
}
