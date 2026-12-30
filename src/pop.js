// Plays a short animation once, unless the player wants no motion. The frames
// should use `scale` and `translate`, which leave the `transform` of the element
// alone.
export function animate(element, frames, duration) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  element.animate(frames, { duration: duration, easing: 'ease' });
}

// A sign jumps up and falls back.
export function pop(element) {
  animate(element, [{ scale: 1.35 }, { scale: 0.95 }, { scale: 1 }], 260);
}

// A button gives way under the press, down to `depth` of its size.
export function press(element, depth = 0.95) {
  animate(element, [{ scale: depth }, { scale: 1.02 }, { scale: 1 }], 180);
}

// A value comes in from the side that it was changed to: -1 left, 1 right.
export function bump(element, side) {
  animate(
    element,
    [
      { translate: `${side * 0.75}rem`, opacity: 0.3 },
      { translate: `${side * -0.125}rem`, opacity: 1 },
      { translate: 0 },
    ],
    160
  );
}
