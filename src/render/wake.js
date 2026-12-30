import { Vector4 } from 'three';

const SPACING_SECONDS = 0.25;
const FADE_SECONDS = 2.4;

// Remembers where a ship has just been, for the plants that light up behind
// it. `points` are for the uWake uniform; w is how fresh they are.
export function createWake(count) {
  const points = Array.from({ length: count }, function () {
    return new Vector4(0, 0, 0, 0);
  });
  let current = 0;
  let age = 0;

  // Once per frame.
  function update(position, isFlying, deltaSeconds) {
    for (const point of points) {
      point.w = Math.max(0, point.w - deltaSeconds / FADE_SECONDS);
    }
    if (!isFlying) return;
    age += deltaSeconds;
    if (age >= SPACING_SECONDS) {
      age = 0;
      current = (current + 1) % points.length;
    }
    points[current].set(position.x, position.y, position.z, 1);
  }

  return { points: points, update: update };
}
