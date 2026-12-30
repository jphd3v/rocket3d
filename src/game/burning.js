// Whether the engine of a ship burns, which gives it away in the dark.
export function isBurning({ actions }) {
  return actions.thrust > 0.1 || actions.turboPower > 0;
}
