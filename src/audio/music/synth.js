// Makes the samples of the music. A sound is a list of one or two waves, for
// the left and the right ear.

export const RATE = 44100;
const BLOCK = 64;

const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// The MIDI note of a name like 'Bb4' or 'C#5'.
export function toPitch(name) {
  const [, letter, sign, octave] = name.match(/^([A-G])([#b]?)(\d)$/);
  const shift = { '#': 1, b: -1, '': 0 }[sign];
  return 12 * (Number(octave) + 1) + STEPS[letter] + shift;
}

export function toFrequency(pitch) {
  return 440 * 2 ** ((pitch - 69) / 12);
}

export function createNoise(seed) {
  let state = seed;
  return function () {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 31 - 1;
  };
}

// Fills a wave with getValue(seconds).
export function draw(seconds, getValue) {
  return Float32Array.from(
    { length: Math.round(seconds * RATE) },
    function (_, i) {
      return getValue(i / RATE);
    }
  );
}

// How much a gentle low-pass filter leaves of a frequency.
export function lowPass(frequency, cutoff, resonance = 0) {
  const octaves = Math.log2(frequency / cutoff);
  return (
    1 / Math.sqrt(1 + (frequency / cutoff) ** 4) +
    resonance * Math.exp(-((octaves / 0.3) ** 2))
  );
}

// Adds up saws that are a little out of tune with each other, out of sine waves
// so that nothing aliases. `voices` has { frequency, pan, gain } for each saw,
// getHarmonic(frequency, seconds, number) the strength of each sine wave.
export function drawVoices(seconds, voices, getHarmonic, rate = RATE) {
  const length = Math.round(seconds * rate);
  const waves = [new Float32Array(length), new Float32Array(length)];
  const noise = createNoise(7);
  for (const { frequency, pan = 0, gain = 1 } of voices) {
    const left = gain * Math.cos(((pan + 1) * Math.PI) / 4);
    const right = gain * Math.sin(((pan + 1) * Math.PI) / 4);
    const offset = noise() * Math.PI;
    const highest = Math.min(18000, rate * 0.45);
    for (let k = 1; k * frequency < highest; k++) {
      const step = (2 * Math.PI * k * frequency) / rate;
      let strength = getHarmonic(k * frequency, 0, k) / k;
      for (let start = 0; start < length; start += BLOCK) {
        const end = Math.min(length, start + BLOCK);
        const next = getHarmonic(k * frequency, end / rate, k) / k;
        if (strength > 1e-5 || next > 1e-5) {
          for (let i = start; i < end; i++) {
            const part = (i - start) / BLOCK;
            const value =
              Math.sin(step * i + offset * k) *
              (strength + (next - strength) * part);
            waves[0][i] += value * left;
            waves[1][i] += value * right;
          }
        }
        strength = next;
      }
    }
  }
  return waves;
}

// Voices spread around a pitch, for a loop of so many seconds: each of them
// goes around a whole number of times, so that the loop has no seam.
export function spread(pitch, seconds, cents, count) {
  return Array.from({ length: count }, function (_, i) {
    const side = (i / (count - 1)) * 2 - 1;
    const frequency = toFrequency(pitch + (side * cents) / 100);
    return {
      frequency: Math.round(frequency * seconds) / seconds,
      // Neighbors in pitch sit on opposite sides.
      pan: side * (i % 2 === 0 ? 0.9 : -0.9),
      gain: 1 - Math.abs(side) * 0.4,
    };
  });
}

// Takes the high end off a loop, without a seam: the first time around only
// settles the filter.
export function dampLoop(wave, cutoff, rate) {
  const share = 1 - Math.exp((-2 * Math.PI * cutoff) / rate);
  const out = wave.slice();
  let low = 0;
  for (let i = 0; i < 2 * wave.length; i++) {
    low += (wave[i % wave.length] - low) * share;
    out[i % wave.length] = low;
  }
  return out;
}

export function highPass(wave, cutoff) {
  const keep = Math.exp((-2 * Math.PI * cutoff) / RATE);
  let low = 0;
  return wave.map(function (value) {
    low = value + (low - value) * keep;
    return value - low;
  });
}

// Half as many values, enough for sounds without much brightness.
export function halve(waves) {
  return waves.map(function (wave) {
    return Float32Array.from(
      { length: Math.floor(wave.length / 2) },
      function (_, i) {
        const middle = i * 2;
        const before = wave[Math.max(0, middle - 1)];
        return (before + 2 * wave[middle] + wave[middle + 1]) / 4;
      }
    );
  });
}

const REVERB_DELAYS = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116];

// Puts a sound into a room and gives it `tail` more seconds to fade.
export function addRoom(waves, { tail, amount, brightness = 0.6 }) {
  const extra = Math.round(tail * RATE);
  return [0, 1].map(function (side) {
    const dry = waves[side % waves.length];
    const out = new Float32Array(dry.length + extra);
    out.set(dry);
    REVERB_DELAYS.forEach(function (delay, index) {
      const length = delay + side * 23;
      const line = new Float32Array(length);
      const feedback = 10 ** ((-3 * length) / (tail * RATE));
      const sign = index % 2 === 0 ? 1 : -1;
      let damped = 0;
      for (let i = 0; i < out.length; i++) {
        const heard = line[i % length];
        damped += (heard - damped) * brightness;
        line[i % length] = (i < dry.length ? dry[i] : 0) + damped * feedback;
        out[i] += heard * sign * amount;
      }
    });
    return out;
  });
}

// Brings the loudest spot to full level and fades the last bit out, so that a
// sound that is not looped ends without a click.
export function finish(waves, isLooped = false) {
  let peak = 0;
  for (const wave of waves) {
    for (const value of wave) peak = Math.max(peak, Math.abs(value));
  }
  return waves.map(function (wave) {
    const fade = isLooped ? 0 : Math.min(wave.length / 4, RATE * 0.05);
    return wave.map(function (value, i) {
      const left = wave.length - 1 - i;
      return (value / peak) * 0.97 * (left < fade ? left / fade : 1);
    });
  });
}
