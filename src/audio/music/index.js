import { clamp01, lerp } from '../../math.js';
import { storage } from '../../storage.js';
import { createConductor } from './conductor.js';
import {
  BAR,
  CALLS,
  CREEP,
  FIGURE_ACCENTS,
  FIGURES,
  FILL,
  PHRASE,
  ROUNDS,
  THEME,
} from './material.js';

// Parts that would get into the way of the theme.
const SINGING = new Set(['melody', 'second', 'round', 'guitar']);
const HITS = { X: 1, x: 0.75, o: 0.45, '-': 0.22 };
// Rows are handed to the sound card this long before they are heard, so that a
// slow frame leaves no hole in the music.
const AHEAD_SECONDS = 0.5;
const START_DELAY = 0.06;
// How fast the tempo follows, per row.
const TEMPO_SHARE = 0.05;
const RELEASE_SECONDS = 0.12;
const CHOICE_KEY = 'rocket3d.music';
const OFF = 'off';
const PAD_ATTACK = 0.25;
const PAD_RELEASE = 0.5;
// The loudness of the drums among each other.
const DRUMS = {
  kick: 52,
  snare: 56,
  clap: 50,
  tom: 58,
  hat: 72,
  openHat: 52,
};
// Rows later, volume and side of the echoes of a melody.
const ECHOES = [
  [3, 0.38, -0.55],
  [6, 0.22, 0.55],
];
// Vibrato of the held notes, in cents.
const VIBRATO = { rate: 5.4, depth: 9 };
// How deep the held chords step back under a kick.
const PUMP = 0.35;

// Before a flight, see conductor.js.
export const TITLE_SITUATION = {
  isTitle: true,
  mood: 'open',
  pace: 0.55,
  heat: 0.1,
  dread: 0,
  rain: 0,
  isFinale: false,
  isOver: false,
};

// Whether the player has left the music on.
export function isMusicWanted() {
  return storage.read(CHOICE_KEY) !== OFF;
}

export function wantMusic(isWanted) {
  storage.write(CHOICE_KEY, isWanted ? 'on' : OFF);
}

// The instruments take a second to make, away from the game.
export function makeInstruments() {
  return new Promise(function (resolve) {
    const worker = new Worker(
      new URL('./instruments.worker.js', import.meta.url),
      { type: 'module' }
    );
    worker.onmessage = function ({ data }) {
      worker.terminate();
      resolve(data);
    };
  });
}

// Plays the music of a flight on `destination`, made up as it goes: what
// happens decides about its tempo, its parts and its mood.
//
// instruments   from instruments.js
//
// `follow` tells it the situation, see conductor.js. `write()` has to be
// called a few times per second.
export function createMusic(context, destination, instruments) {
  const conduct = createConductor();
  const buffers = {};
  for (const instrument of instruments) {
    const { name, waves, rate } = instrument;
    const buffer = context.createBuffer(waves.length, waves[0].length, rate);
    waves.forEach(function (wave, i) {
      buffer.copyToChannel(wave, i);
    });
    buffers[name] = { ...instrument, buffer: buffer };
  }

  function addBus(target, pan = 0) {
    const gain = context.createGain();
    if (pan === 0) {
      gain.connect(target);
      return gain;
    }
    const panner = context.createStereoPanner();
    panner.pan.value = pan;
    gain.connect(panner).connect(target);
    return gain;
  }

  // Opens and closes with the speed.
  function addFilter(target) {
    const filter = context.createBiquadFilter();
    filter.Q.value = 0.5;
    filter.connect(target);
    return filter;
  }

  const drums = addBus(destination);
  const lows = addBus(destination);
  const padFilter = addFilter(destination);
  const pads = addBus(padFilter);
  const guitars = addBus(destination);
  const sparkFilter = addFilter(destination);
  const sparks = [addBus(sparkFilter, -0.4), addBus(sparkFilter, 0.4)];
  const voice = addBus(destination);
  const echoes = ECHOES.map(function ([, , pan]) {
    return addBus(destination, pan);
  });
  const vibrato = context.createOscillator();
  const vibratoDepth = context.createGain();
  vibrato.frequency.value = VIBRATO.rate;
  vibratoDepth.gain.value = VIBRATO.depth;
  vibrato.connect(vibratoDepth);
  vibrato.start();

  let state = null;
  let plan = null;
  let row = 0;
  let time = 0;
  let tempo = 0;

  // `volume` goes up to 64, as in the trackers of old. A looped instrument
  // sounds for `seconds`.
  function play(name, bus, at, volume, pitch, seconds, attack = 0.004) {
    const { buffer, pitch: ownPitch, isLooped } = buffers[name];
    const source = context.createBufferSource();
    const gain = context.createGain();
    const level = volume / 64;
    source.buffer = buffer;
    if (pitch !== undefined) {
      source.playbackRate.value = 2 ** ((pitch - ownPitch) / 12);
    }
    source.connect(gain).connect(bus);
    source.start(at);
    if (!isLooped) {
      gain.gain.value = level;
      return;
    }
    const release = name === 'pad' ? PAD_RELEASE : RELEASE_SECONDS;
    source.loop = true;
    if (bus === voice) {
      vibratoDepth.connect(source.detune);
      // The vibrato goes on and would hold on to every note.
      source.onended = function () {
        vibratoDepth.disconnect(source.detune);
      };
    }
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + attack);
    gain.gain.setValueAtTime(level, at + Math.max(attack, seconds));
    gain.gain.linearRampToValueAtTime(0, at + seconds + release);
    source.stop(at + seconds + release);
  }

  function getStep() {
    return 15 / tempo;
  }

  function pump() {
    // Not at once, which would click.
    pads.gain.setTargetAtTime(PUMP, time, 0.008);
    pads.gain.setTargetAtTime(1, time + 0.05, getStep());
  }

  function getChord() {
    const { theme, themeBar } = plan;
    if (theme) return THEME.chords[Math.floor(themeBar / theme.slowness)];
    return plan.phrase.chords[plan.bar];
  }

  // The note of a riff in this row, or null.
  function readRiff(riff) {
    const { root, third } = getChord();
    const step = riff[(row + (plan.bar % 2) * BAR) % riff.length];
    if (step === '.' || (plan.isBreath && row > 0)) return null;
    return root + { r: 0, t: third, f: 7, o: 12 }[step];
  }

  function playLine(notes, name, volume) {
    const note = notes[plan.bar * BAR + row];
    if (note) sing(name, volume, note.pitch, note.length);
  }

  function playTheme() {
    const { voices, slowness } = plan.theme;
    const note = THEME.melody[(plan.themeBar * BAR + row) / slowness];
    if (!note) return;
    const length = note.length * slowness;
    for (const { name, volume, shift } of voices) {
      sing(name, volume, note.pitch + shift, length);
    }
  }

  // A long note with its echoes.
  function sing(name, volume, pitch, length) {
    const seconds = length * getStep() - 0.02;
    play(name, voice, time, volume, pitch, seconds);
    ECHOES.forEach(function ([delay, share], i) {
      const at = time + delay * getStep();
      play(name, echoes[i], at, volume * share, pitch, seconds);
    });
  }

  // How each part of a layer plays a row, see scenes.js.
  const parts = {
    drums: function ({ beat, volume }) {
      const beatRow = row + (plan.bar % 2) * BAR;
      for (const name in beat) {
        const pattern = beat[name];
        const isFilling = plan.bar === PHRASE - 1 && row >= BAR / 2;
        let hit = pattern[beatRow % pattern.length];
        if (isFilling && (name === 'snare' || name === 'tom')) hit = FILL[row];
        else if (plan.isBreath && row > 0) hit = '.';
        const level = HITS[hit];
        if (!level) continue;
        play(name, drums, time, DRUMS[name] * volume * level);
        if (name === 'kick') pump();
      }
    },
    bass: function ({ riff, name, volume }) {
      const pitch = readRiff(riff);
      if (pitch !== null) play(name, lows, time, volume, pitch);
    },
    hook: function ({ name, volume, isCreeping }) {
      if (plan.isBreath && row > 0) return;
      // Its first two bars go with the chords of the theme.
      const bar = plan.theme ? plan.themeBar % THEME.chords.length : plan.bar;
      const { hook, isDark } = plan.mood;
      const note = (isCreeping && !isDark ? CREEP : hook)[bar * BAR + row];
      if (note) play(name, lows, time, volume, note.pitch);
    },
    chug: function ({ riff, volume }) {
      const pitch = readRiff(riff);
      if (pitch !== null) play('chug', guitars, time, volume, pitch + 12);
    },
    guitar: function ({ volume }) {
      if (row > 0) return;
      const { root } = getChord();
      play('guitar', guitars, time, volume, root + 12, BAR * getStep(), 0.01);
    },
    chords: function ({ volume, isSwelling }) {
      if (row > 0) return;
      const seconds = BAR * getStep();
      const attack = isSwelling ? seconds * 0.8 : PAD_ATTACK;
      for (const pitch of getChord().voices) {
        play('pad', pads, time, volume, pitch, seconds, attack);
      }
    },
    // The notes take turns on both sides.
    figure: function ({ volume }) {
      const step = FIGURES[plan.round % FIGURES.length][row];
      if (step === null) return;
      const { voices } = getChord();
      const pitch =
        voices[step % voices.length] +
        12 * Math.floor(step / voices.length) +
        (plan.mood.isDark ? 0 : 12);
      const accent = FIGURE_ACCENTS[row % FIGURE_ACCENTS.length];
      play(plan.mood.spark, sparks[row % 2], time, volume * accent, pitch);
    },
    round: function ({ volume }) {
      const note = ROUNDS[plan.round % ROUNDS.length][row];
      if (note) play('drop', sparks[0], time, volume, note.pitch);
    },
    melody: function ({ name = plan.mood.singer, volume }) {
      const { melody = CALLS[plan.round % CALLS.length] } = plan.phrase;
      playLine(melody, name, volume);
    },
    second: function ({ volume }) {
      if (plan.phrase.second) playLine(plan.phrase.second, 'reed', volume);
    },
  };

  function writeRow() {
    if (row === 0) {
      plan = conduct(state);
      tempo = tempo || plan.tempo;
      if (plan.isEntry) play('crash', drums, time, 34);
      if (plan.isRising) play('riser', drums, time, 18);
      if (plan.isBreath && plan.layers.length > 0) {
        play('boom', drums, time, 40);
      }
    }
    tempo = lerp(tempo, plan.tempo, TEMPO_SHARE);
    if (plan.theme) playTheme();
    for (const layer of plan.layers) {
      if (!plan.theme || !SINGING.has(layer.part)) parts[layer.part](layer);
    }
  }

  function glide(param, value) {
    param.setTargetAtTime(value, context.currentTime, 0.8);
  }

  return {
    isPlaying: function () {
      return plan !== null && plan.layers.length > 0;
    },
    follow: function (next) {
      const brightness = clamp01(0.15 + 0.45 * next.pace + 0.7 * next.heat);
      state = next;
      glide(padFilter.frequency, lerp(500, 5000, brightness ** 2));
      glide(sparkFilter.frequency, lerp(900, 12000, brightness ** 2));
    },
    // `ahead` is for a time in which nothing can be written.
    write: function (ahead = AHEAD_SECONDS) {
      if (!state) return;
      const now = context.currentTime;
      if (time < now) time = now + START_DELAY;
      while (time < now + ahead) {
        writeRow();
        time += getStep();
        row = (row + 1) % BAR;
      }
    },
  };
}
