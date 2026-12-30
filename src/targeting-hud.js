import { clamp, clamp01, lerp } from './math.js';
import { TEAM_LIVERIES } from './game/liveries.js';
import { countMarks } from './weapons/swarm.js';

const LEADER_COLOR = '#fff3b0';
const CROSSHAIR_COLOR = '#f4f1ff';
const TICK_COLOR = '#c4d2e4';
const RELOAD_COLOR = '#ffb300';
const DENIED_COLOR = '#ff5a3c';
const OUTLINE_COLOR = '#1a0a14';
// How much wider the dark line is that keeps a mark visible before anything.
const OUTLINE_WIDTH = 2.5;

const CROSSHAIR_SIZE = 34;
const CROSSHAIR_GAP = 5;
// The arc beside the crosshair fills while a special gets ready.
const RELOAD_RADIUS = 38;
const RELOAD_START = 0.8 * Math.PI;
const RELOAD_END = 1.2 * Math.PI;
const DIAMOND_SIZE = 33;
const ARROW_SIZE = 14;
const ARROW_MARGIN = 30;
// Below the scores of a match.
const ARROW_TOP = 105;
// Weapons that fire faster than this don't show that they load.
const FAST_FIRE_MS = 200;
const LOCK_SNAP_MS = 80;
const LOCK_SNAP_SIZE = 100;
const LOCK_BRACKET_SIZE = 52;
const LOCK_FILL = 0.35;
const LOCK_FLASH_MS = 300;
const LOCK_FLASH_PEAK_MS = 80;
// A pip stands for one missile of a swarm: in an arc beside the crosshair, and
// below the ships that they will follow.
const PIP_SIZE = 9;
const PIP_GAP = 12;
const PIP_ANGLE = 0.11 * Math.PI;
const PIP_EMPTY_COLOR = '#b9b2c6';
const CHARGE_COLOR = '#8fd0ff';
const HIT_COLOR = '#fff2c0';
const KILL_COLOR = '#ff5a3c';
const MISSILE_COLOR = '#ff3b2f';
// How fast its marks blink, far and near.
const MISSILE_BLINK_FAR = 0.012;
const MISSILE_BLINK_NEAR = 0.035;
const WARNING_DROP = 74;
const HIT_MS = 140;
const KILL_MS = 520;
// Rapid hits run together into one mark and one sound.
const HIT_GAP_MS = 60;
// The hull of a rival shows for a while after a hit.
const HULL_MS = 2500;
const HULL_WIDTH = 46;
// The size of a pilot's name, far and near, and how high it is above the marks
// around the ship.
const NAME_SIZE_FAR = 11;
const NAME_SIZE_NEAR = 14;
const NAME_GAP = 2;
const NAME_SIZE_DRAWN = 42;
// A name stands out only while the pilot looks its way, within this angle.
const NAME_ANGLE = 0.3;

// The sign over a base hides when the pilot is there, and stands at the edge of
// the picture only while something happens to it, or while all of them are lost.
const BASE_NEAR = 70;
const BASE_SIZE = 10;
const FREE_COLOR = '#d8e0ea';

// A picture of a name. It fades as a whole, while the outline of a text that is
// drawn see-through would show through the letters.
function createNameSign(name, color) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const text = name.toUpperCase();
  function setStyle() {
    ctx.font = 'italic 800 ' + NAME_SIZE_DRAWN + "px 'Exo 2'";
    ctx.letterSpacing = '0.1em';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = NAME_SIZE_DRAWN * 0.28;
    ctx.strokeStyle = OUTLINE_COLOR;
    ctx.fillStyle = color;
  }
  setStyle();
  canvas.width = Math.ceil(ctx.measureText(text).width + NAME_SIZE_DRAWN);
  canvas.height = Math.ceil(NAME_SIZE_DRAWN * 1.4);
  // The canvas forgets its style with each new size.
  setStyle();
  const x = NAME_SIZE_DRAWN / 2;
  const y = canvas.height / 2;
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
  return { name: name, canvas: canvas };
}

// Draws the crosshair and marks the other ships on a canvas over the picture: flat
// colors with a dark outline, like everything that is painted.
export function createTargetingHud(targeting, canvas) {
  const ctx = canvas.getContext('2d');
  const { aim, missile, ring } = targeting;
  const area = { width: 0, height: 0 };
  let width = 0;
  let height = 0;
  // Text grows with the window like that of the page, see ui.css. The marks don't,
  // because their size tells how close to the crosshair a lock catches a ship.
  let textScale = 1;
  let centerX = 0;
  let centerY = 0;
  let now = 0;
  let hitTime = Number.NEGATIVE_INFINITY;
  let killTime = Number.NEGATIVE_INFINITY;
  const lastHits = new Map();
  const nameSigns = new Map();
  let marks = [];
  let blink = 0;
  let blinkTime = 0;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = area.width = canvas.clientWidth;
    height = area.height = canvas.clientHeight;
    const { fontSize } = getComputedStyle(document.documentElement);
    textScale = parseFloat(fontSize) / 16;
    centerX = width / 2;
    centerY = height / 2;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function traceDiamond(x, y, size) {
    const half = size / 2;
    ctx.beginPath();
    ctx.moveTo(x, y - half);
    ctx.lineTo(x + half, y);
    ctx.lineTo(x, y + half);
    ctx.lineTo(x - half, y);
    ctx.closePath();
  }

  function strokeInk(color, lineWidth) {
    ctx.lineWidth = lineWidth + OUTLINE_WIDTH;
    ctx.strokeStyle = OUTLINE_COLOR;
    ctx.stroke();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  function fillInk(color) {
    ctx.lineWidth = OUTLINE_WIDTH;
    ctx.strokeStyle = OUTLINE_COLOR;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function strokeBrackets(x, y, size, arm, color) {
    const half = size / 2;
    ctx.beginPath();
    ctx.moveTo(x - half, y - half + arm);
    ctx.lineTo(x - half, y - half);
    ctx.lineTo(x - half + arm, y - half);
    ctx.moveTo(x + half - arm, y - half);
    ctx.lineTo(x + half, y - half);
    ctx.lineTo(x + half, y - half + arm);
    ctx.moveTo(x + half, y + half - arm);
    ctx.lineTo(x + half, y + half);
    ctx.lineTo(x + half - arm, y + half);
    ctx.moveTo(x - half + arm, y + half);
    ctx.lineTo(x - half, y + half);
    ctx.lineTo(x - half, y + half - arm);
    strokeInk(color, 2);
  }

  // The lock pops when it catches and pulses gently afterwards.
  function drawLocked(track, { base, fill }, size) {
    const { x, y } = track;
    const sinceLock = now - targeting.lockTime;
    let flash = 0;
    if (sinceLock < LOCK_FLASH_PEAK_MS) {
      flash = sinceLock / LOCK_FLASH_PEAK_MS;
    } else if (sinceLock < LOCK_FLASH_MS) {
      flash =
        1 -
        (sinceLock - LOCK_FLASH_PEAK_MS) / (LOCK_FLASH_MS - LOCK_FLASH_PEAK_MS);
    }
    const lockedSize =
      size * (Math.sin(now * 0.006) * 0.15 + 0.85) * (1 + 0.15 * flash);
    traceDiamond(x, y, lockedSize * 1.25);
    ctx.fillStyle = flash > 0 ? HIT_COLOR : fill;
    ctx.save();
    ctx.globalAlpha *= lerp(LOCK_FILL, 1, flash);
    ctx.fill();
    ctx.restore();
    strokeInk(base, 2.5);

    const bracketSize = lerp(
      LOCK_SNAP_SIZE,
      Math.max(LOCK_BRACKET_SIZE, track.bracketSize),
      Math.min(1, sinceLock / LOCK_SNAP_MS)
    );
    strokeBrackets(x, y, bracketSize, 12, base);
  }

  function drawPip(x, y, color) {
    traceDiamond(x, y, PIP_SIZE);
    if (color) fillInk(color);
    else strokeInk(PIP_EMPTY_COLOR, 1);
  }

  // Below a ship, how many missiles of a swarm will follow it.
  function drawMarks({ ship, x, y, bracketSize }, color) {
    const count = countMarks(marks, ship);
    const start = x - ((count - 1) * PIP_GAP) / 2;
    const drop = Math.max(LOCK_BRACKET_SIZE, bracketSize) / 2 + PIP_GAP;
    for (let i = 0; i < count; i++) {
      drawPip(start + i * PIP_GAP, y + drop, color);
    }
  }

  // While the trigger of a swarm is held: ships inside get marks.
  function drawRing() {
    ctx.beginPath();
    ctx.arc(aim.x, aim.y, ring.radius, 0, Math.PI * 2);
    strokeInk(CROSSHAIR_COLOR, 2);
  }

  function drawPips({ weapon, cooldownProgress }) {
    const { mostMarks = 0 } = weapon;
    if (cooldownProgress < 1) return;
    for (let i = 0; i < mostMarks; i++) {
      const ship = marks[i];
      const angle = ((mostMarks - 1) / 2 - i) * PIP_ANGLE;
      drawPip(
        aim.x + Math.cos(angle) * RELOAD_RADIUS,
        aim.y + Math.sin(angle) * RELOAD_RADIUS,
        ship ? ship.livery.mark.base : null
      );
    }
  }

  function drawTrack(track, colors) {
    const { x, y } = track;
    const isLocked = targeting.isLocked && track === targeting.focus;
    const offCenter = Math.hypot(x - aim.x, y - aim.y);
    const fade =
      1 - 0.6 * Math.min(1, offCenter / Math.hypot(centerX, centerY));
    const scale = lerp(0.9, 1, track.closeness);
    const size = DIAMOND_SIZE * fade * scale;

    ctx.save();
    ctx.globalAlpha =
      track.presence *
      lerp(0.7, 1, fade) *
      lerp(0.75, 1, track.closeness) *
      (isLocked ? targeting.strength : 1);
    if (!track.isVisible) {
      ctx.setLineDash([6, 4]);
      traceDiamond(x, y, size);
      strokeInk(colors.base, 1.5);
    } else if (isLocked) drawLocked(track, colors, size);
    else {
      traceDiamond(x, y, size);
      strokeInk(colors.base, 2);
      if (track.isInSights) {
        strokeBrackets(x, y, track.bracketSize * scale, 10, colors.base);
      }
    }
    if (track.isVisible) drawMarks(track, colors.base);
    ctx.restore();
  }

  function drawHull(track) {
    const sinceHit = now - (lastHits.get(track.ship) || -HULL_MS);
    if (sinceHit >= HULL_MS || !track.isVisible) return;
    const health = clamp01(track.ship.physics.state.health / 100);
    const x = track.x - HULL_WIDTH / 2;
    const y = track.y + track.bracketSize / 2 + 10;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (HULL_MS - sinceHit) / 400);
    ctx.fillStyle = 'rgba(20, 8, 24, 0.8)';
    ctx.fillRect(x - 2, y - 2, HULL_WIDTH + 4, 8);
    ctx.fillStyle = health > 0.3 ? HIT_COLOR : KILL_COLOR;
    ctx.fillRect(x, y, HULL_WIDTH * health, 4);
    ctx.restore();
  }

  // Puts a name with its lower edge at a height, `size` pixels large.
  function drawSign({ canvas: picture }, x, bottom, size) {
    const scale = (textScale * size) / NAME_SIZE_DRAWN;
    const signWidth = picture.width * scale;
    const signHeight = picture.height * scale;
    ctx.drawImage(
      picture,
      x - signWidth / 2,
      bottom - signHeight,
      signWidth,
      signHeight
    );
  }

  // Ships that the computer flies have none.
  function drawName(track) {
    const { pilotName, livery } = track.ship;
    if (!pilotName) return;
    let sign = nameSigns.get(track.ship);
    if (!sign || sign.name !== pilotName) {
      sign = createNameSign(pilotName, livery.mark.base);
      nameSigns.set(track.ship, sign);
    }
    ctx.save();
    ctx.globalAlpha =
      track.presence *
      (track.isVisible
        ? lerp(0.9, 0.6, clamp01(track.angle / NAME_ANGLE))
        : 0.35);
    drawSign(
      sign,
      track.x,
      track.y - track.bracketSize / 2 - NAME_GAP,
      lerp(NAME_SIZE_FAR, NAME_SIZE_NEAR, track.closeness)
    );
    ctx.restore();
  }

  // The name of a base and an arrowhead that points to it, in the color of its owner.
  // A free one is hollow, or has the color of who takes it.
  function drawBase(mark) {
    const { base, distance, isOutside } = mark;
    const { owner, taker, progress, alarm, name } = base;
    const isBusy = alarm > 0 || (!owner && progress > 0) || targeting.isLosing;
    if (distance < BASE_NEAR || (isOutside && !isBusy)) return;
    const livery = TEAM_LIVERIES[owner || (progress > 0 ? taker : null)];
    const color = livery ? livery.mark.base : FREE_COLOR;
    const key = name + color;
    if (!nameSigns.has(key)) nameSigns.set(key, createNameSign(name, color));
    ctx.save();
    ctx.globalAlpha = isBusy && Math.sin(now * 0.012) < 0 ? 0.35 : 0.85;
    let { angle } = mark;
    if (isOutside) angle = placeAtEdge(mark);
    else ctx.translate(mark.x, mark.y);
    ctx.rotate(angle);
    ctx.beginPath();
    // Long and notched, because all corners of a plain triangle look like its tip.
    ctx.moveTo(BASE_SIZE * 1.4, 0);
    ctx.lineTo(-BASE_SIZE, -BASE_SIZE * 0.9);
    ctx.lineTo(-BASE_SIZE * 0.4, 0);
    ctx.lineTo(-BASE_SIZE, BASE_SIZE * 0.9);
    ctx.closePath();
    if (livery) fillInk(color);
    else strokeInk(color, 2.5);
    ctx.rotate(-angle);
    drawSign(
      nameSigns.get(key),
      0,
      -BASE_SIZE * 1.4 - NAME_GAP,
      NAME_SIZE_NEAR
    );
    ctx.restore();
  }

  // Four strokes around the crosshair: a shot has hit. Red and bigger when it
  // was the last one.
  function drawHitMark() {
    const isKill = now - killTime < KILL_MS;
    const age = isKill ? (now - killTime) / KILL_MS : (now - hitTime) / HIT_MS;
    if (age >= 1) return;
    const inner = isKill ? lerp(14, 24, age) : lerp(9, 13, age);
    const outer = inner + (isKill ? 15 : 8);
    ctx.save();
    ctx.translate(aim.x, aim.y);
    ctx.rotate(Math.PI / 4);
    ctx.globalAlpha = 1 - age * age;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let side = -1; side <= 1; side += 2) {
      ctx.moveTo(side * inner, 0);
      ctx.lineTo(side * outer, 0);
      ctx.moveTo(0, side * inner);
      ctx.lineTo(0, side * outer);
    }
    strokeInk(isKill ? KILL_COLOR : HIT_COLOR, isKill ? 4 : 3);
    ctx.restore();
  }

  function drawCharge(charge) {
    if (charge <= 0) return;
    ctx.beginPath();
    ctx.arc(
      aim.x,
      aim.y,
      lerp(34, 22, charge),
      -Math.PI / 2,
      (charge * 2 - 0.5) * Math.PI
    );
    strokeInk(CHARGE_COLOR, 2 + 2 * charge);
  }

  // Moves the origin to where the edge of the screen is closest to what is
  // outside of the picture. Returns the angle that points there.
  function placeAtEdge(mark) {
    const dx = mark.x - centerX;
    const dy = mark.y - centerY;
    const angle = Math.atan2(dy, dx);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let x;
    let y;
    if (Math.abs(cos) > Math.abs(sin)) {
      x = cos > 0 ? width - ARROW_MARGIN : ARROW_MARGIN;
      y = clamp(
        centerY + (sin * (x - centerX)) / cos,
        ARROW_TOP * textScale,
        height - ARROW_MARGIN - 10
      );
    } else {
      y = sin > 0 ? height - ARROW_MARGIN : ARROW_TOP * textScale;
      x = clamp(
        centerX + (cos * (y - centerY)) / sin,
        ARROW_MARGIN + 10,
        width - ARROW_MARGIN - 10
      );
    }
    ctx.translate(x, y);
    return Math.atan2(y - centerY, x - centerX);
  }

  function traceArrow(size) {
    ctx.beginPath();
    ctx.moveTo(size * 1.4, 0);
    ctx.lineTo(-size * 0.5, -size * 0.75);
    ctx.lineTo(-size * 0.5, size * 0.75);
    ctx.closePath();
  }

  // Points from the edge of the screen to a rival outside the picture, larger
  // the nearer it is, and rimmed with gold when it leads the match.
  function drawArrow(track, color) {
    const pulse = Math.sin(now * 0.004) * 0.5 + 0.5;
    const size = ARROW_SIZE * lerp(0.8, 1.45, track.closeness);
    ctx.save();
    ctx.globalAlpha = track.presence * (0.75 + pulse * 0.25);
    ctx.rotate(placeAtEdge(track));
    traceArrow(size);
    if (track.ship.isLeader) strokeInk(LEADER_COLOR, 5);
    fillInk(color);
    ctx.restore();
  }

  // Ships of the same team have a ring, or a dot at the edge of the picture:
  // nothing pointed that could be taken for a target.
  function drawMate(track, color) {
    ctx.save();
    ctx.globalAlpha = track.isVisible ? 0.9 : 0.5;
    if (track.isOutside) placeAtEdge(track);
    else ctx.translate(track.x, track.y);
    ctx.beginPath();
    ctx.arc(
      0,
      0,
      track.isOutside ? 6 : track.bracketSize * 0.36,
      0,
      Math.PI * 2
    );
    if (track.isOutside) fillInk(color);
    else strokeInk(color, 2.5);
    ctx.restore();
  }

  // Says that a missile is coming, and from where.
  function drawMissile() {
    const { x, y, isOutside, closeness } = missile;
    const pace = lerp(MISSILE_BLINK_FAR, MISSILE_BLINK_NEAR, closeness);
    blink += (now - blinkTime) * pace;
    ctx.save();
    ctx.globalAlpha = Math.sin(blink) > -0.2 ? 1 : 0.35;
    ctx.font = 'italic 800 ' + 20 * textScale + "px 'Exo 2'";
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = OUTLINE_COLOR;
    ctx.lineWidth = 6;
    ctx.strokeText('MISSILE', centerX, centerY - WARNING_DROP);
    ctx.fillStyle = MISSILE_COLOR;
    ctx.fillText('MISSILE', centerX, centerY - WARNING_DROP);
    if (isOutside) {
      ctx.rotate(placeAtEdge(missile));
      traceArrow(lerp(16, 30, closeness));
      fillInk(MISSILE_COLOR);
    } else {
      ctx.beginPath();
      ctx.arc(x, y, lerp(16, 40, closeness), 0, Math.PI * 2);
      strokeInk(MISSILE_COLOR, 4);
    }
    ctx.restore();
  }

  function drawCrosshair() {
    const half = CROSSHAIR_SIZE / 2;
    ctx.save();
    ctx.translate(aim.x, aim.y);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let side = -1; side <= 1; side += 2) {
      ctx.moveTo(side * CROSSHAIR_GAP, 0);
      ctx.lineTo(side * half, 0);
      ctx.moveTo(0, side * CROSSHAIR_GAP);
      ctx.lineTo(0, side * half);
    }
    strokeInk(CROSSHAIR_COLOR, 2);
    ctx.beginPath();
    ctx.arc(0, 0, 2, 0, Math.PI * 2);
    fillInk(CROSSHAIR_COLOR);
    ctx.restore();
  }

  // `weapon` is the uiState of the weapon system.
  function drawReload(weapon) {
    const { cooldownProgress, fireDenied } = weapon;
    if (cooldownProgress >= 1) return;
    if (weapon.weapon.fireIntervalMs < FAST_FIRE_MS) return;
    ctx.beginPath();
    ctx.arc(
      aim.x,
      aim.y,
      RELOAD_RADIUS,
      RELOAD_START,
      lerp(RELOAD_START, RELOAD_END, cooldownProgress)
    );
    strokeInk(fireDenied ? DENIED_COLOR : RELOAD_COLOR, 2.5);
  }

  function drawTicks() {
    ctx.strokeStyle = TICK_COLOR;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = -4; i <= 4; i++) {
      if (i === 0) continue;
      ctx.moveTo(aim.x + i * 20, aim.y - 3);
      ctx.lineTo(aim.x + i * 20, aim.y + 3);
      ctx.moveTo(aim.x - 3, aim.y + i * 20);
      ctx.lineTo(aim.x + 3, aim.y + i * 20);
    }
    ctx.stroke();
  }

  function drawShip(track) {
    const { mark } = track.ship.livery;
    if (!track.isOutside) drawName(track);
    if (track.isMate) drawMate(track, mark.base);
    else if (track.isOutside) drawArrow(track, mark.base);
    else {
      drawTrack(track, mark);
      drawHull(track);
    }
  }

  resize();
  window.addEventListener('resize', resize);

  return {
    // Of the canvas, in CSS pixels.
    size: area,
    setVisible: function (visible) {
      canvas.style.visibility = visible ? 'visible' : 'hidden';
    },
    // The player has hit `ship`, or destroyed one. Returns false when the
    // last hit was only a moment ago.
    markHit: function (ship, isKill, currentTime) {
      if (isKill) {
        killTime = currentTime;
        return true;
      }
      lastHits.set(ship, currentTime);
      if (currentTime - hitTime < HIT_GAP_MS) return false;
      hitTime = currentTime;
      return true;
    },
    draw: function (weapon, showTargets, currentTime) {
      now = currentTime;
      marks = weapon.marks;
      ctx.clearRect(0, 0, width, height);
      if (showTargets) {
        targeting.signs.forEach(drawBase);
        for (const track of targeting.tracks) {
          if (track.isKnown) drawShip(track);
        }
      }
      if (missile.isComing) drawMissile();
      blinkTime = now;
      if (!aim.isAhead) return;
      if (showTargets) drawTicks();
      drawCrosshair();
      drawReload(weapon);
      drawCharge(weapon.charge);
      if (weapon.isMarking) drawRing();
      drawPips(weapon);
      drawHitMark();
    },
  };
}
