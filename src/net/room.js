import { buildInfo } from 'virtual:build-info';
import { MAX_SHIPS } from '../game/liveries.js';
import {
  AWAY_BYTE,
  cleanName,
  CLOSED,
  CODE_HEADER,
  createKey,
  HEADER_BYTES,
  IS_LAST_BYTE,
  KIND,
  KIND_BYTE,
  MAX_MESSAGE_BYTES,
  packCode,
  packName,
  packReturn,
  PING,
  PONG,
  PROTOCOL,
  ROOM_PATH,
  SHOOTER_BYTE,
  TARGET_BYTE,
} from './protocol.js';
import { cutChanges } from './terrain-code.js';

// What may wait to be sent before states are left out. On a slow line it is
// better to do without some than to send old ones.
const MOST_BYTES_WAITING = 1024;
// How often a player whose connection is lost tries to come back, too.
const PING_INTERVAL_MS = 2000;
// When there has been no answer for this long, the connection counts as lost.
// Browsers notice it much later.
const LONGEST_SILENCE_MS = 8000;
// How long the seat of a player who got lost counts as theirs.
const RETURN_MS = 20000;

// Old changes of the terrain are made in pieces of so many, and the connection
// gets a turn after so many milliseconds.
const CATCH_UP_CHANGES = 8;
const CATCH_UP_MS = 100;

const REASONS = {
  [CLOSED.FULL]: 'the room is full.',
  [CLOSED.WRONG_CODE]: 'that is not the family code.',
  [CLOSED.TOO_MANY_TRIES]: 'too many tries. Wait ten minutes.',
  [CLOSED.OUTDATED]:
    'the others have loaded another version of the game. Reload the page, all of you.',
};

function ignore() {}

function createError(closed) {
  const error = new Error(REASONS[closed] || 'the room does not answer.');
  return Object.assign(error, { closed });
}

function getRoomUrl(address) {
  return new URL(ROOM_PATH + address, window.location.href);
}

// Tells who is in a room without going in: { level, mode, rivals, players }, where
// players is a list of { seat, name }. Fails like joinRoom.
export async function lookIntoRoom(address, code) {
  const response = await fetch(getRoomUrl(address), {
    headers: { [CODE_HEADER]: packCode(code) },
  });
  if (!response.ok) throw createError();
  const news = await response.json();
  if (news.closed) throw createError(news.closed);
  return news;
}

function joinBytes(parts) {
  const length = parts.reduce(function (sum, part) {
    return sum + part.length;
  }, 0);
  const all = new Uint8Array(length);
  let end = 0;
  for (const part of parts) {
    all.set(part, end);
    end += part.length;
  }
  return all;
}

// Returns what comes in `parts` after all that is in `known`, or null if they
// don't begin with it.
function findNew(parts, known) {
  const old = joinBytes(known);
  const all = joinBytes(parts);
  const isSame = old.every(function (byte, i) {
    return byte === all[i];
  });
  if (!isSame) return null;
  let skipped = old.length;
  const rest = [];
  for (const part of parts) {
    if (skipped < part.length) rest.push(part.subarray(skipped));
    skipped = Math.max(0, skipped - part.length);
  }
  return rest;
}

// Connects to a room, which gives this player a seat. Whoever is there first
// picks level, mode and the number of rivals (see game-config.js): use those of
// the result.
// Fails with an error whose `closed` is one of CLOSED, if the room gave a
// reason.
//
// When the connection is lost later, it comes back by itself, with the same seat
// and all changes of the terrain that were made meanwhile.
export function joinRoom(game, code, pilot) {
  const { room: address, levelId, mode, rivals } = game;
  const key = createKey();
  // Null while there is no connection.
  let socket = null;
  let hasJoined = false;
  let admit = null;
  let refuse = null;
  // All changes of the terrain since the level was opened, in several parts. The
  // host sends them to everybody who joins or comes back.
  let history = [];
  let hasHistory = false;
  // What the host has sent of them so far, and those that were made meanwhile.
  // Null while nothing is on its way.
  let parts = null;
  let late = null;
  // The seat of the host who sends it.
  let historian = 0;
  // Since when it is due.
  let historyTime = 0;
  let onTerrain = null;
  let finishHistory = null;
  let failHistory = null;
  let isAway = true;
  // When the room was opened, on the clock of this computer.
  let startTime = 0;
  let pingTime = 0;
  // Since when an answer is due, or 0.
  let waitTime = 0;
  let checking = 0;
  // By seat: the timers that give up those who got lost.
  const missing = new Map();
  // The seats of those who are there.
  const others = new Set();

  const room = {
    seat: 0,
    levelId: levelId,
    mode: mode,
    rivals: rivals,
    // What the players call themselves, by seat. May be ''.
    names: [],
    // Whether there is a connection. If there is none, it may come back, unless
    // `isOver`: then the player flies on alone.
    isOpen: false,
    isOver: false,
    // The seat of the player who decides what falls, settles and burns, and how
    // the match stands.
    host: 0,
    // Whether that is the one at this computer.
    decides: function () {
      return room.isOver || (room.isOpen && room.host === room.seat);
    },
    // Whether a player sits there, or may come back to it.
    isTaken: function (seat) {
      return seat === room.seat || others.has(seat) || missing.has(seat);
    },
    // How long a message takes to the room and back, in milliseconds.
    roundTrip: 0,
    // How long the room has been open, in seconds: the same for all in it.
    readAge: function () {
      return (performance.now() - startTime) / 1000;
    },
    // Resolves when all earlier changes of the terrain are here.
    historyIsComplete: new Promise(function (resolve, reject) {
      finishHistory = resolve;
      failHistory = reject;
    }),
    // The ships of another computer, see ship-state.js: (message).
    onState: ignore,
    // Something about a shot of another player, see shots.js: (message).
    onShot: ignore,
    // The troopers of another computer, see trooper-state.js: (message).
    onTroopers: ignore,
    // How the match stands, see match-state.js: (message).
    onMatch: ignore,
    // Somebody has hit a ship of this computer, see hits.js: (message).
    onHit: ignore,
    // Another player has left: (seat).
    onLeave: ignore,
    // The connection is lost, but may come back.
    onLost: ignore,
    // It is back.
    onReturn: ignore,
    // It does not come back.
    onOver: ignore,
    // It is back, but the level at this computer is not that of the room any
    // more: open it anew.
    onOutdated: ignore,
    // Somebody takes everybody to another level: ({ level, mode, rivals, seat,
    // name }).
    // The room is closed then.
    onMove: ignore,
    move: function (next) {
      const news = {
        level: next.levelId,
        mode: next.mode,
        // Everybody who is here needs a seat there.
        rivals: Math.min(next.rivals, MAX_SHIPS - 1 - others.size),
      };
      room.send(JSON.stringify(news));
    },
    // Sends what the next message of its kind makes up for, unless nobody is there
    // to hear it or the line is too slow.
    sendNews: function (bytes) {
      if (!room.isOpen || others.size === 0) return;
      if (socket.bufferedAmount < MOST_BYTES_WAITING) room.send(bytes);
    },
    send: function (bytes) {
      if (room.isOpen && socket.readyState === WebSocket.OPEN) {
        socket.send(bytes);
      }
    },
    // While the player is away, somebody else is the host. At first everybody is.
    setAway: function (value) {
      isAway = value;
      // Without the history nobody can be the host.
      if (!parts) tellAway();
    },
    // Gives the seat back.
    leave: function () {
      finish();
      room.isOver = true;
    },
    // Calls visit(bytes, isOld, shooter) for all changes of the terrain so far,
    // and from then on for each that comes. The shooter is a seat, or -1. There
    // may be so many old ones that they take longer than the connection may stay
    // silent.
    followTerrain: async function (visit) {
      let restTime = performance.now() + CATCH_UP_MS;
      // Those that come meanwhile are added at the end.
      for (let i = 0; i < history.length; i++) {
        for (const piece of cutChanges(history[i], CATCH_UP_CHANGES)) {
          visit(piece, true, -1);
          if (performance.now() < restTime) continue;
          await new Promise(setTimeout);
          restTime = performance.now() + CATCH_UP_MS;
        }
      }
      onTerrain = visit;
    },
  };
  // It may fail before anybody waits for it.
  room.historyIsComplete.catch(ignore);

  function tellAway() {
    const message = new Uint8Array(HEADER_BYTES);
    message[KIND_BYTE] = KIND.AWAY;
    message[AWAY_BYTE] = isAway ? 1 : 0;
    room.send(message);
  }

  function sendHistory(seat) {
    const message = new Uint8Array(MAX_MESSAGE_BYTES);
    message[KIND_BYTE] = KIND.HISTORY;
    message[TARGET_BYTE] = seat;
    let end = HEADER_BYTES;
    for (const bytes of history) {
      if (end + bytes.length > MAX_MESSAGE_BYTES) {
        room.send(message.subarray(0, end));
        end = HEADER_BYTES;
      }
      message.set(bytes, end);
      end += bytes.length;
    }
    message[IS_LAST_BYTE] = 1;
    room.send(message.subarray(0, end));
  }

  function addTerrain(bytes, isOld, shooter) {
    history.push(bytes);
    if (onTerrain) onTerrain(bytes, isOld, shooter);
  }

  function completeHistory() {
    parts = null;
    hasHistory = true;
    finishHistory();
    tellAway();
  }

  function takeHistory(message) {
    if (!parts) return;
    historyTime = performance.now();
    parts.push(message.subarray(HEADER_BYTES));
    if (message[IS_LAST_BYTE] === 0) return;
    const rest = findNew(parts.concat(late), history);
    if (!rest) {
      startAnew();
      return;
    }
    for (const bytes of rest) addTerrain(bytes, true, -1);
    completeHistory();
  }

  function takeTerrain(message) {
    const bytes = message.subarray(HEADER_BYTES);
    if (parts) late.push(bytes);
    else addTerrain(bytes, false, message[SHOOTER_BYTE] - 1);
  }

  function takeMessage(message) {
    const kind = message[KIND_BYTE];
    if (kind === KIND.STATE) room.onState(message);
    else if (kind === KIND.SHOT) room.onShot(message);
    else if (kind === KIND.TROOPERS) room.onTroopers(message);
    else if (kind === KIND.HIT) room.onHit(message);
    else if (kind === KIND.MATCH) room.onMatch(message);
    else if (kind === KIND.TERRAIN) takeTerrain(message);
    else if (kind === KIND.HISTORY) takeHistory(message);
  }

  function stopMissing(seat) {
    clearTimeout(missing.get(seat));
    return missing.delete(seat);
  }

  function forgetMissing() {
    for (const timer of missing.values()) clearTimeout(timer);
    missing.clear();
  }

  function takeLeave(seat, isLost) {
    stopMissing(seat);
    if (!isLost) {
      room.onLeave(seat);
      return;
    }
    missing.set(
      seat,
      setTimeout(function () {
        missing.delete(seat);
        room.onLeave(seat);
      }, RETURN_MS)
    );
  }

  function takeNews({ type, seat, name, host, isLost, isBack }) {
    room.host = host;
    if (type === 'leave') {
      others.delete(seat);
      takeLeave(seat, isLost);
    } else if (type === 'join') others.add(seat);
    // Nobody else knows how much of the history is still missing here.
    if (parts && (seat === historian || host !== historian)) {
      lose();
      return;
    }
    if (type !== 'join') return;
    stopMissing(seat);
    // Whoever was there before, if only the computer.
    if (!isBack) room.onLeave(seat);
    room.names[seat] = name;
    if (host === room.seat) sendHistory(seat);
  }

  function takeWelcome(message) {
    const {
      seat,
      level,
      mode: kind,
      rivals: count,
      host,
      names,
      age,
    } = message;
    const isSame =
      seat === room.seat &&
      level === room.levelId &&
      kind === room.mode &&
      count === room.rivals;
    if (hasJoined && !isSame) {
      startAnew();
      return;
    }
    room.names.forEach(function (name, other) {
      if (other === seat) return;
      // Whoever is not there may have lost the connection as well.
      if (!(other in names)) takeLeave(other, true);
      else if (name !== names[other]) room.onLeave(other);
    });
    others.clear();
    for (const other in names) others.add(Number(other));
    Object.assign(room.names, names);
    room.names[seat] = cleanName(pilot);
    Object.assign(room, { seat, levelId: level, mode: kind, host });
    room.rivals = count;
    room.isOpen = true;
    startTime = performance.now() - age;
    historian = host;
    if (host === seat) completeHistory();
    else {
      parts = [];
      late = [];
      historyTime = performance.now();
    }
    ping();
    if (hasJoined) {
      room.onReturn();
      return;
    }
    hasJoined = true;
    checking = setInterval(check, PING_INTERVAL_MS);
    admit(room);
  }

  function ping() {
    pingTime = performance.now();
    if (!waitTime) waitTime = pingTime;
    socket.send(PING);
  }

  // Leaves the connection for good. Whatever still comes from it is ignored.
  function drop(reason) {
    const old = socket;
    socket = null;
    room.isOpen = false;
    if (old) old.close(reason);
  }

  function finish() {
    clearInterval(checking);
    forgetMissing();
    others.clear();
    drop();
  }

  function startAnew() {
    finish();
    room.onOutdated();
  }

  // `closed` is the reason that the room gave, if any.
  function lose(closed) {
    const wasOpen = room.isOpen;
    drop(CLOSED.LOST);
    forgetMissing();
    parts = null;
    if (!hasHistory) history = [];
    // This page may be the old one.
    if (closed === CLOSED.OUTDATED) {
      startAnew();
      return;
    }
    if (closed in REASONS || closed === CLOSED.REJECTED) {
      finish();
      room.isOver = true;
      failHistory(createError(closed));
      room.onOver();
      return;
    }
    if (wasOpen) room.onLost();
  }

  function check() {
    const now = performance.now();
    if (!socket) connect();
    else if (
      (waitTime && now - waitTime > LONGEST_SILENCE_MS) ||
      (parts && now - historyTime > LONGEST_SILENCE_MS)
    ) {
      lose();
    } else if (room.isOpen) ping();
  }

  function takeText(data) {
    if (data === PONG) {
      room.roundTrip = performance.now() - pingTime;
      return;
    }
    const message = JSON.parse(data);
    if (message.type === 'move') {
      finish();
      room.onMove(message);
    } else if (message.type === 'welcome') takeWelcome(message);
    else takeNews(message);
  }

  function connect() {
    const url = getRoomUrl(address);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.search = new URLSearchParams({
      level: room.levelId,
      mode: room.mode,
      rivals: room.rivals,
      build: buildInfo.commit,
    });
    const protocols = [PROTOCOL, packCode(code), packName(pilot), key];
    if (hasJoined) {
      const age = room.readAge() * 1000;
      protocols.push(packReturn(room.seat, age, hasHistory));
    }
    const line = new WebSocket(url, protocols);
    line.binaryType = 'arraybuffer';
    socket = line;
    waitTime = performance.now();
    line.addEventListener('message', function ({ data }) {
      if (line !== socket) return;
      waitTime = 0;
      if (typeof data === 'string') takeText(data);
      else takeMessage(new Uint8Array(data));
    });
    // Browsers follow every error with this.
    line.addEventListener('close', function ({ code: closed }) {
      if (line !== socket) return;
      if (hasJoined) lose(closed);
      else refuse(createError(closed));
    });
  }

  return new Promise(function (resolve, reject) {
    admit = resolve;
    refuse = reject;
    connect();
  });
}
