import * as THREE from 'three';
import { clamp01 } from '../math.js';
import { STEP_SECONDS } from '../time-step.js';
import { BLACK_HOLE } from './black-hole.js';
import { BOUNCER } from './bouncer.js';
import { DRILL_BEAM } from './drill-beam.js';
import { FIREBLASTER } from './fireblaster.js';
import { FLARES } from './flares.js';
import { FOAM_GUN } from './foam-gun.js';
import { createGunnery } from './gunnery.js';
import { BULLETS, SHOTGUN } from './guns.js';
import { MINES } from './mines.js';
import { MISSILE } from './missile.js';
import { SWARM } from './swarm.js';
import { TROOPERS } from './troopers.js';

// The gun, the flares, the drill beam and the foam gun are always at hand, each on
// a trigger of its own. The others are specials: a ship carries some of them, and
// has one of those ready. A weapon has
//
// id
// label              what the messages of a match call it, unless it harms nobody
// hint, meters       what the weapon card shows, only for specials
// fireIntervalMs     pause between two shots
// chargeMs           how long the trigger is held before a shot, optional
// kick               speed the shot throws the ship back with; cruising speed is
//                    3.6, and hitting a wall faster than 1.5 hurts
// recoil, shake      how far the hull jumps back and the view shakes
// isStream           fires without pause, optional
// mostMarks          how many marks it gives to ships while the trigger is held,
//                    optional, see mark()
// create(kit, tell)  returns fire() for one shot, update(charge) for every
//                    physics step, and optionally draw(progress) for frames. If
//                    its shots live on, it calls tell(news, shot) and returns
//                    follow(news, shot) and clear() too, see news.js. One that
//                    marks ships while the trigger is held, and fires when it
//                    is let go, returns mark() and its `marks`, a list of ships
export const GUN = BULLETS;
export const SPECIALS = [
  SHOTGUN,
  MISSILE,
  SWARM,
  FIREBLASTER,
  BOUNCER,
  MINES,
  TROOPERS,
  BLACK_HOLE,
];
// What onNews(...) and follow(...) number.
const TOLD = SPECIALS.concat(FLARES);

// An engine at full power holds against this share of a kick. A ship that
// hovers takes all of it, and should know what is behind it.
const BRACE = 0.5;
// Pressing the trigger a moment early is no mistake.
const FIRE_DENIED_MS = 100;
const FIRE_DENIED_GRACE_MS = 200;
// How long the sign of a weapon shows that a press came too early.
const REFUSED_MS = 300;
// Weapons that pause this long tell when they are ready again.
export const READY_SOUND_MS = 600;
// `mimic` counts the shots of others in one byte. When it has missed more than
// this many, it doesn't make up for them.
const COUNT_MASK = 255;
const MOST_MISSED = 6;
// A stream has pauses this short.
const STREAM_STEPS = 9;
const NO_MARKS = [];
// What a ship does that blows up, whoever flew it.
const WRECK = { strength: 1.6, radius: 26, damage: 40, force: 3 };

function ignore() {}

// The terrain for weapons that only show the shots of another computer.
const UNTOUCHED = {
  blast: ignore,
  destroy: ignore,
  scorch: ignore,
  crater: ignore,
  foam: ignore,
};

// The weapons of one ship. It carries all specials until `setSpecials` says
// which. A ship is { rocket, physics }.
//
// options: ship, targets (ships its weapons can hit), bystanders (what else they
// hit: a list of { strike(start, end, ship), blast(position, radius, ship) }),
// pursuit (see pursuit.js), troopers (see game/troopers.js), stage,
// terrain (see game/terrain.js), effects, sounds,
// getLockedTarget() (ship that missiles should follow, or null)
// getAimedAt() (ships that can be marked, the best first, only for pilots who
// may carry a weapon with marks)
// and optionally
// power (share of the full damage), onBlast(position, strength) (the ship was
// caught in its own explosion), onHit(target), onFire(weapon), onReady(),
// onDenied() (a trigger was pulled before its weapon is ready),
// onNews(index, news, shot) (see news.js, `index` tells which weapon it is),
// isShow (the shots are only seen, because another computer decides what they
// do to ships and terrain: call `mimic` and `follow` instead of `update`)
export function createWeapons(options) {
  const { ship, stage } = options;
  const { power = 1, onFire = ignore, onReady = ignore } = options;
  const { onNews = ignore, onDenied = ignore, isShow = false } = options;
  const { physics } = ship;
  const visual = ship.rocket.userData.visualMesh;
  const gunnery = createGunnery({
    ship: ship,
    targets: options.targets,
    bystanders: options.bystanders,
    power: power,
    onHit: options.onHit || ignore,
    onBlast: options.onBlast || ignore,
    isShow: isShow,
  });
  const drift = new THREE.Vector3();
  const kit = {
    ship: ship,
    isShow: isShow,
    power: power,
    targets: options.targets,
    bystanders: options.bystanders,
    pursuit: options.pursuit,
    troopers: options.troopers,
    gunnery: gunnery,
    scene: stage.scene,
    world: stage.world,
    terrain: isShow ? UNTOUCHED : options.terrain,
    elements: stage.elements,
    bolts: stage.bolts,
    particles: stage.particles,
    lights: stage.lights,
    effects: options.effects,
    sounds: options.sounds,
    getLockedTarget: options.getLockedTarget,
    getAimedAt: options.getAimedAt,
    // How far the ship moves per step.
    getDrift: function () {
      return drift
        .copy(physics.state.velocity)
        .multiplyScalar(physics.movementScale);
    },
  };

  // `count` is what the report calls its shots, if other computers count them.
  function createSlot(weapon, count) {
    function tell(news, shot) {
      onNews(TOLD.indexOf(weapon), news, shot);
    }
    return {
      weapon: weapon,
      count: count,
      works: weapon.create(kit, tell),
      lastShotTime: Number.NEGATIVE_INFINITY,
      charge: 0,
      isLoading: false,
      // Whether its trigger has been held since a charged shot.
      isSpent: false,
      deniedTime: Number.NEGATIVE_INFINITY,
      refusedTime: Number.NEGATIVE_INFINITY,
    };
  }
  const gun = createSlot(GUN, 'gunShots');
  const drill = createSlot(DRILL_BEAM, 'drillShots');
  const foam = createSlot(FOAM_GUN, 'foamShots');
  const specials = SPECIALS.map(function (weapon) {
    return createSlot(weapon, 'specialShots');
  });
  const flares = createSlot(FLARES);
  const told = specials.concat(flares);
  const arsenal = [gun, drill, foam].concat(told);
  const tools = { flares, drill, foam };
  let carried = specials;
  let special = specials[0];
  // By the input that fires them.
  const triggers = { fire: gun, fireSpecial: special, ...tools };

  // Which triggers were held in the last step.
  const held = { fire: 0, fireSpecial: 0, flares: 0, drill: 0, foam: 0 };
  // Which of their signs are down. That of a weapon that charges comes up with the
  // shot, or whoever still holds the trigger wouldn't know that it has fired.
  const isDown = {};

  // What the crosshair and the weapon card show, about the special that is ready
  // where nothing else is said.
  const uiState = {
    carried: [],
    weapon: null,
    cooldownProgress: 1,
    // How far each is ready again, 0 to 1, and whether a press came too early.
    tools: {
      flares: { ready: 1, isRefused: false },
      drill: { ready: 1, isRefused: false },
      foam: { ready: 1, isRefused: false },
    },
    // How often each trigger was pulled and its weapon answered.
    pulls: { fire: 0, fireSpecial: 0, flares: 0, drill: 0, foam: 0 },
    held: held,
    isDown: isDown,
    // Of the drill beam.
    charge: 0,
    // The ships that the weapon has marked, each as often as shots follow it.
    marks: NO_MARKS,
    isMarking: false,
    isStreaming: false,
    fireDenied: false,
    specialRefused: false,
  };
  // What `mimic` needs at other computers: how many shots were fired, which
  // special is ready and how far the drill beam is charged.
  const report = {
    gunShots: 0,
    drillShots: 0,
    foamShots: 0,
    specialShots: 0,
    special: 0,
    charge: 0,
  };
  let recoil = 0;
  let streamSteps = 0;

  function shoot(slot, currentTime, thrust) {
    const { weapon, works } = slot;
    slot.lastShotTime = currentTime;
    slot.charge = 0;
    slot.isSpent = weapon.chargeMs > 0;
    const { count } = slot;
    if (count) report[count] = (report[count] + 1) & COUNT_MASK;
    gunnery.cause = weapon.label;
    works.fire();
    gunnery.kick(weapon.kick * (1 - BRACE * thrust));
    recoil = Math.max(recoil, weapon.recoil);
    onFire(weapon);
  }

  function pullTrigger(slot, currentTime, thrust) {
    const { fireIntervalMs, chargeMs = 0 } = slot.weapon;
    const { mark } = slot.works;
    const sinceShot = currentTime - slot.lastShotTime;
    const wait = fireIntervalMs - sinceShot;
    if (wait > 0) {
      const isEarly =
        wait >= FIRE_DENIED_MS && sinceShot >= FIRE_DENIED_GRACE_MS;
      if (isEarly) slot.deniedTime = currentTime;
      return;
    }
    if (mark) {
      mark();
      return;
    }
    slot.isSpent = false;
    if (chargeMs > 0) slot.charge += (STEP_SECONDS * 1000) / chargeMs;
    if (chargeMs === 0 || slot.charge >= 1) shoot(slot, currentTime, thrust);
  }

  // Tells once for each press whether it works or came too early. Whoever holds the
  // trigger after a shot waits for the next one.
  function answer(slot, trigger, inputs, currentTime) {
    if (inputs[trigger] && !held[trigger]) {
      slot.isSpent = false;
      if (slot.deniedTime === currentTime) {
        slot.refusedTime = currentTime;
        onDenied();
      } else uiState.pulls[trigger]++;
    }
    // A press goes on through a freeze frame.
    if (!physics.state.hitStopActive) held[trigger] = inputs[trigger];
    isDown[trigger] = held[trigger] > 0 && !slot.isSpent;
  }

  function letGo(slot, currentTime, thrust) {
    slot.charge = 0;
    const { marks = NO_MARKS } = slot.works;
    const { active, hitStopActive } = physics.state;
    // A freeze frame lets go of the triggers, the pilot has not.
    if (marks.length === 0 || !active || hitStopActive) return;
    shoot(slot, currentTime, thrust);
  }

  // Returns how far a weapon has loaded, and tells when it is ready.
  function load(slot, currentTime) {
    const { fireIntervalMs } = slot.weapon;
    const progress = clamp01(
      (currentTime - slot.lastShotTime) / fireIntervalMs
    );
    const isLoading = progress < 1;
    if (slot.isLoading && !isLoading && fireIntervalMs > READY_SOUND_MS) {
      onReady();
    }
    slot.isLoading = isLoading;
    return progress;
  }

  function updateUiState(currentTime, isFiring) {
    const { weapon, works } = special;
    uiState.marks = works.marks || NO_MARKS;
    uiState.cooldownProgress = load(special, currentTime);
    const canMark = works.mark && uiState.cooldownProgress >= 1;
    uiState.isMarking = uiState.marks.length > 0 || (isFiring && canMark);
    for (const id in tools) {
      const { refusedTime } = tools[id];
      uiState.tools[id].ready = load(tools[id], currentTime);
      uiState.tools[id].isRefused = currentTime - refusedTime < REFUSED_MS;
    }
    uiState.charge = drill.charge;
    uiState.isStreaming = isFiring && weapon.isStream === true;
    uiState.fireDenied = currentTime - special.deniedTime < FIRE_DENIED_MS;
    uiState.specialRefused = currentTime - special.refusedTime < REFUSED_MS;
  }

  // The hull jumps back, throws its nose up and settles. Only the picture
  // does, so that the next shot still goes where the crosshair is.
  function updateRecoil() {
    visual.position.z -= recoil;
    visual.rotation.x -= recoil * 0.09;
    recoil *= 0.86;
    if (recoil < 0.01) recoil = 0;
  }

  // Once per physics step.
  function update(inputs, currentTime) {
    gunnery.aim();
    for (const trigger in triggers) {
      const slot = triggers[trigger];
      if (inputs[trigger]) pullTrigger(slot, currentTime, inputs.thrust);
      else letGo(slot, currentTime, inputs.thrust);
      answer(slot, trigger, inputs, currentTime);
    }
    for (const { weapon, works, charge } of arsenal) {
      gunnery.cause = weapon.label;
      works.update(charge);
    }
    updateRecoil();
    updateUiState(currentTime, inputs.fireSpecial > 0);
    report.special = specials.indexOf(special);
    report.charge = drill.charge;
  }

  // Fires the next shot that `theirs` is ahead of our own report.
  function repeatShot(slot, theirs) {
    const { count } = slot;
    const missed = (theirs[count] - report[count]) & COUNT_MASK;
    if (missed === 0) return false;
    if (missed > MOST_MISSED) {
      report[count] = theirs[count];
      return false;
    }
    report[count] = (report[count] + 1) & COUNT_MASK;
    // Shots that live on begin when it is told.
    if (!slot.works.follow) slot.works.fire();
    recoil = Math.max(recoil, slot.weapon.recoil);
    return true;
  }

  // Once per physics step, for a ship that somebody flies at another computer:
  // fires the shots that are in the report of its weapons.
  function mimic(theirs) {
    gunnery.aim();
    if (specials[theirs.special]) choose(specials[theirs.special]);
    drill.charge = theirs.charge;
    repeatShot(gun, theirs);
    repeatShot(drill, theirs);
    repeatShot(foam, theirs);
    if (repeatShot(special, theirs)) streamSteps = STREAM_STEPS;
    else if (streamSteps > 0) streamSteps--;
    uiState.isStreaming = streamSteps > 0 && special.weapon.isStream === true;
    for (const { works, charge } of arsenal) works.update(charge);
    updateRecoil();
  }

  function choose(slot) {
    if (special === slot) return;
    special.charge = 0;
    special = slot;
    triggers.fireSpecial = slot;
    slot.isLoading = false;
    uiState.weapon = slot.weapon;
  }

  function findSpecial(id) {
    return specials.find(function ({ weapon }) {
      return weapon.id === id;
    });
  }

  function carry(slots) {
    carried = slots;
    uiState.carried = slots.map(function ({ weapon }) {
      return weapon;
    });
    if (!carried.includes(special)) choose(carried[0]);
    uiState.weapon = special.weapon;
  }
  carry(specials);

  return {
    uiState: uiState,
    report: report,
    update: update,
    mimic: mimic,
    // Shows what has become of a shot that was fired at another computer.
    follow: function (index, news, shot) {
      const slot = told[index];
      if (slot && slot.works.follow) slot.works.follow(news, shot);
    },
    // The ship is destroyed, and its explosion hurts the opponents around it.
    explode: function () {
      const { strength, radius, damage, force } = WRECK;
      const { position } = ship.rocket;
      options.sounds.shipExplosion(position);
      stage.world.onExplosion(position, strength);
      gunnery.cause = 'KAMIKAZE';
      gunnery.blast(position, radius, damage / power, force);
    },
    // Takes all shots away that live on.
    clear: function () {
      for (const { works } of told) if (works.clear) works.clear();
    },
    // Once per frame. `progress` 0..1 leads from the previous step to the last.
    draw: function (progress) {
      for (const { works } of arsenal) if (works.draw) works.draw(progress);
    },
    // The ids of the specials that the ship carries from here on.
    setSpecials: function (ids) {
      carry(ids.map(findSpecial));
    },
    cycleSpecial: function (direction) {
      const { length } = carried;
      const index = carried.indexOf(special) + direction;
      choose(carried[(index + length) % length]);
    },
    setSpecial: function (id) {
      choose(findSpecial(id));
    },
    // Takes the next special in place of the one that is ready. It has to load
    // first.
    swapSpecial: function (currentTime) {
      const { length } = specials;
      let index = specials.indexOf(special);
      let slot;
      do {
        index = (index + 1) % length;
        slot = specials[index];
        if (slot === special) return;
      } while (carried.includes(slot));
      slot.lastShotTime = currentTime;
      const others = carried.map(function (other) {
        return other === special ? slot : other;
      });
      choose(slot);
      carry(others);
    },
  };
}
