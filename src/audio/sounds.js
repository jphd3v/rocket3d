import { clamp, clamp01, lerp } from '../math.js';

const IMPACT_GAP_SECONDS = 0.035;

function vary(share) {
  return 1 - share + Math.random() * share * 2;
}

// The one-shot sounds of the world. Those that take a position are heard from
// there. They all play on the desk of mixer.js.
export function createSounds(mixer) {
  const { hiss, tone, at, duck } = mixer;
  let impactTime = 0;
  let splashTime = 0;

  // Wraps a sound so that it stays silent out of ear shot.
  function placed(play) {
    return function (position, ...details) {
      const out = at(position);
      if (out) play(out, ...details);
    };
  }

  function patter(out, count, spread, volume) {
    for (let i = 0; i < count; i++) {
      hiss(out, {
        filter: 'bandpass',
        from: 500 + Math.random() * 1400,
        to: 300,
        q: 2.5,
        volume: volume * Math.random(),
        seconds: 0.05 + Math.random() * 0.06,
        delay: 0.25 + Math.random() * spread,
      });
    }
  }

  function explode(out, strength, seconds) {
    hiss(out, { from: 7000, to: 900, volume: 0.9 * strength, seconds: 0.09 });
    tone(out, {
      from: 120,
      to: 24,
      volume: 1.5 * strength,
      seconds: 0.55 * seconds,
    });
    tone(out, {
      wave: 'triangle',
      from: 210,
      to: 38,
      volume: 0.6 * strength,
      seconds: 0.22,
    });
    hiss(out, { from: 2600, to: 70, volume: 1.1 * strength, seconds: seconds });
    hiss(out, {
      noise: 'brown',
      from: 420,
      to: 45,
      volume: 1.3 * strength,
      attack: 0.09,
      seconds: seconds * 2.1,
    });
    patter(out, 9, seconds * 0.8, 0.3 * strength);
  }

  return {
    bullet: placed(function (out) {
      const pitch = vary(0.05);
      tone(out, {
        wave: 'square',
        from: 1500 * pitch,
        to: 260,
        volume: 0.17,
        seconds: 0.075,
      });
      tone(out, { from: 190 * pitch, to: 60, volume: 0.7, seconds: 0.07 });
      hiss(out, { from: 6500, to: 1400, volume: 0.32, seconds: 0.045 });
    }),

    shotgun: placed(function (out) {
      hiss(out, {
        filter: 'highpass',
        from: 2600,
        to: 1200,
        volume: 0.7,
        seconds: 0.05,
      });
      hiss(out, { from: 5200, to: 220, volume: 1.3, seconds: 0.36 });
      tone(out, { from: 150, to: 34, volume: 1.5, seconds: 0.36 });
      tone(out, {
        wave: 'sawtooth',
        from: 240,
        to: 50,
        volume: 0.35,
        seconds: 0.12,
      });
      // The pump.
      for (const [delay, pitch] of [
        [0.4, 1500],
        [0.53, 2300],
      ]) {
        hiss(out, {
          filter: 'bandpass',
          from: pitch,
          to: pitch * 0.7,
          q: 3,
          volume: 0.42,
          seconds: 0.05,
          delay: delay,
        });
      }
      duck(0.45, 0.35);
    }),

    missile: placed(function (out) {
      hiss(out, {
        filter: 'bandpass',
        from: 240,
        to: 1500,
        volume: 1.1,
        attack: 0.02,
        seconds: 0.5,
      });
      tone(out, { from: 125, to: 45, volume: 1, seconds: 0.24 });
      tone(out, {
        wave: 'triangle',
        from: 180,
        to: 420,
        volume: 0.2,
        seconds: 0.4,
      });
      hiss(out, { from: 900, to: 260, volume: 0.6, attack: 0.1, seconds: 1.1 });
      duck(0.25, 0.3);
    }),

    // One of many small ones.
    swarm: placed(function (out) {
      hiss(out, {
        filter: 'bandpass',
        from: 700 * vary(0.15),
        to: 2600,
        volume: 0.8,
        attack: 0.01,
        seconds: 0.32,
      });
      tone(out, { from: 210 * vary(0.1), to: 80, volume: 0.5, seconds: 0.12 });
    }),

    // A cork, and then it burns.
    flares: placed(function (out) {
      for (let i = 0; i < 4; i++) {
        tone(out, {
          from: 420 * vary(0.2),
          to: 90,
          volume: 0.7,
          seconds: 0.09,
          delay: i * 0.045,
        });
      }
      hiss(out, {
        filter: 'highpass',
        from: 5200,
        to: 2400,
        volume: 0.5,
        attack: 0.05,
        seconds: 1.6,
      });
    }),

    // Air rushes in, and the ground sinks away.
    blackHole: placed(function (out) {
      hiss(out, {
        filter: 'bandpass',
        from: 3200,
        to: 160,
        q: 1.6,
        volume: 1.1,
        attack: 0.25,
        seconds: 0.9,
      });
      tone(out, { from: 210, to: 26, volume: 1.5, attack: 0.05, seconds: 1.3 });
      hiss(out, {
        noise: 'brown',
        from: 70,
        to: 420,
        volume: 1.5,
        attack: 2.6,
        seconds: 3.9,
        delay: 0.3,
      });
      tone(out, {
        wave: 'triangle',
        from: 48,
        to: 190,
        volume: 0.35,
        attack: 3,
        seconds: 3.7,
        delay: 0.4,
      });
      duck(0.5, 1);
    }),

    mine: placed(function (out) {
      tone(out, { from: 260, to: 90, volume: 0.6, seconds: 0.12 });
      for (const delay of [0, 0.09]) {
        hiss(out, {
          filter: 'bandpass',
          from: 1900,
          to: 1100,
          q: 5,
          volume: 0.5,
          seconds: 0.045,
          delay: delay,
        });
      }
    }),

    mineAlarm: placed(function (out) {
      for (let i = 0; i < 3; i++) {
        tone(out, {
          wave: 'square',
          from: 1150 + 260 * i,
          to: 1150 + 260 * i,
          volume: 0.22,
          seconds: 0.07,
          delay: i * 0.1,
        });
      }
    }),

    // A gun that stands on the ground.
    cannon: placed(function (out) {
      const pitch = vary(0.08);
      hiss(out, { from: 3200, to: 260, volume: 0.8, seconds: 0.16 });
      tone(out, { from: 190 * pitch, to: 46, volume: 1.1, seconds: 0.2 });
    }),

    pistol: placed(function (out) {
      const pitch = vary(0.12);
      tone(out, {
        wave: 'square',
        from: 900 * pitch,
        to: 240,
        volume: 0.12,
        seconds: 0.05,
      });
      hiss(out, { from: 4200, to: 1200, volume: 0.22, seconds: 0.04 });
    }),

    // Three of them jump, one after the other.
    troopers: placed(function (out) {
      for (let i = 0; i < 3; i++) {
        const pitch = vary(0.1);
        tone(out, {
          wave: 'triangle',
          from: 520 * pitch,
          to: 860 * pitch,
          volume: 0.3,
          attack: 0.02,
          seconds: 0.13,
          delay: i * 0.11,
        });
      }
    }),

    chute: placed(function (out) {
      hiss(out, {
        filter: 'bandpass',
        from: 500,
        to: 1300,
        volume: 0.35,
        attack: 0.03,
        seconds: 0.16,
      });
    }),

    // A tiny voice.
    yelp: placed(function (out) {
      const pitch = vary(0.18);
      tone(out, {
        wave: 'triangle',
        from: 1250 * pitch,
        to: 620 * pitch,
        volume: 0.4,
        attack: 0.015,
        seconds: 0.3,
      });
      tone(out, {
        wave: 'sawtooth',
        from: 1240 * pitch,
        to: 600 * pitch,
        volume: 0.06,
        seconds: 0.26,
      });
    }),

    bouncer: placed(function (out) {
      const pitch = vary(0.04);
      tone(out, {
        wave: 'triangle',
        from: 980 * pitch,
        to: 190,
        volume: 0.55,
        seconds: 0.17,
      });
      tone(out, { from: 330 * pitch, to: 95, volume: 0.6, seconds: 0.16 });
      tone(out, {
        wave: 'square',
        from: 1960 * pitch,
        to: 400,
        volume: 0.07,
        seconds: 0.1,
      });
    }),

    foam: placed(function (out) {
      const pitch = vary(0.12);
      hiss(out, {
        filter: 'bandpass',
        from: 700 * pitch,
        to: 1500 * pitch,
        q: 1.4,
        volume: 0.34,
        seconds: 0.11,
      });
      tone(out, { from: 210 * pitch, to: 120, volume: 0.2, seconds: 0.07 });
    }),

    squelch: placed(function (out) {
      const pitch = vary(0.25);
      tone(out, {
        from: 170 * pitch,
        to: 420 * pitch,
        volume: 0.34,
        seconds: 0.09,
      });
      hiss(out, {
        filter: 'lowpass',
        from: 1300,
        to: 300,
        volume: 0.28,
        seconds: 0.08,
      });
    }),

    // Climbs with every bounce.
    bounce: placed(function (out, count) {
      const pitch = 260 * Math.pow(2, count / 5);
      tone(out, { from: pitch, to: pitch * 1.9, volume: 0.5, seconds: 0.13 });
      tone(out, {
        wave: 'triangle',
        from: pitch * 3,
        to: pitch * 2,
        volume: 0.16,
        seconds: 0.08,
      });
      hiss(out, {
        filter: 'bandpass',
        from: 1800,
        to: 500,
        volume: 0.25,
        seconds: 0.07,
      });
    }),

    pop: placed(function (out) {
      tone(out, {
        wave: 'triangle',
        from: 1300,
        to: 90,
        volume: 0.6,
        seconds: 0.2,
      });
      hiss(out, {
        filter: 'bandpass',
        from: 3800,
        to: 500,
        volume: 0.5,
        seconds: 0.24,
      });
      tone(out, { from: 160, to: 42, volume: 0.8, seconds: 0.26 });
    }),

    beam: placed(function (out) {
      tone(out, {
        wave: 'sawtooth',
        from: 1900,
        to: 55,
        volume: 0.65,
        seconds: 0.55,
      });
      tone(out, {
        wave: 'square',
        from: 940,
        to: 41,
        volume: 0.35,
        seconds: 0.7,
      });
      tone(out, { from: 140, to: 27, volume: 1.6, seconds: 1 });
      hiss(out, {
        filter: 'bandpass',
        from: 5200,
        to: 260,
        q: 0.9,
        volume: 1.1,
        seconds: 0.8,
      });
      tone(out, {
        from: 1760,
        to: 1740,
        volume: 0.13,
        attack: 0.03,
        seconds: 1.3,
      });
      patter(out, 10, 0.9, 0.3);
      duck(0.6, 0.7);
    }),

    // A shot that hits rock. Now and then it whistles off.
    ricochet: placed(function (out) {
      const now = mixer.context.currentTime;
      if (now - impactTime < IMPACT_GAP_SECONDS) return;
      impactTime = now;
      hiss(out, {
        filter: 'bandpass',
        from: 2400 * vary(0.2),
        to: 420,
        q: 1.2,
        volume: 0.5,
        seconds: 0.11,
      });
      if (Math.random() > 0.16) return;
      const pitch = vary(0.25);
      tone(out, {
        from: 2900 * pitch,
        to: 1100 * pitch,
        volume: 0.09,
        seconds: 0.24,
        delay: 0.02,
      });
    }),

    explosion: placed(function (out, strength) {
      explode(out, strength, 1.5);
      duck(0.6 * strength, 0.8);
    }),

    // The end of a ship.
    shipExplosion: placed(function (out) {
      explode(out, 1.25, 2.6);
      hiss(out, {
        from: 1200,
        to: 80,
        volume: 0.9,
        attack: 0.02,
        seconds: 1.4,
        delay: 0.16,
      });
      tone(out, { from: 75, to: 22, volume: 1.3, seconds: 1.2, delay: 0.16 });
      duck(0.85, 1.8);
    }),

    // The engine catches: a thump and air that rushes in.
    turbo: function () {
      const out = at();
      tone(out, { from: 110, to: 34, volume: 1.2, seconds: 0.38 });
      hiss(out, {
        filter: 'bandpass',
        from: 300,
        to: 2600,
        volume: 0.9,
        attack: 0.05,
        seconds: 0.6,
      });
      hiss(out, { from: 3200, to: 300, volume: 0.6, seconds: 0.3 });
      tone(out, {
        wave: 'sawtooth',
        from: 90,
        to: 330,
        volume: 0.16,
        attack: 0.05,
        seconds: 0.5,
      });
    },

    // An engine that coughs and doesn't catch.
    turboEmpty: function () {
      const out = at();
      for (let i = 0; i < 3; i++) {
        const delay = i * 0.09;
        const volume = 0.3 - i * 0.08;
        hiss(out, {
          noise: 'brown',
          from: 900 - i * 200,
          to: 140,
          volume: volume,
          seconds: 0.08,
          delay: delay,
        });
        tone(out, {
          from: 100 - i * 12,
          to: 46,
          volume: 0.6 * volume,
          seconds: 0.08,
          delay: delay,
        });
      }
    },

    ignite: function (thrust) {
      hiss(at(), {
        from: 900,
        to: 320,
        q: 0.4,
        volume: 0.22 * thrust,
        attack: 0.09,
        seconds: 0.55,
      });
    },

    collision: function (speed) {
      const out = at();
      const force = clamp(speed / 3.2, 0.2, 1);
      hiss(out, {
        from: lerp(500, 3000, force),
        to: 160,
        volume: lerp(0.25, 1, force),
        seconds: lerp(0.16, 0.45, force),
      });
      tone(out, {
        wave: 'triangle',
        from: lerp(120, 170, force),
        to: 40,
        volume: lerp(0.3, 1.2, force),
        seconds: lerp(0.1, 0.3, force),
      });
      if (force < 0.6) return;
      hiss(out, {
        filter: 'bandpass',
        from: 3100,
        to: 900,
        q: 4,
        volume: 0.4,
        seconds: 0.25,
      });
      duck(0.5, 0.4);
    },

    warp: function () {
      const out = at();
      tone(out, { from: 180, to: 1500, volume: 0.6, seconds: 0.35 });
      tone(out, {
        wave: 'triangle',
        from: 1500,
        to: 300,
        volume: 0.4,
        seconds: 0.5,
        delay: 0.12,
      });
      hiss(out, {
        filter: 'bandpass',
        from: 500,
        to: 5200,
        q: 1.2,
        volume: 0.6,
        attack: 0.02,
        seconds: 0.5,
      });
      tone(out, { from: 90, to: 32, volume: 1, seconds: 0.7, delay: 0.1 });
      duck(0.6, 0.5);
    },

    erupt: placed(function (out) {
      hiss(out, {
        from: 1700,
        to: 110,
        volume: 1.2,
        attack: 0.06,
        seconds: 3.2,
      });
      hiss(out, {
        noise: 'brown',
        from: 300,
        to: 60,
        volume: 1.6,
        attack: 0.15,
        seconds: 4,
      });
      tone(out, { from: 85, to: 26, volume: 1.4, seconds: 1.6 });
      patter(out, 14, 2.4, 0.4);
      duck(0.35, 1.2);
    }),

    // Two soft, deep beats, felt more than heard.
    heartbeat: placed(function (out) {
      tone(out, { from: 62, to: 38, volume: 0.9, attack: 0.02, seconds: 0.4 });
      tone(out, {
        from: 54,
        to: 34,
        volume: 0.6,
        attack: 0.02,
        seconds: 0.6,
        delay: 0.3,
      });
    }),

    // The crack comes with the flash when it is close. From far away only the
    // rolling is left, and it is late.
    thunder: function (position) {
      const out = at();
      const distance = mixer.distanceTo(position);
      const near = clamp01(1 - distance / 260);
      const delay = Math.min(2.4, distance / 320);
      if (near > 0) {
        hiss(out, {
          filter: 'highpass',
          from: 2600,
          to: 500,
          volume: 1.3 * near * near,
          seconds: 0.45,
          delay: delay,
        });
        duck(0.45 * near, 1.4);
      }
      for (let i = 0; i < 5; i++) {
        const roll = i * (0.35 + Math.random() * 0.3);
        hiss(out, {
          noise: 'brown',
          from: lerp(160, 620, near) * (1 - i * 0.12),
          to: 45,
          volume: lerp(0.6, 1.9, near) * (1 - i * 0.15) * Math.random(),
          attack: 0.03 + i * 0.09,
          seconds: 1.4 + Math.random() * 1.8,
          delay: delay + roll,
        });
      }
      hiss(out, {
        noise: 'brown',
        from: lerp(120, 300, near),
        to: 40,
        volume: lerp(0.9, 2, near),
        attack: 0.05,
        seconds: 4.2,
        delay: delay,
      });
    },

    // Without a position it is the player's own ship.
    splash: function (strength, position) {
      const out = at(position);
      if (!out) return;
      const now = mixer.context.currentTime;
      if (position && now - splashTime < IMPACT_GAP_SECONDS) return;
      splashTime = now;
      const s = Math.min(1, strength);
      hiss(out, {
        from: 900 + 2600 * s,
        to: 260,
        volume: 0.35 + 0.9 * s,
        seconds: 0.35 + 0.6 * s,
      });
      hiss(out, {
        filter: 'bandpass',
        from: 2600,
        to: 1200,
        volume: 0.28 * s,
        attack: 0.05,
        seconds: 0.9 * s + 0.2,
        delay: 0.08,
      });
      if (s > 0.3)
        tone(out, { from: 150, to: 46, volume: 0.8 * s, seconds: 0.3 });
      for (let i = 0; i < 4 * s; i++) {
        const pitch = 500 + Math.random() * 900;
        tone(out, {
          from: pitch,
          to: pitch * 1.7,
          volume: 0.1,
          seconds: 0.06,
          delay: 0.18 + Math.random() * 0.5,
        });
      }
    },

    sizzle: function () {
      const out = at();
      hiss(out, {
        filter: 'highpass',
        from: 5200,
        to: 1800,
        volume: 0.6,
        attack: 0.01,
        seconds: 0.8,
      });
      tone(out, {
        wave: 'sawtooth',
        from: 95,
        to: 40,
        volume: 0.4,
        seconds: 0.3,
      });
    },

    // Rock coming down; `amount` is the number of voxels.
    crumble: placed(function (out, amount) {
      const s = clamp01(amount / 9000);
      hiss(out, {
        from: 900,
        to: 90,
        volume: 0.25 + 0.6 * s,
        attack: 0.01,
        seconds: 0.35 + 0.8 * s,
      });
      patter(out, 2 + Math.round(10 * s), 0.9, 0.35);
    }),

    // Rock or wood that gives way. `size` 0..1.
    crack: placed(function (out, size) {
      for (let i = 0; i < 3; i++) {
        hiss(out, {
          filter: 'bandpass',
          from: 2400 * vary(0.3),
          to: 500,
          q: 1.6,
          volume: 0.5 + 0.4 * size,
          seconds: 0.05,
          delay: i * 0.07 * vary(0.4),
        });
      }
      tone(out, {
        wave: 'sawtooth',
        from: 95,
        to: 48,
        volume: 0.25 + 0.4 * size,
        attack: 0.03,
        seconds: 0.4,
      });
    }),

    // Ice that breaks: a dry snap that runs away through the sheet, then
    // splinters.
    shatter: placed(function (out, amount) {
      const s = clamp01(amount / 500);
      tone(out, {
        wave: 'triangle',
        from: 1500 * vary(0.3),
        to: 90,
        volume: 0.25 + 0.35 * s,
        seconds: 0.07 + 0.05 * s,
      });
      hiss(out, {
        filter: 'highpass',
        from: 5200,
        to: 2400,
        volume: 0.35 + 0.5 * s,
        seconds: 0.08 + 0.12 * s,
      });
      const splinters = 3 + Math.round(11 * s);
      for (let i = 0; i < splinters; i++) {
        hiss(out, {
          filter: 'bandpass',
          from: 3500 + Math.random() * 5000,
          to: 2600,
          q: 7,
          volume: (0.3 + 0.4 * s) * Math.random(),
          seconds: 0.03 + Math.random() * 0.05,
          delay: 0.04 + Math.random() * (0.2 + 0.7 * s),
        });
      }
    }),

    // It comes down. `force` 0..1.
    thud: placed(function (out, force) {
      tone(out, {
        from: 95,
        to: 26,
        volume: 0.5 + 1.1 * force,
        seconds: 0.25 + 0.5 * force,
      });
      hiss(out, {
        noise: 'brown',
        from: 900,
        to: 60,
        volume: 0.4 + 0.9 * force,
        seconds: 0.4 + 1.1 * force,
      });
      patter(out, 3 + Math.round(8 * force), 0.8, 0.35);
    }),

    // A piece of burning wood that bursts.
    crackle: placed(function (out) {
      hiss(out, {
        filter: 'bandpass',
        from: 1800 * vary(0.5),
        to: 700,
        q: 3,
        volume: 0.12 + 0.2 * Math.random(),
        seconds: 0.03 + 0.05 * Math.random(),
      });
      hiss(out, {
        noise: 'brown',
        from: 500,
        to: 260,
        volume: 0.3,
        attack: 0.08,
        seconds: 0.3,
      });
    }),
  };
}

// Beeps that tell the player something. Same desk, but dry and always at the
// ear.
export function createSignals(mixer) {
  const { hiss, signals } = mixer;

  function beep(from, volume, seconds, delay = 0, to = from, wave = 'sine') {
    mixer.tone(signals, { wave, from, to, volume, seconds, delay });
  }

  function playNotes(notes) {
    notes.forEach(function (note, i) {
      const isLast = i === notes.length - 1;
      beep(note, 0.32, isLast ? 0.2 : 0.11, i * 0.05, note, 'triangle');
    });
  }

  // A plate that slides in.
  function slide(from, to, volume, seconds) {
    hiss(signals, {
      filter: 'bandpass',
      from,
      to,
      q: 1.4,
      volume,
      attack: 0.012,
      seconds,
    });
  }

  return {
    menuMove: function () {
      slide(2600, 3400, 0.22, 0.035);
      beep(523, 0.16, 0.05, 0, 494, 'triangle');
    },
    menuChange: function () {
      slide(3000, 1800, 0.26, 0.05);
      beep(587, 0.2, 0.07, 0, 587, 'triangle');
      beep(880, 0.12, 0.08, 0.03, 880, 'triangle');
    },
    menuSelect: function () {
      slide(700, 3600, 0.55, 0.16);
      beep(147, 0.5, 0.16, 0, 98);
      beep(587, 0.24, 0.1, 0.01, 587, 'triangle');
      beep(880, 0.22, 0.2, 0.06, 880, 'triangle');
    },
    menuBack: function () {
      slide(2800, 600, 0.45, 0.14);
      beep(587, 0.2, 0.09, 0, 587, 'triangle');
      beep(440, 0.2, 0.16, 0.05, 440, 'triangle');
    },
    // An engine that catches fire.
    menuLaunch: function () {
      slide(300, 5200, 0.9, 0.7);
      beep(73, 0.9, 0.75, 0, 147, 'triangle');
      beep(110, 0.8, 0.5, 0.02, 37);
      playNotes([587, 880, 1175]);
    },
    weaponSwitch: function () {
      hiss(signals, {
        filter: 'bandpass',
        from: 1700,
        to: 2600,
        q: 3,
        volume: 0.5,
        seconds: 0.04,
      });
      beep(784, 0.22, 0.09, 0.02, 784, 'triangle');
      beep(988, 0.2, 0.12, 0.055, 988, 'triangle');
    },
    weaponReady: function () {
      beep(1318, 0.3, 0.12);
      beep(1976, 0.08, 0.1, 0.02);
    },
    // A trigger that clicks on an empty chamber.
    weaponDenied: function () {
      slide(1100, 500, 0.8, 0.03);
      beep(185, 0.65, 0.06, 0, 120, 'triangle');
    },
    hitMarker: function () {
      hiss(signals, {
        filter: 'bandpass',
        from: 3400,
        to: 2200,
        q: 2,
        volume: 0.7,
        seconds: 0.03,
      });
      beep(1650, 0.42, 0.06, 0, 1950, 'triangle');
      beep(2480, 0.24, 0.09, 0.02);
    },
    kill: function () {
      playNotes([659, 988, 1319]);
    },
    repair: function () {
      beep(494, 0.26, 0.1, 0, 494, 'triangle');
      beep(659, 0.3, 0.18, 0.09, 659, 'triangle');
    },
    lockAcquired: function () {
      beep(740, 0.34, 0.07, 0, 760, 'triangle');
      beep(1108, 0.36, 0.2, 0.07, 1112, 'triangle');
    },
    // Another ship marked, higher with each.
    mark: function (count) {
      const pitch = 660 * Math.pow(2, (count - 1) / 6);
      beep(pitch, 0.34, 0.06, 0, pitch * 1.03, 'triangle');
    },
    lockLost: function () {
      beep(500, 0.3, 0.2, 0, 240, 'triangle');
    },
    // Low and sore. Close to the end a second note rubs against the first.
    hullWarning: function (isCritical) {
      const pitch = isCritical ? 330 : 262;
      beep(pitch, 0.65, 0.2, 0, pitch * 0.94, 'triangle');
      if (isCritical) beep(pitch * 1.06, 0.5, 0.2, 0, pitch, 'triangle');
      beep(82, 0.7, 0.24, 0, 50);
    },
    // A sonar that has found you, softer from far away.
    lockPing: function (threat) {
      const pitch = 640 * (0.9 + 0.3 * threat);
      beep(pitch, 0.42 * threat, 0.42, 0, pitch * 0.97);
      beep(pitch * 2.01, 0.1 * threat, 0.16, 0, pitch * 1.98);
    },
    // Short and dry, unlike the ping before it.
    missileBeep: function (closeness) {
      const pitch = 880 + 420 * closeness;
      beep(pitch, 0.42, 0.06, 0, pitch, 'triangle');
      beep(pitch * 1.5, 0.14, 0.04);
    },
    // The last seconds of a match, the last three higher.
    tick: function (secondsLeft) {
      const pitch = secondsLeft > 3 ? 587 : 880;
      beep(pitch, 0.6, 0.16, 0, pitch, 'triangle');
      beep(pitch / 4, 0.5, 0.12, 0, pitch / 8);
    },
    pause: function () {
      playNotes([1047, 784, 659, 523]);
    },
    unpause: function () {
      playNotes([523, 659, 784, 1047]);
    },
  };
}
