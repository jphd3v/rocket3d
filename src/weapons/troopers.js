export const TROOPERS = {
  id: 'troopers',
  label: 'TROOPERS',
  hint: 'Three soldiers who shoot at anyone but you, mostly',
  meters: { power: 0.35, rate: 0.15, range: 0.6, dig: 0 },
  fireIntervalMs: 7000,
  kick: 0,
  recoil: 0.35,
  shake: 0.05,
  create: createTrooperDrop,
};

// Drops troopers, see game/troopers.js for what they do on their own and how
// other computers show them.
function createTrooperDrop({ troopers, ship, power, isShow, sounds }) {
  return {
    fire: function () {
      if (isShow) sounds.troopers(ship.rocket.position);
      else troopers.drop(ship, power);
    },
    update: function () {},
  };
}
