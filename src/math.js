export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value) {
  return clamp(value, 0, 1);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// How far `point` is from the closest of `places`.
export function nearestDistance(places, point) {
  let nearest = Number.POSITIVE_INFINITY;
  for (const place of places) {
    nearest = Math.min(nearest, place.distanceTo(point));
  }
  return nearest;
}

// Takes three points { x, y, z }.
export function distanceSqToSegment(point, start, end) {
  const x = end.x - start.x;
  const y = end.y - start.y;
  const z = end.z - start.z;
  const lengthSq = x * x + y * y + z * z;
  const dot =
    (point.x - start.x) * x + (point.y - start.y) * y + (point.z - start.z) * z;
  const t = lengthSq > 0.0001 ? clamp01(dot / lengthSq) : 0;
  const dx = point.x - start.x - x * t;
  const dy = point.y - start.y - y * t;
  const dz = point.z - start.z - z * t;
  return dx * dx + dy * dy + dz * dz;
}

// How much of the way to a goal is covered in `steps` steps that each cover
// `share` of what is left: the same motion at every frame rate.
export function shareIn(share, steps) {
  return 1 - Math.pow(1 - share, steps);
}
