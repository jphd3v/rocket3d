import { LOOK } from '../render/particles.js';
import { createHomers } from './homers.js';

export const MISSILE = {
  id: 'missile',
  label: 'MISSILE',
  hint: 'Follows a locked rival',
  meters: { power: 1, rate: 0.1, range: 0.8, dig: 0.9 },
  fireIntervalMs: 4000,
  kick: 2.6,
  recoil: 1.9,
  shake: 0.4,
  create: createMissile,
};

const KIND = {
  limit: 4,
  speed: 1.35,
  lifetime: 150,
  turnRate: 1.1,
  scale: 1,
  crater: 17,
  // Boulders that fly far.
  rubble: { count: 110, jet: 0.25, burst: 0.9, spray: 0.3, big: 0.4 },
  directDamage: 40,
  blastRadius: 24,
  blastDamage: 42,
  blastForce: 2.8,
  smoke: {
    look: LOOK.MIST,
    color: [0.6, 0.56, 0.6],
    alpha: 0.45,
    size: 0.24,
    growth: 1.5,
    gravity: -2,
    drag: 2,
    life: 0.6,
  },
  bang: 1,
  sound: 'missile',
};

// One large missile for the ship that is locked.
function createMissile(kit, tell) {
  const { launch, ...works } = createHomers(kit, tell, KIND);
  works.fire = function () {
    launch(kit.gunnery.forward, kit.getLockedTarget());
  };
  return works;
}
