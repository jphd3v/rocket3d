// What a weapon tells about a shot that lives on after it was fired. Its works
// call tell(news, shot) with a shot { id, position, velocity } and, if it has
// them, the ships `struck` and `target`, and at other computers
// follow(news, shot) of the same weapon shows it.
export const NEWS = {
  BEGINS: 0,
  // A new course, a bounce, a fuse that burns, a hole that opens.
  CHANGES: 1,
  ENDS: 2,
};

// How much longer than its life a shot is shown when its end is not told.
export const PATIENCE_STEPS = 60;

let latest = 0;

// Tells the shots of a computer apart while they live.
export function createId() {
  latest = (latest + 1) & 255;
  return latest;
}
