import {
  addRoom,
  createNoise,
  dampLoop,
  draw,
  drawVoices,
  finish,
  halve,
  highPass,
  lowPass,
  RATE,
  spread,
  toFrequency,
  toPitch,
} from './synth.js';

// Lifts the upper harmonics of a saw, which carry a tune through the noise of
// a fight.
const EDGE = 0.35;
const HALF_RATE = RATE / 2;
const DRUM_PITCH = 60;

function createDrum(name, waves) {
  return { name, waves: finish(waves), rate: RATE, pitch: DRUM_PITCH };
}

function createDull(name, waves, pitch) {
  return { name, waves: finish(halve(waves)), rate: HALF_RATE, pitch };
}

function createKick() {
  let turn = 0;
  return createDrum('kick', [
    draw(0.34, function (t) {
      const frequency = 47 + 120 * Math.exp(-t * 32) + 700 * Math.exp(-t * 260);
      turn += (2 * Math.PI * frequency) / RATE;
      return Math.tanh(Math.sin(turn) * 3.2) * Math.exp(-t * 5.5);
    }),
  ]);
}

function createSnare() {
  const noise = createNoise(11);
  const rattle = highPass(
    draw(0.24, function (t) {
      return noise() * (Math.exp(-t * 19) + 0.5 * Math.exp(-t * 90));
    }),
    1300
  );
  const wave = rattle.map(function (value, i) {
    const t = i / RATE;
    const bend = 1 + 0.6 * Math.exp(-t * 60);
    const skin = Math.sin(2 * Math.PI * 190 * bend * t) * Math.exp(-t * 24);
    return Math.tanh((value * 0.8 + skin * 0.9) * 1.6);
  });
  return createDrum(
    'snare',
    addRoom([wave], { tail: 0.35, amount: 0.05, brightness: 0.75 })
  );
}

// Several hands that don't quite meet.
function createClap() {
  const noise = createNoise(23);
  const wave = highPass(
    draw(0.2, function (t) {
      let level = 0.7 * Math.exp(-t * 22);
      for (const start of [0, 0.011, 0.023]) {
        if (t >= start) level += Math.exp(-(t - start) * 190);
      }
      return noise() * level;
    }),
    900
  );
  return createDrum('clap', addRoom([wave], { tail: 0.5, amount: 0.07 }));
}

// Hats and cymbals: noise with a ring of metal in it.
function createCymbal(name, { seconds, decay, cutoff, seed }) {
  const waves = [0, 1].map(function (side) {
    const noise = createNoise(seed + side * 101);
    const wave = draw(seconds, function (t) {
      let ring = 0;
      for (const frequency of [3170, 4210, 5430, 6790, 8210, 9730]) {
        ring += Math.sin(2 * Math.PI * (frequency + side * 37) * t + side);
      }
      return (noise() + ring * 0.12) * Math.exp(-t * decay);
    });
    return highPass(highPass(wave, cutoff), cutoff);
  });
  return createDrum(name, waves);
}

// Noise that swells until it breaks off.
function createRiser(seconds) {
  const waves = [0, 1].map(function (side) {
    const noise = createNoise(41 + side);
    let low = 0;
    let band = 0;
    return draw(seconds, function (t) {
      const part = t / seconds;
      const push = 2 * Math.sin((Math.PI * (300 + 6500 * part ** 2)) / RATE);
      low += push * band;
      band += push * (noise() - low - 0.5 * band);
      return band * part ** 1.7;
    });
  });
  return createDull('riser', waves, DRUM_PITCH);
}

function createTom() {
  let turn = 0;
  const noise = createNoise(31);
  const wave = draw(0.45, function (t) {
    turn += (2 * Math.PI * (92 + 85 * Math.exp(-t * 18))) / RATE;
    const skin = noise() * 0.5 * Math.exp(-t * 70);
    return Math.tanh((Math.sin(turn) + skin) * 1.8) * Math.exp(-t * 8);
  });
  return createDrum('tom', addRoom([wave], { tail: 0.6, amount: 0.06 }));
}

function createBoom() {
  let turn = 0;
  const noise = createNoise(5);
  let rumble = 0;
  const wave = draw(1.1, function (t) {
    turn += (2 * Math.PI * (36 + 60 * Math.exp(-t * 9))) / RATE;
    rumble += (noise() - rumble) * 0.03;
    return Math.sin(turn) * Math.exp(-t * 3) + rumble * 2 * Math.exp(-t * 5);
  });
  return createDull(
    'boom',
    addRoom([wave], { tail: 1.2, amount: 0.05 }),
    DRUM_PITCH
  );
}

// Two saws over a round sub, with a filter that snaps shut.
function createBass(name, { pitch, seconds, cutoff, snap, drive }) {
  const base = toFrequency(pitch);
  const [wave] = drawVoices(
    seconds,
    [
      { frequency: base * 0.998, pan: -1 },
      { frequency: base * 1.003, pan: -1 },
    ],
    function (frequency, t, number) {
      const open = cutoff + snap * Math.exp(-t * 16);
      return number ** EDGE * lowPass(frequency, open, 0.5);
    }
  );
  const shaped = wave.map(function (value, i) {
    const t = i / RATE;
    const level = Math.min(1, t * 400) * Math.exp(-t * 2.2);
    const sub = Math.sin(2 * Math.PI * base * t);
    return Math.tanh((value * 0.55 + sub * 0.75) * drive) * level;
  });
  return createDull(name, [shaped], pitch);
}

// A wide wall of saws that goes on as long as it is held.
function createPad(name, { pitch, cutoff, cents }) {
  const seconds = 1.6;
  const waves = drawVoices(
    seconds,
    spread(pitch, seconds, cents, 7),
    function (frequency) {
      return lowPass(frequency, cutoff);
    },
    HALF_RATE
  );
  return {
    name,
    waves: finish(waves, true),
    rate: HALF_RATE,
    pitch,
    isLooped: true,
  };
}

// Overtones above this get lost in the amplifier anyway.
const GUITAR_TOP = 5000;

// One take of a guitar through an amplifier: root, fifth and octave are bent
// together, which is what makes it growl. It goes around within `seconds`,
// because all its parts do.
function playGuitar(pitch, seconds, side) {
  const strings = [0, 7, 12].flatMap(function (step) {
    return spread(pitch + step + side * 0.03, seconds, 5, 2);
  });
  const [left, right] = drawVoices(
    seconds,
    strings,
    function (frequency) {
      return frequency < GUITAR_TOP ? lowPass(frequency, 2600) : 0;
    },
    HALF_RATE
  );
  const wave = left.map(function (value, i) {
    return Math.tanh((value + right[i]) * 2.2);
  });
  return dampLoop(dampLoop(wave, 3600, HALF_RATE), 3600, HALF_RATE);
}

// A held power chord, played twice, once for each side.
function createGuitar(pitch) {
  const waves = [-1, 1].map(function (side) {
    return playGuitar(pitch, 2, side);
  });
  return {
    name: 'guitar',
    waves: finish(waves, true),
    rate: HALF_RATE,
    pitch,
    isLooped: true,
  };
}

// The same with the hand on the strings.
function createChug(pitch) {
  const waves = [-1, 1].map(function (side) {
    return playGuitar(pitch, 0.5, side).map(function (value, i) {
      const t = i / HALF_RATE;
      return value * Math.min(1, t * 300) * Math.exp(-t * 13);
    });
  });
  return { name: 'chug', waves: finish(waves), rate: HALF_RATE, pitch };
}

// The voice that sings the theme.
function createLead(name, { pitch, cutoff, isHollow = false }) {
  const seconds = 1;
  const waves = drawVoices(
    seconds,
    spread(pitch, seconds, 9, 3),
    function (frequency, t, number) {
      // Without its even harmonics a saw turns into a square.
      const part = isHollow && number % 2 === 0 ? 0.12 : 1;
      return part * number ** EDGE * lowPass(frequency, cutoff, 0.25);
    }
  );
  return {
    name,
    waves: finish(waves, true),
    rate: RATE,
    pitch,
    isLooped: true,
  };
}

function createPluck(name, { pitch, cutoff, snap, tail }) {
  const base = toFrequency(pitch);
  const waves = drawVoices(
    0.55,
    [
      { frequency: base * 0.996, pan: -0.7 },
      { frequency: base, pan: 0 },
      { frequency: base * 1.004, pan: 0.7 },
    ],
    function (frequency, t, number) {
      return (
        number ** EDGE *
        lowPass(frequency, cutoff + snap * Math.exp(-t * 20), 0.4) *
        Math.exp(-t * 7)
      );
    }
  );
  return {
    name,
    waves: finish(addRoom(waves, { tail, amount: 0.05 })),
    rate: RATE,
    pitch,
  };
}

// Struck glass: sine waves that shake each other and ring for long.
function createBell(name, { pitch, tail }) {
  const base = 2 * Math.PI * toFrequency(pitch);
  const waves = [-1, 1].map(function (side) {
    return draw(1.4, function (t) {
      const strike = Math.sin(base * 3.5 * t) * 1.6 * Math.exp(-t * 7);
      const body = Math.sin(base * (1 + side * 0.0012) * t + strike);
      const shine = Math.sin(base * 2 * t + side) * 0.3 * Math.exp(-t * 4);
      return (body + shine) * Math.min(1, t * 700) * Math.exp(-t * 2.6);
    });
  });
  return createDull(
    name,
    addRoom(waves, { tail, amount: 0.07, brightness: 0.5 }),
    pitch
  );
}

// All instruments of the music: { name, waves (one or two), rate, pitch (the
// MIDI note that they sound at), isLooped }.
export function createInstruments() {
  return [
    createKick(),
    createSnare(),
    createClap(),
    createCymbal('hat', { seconds: 0.09, decay: 60, cutoff: 6500, seed: 3 }),
    createCymbal('openHat', {
      seconds: 0.3,
      decay: 13,
      cutoff: 5500,
      seed: 5,
    }),
    createCymbal('crash', { seconds: 1.6, decay: 3, cutoff: 2600, seed: 9 }),
    createTom(),
    createRiser(6),
    createBoom(),
    createBass('bass', {
      pitch: toPitch('D2'),
      seconds: 0.4,
      cutoff: 420,
      snap: 2600,
      drive: 2,
    }),
    createBass('deepBass', {
      pitch: toPitch('A1'),
      seconds: 1.3,
      cutoff: 180,
      snap: 420,
      drive: 1.2,
    }),
    createBass('growl', {
      pitch: toPitch('D2'),
      seconds: 0.6,
      cutoff: 260,
      snap: 1100,
      drive: 3.4,
    }),
    createGuitar(toPitch('D3')),
    createChug(toPitch('D3')),
    createPad('pad', { pitch: toPitch('D4'), cutoff: 4500, cents: 17 }),
    createPluck('pluck', {
      pitch: toPitch('A4'),
      cutoff: 1500,
      snap: 8000,
      tail: 0.5,
    }),
    createPluck('drop', {
      pitch: toPitch('A4'),
      cutoff: 900,
      snap: 4200,
      tail: 1.2,
    }),
    createLead('lead', { pitch: toPitch('A5'), cutoff: 9500 }),
    createLead('reed', { pitch: toPitch('D5'), cutoff: 5000, isHollow: true }),
    createBell('bell', { pitch: toPitch('A5'), tail: 1.4 }),
  ];
}
