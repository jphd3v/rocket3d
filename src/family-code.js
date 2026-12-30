import { CLOSED, MAX_NAME_LENGTH } from './net/protocol.js';
import { joinRoom, lookIntoRoom } from './net/room.js';
import { storage } from './storage.js';

const CODE_KEY = 'rocket3d.familyCode';
const NAME_KEY = 'rocket3d.name';

// What the player goes by online, or null if nobody has asked yet.
export function getPilotName() {
  return storage.read(NAME_KEY);
}

// Whether the form is open.
export function isSigningIn() {
  return document
    .getElementById('loading-screen')
    .classList.contains('is-asking');
}

// Shows the form on the loading screen until the player has typed a code.
// Returns { name, code }.
function ask(note, name, code) {
  const screen = document.getElementById('loading-screen');
  const back = document.getElementById('loading-back');
  // The start menu has hidden it.
  const { display } = screen.style;
  screen.style.display = '';
  back.hidden = false;
  const form = document.getElementById('family-form');
  const nameInput = document.getElementById('family-name');
  const codeInput = document.getElementById('family-code');
  document.getElementById('loading-warning').textContent = note;
  screen.classList.add('is-asking');
  nameInput.maxLength = MAX_NAME_LENGTH;
  nameInput.value = name || '';
  codeInput.value = code;
  const first = name === null ? nameInput : codeInput;
  first.focus();
  first.select();
  return new Promise(function (resolve) {
    form.onsubmit = function (event) {
      event.preventDefault();
      if (!codeInput.value.trim()) {
        codeInput.focus();
        return;
      }
      screen.classList.remove('is-asking');
      screen.style.display = display;
      back.hidden = true;
      document.getElementById('loading-warning').textContent = '';
      resolve({ name: nameInput.value, code: codeInput.value });
    };
  });
}

// Calls attempt({ name, code }) and returns what comes of it. Asks for the
// player's name, which may be left out, and for the family code until it is
// right, and remembers both.
async function signIn(attempt, isAsking) {
  const known = {
    name: getPilotName(),
    code: storage.read(CODE_KEY) || '',
  };
  const isKnown = known.name !== null && known.code !== '';
  let answer =
    isKnown && !isAsking ? known : await ask('', known.name, known.code);
  while (true) {
    const { name, code } = answer;
    try {
      const result = await attempt(answer);
      storage.write(CODE_KEY, code);
      storage.write(NAME_KEY, name);
      return result;
    } catch (error) {
      const { WRONG_CODE, TOO_MANY_TRIES } = CLOSED;
      if (![WRONG_CODE, TOO_MANY_TRIES].includes(error.closed)) throw error;
      answer = await ask(error.message, name, code);
    }
  }
}

// Joins the room that `gameConfig` names.
export function enterRoom(gameConfig) {
  return signIn(function ({ name, code }) {
    return joinRoom(gameConfig, code, name);
  }, false);
}

// Tells who is in a room, see net/room.js. With `isAsking` the player can type
// another name first.
export function visitRoom(address, isAsking) {
  return signIn(function ({ code }) {
    return lookIntoRoom(address, code);
  }, isAsking);
}
