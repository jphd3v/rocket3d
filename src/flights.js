// How ships answer to the stick, by the names that are stored for a player.
//
// pitch, roll, yaw  how fast they turn, and the curve of the stick: above 1 a small
//                   push turns less, for fine aim. The stick to the side does
//                   both `roll` and `yaw`, which moves the nose sideways.
// rise              how fast a turn builds up
// grip              share of the sideways drift that the burning engine takes away
//                   per step. A ship that glides keeps all of it.
// bank              how far a ship leans into a turn, in radians. It levels itself
//                   again when the stick is let go. With 0 it rolls freely.
export const FLIGHTS = {
  classic: {
    label: 'CLASSIC',
    note: 'Roll, then pull. The ship drifts for long.',
    pitch: { rate: 1.1, curve: 1 },
    roll: { rate: 1.4, curve: 1 },
    yaw: { rate: 0, curve: 1 },
    rise: 0.05,
    grip: 0,
    bank: 0,
  },
  nimble: {
    label: 'NIMBLE',
    note: 'Finer aim, quicker turns. A small push to the side turns the nose.',
    pitch: { rate: 1.65, curve: 1.6 },
    roll: { rate: 1.7, curve: 2.2 },
    yaw: { rate: 0.6, curve: 1.3 },
    rise: 0.09,
    grip: 0.012,
    bank: 0,
  },
  familiar: {
    label: 'FAMILIAR',
    note: 'Left and right turn the ship, and it levels itself.',
    pitch: { rate: 1.5, curve: 1.6 },
    roll: { rate: 1.7, curve: 1 },
    yaw: { rate: 1.35, curve: 1.6 },
    rise: 0.09,
    grip: 0.03,
    bank: 0.8,
  },
};
