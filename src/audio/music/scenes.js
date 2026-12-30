import { BEATS, RIFFS } from './material.js';

function drums(beat, volume = 1) {
  return { part: 'drums', beat: BEATS[beat], volume: volume };
}

function bass(riff, name, volume) {
  return { part: 'bass', riff: RIFFS[riff], name: name, volume: volume };
}

// A bass line that is a melody of its own. Only over `home`.
function hook(name, volume, isCreeping = false) {
  return { part: 'hook', name: name, volume: volume, isCreeping: isCreeping };
}

function chug(riff, volume) {
  return { part: 'chug', riff: RIFFS[riff], volume: volume };
}

// Quick notes around the chord, others in each take.
function figure(volume) {
  return { part: 'figure', volume: volume };
}

function round(volume) {
  return { part: 'round', volume: volume };
}

function chords(volume, isSwelling = false) {
  return { part: 'chords', volume: volume, isSwelling: isSwelling };
}

function guitar(volume) {
  return { part: 'guitar', volume: volume };
}

function melody(volume, name) {
  return { part: 'melody', volume: volume, name: name };
}

function second(volume) {
  return { part: 'second', volume: volume };
}

// What the music does in each situation. It never starts at once: the layers of
// a take come in one after the other, in the order of the list, `barsPerLayer`
// apart. After BARS bars there is a breath, and the next take gathers again.
//
// tempo      beats per minute
// entry      how many layers are there at once when the scene begins
// takes      `harmony` is a part of a mood in material.js: over `home` the
//            tension rises, verse and chorus let it go
export const SCENES = {
  // The start menu: the theme early and often, over the instruments of a fight
  // that wait.
  title: {
    tempo: 112,
    entry: 2,
    barsPerLayer: 2,
    takes: [
      {
        harmony: 'home',
        layers: [
          hook('growl', 32, true),
          drums('rumble', 0.5),
          chug('gate', 18),
          drums('stroll', 0.5),
          guitar(16),
          drums('hats', 0.4),
          round(16),
        ],
      },
      {
        harmony: 'verse',
        layers: [
          chug('gate', 22),
          bass('pulse', 'growl', 30),
          drums('stroll', 0.55),
          guitar(15),
          melody(20, 'lead'),
          drums('hats', 0.4),
          second(16),
        ],
      },
      {
        harmony: 'home',
        layers: [
          drums('march', 0.6),
          hook('growl', 32, true),
          chug('stomp', 22),
          guitar(15),
          drums('hats', 0.45),
          round(18),
        ],
      },
      {
        harmony: 'chorus',
        layers: [
          guitar(18),
          bass('push', 'growl', 28),
          drums('toms', 0.5),
          melody(21, 'reed'),
          drums('hats', 0.4),
          figure(16),
        ],
      },
    ],
  },
  // Quiet, but never at ease: the instruments of a fight, held back.
  calm: {
    tempo: 108,
    entry: 3,
    barsPerLayer: 2,
    takes: [
      {
        harmony: 'home',
        layers: [
          hook('growl', 29, true),
          drums('rumble', 0.42),
          chug('gate', 15),
          guitar(13),
          melody(21, 'reed'),
          drums('stroll', 0.38),
          round(15),
        ],
      },
      {
        harmony: 'verse',
        layers: [
          chug('gate', 20),
          bass('pulse', 'growl', 26),
          melody(20, 'lead'),
          drums('stroll', 0.42),
          guitar(13),
          second(15),
        ],
      },
      {
        harmony: 'home',
        layers: [
          drums('march', 0.46),
          round(19),
          hook('growl', 29, true),
          chug('stomp', 18),
          melody(18, 'lead'),
          guitar(12),
        ],
      },
      {
        harmony: 'chorus',
        layers: [
          guitar(15),
          bass('heart', 'deepBass', 36),
          melody(21, 'reed'),
          drums('toms', 0.38),
          bass('push', 'growl', 23),
          drums('hats', 0.34),
        ],
      },
    ],
  },
  cruise: {
    tempo: 116,
    entry: 2,
    barsPerLayer: 2,
    takes: [
      {
        harmony: 'home',
        layers: [
          hook('bass', 42),
          drums('stroll', 0.75),
          chords(17, true),
          melody(27),
          drums('hats', 0.55),
          figure(18),
        ],
      },
      {
        harmony: 'verse',
        layers: [
          bass('pulse', 'bass', 40),
          drums('stroll', 0.75),
          melody(28),
          chords(18),
          second(18),
          drums('hats', 0.55),
        ],
      },
      {
        harmony: 'chorus',
        layers: [
          bass('push', 'bass', 40),
          chords(20),
          melody(28),
          drums('stroll', 0.75),
          figure(18),
          drums('hats', 0.55),
        ],
      },
    ],
  },
  hunt: {
    tempo: 126,
    entry: 1,
    barsPerLayer: 2,
    takes: [
      {
        harmony: 'home',
        layers: [
          bass('prowl', 'growl', 40),
          drums('march', 0.9),
          drums('hats', 0.7),
          round(34),
          chords(17, true),
          melody(26, 'reed'),
        ],
      },
      {
        harmony: 'home',
        layers: [
          drums('rumble'),
          bass('heart', 'deepBass', 56),
          chords(18, true),
          bass('prowl', 'growl', 35),
          drums('hats', 0.7),
          round(31),
        ],
      },
      {
        harmony: 'home',
        layers: [
          bass('octaves', 'growl', 32),
          drums('toms', 0.9),
          chug('stomp', 30),
          drums('hats', 0.7),
          chords(17, true),
          drums('march', 0.9),
        ],
      },
    ],
  },
  fight: {
    tempo: 136,
    entry: 2,
    barsPerLayer: 2,
    takes: [
      {
        harmony: 'home',
        layers: [
          drums('chase'),
          bass('octaves', 'bass', 42),
          guitar(27),
          drums('hats'),
          chug('stomp', 42),
          melody(36),
        ],
      },
      {
        harmony: 'verse',
        layers: [
          chug('gate', 45),
          drums('straight'),
          bass('gallop', 'bass', 44),
          drums('hats'),
          melody(38),
          guitar(23),
          second(18),
        ],
      },
      {
        harmony: 'chorus',
        layers: [
          bass('push', 'growl', 38),
          drums('broken'),
          drums('hats'),
          guitar(27),
          melody(38),
          figure(22),
        ],
      },
      {
        harmony: 'home',
        layers: [
          drums('toms'),
          bass('prowl', 'growl', 42),
          drums('chase'),
          round(34),
          guitar(27),
          drums('openHats', 0.7),
        ],
      },
    ],
  },
  tight: {
    tempo: 148,
    entry: 2,
    barsPerLayer: 1,
    takes: [
      {
        harmony: 'home',
        layers: [
          drums('kick'),
          bass('tight', 'growl', 38),
          drums('rushing', 0.8),
          drums('clap'),
          chug('tight', 32),
          round(29),
        ],
      },
      {
        harmony: 'home',
        layers: [
          bass('tight', 'growl', 38),
          drums('chase'),
          drums('rushing', 0.8),
          guitar(24),
          chug('stomp', 40),
          drums('openHats', 0.8),
        ],
      },
    ],
  },
};

// How the theme sounds in each scene: instruments with their volume and how
// many half tones they are off, and how much slower it is than written. A tight
// spot has no time for it.
export const STATEMENTS = {
  title: {
    voices: [
      { name: 'guitar', volume: 25, shift: -12 },
      { name: 'lead', volume: 24, shift: 0 },
    ],
    slowness: 1,
  },
  calm: {
    voices: [
      { name: 'reed', volume: 23, shift: 0 },
      { name: 'guitar', volume: 11, shift: -12 },
    ],
    slowness: 1,
  },
  cruise: {
    voices: [
      { name: 'lead', volume: 24, shift: 0 },
      { name: 'bell', volume: 18, shift: 12 },
    ],
    slowness: 1,
  },
  hunt: {
    voices: [
      { name: 'reed', volume: 31, shift: -12 },
      { name: 'guitar', volume: 20, shift: -24 },
    ],
    slowness: 2,
  },
  fight: {
    voices: [
      { name: 'guitar', volume: 32, shift: -12 },
      { name: 'lead', volume: 26, shift: 0 },
    ],
    slowness: 1,
  },
  // For the last minute and the end of a match.
  full: {
    voices: [
      { name: 'guitar', volume: 34, shift: -12 },
      { name: 'lead', volume: 36, shift: 0 },
      { name: 'bell', volume: 24, shift: 12 },
    ],
    slowness: 2,
  },
};
