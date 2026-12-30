import { Matrix4, Vector3 } from 'three';
import { clamp, clamp01, lerp } from '../math.js';

// Exponential ramps can't reach zero, so a silent gain rests here.
const SILENCE = 0.0001;
const NOISE_SECONDS = 4;
// The end of the noise fades into its start, or the loop would click.
const NOISE_SEAM_SECONDS = 0.1;
const TUNNEL = { seconds: 0.9, firstWall: 0.014, walls: 6, damping: 0.3 };
const HALL = { seconds: 4.4, firstWall: 0.07, walls: 7, damping: 0.45 };
// The highest pitch that gets through in air and under water, in Hz.
const OPEN_AIR = 20000;
const UNDER_WATER = 1000;
// The music follows the flight and never covers it.
const MUSIC_VOLUME = 0.15;
// So many sounds can come from places of their own at a time.
const PLACES = 20;
// How much of the engine and of the signals the level answers.
const LOOP_ECHO = 0.16;
const SIGNAL_ECHO = 0.12;
// What rock lets through, in Hz and as a share.
const MUFFLED_PITCH = 480;
const MUFFLED = 0.35;
const MUFFLED_ECHO = 0.5;
// How far sounds and their echo lean to their side. The panner alone hardly
// moves the low notes, and blasts are mostly low.
const LEAN = 0.45;
// Sounds closer than this play at full volume.
const NEAR = 30;
const EAR_SHOT = 460;
const INAUDIBLE = 0.02;
// Engine and ambience stay well below shots and blasts.
const LOOP_VOLUME = 0.4;

function createNoise(context, isBrown) {
  const length = Math.floor(context.sampleRate * NOISE_SECONDS);
  const seam = Math.floor(context.sampleRate * NOISE_SEAM_SECONDS);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length + seam; i++) {
    const white = Math.random() * 2 - 1;
    // Brown noise: white noise that drifts, all rumble and no hiss.
    last = (last + 0.02 * white) / 1.02;
    const value = isBrown ? last * 3.5 : white;
    if (i < length) {
      data[i] = value;
      continue;
    }
    const fade = (i - length) / seam;
    data[i - length] =
      value * Math.sqrt(1 - fade) + data[i - length] * Math.sqrt(fade);
  }
  return buffer;
}

// The reply of a room: first some separate walls, then a dark tail.
function createResponse(context, room) {
  const { seconds, firstWall, walls, damping } = room;
  const { sampleRate } = context;
  const length = Math.floor(sampleRate * seconds);
  const buffer = context.createBuffer(2, length, sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let dull = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      dull += (Math.random() * 2 - 1 - dull) * (0.5 - damping * t);
      data[i] = dull * Math.pow(1 - t, 3.2);
    }
    for (let wall = 0; wall < walls; wall++) {
      const at = Math.floor(
        firstWall * (1 + wall * 1.1 + Math.random() * 0.6) * sampleRate
      );
      data[at] += (1 - wall / 8) * (wall % 2 === channel ? 1.6 : 0.7);
    }
  }
  return buffer;
}

// Rounds off peaks instead of clipping them.
function createSoftClip(context) {
  const shaper = context.createWaveShaper();
  shaper.oversample = '2x';
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 512 - 1) * 1.25;
    curve[i] = Math.tanh(x);
  }
  shaper.curve = curve;
  return shaper;
}

// The mixing desk behind all sound effects.
//
// effects   one-shot sounds at the ear, with echo
// loops     engine and ambience; step back for a moment when `duck` is called
// signals   beeps for the player, nearly dry
// music     apart from all that, so that blasts don't pull it down
//
// `echo` 0..1 is how much the level answers. `isBlocked(from, to)` tells
// whether there is rock between two places.
export function createMixer(context, echo, isBlocked) {
  const output = context.createDynamicsCompressor();
  output.threshold.value = -16;
  output.knee.value = 14;
  output.ratio.value = 5;
  output.attack.value = 0.004;
  output.release.value = 0.22;
  // Sounds and music together must not go over full volume, or they crackle.
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -4;
  limiter.knee.value = 4;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  limiter.connect(context.destination);
  const sounds = addGain(1, limiter);
  // These close under water.
  const surfaces = [createSurface(), createSurface()];
  output.connect(surfaces[0]).connect(createSoftClip(context)).connect(sounds);
  const music = addGain(0, surfaces[1]);
  surfaces[1].connect(limiter);

  function createSurface() {
    const surface = context.createBiquadFilter();
    surface.frequency.value = OPEN_AIR;
    return surface;
  }

  function addGain(volume, destination) {
    const gain = context.createGain();
    gain.gain.value = volume;
    gain.connect(destination);
    return gain;
  }

  // The echo of a tunnel and of a hall, and separate calls from the far walls
  // of a hall. `listen` blends them.
  const room = context.createGain();
  function addEcho(node) {
    const volume = addGain(0, output);
    room.connect(node).connect(volume);
    return volume.gain;
  }
  function createConvolver(response) {
    const convolver = context.createConvolver();
    convolver.buffer = createResponse(context, response);
    return convolver;
  }
  const tunnelEcho = addEcho(createConvolver(TUNNEL));
  const hallEcho = addEcho(createConvolver(HALL));
  const call = context.createDelay(1);
  call.delayTime.value = 0.3;
  const callColor = context.createBiquadFilter();
  callColor.frequency.value = 1100;
  call.connect(callColor).connect(addGain(0.38, call));
  const callEcho = addEcho(call);

  const effects = context.createGain();
  const placed = addGain(0.8, output);
  effects.connect(placed);
  effects.connect(room);
  const signals = addGain(0.5, output);
  signals.connect(addGain(SIGNAL_ECHO, room));
  const loops = addGain(LOOP_VOLUME, output);
  loops.connect(addGain(LOOP_ECHO, room));
  // Where the echo of sounds that go on somewhere else is mixed.
  const loopRoom = addGain(LOOP_VOLUME, room);

  const noises = {
    white: createNoise(context, false),
    brown: createNoise(context, true),
  };
  const running = {};
  // One for each camera that listens.
  const ears = [];
  const offset = new Vector3();
  const place = { distance: 0, volume: 0, echo: 0, brightness: 0 };

  function nearestEar(position) {
    let nearest = ears[0];
    for (const ear of ears) {
      if (
        ear.position.distanceToSquared(position) <
        nearest.position.distanceToSquared(position)
      ) {
        nearest = ear;
      }
    }
    return nearest;
  }

  function distanceTo(position) {
    return nearestEar(position).position.distanceTo(position);
  }

  // Where a sound at `position` is for the nearest listener. `offset` is the way
  // there as the camera sees it. The result is valid until the next call.
  function locate(position) {
    const ear = nearestEar(position);
    offset.copy(position).applyMatrix4(ear.fromWorld);
    const distance = offset.length();
    const reach = Math.max(0, distance - NEAR);
    const nearness = clamp01(1 - distance / EAR_SHOT);
    place.distance = distance;
    place.volume = nearness / (1 + reach / 55);
    // The farther away, the more of a sound comes from the walls.
    place.echo = nearness / (1 + reach / 170);
    // Air swallows the high notes first.
    place.brightness = clamp(19000 * Math.exp(-reach / 90), 350, 19000);
    if (distance > NEAR && nearness > 0 && isBlocked(ear.position, position)) {
      place.volume *= MUFFLED;
      place.echo *= MUFFLED_ECHO;
      place.brightness = Math.min(place.brightness, MUFFLED_PITCH);
    }
    return place;
  }

  // Two ears hear a direction by what the head does to a sound, which works on
  // any pair of headphones.
  function createChannel(dryBus, echoBus) {
    const filter = context.createBiquadFilter();
    const panner = context.createPanner();
    panner.panningModel = 'HRTF';
    // `locate` does the distance.
    panner.rolloffFactor = 0;
    const lean = context.createStereoPanner();
    const dry = addGain(0, dryBus);
    const wet = addGain(0, echoBus);
    filter.connect(lean).connect(panner).connect(dry);
    lean.connect(wet);
    return { filter: filter, lean: lean, panner: panner, dry: dry, wet: wet };
  }

  // Panners are dear, and a fight has dozens of sounds per second, so these are
  // used in turn.
  const channels = [];
  let turn = 0;
  function nextChannel() {
    turn = (turn + 1) % PLACES;
    if (!channels[turn]) channels[turn] = createChannel(placed, room);
    return channels[turn];
  }

  // The input for a one-shot sound at `position`, or null when it is too far
  // away to be heard. Without a position it plays right at the ear.
  function at(position) {
    if (!position) return effects;
    const { distance, volume, echo: reply, brightness } = locate(position);
    if (reply < INAUDIBLE) return null;
    if (distance < NEAR) return effects;
    const { filter, lean, panner, dry, wet } = nextChannel();
    filter.frequency.value = brightness;
    lean.pan.value = (LEAN * offset.x) / distance;
    panner.positionX.value = offset.x / distance;
    panner.positionY.value = offset.y / distance;
    panner.positionZ.value = offset.z / distance;
    dry.gain.value = volume;
    wet.gain.value = reply;
    return filter;
  }

  // A place in the world that moves, for a sound that goes on.
  function createSpot() {
    const { filter, lean, panner, dry, wet } = createChannel(loops, loopRoom);
    return {
      input: filter,
      moveTo: function (position) {
        const { distance, volume, echo: reply, brightness } = locate(position);
        const size = Math.max(distance, 1);
        glide(filter.frequency, brightness, 0.12);
        glide(lean.pan, (LEAN * offset.x) / size);
        glide(panner.positionX, offset.x / size);
        glide(panner.positionY, offset.y / size);
        glide(panner.positionZ, offset.z / size);
        glide(dry.gain, volume, 0.12);
        glide(wet.gain, reply * 0.6, 0.12);
      },
    };
  }

  function glide(param, value, seconds = 0.06) {
    param.setTargetAtTime(value, context.currentTime, seconds);
  }

  function shape(destination, start, volume, attack, seconds) {
    const gain = context.createGain();
    const peak = Math.max(SILENCE * 2, volume);
    gain.gain.setValueAtTime(SILENCE, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(SILENCE, start + seconds);
    gain.connect(destination);
    return gain;
  }

  // A burst of noise. sound: { from, to (filter in Hz), volume, seconds } and
  // optionally filter, q, attack, delay, noise
  function hiss(destination, sound) {
    const { filter = 'lowpass', q = 0.7, noise = 'white' } = sound;
    const { attack = 0.003, delay = 0, seconds, volume } = sound;
    const start = context.currentTime + delay;
    const source = context.createBufferSource();
    source.buffer = noises[noise];
    source.loop = true;
    const color = context.createBiquadFilter();
    color.type = filter;
    color.Q.value = q;
    color.frequency.setValueAtTime(sound.from, start);
    color.frequency.exponentialRampToValueAtTime(sound.to, start + seconds);
    source
      .connect(color)
      .connect(shape(destination, start, volume, attack, seconds));
    source.start(start, Math.random() * (NOISE_SECONDS - 0.1));
    source.stop(start + seconds);
  }

  // A note that glides. sound: { from, to (Hz), volume, seconds } and
  // optionally wave, attack, delay
  function tone(destination, sound) {
    const { wave = 'sine', attack = 0.003, delay = 0 } = sound;
    const { seconds, volume } = sound;
    const start = context.currentTime + delay;
    const oscillator = context.createOscillator();
    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(sound.from, start);
    oscillator.frequency.exponentialRampToValueAtTime(
      sound.to,
      start + seconds
    );
    oscillator.connect(shape(destination, start, volume, attack, seconds));
    oscillator.start(start);
    oscillator.stop(start + seconds);
  }

  // Endless noise, shared by everything that goes on.
  function getNoise(name) {
    if (!running[name]) {
      const source = context.createBufferSource();
      source.buffer = noises[name];
      source.loop = true;
      source.start();
      running[name] = source;
    }
    return running[name];
  }

  // A silent chain for a sound that goes on: source, filter, gain. Returns the
  // params to play it with.
  function addLoop(destination, source, type, frequency, q) {
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = context.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(destination);
    return { cutoff: filter.frequency, volume: gain.gain };
  }

  function createOscillator(wave, frequency) {
    const oscillator = context.createOscillator();
    oscillator.type = wave;
    oscillator.frequency.value = frequency;
    oscillator.start();
    return oscillator;
  }

  // Pulls engine and ambience down for a moment, so that a big sound has room.
  function duck(amount, seconds) {
    const now = context.currentTime;
    loops.gain.cancelScheduledValues(now);
    loops.gain.setTargetAtTime(LOOP_VOLUME * (1 - amount), now, 0.015);
    loops.gain.setTargetAtTime(LOOP_VOLUME, now + 0.1, seconds / 2);
  }

  function setLoopsAudible(isAudible) {
    loops.gain.cancelScheduledValues(context.currentTime);
    glide(loops.gain, isAudible ? LOOP_VOLUME : 0, 0.05);
    glide(loopRoom.gain, isAudible ? LOOP_VOLUME : 0, 0.05);
  }

  function setSoundsAudible(isAudible) {
    glide(sounds.gain, isAudible ? 1 : 0, 0.03);
  }

  function setMusicAudible(isAudible, share = 1) {
    glide(music.gain, isAudible ? MUSIC_VOLUME * share : 0, 0.3);
  }

  // cameras: those of the players who listen, always as many
  // space: `size` 0 in a tunnel .. 1 in a hall, `closed` 0 under the open sky
  // .. 1 in a cave
  function listen(cameras, space, isUnderWater) {
    for (const { frequency } of surfaces) {
      glide(frequency, isUnderWater ? UNDER_WATER : OPEN_AIR, 0.05);
    }
    cameras.forEach(function ({ matrixWorld }, i) {
      if (!ears[i]) {
        ears[i] = { position: new Vector3(), fromWorld: new Matrix4() };
      }
      ears[i].position.setFromMatrixPosition(matrixWorld);
      ears[i].fromWorld.copy(matrixWorld).invert();
    });
    const { size, closed } = space;
    const reply = echo * lerp(0.4, 1, closed);
    glide(tunnelEcho, 1.1 * reply * (1 - size), 0.4);
    glide(hallEcho, reply * lerp(0.35, 1, size), 0.4);
    glide(callEcho, 0.4 * reply * size, 0.4);
    // Slowly, because a delay that changes bends the pitch.
    glide(call.delayTime, lerp(0.16, 0.42, size), 3);
  }

  return {
    context: context,
    signals: signals,
    loops: loops,
    music: music,
    at: at,
    distanceTo: distanceTo,
    createSpot: createSpot,
    hiss: hiss,
    tone: tone,
    glide: glide,
    getNoise: getNoise,
    addLoop: addLoop,
    createOscillator: createOscillator,
    createSoftClip: function () {
      return createSoftClip(context);
    },
    duck: duck,
    setLoopsAudible: setLoopsAudible,
    setSoundsAudible: setSoundsAudible,
    setMusicAudible: setMusicAudible,
    listen: listen,
    ears: ears,
  };
}
