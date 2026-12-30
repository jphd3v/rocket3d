import { PHASE } from '../game/match.js';
import { clamp01, lerp } from '../math.js';
import { createAmbience } from './ambience.js';
import {
  createChargeSound,
  createEngineSound,
  createFireSound,
} from './engine-sound.js';
import { createMixer } from './mixer.js';
import {
  createMusic,
  isMusicWanted,
  makeInstruments,
  TITLE_SITUATION,
  wantMusic,
} from './music/index.js';
import { createSignals, createSounds } from './sounds.js';
import { keepAwake } from './wake.js';

const LOOP_UPDATE_MS = 40;
const MUSIC_WRITE_MS = 100;
// The music while the level is built, as a share of its usual volume.
const PRELUDE_VOLUME = 0.45;
// Longer than the shaders take to build, when nothing else runs.
const PRELUDE_AHEAD_SECONDS = 4;
const COLLISION_GAP_MS = 140;
const LOCK_PING_INTERVAL_MAX = 1200;
const LOCK_PING_INTERVAL_MIN = 350;
const MISSILE_BEEP_INTERVAL_MAX = 260;
const MISSILE_BEEP_INTERVAL_MIN = 85;
// A flight speed that sounds as fast as it gets.
const LOUD_SPEED = 5.5;
// The share per update that the last seconds of flight have in the music.
const PACE_SHARE = 0.012;
const STORM_DREAD = 0.5;
// How closed a place has to be for the music of caves, and to leave it again.
const CAVE = { enter: 0.8, leave: 0.5 };
// How far the engines of two players lean to the side of their picture.
const SEAT_LEAN = 0.45;

// Everything that is around any of the players. The echo of the place and its
// small sounds can only be those of one, so they are the first one's.
function createSurroundings(players) {
  const { around, spots, space } = players[0];
  const all = {
    around: Object.assign({}, around),
    spots: spots,
    space: space,
    tension: 0,
    heat: 0,
    hasMusic: false,
    // Under water it is only muffled when nobody is above.
    isUnderWater: false,
  };
  return function (hasMusic) {
    for (const name in around) {
      all.around[name] = 0;
      for (const player of players) {
        all.around[name] = Math.max(all.around[name], player.around[name]);
      }
    }
    all.tension = 0;
    all.heat = 0;
    all.isUnderWater = true;
    for (const player of players) {
      all.tension = Math.max(all.tension, player.tension);
      all.heat = Math.max(all.heat, player.heat);
      if (player.around.under === 0) all.isUnderWater = false;
    }
    all.around.under = all.isUnderWater ? 1 : 0;
    all.hasMusic = hasMusic;
    return all;
  };
}

// Tells the music what is going on. Returns a function to call with every
// update.
function createDirector(player) {
  const state = {
    mood: 'open',
    pace: 0,
    heat: 0,
    dread: 0,
    rain: 0,
    isFinale: false,
    isOver: false,
  };
  let isInCave = false;
  return function (speed, { tension, heat, around, space }, match) {
    state.pace = lerp(state.pace, speed, PACE_SHARE);
    isInCave = space.closed > (isInCave ? CAVE.leave : CAVE.enter);
    state.mood = isInCave ? 'cave' : player.mood;
    state.isFinale = match !== null && match.isFinale();
    state.isOver = match !== null && match.phase === PHASE.OVER;
    state.heat = heat;
    // A storm that comes up is a threat as well.
    state.dread = Math.max(tension, STORM_DREAD * around.rain);
    state.rain = around.rain;
    return state;
  };
}

// All sounds of the game and its music, synthesized as they play. `ambience` is
// the level's, see ambience.js.
//
// Every one-shot sound of sounds.js is a method: `audio.shotgun(position)`.
// What goes on, such as the engine, follows `audio.update(state)`.
export function createAudioSystem(ambience) {
  const context = new AudioContext();
  let isEnabled = true;
  let hasMusic = isMusicWanted();
  let instruments = null;
  let music = null;
  let direct = null;
  let mainMixer = null;
  let desk = null;
  let updateTime = 0;
  let players = [];
  let cameras = [];
  let surround = null;
  let collisionTime = Number.NEGATIVE_INFINITY;
  let warningTime = Number.NEGATIVE_INFINITY;
  let lockPingTime = 0;
  let lockPingInterval = LOCK_PING_INTERVAL_MAX;
  let isHushed = false;
  let isBlocked = function () {
    return false;
  };
  // Whether anything has been audible yet.
  let hasSounded = false;

  // Where the engine of a player comes from: the middle for one who is alone.
  function createSeat(mixer, index) {
    if (players.length === 1) return mixer.loops;
    const seat = context.createStereoPanner();
    seat.pan.value = index === 0 ? -SEAT_LEAN : SEAT_LEAN;
    seat.connect(mixer.loops);
    return seat;
  }

  // The engine and the weapons of a player.
  function createShipSounds(mixer, index) {
    const seat = createSeat(mixer, index);
    const playEngine = createEngineSound(mixer, seat);
    const playFire = createFireSound(mixer, seat);
    const playCharge = createChargeSound(mixer, seat);
    let wasThrusting = false;
    return function (ship) {
      const isThrusting = ship.throttle > 0.3;
      playEngine(ship.throttle, ship.turbo, clamp01(ship.speed / LOUD_SPEED));
      playFire(ship.fire);
      playCharge(ship.charge);
      if (isThrusting && !wasThrusting) desk.sounds.ignite(ship.throttle);
      if (isThrusting || ship.throttle < 0.1) wasThrusting = isThrusting;
    };
  }

  // `isBlocked` may change later.
  function openMixer() {
    mainMixer = createMixer(context, ambience.echo, function (from, to) {
      return isBlocked(from, to);
    });
  }

  function createDesk() {
    if (!mainMixer) openMixer();
    const mixer = mainMixer;
    mixer.listen(cameras, players[0].space, false);
    const rivalSpot = mixer.createSpot();
    return {
      mixer: mixer,
      sounds: Object.assign(createSounds(mixer), createSignals(mixer)),
      playShips: players.map(function (player, i) {
        return createShipSounds(mixer, i);
      }),
      rivalSpot: rivalSpot,
      playRivalEngine: createEngineSound(mixer, rivalSpot.input),
      playRivalFire: createFireSound(mixer, rivalSpot.input),
      playAmbience: createAmbience(mixer, ambience),
    };
  }

  // Both go through one desk, which stands still when neither is wanted.
  function isWanted() {
    return isEnabled || hasMusic;
  }

  function isRunning() {
    if (!surround || context.state !== 'running') return false;
    if (!desk) {
      desk = createDesk();
      desk.mixer.setSoundsAudible(isEnabled);
      desk.mixer.setMusicAudible(hasMusic);
    }
    return true;
  }

  function isReady() {
    return isEnabled && isRunning();
  }

  function applyChoice() {
    if (isWanted()) context.resume();
    else context.suspend();
    if (!desk) return;
    desk.mixer.setSoundsAudible(isEnabled);
    desk.mixer.setMusicAudible(hasMusic && !isHushed);
  }

  // Quiet music until the flight begins.
  function playPrelude() {
    openMixer();
    mainMixer.setMusicAudible(hasMusic, PRELUDE_VOLUME);
    music = createMusic(context, mainMixer.music, instruments);
    music.follow(TITLE_SITUATION);
  }

  makeInstruments().then(function (made) {
    instruments = made;
  });
  setInterval(function () {
    if (context.state !== 'running') return;
    if (!mainMixer && instruments) playPrelude();
    if (music) music.write();
  }, MUSIC_WRITE_MS);

  function play(name) {
    return function (...details) {
      if (isReady()) desk.sounds[name](...details);
    };
  }

  keepAwake(context, isWanted);

  const audio = {
    isEnabled: function () {
      return isEnabled;
    },
  };
  for (const name of [
    'bullet',
    'shotgun',
    'missile',
    'swarm',
    'bouncer',
    'foam',
    'squelch',
    'bounce',
    'pop',
    'beam',
    'ricochet',
    'explosion',
    'shipExplosion',
    'turbo',
    'turboEmpty',
    'warp',
    'erupt',
    'heartbeat',
    'thunder',
    'splash',
    'sizzle',
    'crumble',
    'shatter',
    'crack',
    'thud',
    'crackle',
    'blackHole',
    'mine',
    'mineAlarm',
    'pistol',
    'cannon',
    'troopers',
    'chute',
    'yelp',
    'weaponSwitch',
    'weaponReady',
    'weaponDenied',
    'hitMarker',
    'kill',
    'repair',
    'lockAcquired',
    'lockLost',
    'mark',
    'flares',
    'tick',
    'pause',
    'unpause',
    'menuMove',
    'menuChange',
    'menuSelect',
    'menuBack',
    'menuLaunch',
  ]) {
    audio[name] = play(name);
  }

  audio.toggle = function () {
    // The key press that brings the sound to life doesn't also switch it off.
    if (!hasSounded) return;
    isEnabled = !isEnabled;
    applyChoice();
  };

  audio.isMusicOn = function () {
    return hasMusic;
  };
  audio.toggleMusic = function () {
    hasMusic = !hasMusic;
    wantMusic(hasMusic);
    applyChoice();
  };

  // Who listens: for each player { camera, ship { throttle, turbo, speed, fire,
  // charge }, around, spots, tension (see ambience.js), space (see mixer.js),
  // heat (see heat.js), mood (see music/material.js) }.
  // `speed` is the length of the ship's velocity, the other numbers are 0..1.
  // `update` reads them.
  audio.listenWith = function (listeners) {
    players = listeners;
    cameras = players.map(function ({ camera }) {
      return camera;
    });
    surround = createSurroundings(players);
    direct = createDirector(players[0]);
  };

  // Before the computer is too busy for a few seconds to go on with the music.
  audio.playOn = function () {
    if (music && context.state === 'running') {
      music.write(PRELUDE_AHEAD_SECONDS);
    }
  };

  // Silences the engine and the ambience until the next `update`, and the music
  // unless it is to play on.
  audio.hush = function (keepsMusic) {
    if (!desk) return;
    isHushed = true;
    desk.mixer.setLoopsAudible(false);
    if (!keepsMusic) desk.mixer.setMusicAudible(false);
  };

  // `check(from, to)` tells whether there is rock between two places, which
  // muffles what is heard.
  audio.hearRockWith = function (check) {
    isBlocked = check;
  };

  // For a window in the background.
  audio.suspend = function () {
    context.suspend();
  };
  audio.resume = function () {
    if (isWanted()) context.resume();
  };

  audio.collision = function (speed) {
    const now = performance.now();
    if (!isReady() || now - collisionTime < COLLISION_GAP_MS) return;
    collisionTime = now;
    desk.sounds.collision(speed);
  };

  // Once per frame. rival: { position, throttle, speed, fire } of the nearest,
  // match: from match.js, null while flying freely
  audio.update = function (rival, match) {
    const now = performance.now();
    if (now - updateTime < LOOP_UPDATE_MS || !isRunning()) return;
    updateTime = now;
    hasSounded = true;
    const surroundings = surround(
      hasMusic && music !== null && music.isPlaying()
    );
    let fastest = 0;
    const rivalSpeed = clamp01(rival.speed / LOUD_SPEED);
    if (isHushed) {
      isHushed = false;
      desk.mixer.setLoopsAudible(true);
      desk.mixer.setMusicAudible(hasMusic);
    }
    desk.mixer.listen(cameras, surroundings.space, surroundings.isUnderWater);
    players.forEach(function ({ ship }, i) {
      desk.playShips[i](ship);
      fastest = Math.max(fastest, clamp01(ship.speed / LOUD_SPEED));
    });
    desk.rivalSpot.moveTo(rival.position);
    desk.playRivalEngine(rival.throttle, 0, rivalSpeed);
    desk.playRivalFire(rival.fire);
    desk.playAmbience(fastest, surroundings);
    if (!music && instruments) {
      music = createMusic(context, desk.mixer.music, instruments);
    }
    if (music) music.follow(direct(fastest, surroundings, match));
  };

  // Beeps while the hull is close to breaking.
  audio.updateHullWarning = function (health) {
    if (health > 30 || !isReady()) return;
    const isCritical = health <= 15;
    const now = performance.now();
    if (now - warningTime < (isCritical ? 520 : 900)) return;
    warningTime = now;
    desk.sounds.hullWarning(isCritical);
  };

  // Pings while somebody locks on a player, and beeps while a missile follows one,
  // both 0 for not at all to 1 for very close. Faster and higher the closer it is.
  audio.updateMissileWarning = function (lock, missile) {
    if (lock === 0 && missile === 0) {
      lockPingTime = 0;
      lockPingInterval = LOCK_PING_INTERVAL_MAX;
      return;
    }
    const now = performance.now();
    if (missile > 0) {
      lockPingInterval = lerp(
        MISSILE_BEEP_INTERVAL_MAX,
        MISSILE_BEEP_INTERVAL_MIN,
        missile
      );
      // Doesn't wait for the rest of a ping.
      lockPingTime = Math.min(lockPingTime, now + lockPingInterval);
    } else {
      lockPingInterval = lerp(
        lockPingInterval,
        lerp(LOCK_PING_INTERVAL_MAX, LOCK_PING_INTERVAL_MIN, lock),
        0.1
      );
    }
    if (now < lockPingTime || !isReady()) return;
    lockPingTime = now + lockPingInterval;
    if (missile > 0) desk.sounds.missileBeep(missile);
    else desk.sounds.lockPing(lock);
  };

  return audio;
}
