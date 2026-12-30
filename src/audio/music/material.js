import { toPitch } from './synth.js';

// What the music is made of. Everything is in D minor or its major sister F, on
// a grid of sixteen rows to a bar, so that any part can follow any other at the
// next bar.

export const BAR = 16;
// Bars in a round of chords, and in each melody.
export const PHRASE = 8;

// The root for the bass, and the voices above it.
const CHORDS = {
  Dm: ['D2', 'A3', 'D4', 'F4'],
  Bb: ['Bb1', 'Bb3', 'D4', 'F4'],
  F: ['F2', 'A3', 'C4', 'F4'],
  C: ['C2', 'G3', 'C4', 'E4'],
  Gm: ['G1', 'Bb3', 'D4', 'G4'],
  A: ['A1', 'A3', 'C#4', 'E4'],
  Am: ['A1', 'A3', 'C4', 'E4'],
  // Wider ones, for the dark.
  Dm9: ['D2', 'F3', 'A3', 'C4', 'E4'],
  Bb7: ['Bb1', 'F3', 'A3', 'C4', 'D4'],
  Gm9: ['G1', 'F3', 'A3', 'Bb3', 'D4'],
  Am7: ['A1', 'E3', 'G3', 'A3', 'C4'],
};

function readChords(names) {
  return names.split(' ').map(function (name) {
    const [root, ...voices] = CHORDS[name].map(toPitch);
    return { root: root, voices: voices, third: findThird(root, voices) };
  });
}

// Three or four half tones, for minor or major.
function findThird(root, voices) {
  const isMinor = voices.some(function (pitch) {
    return (pitch - root) % 12 === 3;
  });
  return isMinor ? 3 : 4;
}

// Reads a line such as 'D5:3 E5:3 -:2', where the numbers are rows and - is a
// rest, into a list by row of { pitch, length }.
function readLine(line) {
  const notes = [];
  let row = 0;
  for (const word of line.trim().split(/\s+/)) {
    const [name, length] = word.split(':');
    if (name !== '-') {
      notes[row] = { pitch: toPitch(name), length: Number(length) };
    }
    row += Number(length);
  }
  return notes;
}

// Bass lines over the `home` of a mood that are made of the theme. In the major
// moods as well: over F the minor one adds the shade that a major one lacks.
const MINOR_HOOK = readLine(`
  D2:3 D2:3 A1:2 D2:2 F2:4 E2:2    C2:3 D2:3 A1:6 A1:2 C2:2
  D2:3 D2:3 A1:2 D2:2 F2:2 G2:2 A2:2    C3:4 A2:4 G2:4 F2:2 E2:2
  D2:6 A1:2 D2:2 F2:4 E2:2         C2:3 D2:3 A1:6 -:4
  Bb1:3 Bb1:3 F2:2 Bb1:2 D2:4 Bb1:2    C2:3 C2:3 G1:2 C2:2 E2:2 G2:2 C2:2`);
const DARK_HOOK = readLine(`
  A1:4 D2:4 F2:12 E2:12    C2:4 D2:4 A1:24
  A1:4 D2:4 F2:12 E2:12    Bb1:16 A1:16`);

// A riff for the quiet scenes, over the home of any mood that is not dark. It
// pushes ahead of the beat and leaves holes: a bass line in even steps sounds
// like a nursery rhyme when it is alone.
export const CREEP = readLine(`
  D2:3 D2:1 -:2 D2:2 F2:3 D2:1 G2:2 F2:2    -:2 A1:2 C2:3 D2:5 -:2 A1:1 C2:1
  D2:3 D2:1 -:2 D2:2 F2:3 D2:1 G2:2 F2:2    -:2 A2:3 G2:3 F2:2 Ab2:1 G2:1 F2:2 C2:2
  D2:3 D2:1 -:2 D2:2 F2:3 D2:1 G2:2 F2:2    -:2 A1:2 C2:3 D2:5 -:4
  Bb1:3 Bb1:1 -:2 Bb1:2 D2:3 F2:1 D2:2 Bb1:2    C2:3 C2:1 -:2 C2:2 E2:3 G2:1 A2:2 C3:2`);

// Moods: `verse` and `chorus` have the chords and the melody of a phrase, with
// an optional `second` voice. `singer` is the instrument of the melody,
// `spark` that of the quick notes around the chords. `home` is the chord on
// which the music stays while it gathers, and `hook` a bass line over it. All
// melodies are variations of THEME: moved, stretched, or answered by `second`.
export const MOODS = {
  open: {
    home: { chords: readChords('Dm Dm Dm Dm Dm Dm Bb C') },
    singer: 'lead',
    spark: 'pluck',
    hook: MINOR_HOOK,
    verse: {
      chords: readChords('Dm F Gm C Dm F Bb A'),
      melody: readLine(`
        A4:2 D5:2 F5:6 E5:6    C5:2 D5:2 A4:12
        Bb4:2 D5:2 G5:6 F5:6   D5:2 E5:2 C5:12
        A4:2 D5:2 F5:4 A4:2 D5:2 G5:4    F5:2 G5:2 A5:12
        Bb5:6 A5:2 F5:8        E5:4 G5:4 E5:8`),
      second: readLine(`
        -:16    -:6 F5:2 A5:2 G5:6
        -:16    -:6 E5:2 G5:2 E5:6
        -:16    -:6 C5:2 F5:2 C5:6
        D5:16   C#5:16`),
    },
    chorus: {
      chords: readChords('Bb C Dm F Bb C A A'),
      melody: readLine(`
        A4:4 D5:4 F5:8 E5:16
        C5:4 D5:4 A4:24
        D5:4 F5:4 Bb5:12 A5:12
        G5:4 C#5:4 E5:24`),
    },
  },
  spring: {
    home: { chords: readChords('F F F F F F Bb C') },
    singer: 'lead',
    spark: 'pluck',
    hook: MINOR_HOOK,
    verse: {
      chords: readChords('F C Dm Bb F C Bb C'),
      melody: readLine(`
        C5:2 F5:2 A5:6 G5:6    E5:2 F5:2 C5:12
        D5:2 F5:2 A5:6 G5:6    F5:2 G5:2 D5:12
        C5:2 F5:2 A5:4 C5:2 F5:2 C6:4    Bb5:2 A5:2 G5:12
        F5:6 D5:2 F5:8         G5:4 E5:4 C5:8`),
      second: readLine(`
        -:16    -:6 E5:2 G5:2 E5:6
        -:16    -:6 F5:2 Bb5:2 F5:6
        -:16    -:6 C5:2 E5:2 C5:6
        Bb4:16  G4:16`),
    },
    chorus: {
      chords: readChords('Bb C F Dm Bb C F F'),
      melody: readLine(`
        C5:4 F5:4 A5:12 G5:12
        E5:4 F5:4 C5:24
        D5:4 F5:4 Bb5:12 G5:12
        A5:4 G5:4 F5:24`),
    },
  },
  summer: {
    home: { chords: readChords('F F F F F F Bb C') },
    singer: 'lead',
    spark: 'pluck',
    hook: MINOR_HOOK,
    verse: {
      chords: readChords('Bb F C Dm Bb F Gm C'),
      melody: readLine(`
        D5:3 F5:3 Bb5:4 A5:6    F5:3 G5:3 C5:10
        E5:3 G5:3 C6:4 Bb5:6    G5:3 A5:3 D5:10
        D5:3 F5:3 Bb5:4 C6:6    A5:3 C6:3 A5:10
        Bb5:3 A5:3 G5:4 D5:6    E5:4 G5:12`),
      second: readLine(`
        -:16    -:8 F5:2 A5:2 F5:4
        -:16    -:8 F5:2 A5:2 F5:4
        -:16    -:8 C5:2 F5:2 C5:4
        Bb4:16  C5:16`),
    },
    chorus: {
      chords: readChords('F C Bb F Gm Dm C C'),
      melody: readLine(`
        C5:3 F5:3 A5:4 C6:6     G5:3 A5:3 E5:10
        D5:3 F5:3 Bb5:4 D6:6    A5:3 Bb5:3 F5:10
        Bb5:6 A5:2 G5:8         A5:6 G5:2 F5:8
        E5:4 G5:4 C6:8          G5:16`),
    },
  },
  autumn: {
    home: { chords: readChords('Dm Dm Dm Dm Dm Dm Bb C') },
    singer: 'reed',
    spark: 'pluck',
    hook: MINOR_HOOK,
    verse: {
      chords: readChords('Dm C Bb A Dm C Bb A'),
      melody: readLine(`
        A4:2 D5:2 F5:6 E5:6    G4:2 C5:2 E5:6 D5:6
        F4:2 Bb4:2 D5:6 C5:6   E4:2 A4:2 C#5:12
        D5:2 F5:2 A5:6 G5:6    C5:2 E5:2 G5:12
        D5:4 F5:4 D5:8         E5:8 C#5:8`),
      second: readLine(`
        -:16    -:16
        -:16    -:6 E5:2 A5:2 E5:6
        -:16    -:16
        F4:16   A4:16`),
    },
    chorus: {
      chords: readChords('Gm Dm A Dm Gm Dm A A'),
      melody: readLine(`
        D5:4 G5:4 Bb5:8        A5:16
        G5:4 C#5:4 E5:8         D5:4 E5:4 F5:8
        D5:4 G5:4 Bb5:8        A5:6 G5:2 F5:4 D5:4
        E5:16                  C#5:16`),
    },
  },
  winter: {
    home: { chords: readChords('Dm Dm Dm Dm Dm Dm Bb C') },
    singer: 'bell',
    spark: 'bell',
    hook: MINOR_HOOK,
    verse: {
      chords: readChords('Dm Am Bb F Gm Dm A A'),
      melody: readLine(`
        A5:4 D6:4 F6:8     E6:16
        C6:4 D6:4 A5:8     -:16
        G5:4 Bb5:4 D6:8    A5:16
        E5:4 G5:4 C#6:8    A5:16`),
    },
    chorus: {
      chords: readChords('Bb F Gm Dm Bb F A A'),
      melody: readLine(`
        D5:4 F5:4 Bb5:8    A5:16
        Bb4:4 D5:4 G5:8    F5:16
        D5:4 F5:4 D6:8     C6:8 A5:8
        E5:4 A5:4 C#6:8    E6:16`),
    },
  },
  cave: {
    home: { chords: readChords('Dm9 Dm9 Dm9 Dm9 Dm9 Dm9 Bb7 Am7') },
    singer: 'bell',
    spark: 'drop',
    isDark: true,
    hook: DARK_HOOK,
    verse: {
      chords: readChords('Dm9 Dm9 Bb7 Bb7 Gm9 Gm9 Am7 Am7'),
      melody: readLine(`
        A4:4 D5:4 F5:12 E5:12    C5:4 D5:4 A4:24
        Bb4:4 D5:4 F5:24         E5:4 C5:4 A4:24`),
    },
    chorus: {
      chords: readChords('Bb7 Bb7 Am7 Am7 Gm9 Gm9 A A'),
      melody: readLine(`
        D5:4 F5:4 A5:24    G5:4 E5:4 C5:24
        Bb4:4 D5:4 G5:24   E5:16 C#5:16`),
    },
  },
};

// Melodies over the home chord, and figures that go round and round over it.
// Their notes fit D minor and F alike.
export const CALLS = [
  readLine(`
    A4:2 D5:2 F5:12             -:16
    A4:2 D5:2 F5:6 E5:6         C5:2 D5:2 A4:12
    A4:2 D5:2 A5:12             -:16
    D5:2 F5:2 Bb5:12            G5:8 E5:8`),
  readLine(`
    D5:3 D5:3 F5:2 E5:8         C5:3 C5:3 D5:2 A4:8
    D5:3 D5:3 F5:2 A5:8         G5:3 F5:3 E5:2 D5:8
    D5:3 D5:3 F5:2 E5:8         C5:3 C5:3 D5:2 A4:8
    D5:4 F5:4 Bb5:8             C6:8 G5:8`),
  readLine(`
    A4:8 D5:8      F5:16
    E5:16          C5:8 D5:8
    A4:16          -:16
    D5:16          E5:16`),
];
export const ROUNDS = [
  readLine('D5:2 F5:2 G5:2 A5:2 G5:2 F5:2 A5:2 G5:2'),
  readLine('D5:3 F5:3 A5:2 G5:3 F5:3 C5:2'),
  readLine('A4:2 D5:2 A4:2 F5:2 A4:2 E5:2 C5:2 D5:2'),
  readLine('D5:2 D5:2 A5:2 D5:2 G5:2 D5:2 F5:2 E5:2'),
];

// The theme of the game, on chords of its own. It returns now and then in other
// clothes, see STATEMENTS in scenes.js, and everything else that sings is silent
// meanwhile.
export const THEME = {
  chords: readChords('Dm F'),
  melody: readLine('A4:2 D5:2 F5:6 E5:6    C5:2 D5:2 A4:12'),
};

// Hits by row. X is loud, x and o are softer, - is a ghost.
export const BEATS = {
  kick: { kick: 'X...X...X...X...' },
  march: { kick: 'X.....x...X.....', snare: '........X......-' },
  straight: {
    kick: 'X...X...X...X...',
    snare: '....X.......X...',
    clap: '....X.......X..-',
  },
  broken: {
    kick: 'X.....X...X.....X..x..X...X.....',
    snare: '....X..-.-..X...',
    clap: '....X.......X...',
  },
  chase: {
    kick: 'X..x..X.X..x..X.X..x..X.X.x.X.x.',
    snare: '....X.......X..-....X..-....X.x.',
  },
  stroll: {
    kick: 'X..o......X.....X..o..o...X.....',
    snare: '....x.......x..-....x..-....x...',
  },
  clap: { clap: '....X.......X..-' },
  toms: { tom: 'X..x..x.....x.x.X..x..x...x.xxx.' },
  rumble: { tom: 'X.....x.........X.....x...x.x...' },
  hats: { hat: 'x-o-x-o-x-o-x-oo' },
  rushing: { hat: 'xoxoxoxoxoxoxoxx' },
  openHats: { openHat: '..X...X...X...X.' },
};
export const FILL = '........x.x.xxXX';

// What bass and guitar play by row: the root of the chord, its third, its fifth
// or the octave.
export const RIFFS = {
  gallop: '..rr..ro',
  push: 'r..r..r.',
  pulse: 'r.....r.',
  octaves: 'r.oor.o.',
  prowl: 'r.r...t.r.r.....r.r...t.r.f.t...',
  stomp: 'r..r..r.r.......r..r..r.r.r.t.f.',
  // Without the third, for any chord: a guitar brings a fifth along, which would
  // leave the key above some thirds.
  gate: 'r..r..r.r.....rr',
  tight: 'r.rr.rr.r.rr.rt.',
  heart: 'r..r............',
};

function readSteps(steps) {
  return Array.from(steps, function (step) {
    return step === '.' ? null : Number(step);
  });
}

// Voices of the chord by row; those past the last are an octave higher.
export const FIGURES = [
  readSteps('0213243542312341'),
  readSteps('0123123423453234'),
  readSteps('0.2.1.3.0.2.4.3.'),
  readSteps('0102030402030102'),
  readSteps('0..3..1..4..2.3.'),
];
export const FIGURE_ACCENTS = [1, 0.6, 0.6, 0.9, 0.6, 0.6, 0.9, 0.6];
