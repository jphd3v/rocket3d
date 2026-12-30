import { lerp } from '../math.js';
import { MAT } from './materials.js';
import { blob, limb, spike } from './stamps.js';

// Plants of dry and warm places, most of them from the Canary Islands. Each
// function takes the place [x, y, z] on the ground, a height and { noise,
// random }, and returns stamps.

function around(share) {
  const turn = share * Math.PI * 2;
  return [Math.cos(turn), Math.sin(turn)];
}

function leaves(at, reach, height, noise) {
  return blob(at, [reach, height, reach], {
    material: MAT.LEAF,
    noise: noise,
    bump: 0.3,
    ragged: 0.08,
  });
}

// Forks again and again below a crown like an umbrella.
export function dragonTree([x, y, z], height, { noise, random }) {
  const thick = height * 0.075 + 0.8;
  const neck = [x, y + height * 0.42, z];
  const features = [
    limb(
      [
        [x, y - 3, z, thick * 1.35],
        [...neck, thick],
      ],
      { material: MAT.BARK, noise: noise, bump: 0.6 }
    ),
  ];
  const turn = random();
  for (let i = 0; i < 5; i++) {
    const [dx, dz] = around(turn + i / 5);
    const fork = [
      x + dx * height * 0.17,
      y + height * lerp(0.6, 0.66, random()),
      z + dz * height * 0.17,
    ];
    features.push(
      limb(
        [
          [...neck, thick * 0.7],
          [...fork, thick * 0.5],
        ],
        { material: MAT.BARK }
      )
    );
    for (let k = 0; k < 3; k++) {
      const [ex, ez] = around(turn + (i + (k - 1) * 0.36) / 5);
      const out = height * (k === 1 ? 0.44 : 0.29);
      const tip = [
        x + ex * out,
        y + height * (k === 1 ? 0.8 : 0.87),
        z + ez * out,
      ];
      features.push(
        limb(
          [
            [...fork, thick * 0.45],
            [...tip, 0.8],
          ],
          { material: MAT.BARK }
        ),
        leaves([tip[0], tip[1] + 1, tip[2]], height * 0.16, 2.6, noise)
      );
    }
  }
  features.push(
    leaves([x, y + height * 0.94, z], height * 0.27, height * 0.07, noise)
  );
  return features;
}

// A trunk like a barrel with a few short branches on top.
export function baobab([x, y, z], height, { noise, random }) {
  const thick = height * 0.17;
  const features = [
    limb(
      [
        [x, y - 4, z, thick * 1.25],
        [x, y + height * 0.3, z, thick],
        [x, y + height * 0.6, z, thick * 0.85],
        [x, y + height * 0.72, z, thick * 0.4],
      ],
      { material: MAT.BARK, noise: noise, bump: 1.4 }
    ),
  ];
  const turn = random();
  for (let i = 0; i < 8; i++) {
    const [dx, dz] = around(turn + i / 8);
    const out = height * lerp(0.3, 0.46, random());
    const top = y + height * lerp(0.82, 1, random());
    features.push(
      limb(
        [
          [x + dx * thick * 0.4, y + height * 0.6, z + dz * thick * 0.4, 2.6],
          [x + dx * out * 0.7, y + height * 0.74, z + dz * out * 0.7, 1.7],
          [x + dx * out, top, z + dz * out, 0.9],
        ],
        { material: MAT.BARK }
      ),
      leaves([x + dx * out, top, z + dz * out], height * 0.15, 3, noise)
    );
  }
  return features;
}

// A column with arms that bend up, and a flower on its head.
export function cactus([x, y, z], height, { noise, random }) {
  const thick = height * 0.045 + 0.9;
  const features = [
    limb(
      [
        [x, y - 2, z, thick],
        [x, y + height, z, thick * 0.85],
      ],
      { material: MAT.CACTUS }
    ),
    blob([x, y + height + thick, z], [1.6, 1.2, 1.6], {
      material: MAT.TAJINASTE,
      noise: noise,
    }),
  ];
  const arms = 1 + Math.floor(random() * 3);
  const turn = random();
  for (let i = 0; i < arms; i++) {
    const [dx, dz] = around(turn + i / arms);
    const out = thick * 3;
    const low = y + height * lerp(0.3, 0.5, random());
    const r = thick * 0.7;
    features.push(
      limb(
        [
          [x, low, z, r],
          [x + dx * out, low + r, z + dz * out, r],
          [
            x + dx * out,
            low + height * lerp(0.28, 0.45, random()),
            z + dz * out,
            r * 0.9,
          ],
        ],
        { material: MAT.CACTUS }
      )
    );
  }
  return features;
}

// The cardón: a crowd of upright columns out of one root.
export function candelabra([x, y, z], height, { random }) {
  const features = [];
  const count = 9 + Math.floor(random() * 7);
  for (let i = 0; i < count; i++) {
    // Turning by this share of a circle spreads them evenly.
    const [dx, dz] = around(i * 0.382);
    const share = Math.sqrt(i / count);
    const out = height * 0.55 * share;
    const top = y + height * (1 - 0.45 * share) * lerp(0.8, 1.1, random());
    features.push(
      limb(
        [
          [x + dx * out * 0.4, y - 2, z + dz * out * 0.4, 1],
          [x + dx * out, y + height * 0.16, z + dz * out, 1.05],
          [x + dx * out, top, z + dz * out, 0.95],
        ],
        { material: MAT.CACTUS }
      )
    );
  }
  return features;
}

// A tall candle of red flowers on a rosette of leaves.
export function tajinaste([x, y, z], height, { noise }) {
  return [
    leaves([x, y + 1, z], 3, 1.6, noise),
    spike([x, y, z], -height, height * 0.13 + 0.6, {
      noise: noise,
      pick: function () {
        return MAT.TAJINASTE;
      },
    }),
  ];
}

// The date palm of the Canary Islands: a stout trunk and a full round crown.
export function datePalm([x, y, z], height, { random }) {
  const thick = height * 0.06 + 0.7;
  const top = y + height;
  const features = [
    limb(
      [
        [x, y - 3, z, thick * 1.2],
        [x, top - 2, z, thick],
        [x, top, z, thick * 1.7],
      ],
      { material: MAT.BARK }
    ),
  ];
  const long = height * 0.46;
  for (let i = 0; i < 20; i++) {
    const [dx, dz] = around(i * 0.382);
    // From fronds that hang to some that stand up.
    const lift = lerp(-0.7, 0.75, i / 19);
    const out =
      long * lerp(0.85, 0.5, Math.abs(lift)) * lerp(0.9, 1.1, random());
    features.push(
      limb(
        [
          [x, top, z, 0.8],
          [
            x + dx * out * 0.55,
            top + long * (0.22 + lift * 0.5),
            z + dz * out * 0.55,
            1.2,
          ],
          [x + dx * out, top + long * lift * 0.75, z + dz * out, 0.6],
        ],
        { material: MAT.LEAF }
      )
    );
  }
  return features;
}
