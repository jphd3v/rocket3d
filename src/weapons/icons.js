const INK = '#1a0a14';

function icon(body) {
  return (
    '<svg viewBox="0 0 48 48" fill="none" stroke="' +
    INK +
    '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round">' +
    body +
    '</svg>'
  );
}

// One picture per weapon id, and the color that goes with it.
export const WEAPON_ICONS = {
  bullets: {
    color: '#ffc83d',
    svg: icon(
      '<path fill="#ffc83d" d="M24 7l9 3 5 8-13 6z"/>' +
        '<path fill="#fff3c4" d="M29 13l5 2 1 3-6 2z" stroke="none"/>' +
        '<path fill="#ff9d2e" d="M22 14L6 24l19 0zM30 25L10 36l22-6z"/>' +
        '<path fill="#ffc83d" d="M35 24l7 3-2 6-9 1z"/>'
    ),
  },
  shotgun: {
    color: '#ff7a3a',
    svg: icon(
      '<path fill="#ff7a3a" d="M5 43l19-31 5 6z"/>' +
        '<path fill="#ff7a3a" d="M5 43l31-19-6-6z"/>' +
        '<path fill="#ffd9a0" d="M5 43l22-24 2 2z" stroke="none"/>' +
        '<circle cx="25" cy="8" r="3.4" fill="#ffe08a"/>' +
        '<circle cx="35" cy="6.5" r="3.4" fill="#ffe08a"/>' +
        '<circle cx="33" cy="15" r="3.4" fill="#ffe08a"/>' +
        '<circle cx="42" cy="14" r="3.4" fill="#ffe08a"/>' +
        '<circle cx="40" cy="24" r="3.4" fill="#ffe08a"/>'
    ),
  },
  missile: {
    color: '#ff9259',
    svg: icon(
      '<path fill="#ff5a2a" d="M15 27L4 44l17-11z"/>' +
        '<path fill="#ffd36b" d="M15 30l-6 9 9-6z" stroke="none"/>' +
        '<path fill="#ff9259" d="M17 21l-9 3 7 5zM27 31l-3 9-5-7z"/>' +
        '<path fill="#e9ece6" d="M14 28l6 6 19-18-7-7z"/>' +
        '<path fill="#ff9259" d="M32 9l12-5-5 12z"/>'
    ),
  },
  swarm: {
    color: '#ff6fae',
    svg: icon(
      '<path stroke="#ff6fae" stroke-width="3" d="M8 43C8 30 9 22 14 14M22 43c0-10 1-16 3-23M36 43c0-8 0-12 1-16"/>' +
        '<path fill="#ff6fae" d="M18 4l2 12-10-4z"/>' +
        '<path fill="#ffd0e4" d="M28 9l3 13-11-2z"/>' +
        '<path fill="#ff6fae" d="M39 16l4 12-12 0z"/>'
    ),
  },
  fireblaster: {
    color: '#ff5a1f',
    svg: icon(
      '<path fill="#ff5a1f" d="M25 3c2 9 14 14 14 27 0 9-7 15-15 15S9 39 9 30c0-7 5-9 6-16 4 2 5 5 5 8 4-5 6-11 5-19z"/>' +
        '<path fill="#ffb02e" d="M24 24c1 5 7 7 7 13 0 4-3 7-7 7s-7-3-7-7c0-4 5-7 7-13z" stroke="none"/>' +
        '<path fill="#fff3c4" d="M24 34c1 2 3 3 3 6 0 2-1 3-3 3s-3-1-3-3c0-3 2-4 3-6z" stroke="none"/>'
    ),
  },
  bouncer: {
    color: '#7dff5a',
    svg: icon(
      '<path fill="#7a7086" d="M3 3h42v7H3zM3 38h42v7H3z"/>' +
        '<path stroke="#7dff5a" stroke-width="3.4" d="M6 24l8 13 13-26 6 12"/>' +
        '<circle cx="35" cy="26" r="7.5" fill="#7dff5a"/>' +
        '<circle cx="33" cy="24" r="3" fill="#f1ffe6" stroke="none"/>'
    ),
  },
  flares: {
    color: '#ffe08a',
    svg: icon(
      '<path stroke="#ffe08a" stroke-width="3.2" d="M24 6c-1 6-1 9 0 14M24 20C16 21 10 25 6 33M24 20c8 1 14 5 18 13M24 20c-3 7-5 12-6 20M24 20c3 7 5 12 6 20"/>' +
        '<circle cx="6" cy="34" r="4.4" fill="#ff9d2e"/>' +
        '<circle cx="18" cy="42" r="4.4" fill="#ff9d2e"/>' +
        '<circle cx="30" cy="42" r="4.4" fill="#ff9d2e"/>' +
        '<circle cx="42" cy="34" r="4.4" fill="#ff9d2e"/>' +
        '<circle cx="24" cy="18" r="6" fill="#fff3c4"/>'
    ),
  },
  'black-hole': {
    color: '#b98aff',
    svg: icon(
      '<ellipse cx="24" cy="24" rx="21" ry="9" fill="#b98aff" transform="rotate(-24 24 24)"/>' +
        '<ellipse cx="24" cy="24" rx="15" ry="5" fill="#f3e6ff" stroke="none" transform="rotate(-24 24 24)"/>' +
        '<circle cx="24" cy="24" r="8.5" fill="#1a0a14"/>' +
        '<path stroke="#b98aff" stroke-width="3.2" d="M12 30c7 1 17-3 23-9"/>'
    ),
  },
  mines: {
    color: '#ffb02e',
    svg: icon(
      '<path d="M24 3v42M3 24h42M9 9l30 30M39 9L9 39" stroke-width="4"/>' +
        '<circle cx="24" cy="24" r="13" fill="#7a7086"/>' +
        '<circle cx="24" cy="24" r="6" fill="#ffb02e"/>' +
        '<circle cx="22" cy="22" r="2" fill="#fff3c4" stroke="none"/>'
    ),
  },
  troopers: {
    color: '#ff8fb0',
    svg: icon(
      '<path fill="#ff8fb0" d="M5 19C5 9 13 3 24 3s19 6 19 16l-9-3-10 3-10-3z"/>' +
        '<path d="M6 19l14 14M42 19L28 33M24 19v9"/>' +
        '<circle cx="24" cy="31" r="4.5" fill="#ffe3c4"/>' +
        '<path fill="#ff8fb0" d="M20 36h8v5h-8z"/>' +
        '<path d="M21 41l-2 5M27 41l2 5M28 37l7-1"/>'
    ),
  },
  'foam-gun': {
    color: '#ff9ad0',
    svg: icon(
      '<path fill="#7a7086" d="M4 33l13-13 9 9-13 13z"/>' +
        '<path fill="#ff9ad0" d="M20 24c-3-6 2-11 7-9 0-7 8-10 12-5 6 0 8 7 4 10 3 6-3 11-8 9-3 5-11 3-11-2-2 0-4-1-4-3z"/>' +
        '<path fill="#ffe3f3" d="M28 18c2-3 6-3 8-1-3 0-6 2-7 4z" stroke="none"/>' +
        '<path d="M9 28l9 9"/>'
    ),
  },
  'drill-beam': {
    color: '#5ab4ff',
    svg: icon(
      '<path fill="#7a7086" d="M19 3h20v14H19zM19 31h20v14H19z"/>' +
        '<path fill="#5ab4ff" d="M3 24l12-8h24l6 8-6 8H15z"/>' +
        '<path fill="#effaff" d="M9 24l8-3.5h22l3 3.5-3 3.5H17z" stroke="none"/>'
    ),
  },
};
