import { Vector3 } from 'three';
import { lerp } from '../math.js';
import { hash3 } from '../world/noise.js';

// Slow, uneven swelling between 0 and 1.
function drift(time, pace, seed) {
  const wave =
    Math.sin(time * pace + seed) +
    0.6 * Math.sin(time * pace * 2.37 + seed * 3.1) +
    0.4 * Math.sin(time * pace * 4.91 + seed * 7.7);
  return 0.5 + wave / 4;
}

// What a level sounds like. A level's `ambience` lists what it has; all fields
// but `echo` can be left out:
//
// echo             how much the level answers, 0..1
// air, airPitch    moving air, and its pitch in Hz
// drone, dronePitch  a deep chord
// rumble           the ground
// surf             waves
// drips, chimes, bubbles   how many of these there are per second, at most:
//                  drips need rock close by and chimes crystals
// depths           how often something stirs far away in the rock, per second:
//                  groans, falls, pebbles, drafts. More often under tension.
//
// The returned function is called about every 40 ms with the speed of the ship,
// 0..1, and
// around     what is around it, all 0..1: brush (rock rushing past), gust,
//            falls, lava, pull, rain, under (1 under water)
// space      how large and closed the place is, see mixer.js
// spots      places of rock and crystal that small sounds are heard from
// tension    how threatening things are, 0..1. It is rumble and air, never
//            notes, so that nobody takes it for music.
// hasMusic   the chord and the chimes leave the notes to the music
export function createAmbience(mixer, ambience) {
  const { loops, glide, addLoop, getNoise, hiss, tone, at } = mixer;
  const { air = 0, airPitch = 400, drone = 0, dronePitch = 55 } = ambience;
  const { rumble = 0, surf = 0, depths = 0 } = ambience;
  const white = getNoise('white');
  const brown = getNoise('brown');

  const breeze = addLoop(loops, white, 'bandpass', airPitch, 0.9);
  const whistle = addLoop(loops, white, 'bandpass', airPitch * 2.4, 14);
  const ground = addLoop(loops, brown, 'lowpass', 85, 0.8);
  const waves = addLoop(loops, white, 'lowpass', 500, 0.3);
  const chord = [1, 1.004, 1.5, 2.01].map(function (ratio) {
    const note = mixer.createOscillator('triangle', dronePitch * ratio);
    return addLoop(loops, note, 'lowpass', dronePitch * 5, 0.5);
  });

  // Around the ship.
  const slip = addLoop(loops, white, 'bandpass', 500, 0.6);
  const brushBy = addLoop(loops, brown, 'bandpass', 260, 0.8);
  const wind = addLoop(loops, white, 'bandpass', 600, 0.8);
  const howl = addLoop(loops, white, 'bandpass', 900, 9);
  const water = addLoop(loops, white, 'lowpass', 1500, 0.3);
  const waterBody = addLoop(loops, brown, 'lowpass', 300, 0.5);
  const seethe = addLoop(loops, brown, 'lowpass', 210, 1.5);
  const hole = mixer.createOscillator('sawtooth', 31);
  const growl = addLoop(loops, hole, 'lowpass', 160, 4);
  const rainfall = addLoop(loops, white, 'bandpass', 2400, 0.4);
  const rainBody = addLoop(loops, white, 'lowpass', 520, 0.4);
  const gale = addLoop(loops, brown, 'bandpass', 320, 1.4);
  const depth = addLoop(loops, brown, 'lowpass', 110, 1.2);

  // Two low notes that rub against each other, a growl and a thin, nervous air.
  const dread = [55, 58.6].map(function (pitch) {
    const note = mixer.createOscillator('triangle', pitch);
    return addLoop(loops, note, 'lowpass', 170, 0.5);
  });
  const lurk = addLoop(loops, brown, 'bandpass', 150, 2.5);
  const nerves = addLoop(loops, white, 'bandpass', 3600, 16);
  const farPlace = new Vector3();

  const events = [
    [ambience.drips, drip],
    [ambience.chimes, chime],
    [ambience.bubbles, bubble],
  ].filter(function ([rate]) {
    return rate > 0;
  });

  function drip({ rock }) {
    const out = rock && at(rock);
    if (!out) return;
    const pitch = 700 + Math.random() * 900;
    const volume = 0.03 + Math.random() * 0.06;
    tone(out, { from: pitch, to: pitch * 1.6, volume: volume, seconds: 0.07 });
    tone(out, {
      from: pitch * 0.5,
      to: pitch * 0.9,
      volume: volume * 0.6,
      seconds: 0.09,
      delay: 0.05,
    });
  }

  // Crystals that ring. Each has a note of its own, so that they don't play
  // melodies, and notes of one pentatonic scale never clash.
  function chime({ crystal }) {
    const out = crystal && at(crystal);
    if (!out) return;
    const steps = [0, 2, 4, 7, 9, 12, 14, 16];
    const { x, y, z } = crystal;
    const place = hash3(x >> 4, y >> 4, z >> 4);
    const step = steps[Math.floor(place * steps.length)];
    const pitch = 587 * Math.pow(2, step / 12);
    tone(out, {
      from: pitch,
      to: pitch,
      volume: 0.045,
      attack: 0.01,
      seconds: 1.8,
    });
    tone(out, {
      from: pitch * 2.76,
      to: pitch * 2.75,
      volume: 0.015,
      seconds: 0.9,
    });
  }

  function bubble() {
    const pitch = 55 + Math.random() * 60;
    tone(at(), {
      from: pitch,
      to: pitch * 2.6,
      volume: 0.05 + Math.random() * 0.06,
      attack: 0.03,
      seconds: 0.22,
    });
    hiss(at(), {
      from: 700,
      to: 200,
      volume: 0.06,
      seconds: 0.16,
      delay: 0.16,
    });
  }

  // Rock that settles under its own weight.
  function groan(out) {
    for (const [pitch, delay, q] of [
      [120, 0, 9],
      [185, 0.35, 14],
      [270, 0.9, 18],
    ]) {
      const from = pitch * (0.8 + Math.random() * 0.4);
      hiss(out, {
        filter: 'bandpass',
        noise: 'brown',
        from: from,
        to: from * (0.5 + Math.random() * 0.25),
        q: q,
        volume: 2.6,
        attack: 0.7,
        seconds: 2.4 + Math.random(),
        delay: delay,
      });
    }
  }

  // Something big comes down, far away.
  function farFall(out) {
    tone(out, { from: 62, to: 25, volume: 0.7, attack: 0.03, seconds: 1.5 });
    hiss(out, {
      noise: 'brown',
      from: 260,
      to: 50,
      volume: 1.3,
      attack: 0.05,
      seconds: 2.4,
    });
  }

  // A few stones that skip down a wall, faster and faster.
  function pebbles(out) {
    const count = 5 + Math.floor(Math.random() * 6);
    let delay = 0;
    let gap = 0.16 + Math.random() * 0.12;
    for (let i = 0; i < count; i++) {
      hiss(out, {
        filter: 'bandpass',
        from: 1500 + Math.random() * 2000,
        to: 900,
        q: 6,
        volume: 0.6 * (1 - (0.7 * i) / count),
        seconds: 0.05,
        delay: delay,
      });
      delay += gap;
      gap *= 0.82;
    }
  }

  // A draft that blows over the mouth of a tunnel.
  function moan(out) {
    const pitch = 170 + Math.random() * 90;
    hiss(out, {
      filter: 'bandpass',
      from: pitch,
      to: pitch * 1.45,
      q: 24,
      volume: 4,
      attack: 1.3,
      seconds: 2.8,
    });
    hiss(out, {
      filter: 'bandpass',
      from: pitch * 1.45,
      to: pitch * 0.9,
      q: 24,
      volume: 3.5,
      attack: 1,
      seconds: 3.2,
      delay: 1.6,
    });
  }

  function stir({ rock }) {
    if (rock && Math.random() < 0.35) {
      const close = at(rock);
      if (close) pebbles(close);
      return;
    }
    farPlace.randomDirection();
    farPlace.y *= 0.4;
    farPlace.setLength(110 + Math.random() * 150).add(mixer.ears[0].position);
    const out = at(farPlace);
    if (!out) return;
    const voices = [groan, groan, farFall, moan];
    voices[Math.floor(Math.random() * voices.length)](out);
  }

  // Comes in waves, because a steady sound is soon forgotten.
  function updateTension(time, tension, tonal) {
    const wave = lerp(0.55, 1, drift(time, 0.5, 4));
    const force = tension * wave;
    dread.forEach(function (voice, i) {
      glide(voice.volume, lerp(0.45, 1, tonal) * 0.13 * force, 0.5);
      glide(voice.cutoff, 120 + 260 * tension + i * 20, 0.8);
    });
    glide(lurk.volume, 0.4 * force * drift(time, 1.3, 6), 0.3);
    glide(lurk.cutoff, lerp(130, 260, tension * drift(time, 0.4, 8)), 0.5);
    glide(nerves.volume, 0.1 * force * tension * drift(time, 2.1, 2), 0.3);
    glide(nerves.cutoff, 3000 + 1600 * drift(time, 0.7, 11), 0.5);
  }

  function updateBed(time, tonal) {
    const breath = drift(time, 0.21, 1);
    glide(breeze.volume, air * lerp(0.1, 0.34, breath), 0.4);
    glide(breeze.cutoff, airPitch * lerp(0.7, 1.5, breath), 0.5);
    glide(whistle.volume, air * 0.5 * Math.pow(drift(time, 0.33, 5), 3), 0.4);
    glide(whistle.cutoff, airPitch * lerp(1.7, 2.9, drift(time, 0.27, 9)), 0.5);
    glide(ground.volume, rumble * lerp(0.2, 0.6, drift(time, 0.4, 3)), 0.4);
    const swell = Math.pow(drift(time, 0.62, 2), 2);
    glide(waves.volume, surf * lerp(0.05, 0.32, swell), 0.4);
    glide(waves.cutoff, lerp(260, 1500, swell), 0.4);
    chord.forEach(function (voice, i) {
      const level = drift(time, 0.13 + i * 0.05, i * 2.3);
      glide(voice.volume, tonal * drone * 0.06 * level, 0.5);
    });
  }

  // Under a roof the rain is dull and far away.
  function updateRain(time, rain, closed) {
    const gusts = lerp(0.6, 1, drift(time, 0.9, 13));
    const open = 1 - closed;
    glide(rainfall.volume, 0.15 * rain * open * gusts, 0.4);
    glide(rainfall.cutoff, 1700 + 1500 * gusts, 0.5);
    glide(rainBody.volume, rain * lerp(0.05, 0.16, open) * gusts, 0.4);
    glide(gale.volume, rain * lerp(0.03, 0.3, open) * gusts * gusts, 0.5);
    glide(gale.cutoff, 210 + 330 * gusts, 0.6);
  }

  // The weight of the water, and how it rushes along the hull.
  function updateDepth(time, speed, under) {
    const swell = drift(time, 0.11, 21);
    glide(depth.volume, under * (0.5 + 0.3 * swell + 0.7 * speed), 0.2);
    glide(depth.cutoff, 90 + 60 * swell + 260 * speed, 0.2);
  }

  function updateSurroundings(speed, around) {
    const { brush, gust, falls, lava, pull } = around;
    const rush = speed * speed;
    glide(slip.volume, 0.24 * rush, 0.1);
    glide(slip.cutoff, 320 + 1100 * speed, 0.1);
    glide(brushBy.volume, 0.5 * brush, 0.05);
    glide(brushBy.cutoff, 180 + 420 * speed, 0.05);
    glide(wind.volume, 0.2 * gust, 0.15);
    glide(wind.cutoff, 380 + 750 * gust * (0.8 + Math.random() * 0.4), 0.2);
    glide(howl.volume, 0.16 * gust * gust, 0.2);
    glide(howl.cutoff, 520 + 560 * gust * (0.75 + Math.random() * 0.5), 0.3);
    glide(water.volume, 0.15 * falls, 0.15);
    glide(waterBody.volume, 0.36 * falls, 0.15);
    glide(seethe.volume, 0.38 * lava * (0.7 + Math.random() * 0.6), 0.1);
    glide(growl.volume, 0.2 * pull, 0.15);
    glide(growl.cutoff, 90 + 480 * pull, 0.15);
    glide(hole.frequency, 46 - 20 * pull, 0.15);
  }

  let last = mixer.context.currentTime;
  return function (speed, { around, spots, space, tension, hasMusic }) {
    const time = mixer.context.currentTime;
    const elapsed = Math.min(0.2, time - last);
    last = time;
    updateBed(time, hasMusic ? 0 : 1);
    updateSurroundings(speed, around);
    updateRain(time, around.rain, space.closed);
    updateDepth(time, speed, around.under);
    updateTension(time, tension, hasMusic ? 0 : 1);
    for (const [rate, play] of events) {
      if (hasMusic && play === chime) continue;
      if (Math.random() < rate * elapsed) play(spots);
    }
    if (Math.random() < depths * (1 + 1.5 * tension) * elapsed) stir(spots);
  };
}
