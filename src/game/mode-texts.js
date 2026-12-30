const DOGFIGHT = 'Dogfight';

// What the loading screen says about each mode, and what stands in the picture when
// it begins.
export const MODE_TEXTS = {
  dogfight: {
    title: 'All against all',
    hint: 'Shoot down the others. The leader counts double.',
    opening: DOGFIGHT,
  },
  teams: {
    title: 'Teams',
    hint: 'Shoot down the other teams. The leader counts double.',
    opening: DOGFIGHT,
  },
  coop: {
    title: 'All against the computer',
    hint: "Shoot down the computer's ships together.",
    opening: DOGFIGHT,
  },
  bases: {
    title: 'Bases',
    hint: 'Shoot the guards of a base, then hover over its pad.',
    opening: 'Take the bases',
  },
  free: {
    title: 'Free flight',
    hint: 'No points, no clock. Green lights repair whoever flies slowly.',
    opening: 'Free flight',
  },
};
