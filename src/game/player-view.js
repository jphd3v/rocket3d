import { clamp01, lerp } from '../math.js';
import { createTargetingHud } from '../targeting-hud.js';
import { createTargeting } from '../targeting.js';
import { createCameraRig } from './camera-rig.js';
import { VIEW } from './camera-view.js';
import { createHearing } from './hearing.js';
import { createHeat } from './heat.js';
import { createImpact } from './impact.js';
import { createPoseBlend } from './pose-blend.js';
import { createScreenFeel } from './screen-feel.js';
import { createTension } from './tension.js';
import { createViewPanel } from './view-panel.js';

// How many degrees the view widens, in a surge of speed and per weapon kick.
const SURGE_FOV = 9;
const RECOIL_FOV = 3;
// Explosions farther away than this are not felt.
const EXPLOSION_REACH = 320;
// How far away missiles and those who lock on worry the pilot least.
const THREAT_REACH = 180;
const LEAST_THREAT = { lock: 0.6, missile: 0.1 };
// How fast rock in front of the ship turns see-through and solid again.
const PEEK_FOLLOW = 0.2;
// A gamepad that connects while another program is in front can speak a format
// that the browser doesn't read, and the game never hears of it.
const SILENT_GAMEPAD =
  '\nNo answer? Turn it off, and on again with the game in front';

// What the pilot of a ship sees, hears and feels: the camera that follows it,
// the instruments and marks on the picture, and what shakes and tints it. It
// only watches the ship, except that it tells what the pilot has locked on.
//
// options: ship (from player-ship.js), camera, index and count (of the pictures
// that stand side by side), others (all other ships), bases (see bases.js, or
// null), stage, splashes, pursuit (see weapons/pursuit.js), sounds
export function createPlayerView(options) {
  const { ship, camera, index, count, stage, splashes } = options;
  const { others, pursuit, sounds } = options;
  const { rocket, physics, turbo, weapons } = ship;
  const { world, elements } = stage;
  const { state } = physics;
  const { moodAt } = world.level;
  const seen = stage.addView({ ship: ship, camera: camera, index: index });
  const impact = createImpact();
  const rig = createCameraRig(camera, rocket, world);
  const blend = createPoseBlend(camera, 8);
  const feel = createScreenFeel(camera, seen.picture);
  const panel = createViewPanel(ship, index, count);
  const targeting = createTargeting({
    player: ship,
    others: others,
    bases: options.bases,
    world: world,
    camera: camera,
    sounds: sounds,
    pursuit: pursuit,
    findAim: rig.findAim,
  });
  ship.aimedAt = targeting.ring.ships;
  const hud = createTargetingHud(targeting, panel.canvas);
  const hearing = createHearing(world);
  const heat = createHeat(ship);
  const updateTension = createTension(ship, hearing.isBlocked);
  // What the sounds follow, see audio/index.js.
  const heard = {
    camera: camera,
    ship: { throttle: 0, turbo: 0, speed: 0, fire: 0, charge: 0 },
    around: {
      brush: 0,
      gust: 0,
      falls: 0,
      lava: 0,
      pull: 0,
      rain: 0,
      under: 0,
    },
    spots: hearing.spots,
    space: hearing.space,
    tension: 0,
    heat: 0,
    mood: 'open',
  };
  let hasFlown = false;

  // 1 right here, 0 where explosions are no longer felt.
  function closenessOf(position) {
    return clamp01(1 - position.distanceTo(rocket.position) / EXPLOSION_REACH);
  }

  function threatOf(position, least) {
    const distance = position.distanceTo(rocket.position);
    return lerp(1, least, clamp01(distance / THREAT_REACH));
  }

  // The new place shows in full detail right away.
  function arrive() {
    world.lastLodTime = Number.NEGATIVE_INFINITY;
  }

  ship.onPortal = function (passage) {
    elements.follow(passage, ship, camera);
    blend.carryOver(passage);
    rig.carryOver(passage.turn);
    arrive();
    feel.kick(SURGE_FOV);
    impact.shake(0.3);
  };
  ship.onSurge = function () {
    feel.kick(SURGE_FOV);
    impact.shake(0.35);
  };
  ship.onBump = impact.hit;
  ship.onBlast = function (position, strength) {
    if (rig.view.current !== VIEW.THIRD_PERSON) return;
    rig.knock(position, strength);
    impact.hit(strength);
  };
  ship.onFire = function (weapon) {
    impact.shake(weapon.shake);
    feel.kick(weapon.kick * RECOIL_FOV);
  };
  ship.onRespawn = function () {
    rig.reset();
    arrive();
  };

  // Tells a pilot without a gamepad how to fly.
  function updateNote({ gamepad, hasKeyboard, thrust }) {
    if (thrust > 0) hasFlown = true;
    let text = '';
    if (!gamepad && !hasKeyboard) text = 'Press a button on a gamepad';
    else if (!gamepad && !hasFlown) {
      text = 'Fly with the keyboard, or press a button on a gamepad';
    }
    if (text) text += SILENT_GAMEPAD;
    panel.setNote(text);
  }

  // What is around the ship, and how it flies.
  function listen() {
    const { around } = heard;
    const { position } = rocket;
    hearing.update(position);
    heard.tension = updateTension();
    heard.heat = heat.update();
    if (moodAt) heard.mood = moodAt(position.x, position.z);
    around.brush = ship.brush;
    around.gust = ship.air;
    around.pull = ship.pull;
    around.falls = Math.max(
      splashes.roarAt(position),
      elements.roarAt(position)
    );
    around.lava = splashes.heatAt(position);
    around.rain = elements.rainAt(position);
    around.under = seen.isUnderWater ? 1 : 0;

    const { uiState } = weapons;
    heard.ship.throttle = ship.actions.thrust;
    heard.ship.turbo = turbo.power;
    heard.ship.speed = state.velocity.length();
    heard.ship.fire = uiState.isStreaming ? 1 : 0;
    heard.ship.charge = uiState.charge;
    sounds.updateHullWarning(state.health);
  }

  // What missiles do to the pilot's nerves, each 0 for nothing to 1 for close: a
  // ship that locks on, and one in the air.
  const threat = { lock: 0, missile: 0 };

  function isLockingOnUs({ lock, pilot }) {
    if (pilot) return pilot.lock > 0 && pilot.target === ship;
    return lock === ship;
  }

  function updateThreat() {
    const missile = pursuit.findMissile(ship);
    threat.missile = missile
      ? threatOf(missile.position, LEAST_THREAT.missile)
      : 0;
    threat.lock = 0;
    for (const other of others) {
      if (!isLockingOnUs(other)) continue;
      const { position } = other.rocket;
      threat.lock = Math.max(
        threat.lock,
        threatOf(position, LEAST_THREAT.lock)
      );
    }
  }

  return {
    ship: ship,
    threat: threat,
    impact: impact,
    heard: heard,
    isBlocked: hearing.isBlocked,
    // Which way the camera looks, see camera-view.js.
    angle: rig.view,
    // Something at `position` shakes the ground. Returns how close it is, 0 for
    // out of reach.
    shake: function (position, amount) {
      const closeness = closenessOf(position);
      impact.shake(amount * closeness);
      return closeness;
    },
    // The ship has hit another one or, with null, a trooper.
    markHit: function (target, currentTime) {
      heat.add(target ? 0.1 : 0.03);
      if (hud.markHit(target, false, currentTime)) sounds.hitMarker();
    },
    // A ship was destroyed, maybe this one or by this one.
    witness: function (victim, currentTime) {
      const { attacker, post } = victim.physics.state;
      if (victim === ship) rig.startDeath(currentTime);
      else if (attacker === ship && !post) {
        heat.add(0.4);
        hud.markHit(null, true, currentTime);
        sounds.kill();
      }
      if (closenessOf(victim.rocket.position) > 0) impact.finish();
    },
    // Once per frame, before the physics steps. `steps` see camera-view.js.
    update: function (inputs, steps) {
      rig.update(inputs, steps);
      panel.showControls(inputs.gamepad);
      if (count > 1) updateNote(inputs);
    },
    // Before every physics step.
    remember: blend.remember,
    // After every physics step.
    step: function (currentTime) {
      listen();
      if (ship.pull > 0.3) impact.shake(ship.pull * 0.006);
      rig.step(state, currentTime);
      seen.peek += ((rig.isHidden() ? 1 : 0) - seen.peek) * PEEK_FOLLOW;
      if (seen.peek < 0.01) seen.peek = 0;
    },
    // Before drawing. `progress` 0..1 leads from the previous step to the last.
    draw: function (progress, deltaSeconds) {
      blend.apply(rig.hasCut() ? 1 : progress);
      impact.applyTo(camera);
      feel.update(state, turbo.power, impact.frame, deltaSeconds);
    },
    drawHud: function (currentTime, deltaSeconds, isHudOn, isCrosshairOn) {
      updateThreat();
      panel.update(currentTime, threat.missile > 0);
      if (rig.view.current === VIEW.OBSERVER) {
        targeting.reset();
        ship.lock = null;
        hud.setVisible(false);
        return;
      }
      targeting.update(hud.size, currentTime, deltaSeconds);
      ship.lock = targeting.isLocked ? targeting.focus.ship : null;
      hud.setVisible(isHudOn || isCrosshairOn);
      hud.draw(weapons.uiState, isHudOn, currentTime);
    },
    setHudVisible: hud.setVisible,
    // After drawing.
    restore: blend.restore,
  };
}
