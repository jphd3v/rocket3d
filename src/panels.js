import Stats from 'stats.js';
import { buildInfo } from 'virtual:build-info';
import { getConnectedGamepad, hasStandardMapping } from './gamepad.js';

const UPDATE_MS = 125;

function setText(id, text) {
  document.getElementById(id).textContent = text;
}

function onOff(isOn) {
  return isOn ? 'on' : 'off';
}

// The hull of each ship, in percent.
function describeRivals(rivals) {
  return rivals.ships
    .map(function ({ physics }) {
      const { active, health } = physics.state;
      return active ? Math.round(health) : '-';
    })
    .join(' ');
}

function describeGamepad() {
  const gamepad = getConnectedGamepad();
  if (!gamepad) return 'none';
  return hasStandardMapping(gamepad)
    ? gamepad.id
    : gamepad.id + ' (unknown buttons)';
}

// Shows the frame rate, diagnostics and settings in developer mode.
//
// game: player (the ship it is about), rivals, level, gameConfig, world,
// renderer, angle (from camera-view.js), audioSystem,
// room (or null)
export function createPanels(game) {
  const { player, rivals, renderer, world, room } = game;
  const { warnings } = game.gameConfig;
  const stats = new Stats();
  let isDevMode = false;
  let updateTime = Number.NEGATIVE_INFINITY;

  // The widget's inline styles would beat the style sheet.
  stats.dom.style.cssText = '';
  stats.dom.id = 'fps-meter';
  document.body.appendChild(stats.dom);

  setText('hud-level', game.level.name);
  setText('hud-warning', warnings.join(' '));
  document.getElementById('hud-warning-row').hidden = warnings.length === 0;
  document.getElementById('hud-room-row').hidden = room === null;
  setText('hud-commit', buildInfo.commit);
  setText('hud-built', buildInfo.builtAt);

  function updateDiagnostics() {
    const { x, y, z } = player.rocket.position;
    const { calls, triangles } = renderer.info.render;
    setText('hud-position', [x, y, z].map(Math.floor).join(', '));
    setText('hud-ai', describeRivals(rivals));
    if (room) {
      setText('hud-room', Math.round(room.roundTrip) + ' ms there and back');
    }
    setText('hud-draw-calls', calls);
    setText('hud-triangles', (triangles / 1e6).toFixed(2) + 'M');
    setText('hud-voxel-edits', world.stats.edits);
    setText('hud-gamepad', describeGamepad());
  }

  function updateSettings(isHudOn, isCrosshairOn) {
    setText('hud-camera', game.angle.current);
    setText('hud-hud-toggle', onOff(isHudOn));
    setText('hud-crosshair-toggle', onOff(isHudOn || isCrosshairOn));
    setText('hud-music', onOff(game.audioSystem.isMusicOn()));
    setText('hud-sfx', onOff(game.audioSystem.isEnabled()));
    setText('hud-weapon', player.weapons.uiState.weapon.label);
  }

  return {
    stats: stats,
    toggleDevMode: function () {
      isDevMode = !isDevMode;
      document.body.classList.toggle('is-dev-mode', isDevMode);
      updateTime = Number.NEGATIVE_INFINITY;
      return isDevMode;
    },
    // Once per frame.
    update: function (currentTime, isHudOn, isCrosshairOn) {
      if (!isDevMode || currentTime - updateTime < UPDATE_MS) return;
      updateTime = currentTime;
      updateDiagnostics();
      updateSettings(isHudOn, isCrosshairOn);
    },
  };
}
