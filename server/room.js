import { DurableObject } from 'cloudflare:workers';
import { MAX_SHIPS } from '../src/game/liveries.js';
import { countPlayerSeats } from '../src/game/teams.js';
import {
  AWAY_BYTE,
  CLOSED,
  CODE_HEADER,
  HEADER_BYTES,
  HIT_BYTES,
  KIND,
  KIND_BYTE,
  MATCH_BYTES,
  MAX_MESSAGE_BYTES,
  MODES,
  packCode,
  PING,
  PONG,
  PROTOCOL,
  readKey,
  ROOM_NAME,
  ROOM_PATH,
  SEAT_BYTE,
  SHOT_BYTES,
  STATE_BYTES,
  TARGET_BYTE,
  unpackName,
  unpackReturn,
} from '../src/net/protocol.js';

const MOST_WRONG_CODES = 20;
const LOCKED_MS = 10 * 60 * 1000;
const LEVEL_ID = /^[a-z0-9-]{1,40}$/i;
const LONGEST_BUILD = 80;
// A computer in a fight sends some 60. A connection that stalls delivers what it
// has held back all at once: above the first number, states are left out, because
// the next ones make up for them. Nothing else may get lost.
const MOST_STATES_PER_SECOND = 100;
const MOST_MESSAGES_PER_SECOND = 4000;
// Every game sends a PING every two seconds, but in a hidden window browsers may
// let it do so only once a minute.
const LONGEST_SILENCE_MS = 90 * 1000;
// Somebody who plays is never silent for this long. A host who is has lost the
// connection, and another one with the history takes over.
const LONGEST_HOST_SILENCE_MS = 8 * 1000;

// The kinds of messages that have always the same size.
const SIZES = {
  [KIND.HIT]: HIT_BYTES,
  [KIND.SHOT]: SHOT_BYTES,
  [KIND.MATCH]: MATCH_BYTES,
  [KIND.AWAY]: HEADER_BYTES,
};

function isOpen(socket) {
  return socket.readyState === WebSocket.OPEN;
}

function connect(client) {
  return new Response(null, {
    status: 101,
    webSocket: client,
    headers: { 'Sec-WebSocket-Protocol': PROTOCOL },
  });
}

// Browsers tell a page nothing about a connection that was refused, only about
// one that was closed.
function turnAway(code, reason) {
  const { 0: client, 1: socket } = new WebSocketPair();
  socket.accept();
  socket.close(code, reason);
  return connect(client);
}

function hasRightSize(message) {
  const { length } = message;
  if (length < HEADER_BYTES || length > MAX_MESSAGE_BYTES) return false;
  const kind = message[KIND_BYTE];
  if (kind in SIZES) return length === SIZES[kind];
  if (kind === KIND.STATE) {
    return length % STATE_BYTES === 0 && length <= STATE_BYTES * MAX_SHIPS;
  }
  return [KIND.TERRAIN, KIND.HISTORY, KIND.TROOPERS].includes(kind);
}

// Whether somebody may open a room with this.
function isGame({ level, mode, rivals }) {
  return (
    LEVEL_ID.test(level) &&
    MODES.includes(mode) &&
    Number.isInteger(rivals) &&
    rivals >= 0 &&
    rivals < MAX_SHIPS
  );
}

function readGame({ searchParams }) {
  return {
    level: searchParams.get('level'),
    mode: searchParams.get('mode'),
    rivals: Number(searchParams.get('rivals')),
  };
}

// Returns null for anything but the wish to go to another level.
function readMove(text) {
  try {
    const { level, mode, rivals } = JSON.parse(text);
    return isGame({ level, mode, rivals }) ? { level, mode, rivals } : null;
  } catch {
    return null;
  }
}

// What a browser sends along with its wish to come in, see PROTOCOL.
function readProtocols(request) {
  const protocols = request.headers.get('Sec-WebSocket-Protocol') || '';
  return protocols.split(',').map(function (text) {
    return text.trim();
  });
}

// The room of a match. It gives each player a seat and passes on what they
// send. It never reads a level: those are too large for its memory.
//
// Each connection carries its { seat, name, key, level, mode, rivals, build, start,
// order, since, hasHistory, isAway }, because the room itself forgets everything
// whenever nobody has sent anything for a while. The room has been open since
// `start`, the connection since `since`. Who has been there longest, by `order`,
// and is not away, is the host.
export class Room extends DurableObject {
  // By seat: the second that is being counted, and the messages in it.
  traffic = Array.from({ length: MAX_SHIPS }, function () {
    return { second: 0, count: 0 };
  });
  // The seat that was last told to be the host's.
  host = -1;

  constructor(context, env) {
    super(context, env);
    context.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(PING, PONG)
    );
  }

  fetch(request) {
    const protocols = readProtocols(request);
    const [, , packedName = '', packedKey = '', wish = ''] = protocols;
    const key = readKey(packedKey);
    this.release(key);
    this.releaseSilent();
    const back = unpackReturn(wish);
    const taken = new Set();
    const others = this.findPlayers();
    let order = 0;
    for (const other of others) {
      taken.add(other.seat);
      order = Math.max(order, other.order + 1);
    }
    // Whoever comes first picks the level and the kind of match.
    const url = new URL(request.url);
    const { searchParams } = url;
    const { level, mode, rivals } = others[0] || readGame(url);
    const seatCount = countPlayerSeats({ mode, rivals });
    let seat = 0;
    while (taken.has(seat)) seat++;
    const isBack =
      back !== null && back.seat < seatCount && !taken.has(back.seat);
    if (isBack) seat = back.seat;

    if (seat >= seatCount) return turnAway(CLOSED.FULL, 'The room is full');
    const build = (searchParams.get('build') || '').slice(0, LONGEST_BUILD);
    // Two versions may dig different holes with the same shot.
    if (others.length > 0 && others[0].build !== build) {
      return turnAway(CLOSED.OUTDATED, 'Another version of the game');
    }
    const start = others[0]?.start ?? Date.now() - (back ? back.age : 0);
    const name = unpackName(packedName);
    const { 0: client, 1: socket } = new WebSocketPair();
    this.ctx.acceptWebSocket(socket);
    socket.serializeAttachment({
      seat,
      name,
      key,
      level,
      mode,
      rivals,
      build,
      start,
      order,
      since: Date.now(),
      // Those who stayed may have changes that were made meanwhile.
      hasHistory:
        isBack &&
        back.hasHistory &&
        !others.some(function (other) {
          return other.hasHistory;
        }),
      isAway: true,
    });
    const host = this.findHost();
    const names = Object.fromEntries(
      others.map(function (other) {
        return [other.seat, other.name];
      })
    );
    const age = Date.now() - start;
    socket.send(
      JSON.stringify({
        type: 'welcome',
        seat,
        level,
        mode,
        rivals,
        age,
        host,
        names,
      })
    );
    this.passOn(
      socket,
      JSON.stringify({ type: 'join', seat, name, isBack, host })
    );
    return connect(client);
  }

  // Closes what is left of a player's earlier connection.
  release(key) {
    if (!key) return;
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.deserializeAttachment().key !== key || !isOpen(socket))
        continue;
      socket.close(CLOSED.LOST, 'Back on another connection');
    }
  }

  // Gives up connections that have broken without anybody telling the room.
  releaseSilent() {
    for (const socket of this.ctx.getWebSockets()) {
      if (!isOpen(socket)) continue;
      if (this.getSilence(socket) > LONGEST_SILENCE_MS) {
        this.leave(socket, false);
      }
    }
  }

  // Milliseconds since the last PING of a connection.
  getSilence(socket) {
    const heard = this.ctx.getWebSocketAutoResponseTimestamp(socket);
    const { since } = socket.deserializeAttachment();
    return Date.now() - Math.max(since, heard ? heard.getTime() : 0);
  }

  // Tells everybody when the host has gone silent and another one takes over.
  checkHost() {
    const { host } = this;
    if (this.findHost() === host) return;
    this.passOn(null, JSON.stringify({ type: 'host', host: this.host }));
  }

  findPlayers() {
    return this.ctx
      .getWebSockets()
      .filter(isOpen)
      .map(function (socket) {
        return socket.deserializeAttachment();
      });
  }

  // Who is there and what they fly, for somebody who is still in the menu.
  look() {
    this.releaseSilent();
    const all = this.findPlayers();
    const { level, mode, rivals } = all[0] || {};
    const players = all.map(function ({ seat, name }) {
      return { seat, name };
    });
    return { level, mode, rivals, players };
  }

  // How badly somebody suits as the host. Anybody who knows what has become of the
  // terrain comes before all who don't, however silent: a hidden window that sends
  // a PING once a minute still answers messages.
  rankHost(socket) {
    const { isAway, hasHistory } = socket.deserializeAttachment();
    const isSilent = this.getSilence(socket) > LONGEST_HOST_SILENCE_MS;
    if (!hasHistory) return isSilent ? 4 : 3;
    if (isSilent) return 2;
    return isAway ? 1 : 0;
  }

  // The seat of the host. Only for a room with somebody in it.
  findHost() {
    let least = Number.POSITIVE_INFINITY;
    let first = 0;
    for (const socket of this.ctx.getWebSockets()) {
      if (!isOpen(socket)) continue;
      const { seat, order } = socket.deserializeAttachment();
      const rank = this.rankHost(socket);
      if (rank > least || (rank === least && order > first)) continue;
      least = rank;
      first = order;
      this.host = seat;
    }
    return this.host;
  }

  webSocketMessage(socket, message) {
    const { seat, name } = socket.deserializeAttachment();
    const move = typeof message === 'string' ? readMove(message) : null;
    if (move) {
      this.moveTo(Object.assign(move, { type: 'move', seat, name }));
      return;
    }
    const bytes = typeof message === 'string' ? [] : new Uint8Array(message);
    const count = this.countMessage(seat);
    if (count === 1) {
      this.releaseSilent();
      this.checkHost();
    }
    if (!hasRightSize(bytes) || count > MOST_MESSAGES_PER_SECOND) {
      socket.close(CLOSED.REJECTED, 'Unexpected message');
      return;
    }
    bytes[SEAT_BYTE] = seat;
    const kind = bytes[KIND_BYTE];
    if (kind === KIND.STATE && count > MOST_STATES_PER_SECOND) return;
    if (kind === KIND.AWAY) this.setAway(socket, bytes[AWAY_BYTE] === 1);
    else if (kind === KIND.TERRAIN) this.passOn(null, message);
    else if (kind === KIND.HIT || kind === KIND.HISTORY) {
      this.passTo(bytes[TARGET_BYTE], message);
    } else this.passOn(socket, message);
  }

  // Takes everybody to another level: they hear of it, the room closes, and all
  // of them come back to one that has forgotten the old level.
  moveTo(news) {
    this.passOn(null, JSON.stringify(news));
    for (const socket of this.ctx.getWebSockets()) {
      if (isOpen(socket)) socket.close(CLOSED.MOVED, 'On to another level');
    }
  }

  // Players tell this once they have the history.
  setAway(socket, isAway) {
    const player = socket.deserializeAttachment();
    socket.serializeAttachment(
      Object.assign(player, { isAway, hasHistory: true })
    );
    const host = this.findHost();
    this.passOn(null, JSON.stringify({ type: 'host', host }));
  }

  webSocketClose(socket, code, reason, wasClean) {
    this.leave(socket, !wasClean || code === CLOSED.LOST);
  }

  webSocketError(socket) {
    this.leave(socket, true);
  }

  // `isLost` when the player did not mean to go and may come back.
  leave(socket, isLost) {
    const { seat } = socket.deserializeAttachment();
    socket.close();
    const others = this.findPlayers();
    const isTaken = others.some(function (other) {
      return other.seat === seat;
    });
    if (others.length === 0 || isTaken) return;
    const host = this.findHost();
    this.passOn(socket, JSON.stringify({ type: 'leave', seat, isLost, host }));
  }

  // To everybody but the sender.
  passOn(from, message) {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket !== from && isOpen(socket)) socket.send(message);
    }
  }

  passTo(target, message) {
    for (const socket of this.ctx.getWebSockets()) {
      const { seat } = socket.deserializeAttachment();
      if (seat === target && isOpen(socket)) socket.send(message);
    }
  }

  // Returns how many have come from this seat within the current second.
  countMessage(seat) {
    const traffic = this.traffic[seat];
    const second = Math.floor(Date.now() / 1000);
    if (second !== traffic.second) {
      traffic.second = second;
      traffic.count = 0;
    }
    traffic.count++;
    return traffic.count;
  }
}

// Counts the wrong codes that come from one address, and lets nobody in from
// there for a while after too many. The alarm starts the count again.
export class Doorkeeper extends DurableObject {
  // Returns null, or one of CLOSED. Takes the result in, so that many tries at
  // once can't slip by between a look at the count and its change.
  async check(isRight) {
    const { storage } = this.ctx;
    const count = (await storage.get('wrong')) || 0;
    if (count >= MOST_WRONG_CODES) return CLOSED.TOO_MANY_TRIES;
    if (isRight) return null;
    if (count === 0) await storage.setAlarm(Date.now() + LOCKED_MS);
    await storage.put('wrong', count + 1);
    return CLOSED.WRONG_CODE;
  }

  alarm() {
    return this.ctx.storage.deleteAll();
  }
}

// One connection to the internet: with IPv6 it has a whole range of addresses,
// which share their first half.
function readAddress(request) {
  const address = request.headers.get('CF-Connecting-IP') || 'unknown';
  return address.split('::')[0].split(':').slice(0, 4).join(':');
}

function digest(text) {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
}

// Takes equally long for every wrong code, so that nobody can feel their way to
// the right one.
async function knowsCode(code, familyCode) {
  return crypto.subtle.timingSafeEqual(
    await digest(code),
    await digest(packCode(familyCode))
  );
}

function refuse(status, text) {
  return new Response(text, { status: status });
}

// Returns null, or one of CLOSED.
async function askDoorkeeper(request, env, code) {
  const isRight = await knowsCode(code, env.FAMILY_CODE);
  return env.DOORKEEPERS.getByName(readAddress(request)).check(isRight);
}

// Everything that isn't a file of the game ends up here.
export default {
  async fetch(request, env) {
    if (!env.FAMILY_CODE) return refuse(503, 'No family code is set');
    const url = new URL(request.url);
    const name = url.pathname.slice(ROOM_PATH.length);
    if (!url.pathname.startsWith(ROOM_PATH) || !ROOM_NAME.test(name)) {
      return refuse(404, 'Not found');
    }
    // Browsers let no other site send this header here.
    const lookCode = request.headers.get(CODE_HEADER);
    if (lookCode !== null) {
      const refusal = await askDoorkeeper(request, env, lookCode);
      const room = env.ROOMS.getByName(name);
      return Response.json(refusal ? { closed: refusal } : await room.look(), {
        headers: { 'Cache-Control': 'no-store' },
      });
    }
    if (request.headers.get('Upgrade') !== 'websocket') {
      return refuse(426, 'Only for the game');
    }
    // Other sites can't use the browsers of their visitors to get in.
    const origin = request.headers.get('Origin');
    if (!URL.canParse(origin) || new URL(origin).host !== url.host) {
      return refuse(403, 'Only for the game');
    }
    if (!isGame(readGame(url))) {
      return refuse(400, 'No such game');
    }
    const [, code = ''] = readProtocols(request);
    const refusal = await askDoorkeeper(request, env, code);
    if (refusal) return turnAway(refusal, 'Not let in');
    return env.ROOMS.getByName(name).fetch(request);
  },
};
