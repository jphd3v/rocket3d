import { lerp } from '../math.js';

// The voice of one rocket: a roar of burning gas, air that rushes through the
// nozzle, a turbine that hums higher with speed, and the scream of the turbo.
// The roar is all noise and the hum all smooth waves: anything that beats below
// 60 Hz sounds like a motorcycle.
export function createEngineSound(mixer, destination) {
  const { context, glide, addLoop } = mixer;
  const drive = context.createGain();
  drive.gain.value = 1.3;
  const output = context.createGain();
  output.gain.value = 0;
  drive.connect(mixer.createSoftClip()).connect(output).connect(destination);

  const rumble = addLoop(drive, mixer.getNoise('brown'), 'lowpass', 140, 0.5);
  const roar = addLoop(drive, mixer.getNoise('white'), 'lowpass', 300, 0.4);
  const rush = addLoop(output, mixer.getNoise('white'), 'bandpass', 1200, 0.5);
  const hum = mixer.createOscillator('triangle', 90);
  // A little off the octave, which makes the hum shimmer slowly.
  const over = mixer.createOscillator('sine', 180);
  const turbine = addLoop(output, hum, 'lowpass', 600, 0.5);
  const overtone = addLoop(output, over, 'lowpass', 1600, 0.5);
  const whine = mixer.createOscillator('sawtooth', 300);
  const scream = addLoop(output, whine, 'bandpass', 1400, 3);
  const jet = addLoop(output, mixer.getNoise('white'), 'highpass', 2600, 0.5);

  // The engine spools up and down: slower than the trigger, so that gas never
  // comes with a bump.
  let power = 0;

  // All values 0..1; call it about every 40 ms.
  return function (throttle, turbo, speed) {
    const wanted = Math.min(1, throttle + 0.35 * turbo);
    power += (wanted - power) * (wanted > power ? 0.28 : 0.16);
    const pitch = lerp(82, 118, power) + 46 * speed + 40 * turbo;
    // A quiet breath while it idles.
    glide(output.gain, lerp(0.045, 0.19, power) + 0.06 * turbo);
    glide(rumble.volume, lerp(0.22, 0.75, power));
    glide(rumble.cutoff, lerp(110, 260, power) + 120 * turbo);
    glide(roar.volume, lerp(0.16, 0.8, power) + 0.2 * turbo);
    glide(roar.cutoff, lerp(260, 640, power) + 700 * turbo + 260 * speed);
    glide(rush.volume, 0.1 * power + 0.12 * turbo);
    glide(rush.cutoff, lerp(700, 1300, power) + 900 * turbo + 500 * speed);
    glide(turbine.volume, lerp(0.1, 0.24, power));
    glide(hum.frequency, pitch, 0.14);
    glide(overtone.volume, lerp(0.02, 0.08, power));
    glide(over.frequency, pitch * 2.004, 0.14);
    glide(scream.volume, 0.35 * turbo);
    glide(whine.frequency, 260 + 420 * turbo + 160 * speed, 0.16);
    glide(jet.volume, 0.04 * power + 0.32 * turbo);
  };
}

// The roar of a fireblaster.
export function createFireSound(mixer, destination) {
  const { glide, addLoop } = mixer;
  const body = addLoop(
    destination,
    mixer.getNoise('brown'),
    'bandpass',
    260,
    0.5
  );
  const breath = addLoop(
    destination,
    mixer.getNoise('white'),
    'bandpass',
    950,
    0.5
  );
  const spit = addLoop(
    destination,
    mixer.getNoise('white'),
    'highpass',
    3800,
    0.4
  );
  return function (power) {
    // Fire never burns evenly.
    const flutter = 0.7 + Math.random() * 0.6;
    glide(body.volume, 0.8 * power, 0.05);
    glide(body.cutoff, 200 + 240 * flutter, 0.04);
    glide(breath.volume, 0.22 * power * flutter, 0.04);
    glide(breath.cutoff, 650 + 700 * flutter, 0.05);
    glide(spit.volume, 0.04 * power * flutter, 0.03);
  };
}

// The drill beam gathering power, `charge` 0..1.
export function createChargeSound(mixer, destination) {
  const { glide, addLoop } = mixer;
  const low = mixer.createOscillator('sawtooth', 80);
  const high = mixer.createOscillator('sine', 400);
  const hum = addLoop(destination, low, 'lowpass', 300, 5);
  const ring = addLoop(destination, high, 'lowpass', 6000, 0.5);
  return function (charge) {
    glide(hum.volume, charge > 0 ? 0.05 + 0.09 * charge : 0, 0.03);
    glide(hum.cutoff, 260 + 2600 * charge * charge, 0.03);
    glide(low.frequency, 70 + 210 * charge, 0.03);
    glide(ring.volume, 0.06 * charge * charge, 0.03);
    glide(high.frequency, 420 + 1500 * charge * charge, 0.03);
  };
}
